import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readlink, realpath, rm, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const installArguments = [
  // pnpm 11 uses a SQLite store index; offline alone still opens it writable.
  // Keep both the package manager and the mount on the read-only store path.
  "--pm-on-fail=ignore", "install", "--offline", "--frozen-store", "--frozen-lockfile", "--ignore-scripts",
  "--engine-strict", "--strict-peer-dependencies", "--package-import-method=copy",
  "--config.verify-store-integrity=true",
] as const;

export function closedEnvironment(root: string, node: string, pnpm: string, store: string): Record<string, string> {
  return {
    PATH: `${posix.dirname(node)}:/usr/bin:/bin`, HOME: posix.join(root, "home"),
    TMPDIR: posix.join(root, "tmp"), XDG_CACHE_HOME: posix.join(root, "cache"),
    XDG_CONFIG_HOME: posix.join(root, "home/config"), XDG_DATA_HOME: posix.join(root, "home/data"),
    NODE_COMPILE_CACHE: posix.join(root, "cache/node"), GOCACHE: posix.join(root, "cache/go"),
    LANG: "C.UTF-8", LC_ALL: "C.UTF-8", TZ: "UTC", CI: "1",
    npm_execpath: pnpm, PNPM_CONFIG_STORE_DIR: store,
    PNPM_CONFIG_USERCONFIG: posix.join(root, "empty.npmrc"),
  };
}

// Both controls use a listener owned by this qualification process. A timeout
// is a failed probe, never evidence of network denial.
export async function connectionOutcome(port: number): Promise<string> {
  return new Promise((resolveOutcome, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.setTimeout(1000);
    socket.once("connect", () => { socket.destroy(); resolveOutcome("connected"); });
    socket.once("error", (error: NodeJS.ErrnoException) => { socket.destroy(); resolveOutcome(error.code ?? "unknown"); });
    socket.once("timeout", () => { socket.destroy(); reject(new Error("closed construction network probe timed out")); });
  });
}

async function readOnly(root: string): Promise<void> {
  assert.equal(await realpath(root), root);
  for (const args of [["--bind", root, root], ["-o", "remount,bind,ro", root]]) {
    const result = spawnSync("/usr/bin/mount", args, { encoding: "utf8", timeout: 5000 });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.equal(result.status, 0, result.stderr);
  }
  let unexpected: string | undefined;
  try {
    unexpected = await mkdtemp(join(root, ".gm-readonly-control-"));
  } catch (error) {
    assert.ok(error instanceof Error && "code" in error && error.code === "EROFS",
      "read-only construction root must reject a real write with EROFS");
    return;
  } finally {
    if (unexpected !== undefined) await rm(unexpected, { recursive: true });
  }
  assert.fail("construction root remained writable");
}

function pnpmQuery(pnpm: string, cwd: string, args: readonly string[]): string {
  const result = spawnSync(process.execPath, [pnpm, "--pm-on-fail=ignore", ...args], {
    cwd, encoding: "utf8", timeout: 10_000, maxBuffer: 64 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null, "pnpm selection child must close naturally");
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

async function child(args: readonly string[]): Promise<void> {
  const [operation, cwd, immutableRoot, portText, report, ...nodeArguments] = args;
  assert.ok(operation === "install" || operation === "node");
  for (const path of [cwd, immutableRoot, report]) assert.ok(typeof path === "string" && isAbsolute(path));
  assert.ok(cwd && immutableRoot && report && portText && /^[1-9]\d*$/u.test(portText));
  const port = Number(portText);
  assert.ok(port <= 65535);
  assert.equal(await realpath(cwd), cwd);
  assert.equal(await realpath(dirname(report)), dirname(report));
  assert.equal(process.pid, 1, "construction child owns the disposable PID namespace");
  await readOnly(immutableRoot);
  const outcome = await connectionOutcome(port);
  assert.equal(outcome, "ENETUNREACH", "fresh network namespace denies the live parent listener");
  let pnpmPath: string | null = null, install: (() => number) | undefined;
  let storePath: string | null = null;
  let userConfigPath: string | null = null, globalConfigPath: string | null = null;
  if (operation === "install") {
    assert.equal(nodeArguments.length, 0);
    const runtime = await import("../../../architecture/tooling/runtime/command.ts");
    pnpmPath = runtime.provisionedPnpmCli();
    assert.equal(pnpmPath, process.env.npm_execpath, "recorded provisioned pnpm entry");
    // command.ts prefers an installed CLI. If resolution finds one, it must
    // belong to the very same package selected and recorded for this install.
    const expectedPackage = await realpath(createRequire(pnpmPath).resolve("pnpm"));
    let installedPackage: string | undefined;
    try { installedPackage = createRequire(join(cwd, "package.json")).resolve("pnpm"); }
    catch (error) { assert.ok(error instanceof Error && "code" in error && error.code === "MODULE_NOT_FOUND"); }
    if (installedPackage !== undefined) assert.equal(await realpath(installedPackage), expectedPackage, "same actual pnpm package");
    const user = process.env.PNPM_CONFIG_USERCONFIG, config = process.env.XDG_CONFIG_HOME;
    assert.ok(user && config);
    assert.equal(await realpath(user), user);
    assert.equal((await readFile(user)).length, 0, "empty explicit user config");
    // pnpm 11.20 uses XDG config.yaml and auth.ini, not *_CONFIG_GLOBALCONFIG.
    for (const name of ["config.yaml", "auth.ini"]) {
      await assert.rejects(readFile(join(config, "pnpm", name)), { code: "ENOENT" });
    }
    userConfigPath = pnpmQuery(pnpmPath, cwd, ["config", "get", "userconfig"]);
    globalConfigPath = pnpmQuery(pnpmPath, cwd, ["config", "get", "globalconfig"]);
    assert.equal(userConfigPath, user, "actual selected empty user config");
    assert.equal(globalConfigPath, join(config, "pnpm/config.yaml"), "actual private absent global config");
    storePath = pnpmQuery(pnpmPath, cwd, ["store", "path"]);
    assert.equal(storePath, immutableRoot, "actual pnpm store equals protected store before install");
    storePath = await realpath(storePath);
    assert.equal(storePath, immutableRoot);
    install = () => runtime.pnpm(installArguments, cwd);
  }
  await writeFile(report, `${JSON.stringify({
    environment: process.env, networkNamespace: await readlink("/proc/self/ns/net"), pid: process.pid,
    address: "127.0.0.1", port, outcome, readOnlyRoot: immutableRoot, writeOutcome: "EROFS",
    pnpmPath, storePath, userConfigPath, globalConfigPath,
  })}\n`, { flag: "wx", mode: 0o600 });
  if (operation === "install") {
    assert.ok(install);
    process.exitCode = install();
  } else {
    assert.ok(nodeArguments.length > 0 && nodeArguments.length <= 4);
    const result = spawnSync(process.execPath, nodeArguments, { cwd, stdio: "inherit", shell: false });
    assert.ifError(result.error);
    assert.equal(result.signal, null, "construction child must close naturally");
    assert.ok(result.status !== null);
    process.exitCode = result.status;
  }
}

export async function clearConstructionCaches(root: string): Promise<void> {
  for (const path of ["home", "tmp", "cache"]) {
    await rm(join(root, path), { recursive: true, force: true });
    await mkdir(join(root, path));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv[2], "--closed-construction-child");
  await child(process.argv.slice(3));
}
