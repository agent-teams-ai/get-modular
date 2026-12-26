import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, open, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { bounded } from "../qualification/support/m3-cdp.mjs";
import { startOwnedNative } from "./native-process.ts";

const posix = process.platform === "linux" || process.platform === "darwin";
const hold = 'require("node:fs").writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000);';
const env = { PATH: "/usr/bin:/bin", ...(process.env.NODE_OPTIONS === undefined ? {} : { NODE_OPTIONS: process.env.NODE_OPTIONS }) };
async function waitFor<T>(observe: () => T | undefined | Promise<T | undefined>): Promise<T> {
  const deadline = performance.now() + 10000;
  for (;;) {
    const value = await observe();
    if (value !== undefined) return value;
    assert.ok(performance.now() < deadline, "native process observation timed out");
    await delay(50);
  }
}
function groupGone(pid: number): boolean {
  assert.ok(Number.isSafeInteger(pid) && pid > 0);
  try { process.kill(-pid, 0); return false; }
  catch (cause) {
    const { code } = cause as NodeJS.ErrnoException;
    if (code === "ESRCH") return true;
    // Darwin can answer EPERM while the group is still being reaped.
    if (code === "EPERM" && process.platform === "darwin") return false;
    throw cause;
  }
}
async function readPid(path: string): Promise<number | undefined> {
  try {
    const pid = Number(await readFile(path, "utf8"));
    return Number.isSafeInteger(pid) && pid > 0 ? pid : undefined;
  } catch (cause) { if ((cause as NodeJS.ErrnoException).code === "ENOENT") return undefined; throw cause; }
}

test("native test owner preserves exit failure and completes requested group teardown", { skip: !posix, timeout: 60000 }, async () => {
  const cwd = await mkdtemp(join(tmpdir(), "get-modular-native-owner-"));
  const log = await open(join(cwd, "native.log"), "wx");
  const launch = (args: string[]) => startOwnedNative({ command: process.execPath, args, cwd, env }, log.fd);
  try {
    const success = launch(["-e", "process.exit(0)"]);
    assert.deepEqual(await bounded(success.exited, 10000, "native success"), { code: 0, signal: null });
    await success.close();
    const failure = launch(["-e", "process.exit(3)"]);
    assert.deepEqual(await bounded(failure.exited, 10000, "native failure"), { code: 1, signal: null });
    await assert.rejects(failure.close());
    const active = launch(["-e", hold, join(cwd, "pid")]);
    try {
      const pid = await waitFor(() => readPid(join(cwd, "pid")));
      await active.close();
      assert.equal(groupGone(pid), true);
    } finally { await active.close(); }
  } finally { await log.close(); await rm(cwd, { recursive: true, force: true }); }
});

test("native test owner tears down its group after controller SIGKILL", { skip: !posix, timeout: 40000 }, async () => {
  const cwd = await mkdtemp(join(tmpdir(), "get-modular-native-controller-"));
  const log = await open(join(cwd, "native.log"), "wx");
  const pidPath = join(cwd, "pid");
  const launch = { command: process.execPath, args: ["-e", hold, pidPath], cwd, env };
  const code = `import { startOwnedNative } from ${JSON.stringify(new URL("./native-process.ts", import.meta.url).href)}; await startOwnedNative(${JSON.stringify(launch)}, 2).exited;`;
  const controller = spawn(process.execPath, ["--input-type=module", "-e", code], { env, stdio: ["ignore", "ignore", log.fd] });
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
    controller.once("error", reject);
    controller.once("exit", (code, signal) => resolve({ code, signal }));
  });
  void exited.catch(() => {});
  let pid: number | undefined;
  try {
    pid = await waitFor(() => readPid(pidPath));
    assert.equal(groupGone(pid), false);
    assert.equal(controller.kill("SIGKILL"), true);
    assert.deepEqual(await bounded(exited, 10000, "controller exit"), { code: null, signal: "SIGKILL" });
    await waitFor(() => groupGone(pid!) ? true : undefined);
  } finally {
    if (controller.exitCode === null && controller.signalCode === null) controller.kill("SIGKILL");
    if (pid !== undefined && !groupGone(pid)) process.kill(-pid, "SIGKILL");
    await log.close();
    await rm(cwd, { recursive: true, force: true });
  }
});
