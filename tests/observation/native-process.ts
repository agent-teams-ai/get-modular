// TEST-only owner for one detached POSIX native group. The controller can die
// before finally runs; its IPC disconnect still reaches this owner.
import assert from "node:assert/strict";
import { fork, spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { bounded } from "../qualification/support/m3-cdp.mjs";

type Exit = { code: number | null; signal: NodeJS.Signals | null };
type Command = { command: string; args: string[]; cwd: string };
const ownerPath = fileURLToPath(import.meta.url);
function observeExit(child: ChildProcess): Promise<Exit> {
  const exited = new Promise<Exit>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
  void exited.catch(() => {});
  return exited;
}
function signalGroup(pid: number, signal: NodeJS.Signals | 0): boolean {
  assert.ok(Number.isSafeInteger(pid) && pid > 0, "expected an owned process group");
  try { process.kill(-pid, signal); return true; }
  catch (cause) {
    const { code } = cause as NodeJS.ErrnoException;
    if (code === "ESRCH") return false;
    // Darwin can answer EPERM while the group is still being reaped: keep polling.
    if (code === "EPERM" && process.platform === "darwin") return true;
    throw cause;
  }
}
async function stopGroup(child: ChildProcess, exited: Promise<Exit>): Promise<void> {
  if (child.pid === undefined) return;
  const pid = child.pid;
  if (!signalGroup(pid, "SIGTERM")) { await bounded(exited, 5000, "native cleanup"); return; }
  try { await bounded(exited, 5000, "native cleanup"); }
  catch { signalGroup(pid, "SIGKILL"); await bounded(exited, 5000, "native kill"); }
  if (!signalGroup(pid, "SIGKILL")) return;
  const deadline = performance.now() + 5000;
  while (signalGroup(pid, 0)) {
    assert.ok(performance.now() < deadline, "owned native process group teardown timed out");
    await delay(50);
  }
}

// A zero owner exit establishes successful native completion (or a requested
// stop) AND group teardown. Only this private test owner launches the group.
export function startOwnedNative(launch: Command & { env: NodeJS.ProcessEnv }, logFd: number) {
  assert.ok(process.platform === "linux" || process.platform === "darwin");
  const { env, ...command } = launch;
  const child = fork(ownerPath, ["--own-native", JSON.stringify(command)], {
    env, execArgv: [], stdio: ["ignore", logFd, logFd, "ipc"],
  });
  const exited = observeExit(child);
  return { child, exited, async close() {
    if (child.connected) child.send("stop", () => {});
    assert.deepEqual(await bounded(exited, 20000, "native owner cleanup"), { code: 0, signal: null });
  } };
}

async function ownNative(command: Command): Promise<void> {
  const stop = Promise.withResolvers<"stop" | "interrupted">();
  process.once("disconnect", () => stop.resolve("stop"));
  process.on("SIGTERM", () => stop.resolve("interrupted"));
  process.on("SIGINT", () => stop.resolve("interrupted"));
  process.on("message", message => { if (message === "stop") stop.resolve("stop"); });
  try {
    if (!process.connected) return;
    const native = spawn(command.command, command.args, { cwd: command.cwd, env: process.env,
      detached: true, stdio: ["ignore", "inherit", "inherit"] });
    const exited = observeExit(native);
    let result: Exit | "stop" | "interrupted";
    try { result = await Promise.race([exited, stop.promise]); }
    finally { await stopGroup(native, exited); }
    if (result !== "stop") assert.deepEqual(result, { code: 0, signal: null }, "native execution failed or interrupted");
  } finally {
    if (process.connected) process.disconnect?.();
  }
}

if (process.argv[1] === ownerPath && process.argv[2] === "--own-native") {
  assert.ok(process.send && process.argv.length === 4);
  try { await ownNative(JSON.parse(process.argv[3]!)); }
  catch (cause) { console.error(cause); process.exitCode = 1; }
}
