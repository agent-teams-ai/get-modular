import assert from "node:assert/strict";
import { spawn, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test, { type TestContext } from "node:test";

const repository = fileURLToPath(new URL("../../../../", import.meta.url));
const generated = "src/composition/generated/stage1.ts";
const fixtureInputs = [
  "package.json", "tsconfig.base.json",
  "architecture/tooling/build-core.ts", "architecture/tooling/generate-core.ts", "architecture/tooling/typescript-build.ts",
  "architecture/tooling/construction-witness-projection.ts",
  "tests/qualification/support/construction-witness.ts",
  "packages/core/tests/qualification-support/support/construction-witness.ts",
  "packages/core/package.json", "packages/core/tsconfig.json",
  "packages/core/tsconfig.typecheck.json", "packages/core/tsconfig.test.json",
  "packages/core/tsconfig.stage0.json", "packages/core/tsconfig.seed.json",
  "packages/core/src", "packages/core/self-composition",
  "packages/core/tests/features/canonicalization/witness-variant",
];

async function fixture(t: TestContext) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "gm-production-generation-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const path of fixtureInputs) {
    await mkdir(dirname(join(directory, path)), { recursive: true });
    await cp(join(repository, path), join(directory, path), { recursive: true });
  }
  // Includes the emitter's compiler and the independent witness's TypeScript
  // scanner and canonicalize dependency. No fixture imports workspace Core.
  await symlink(join(repository, "node_modules"), join(directory, "node_modules"),
    process.platform === "win32" ? "junction" : "dir");
  const core = join(directory, "packages/core");
  await rm(join(core, "src/composition/generated"), { recursive: true, force: true });
  const run = (args: readonly string[]) => spawnSync(process.execPath, args, {
    cwd: directory, encoding: "utf8", timeout: 120_000, maxBuffer: 4_000_000,
  });
  const build = () => run(["architecture/tooling/build-core.ts"]);
  const generate = () => run(["architecture/tooling/generate-core.ts"]);
  const typecheck = () => run(["architecture/tooling/generate-core.ts", "--typecheck"]);
  const put = async (path: string, text: string) => {
    await mkdir(dirname(join(core, path)), { recursive: true });
    await writeFile(join(core, path), text);
  };
  const absent = async () => {
    for (const path of [generated, "dist/index.js", "dist/composition/generated/stage1.js"]) {
      await assert.rejects(readFile(join(core, path)), { code: "ENOENT" });
    }
  };
  const poison = async () => {
    await put(generated, "invalid stale generated source !!!\n");
    await put("dist/index.js", "export const stale = true;\n");
    await put("dist-stage0/self-composition/stage0-entry.js", "throw new Error('stale seed');\n");
  };
  return { directory, core, run, build, generate, typecheck, put, absent, poison };
}

function succeeds(result: SpawnSyncReturns<string>): void {
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, result.stdout + result.stderr);
}

function fails(result: SpawnSyncReturns<string>, expected: RegExp): void {
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.notEqual(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout + result.stderr, expected);
}

async function fileBytes(root: string, paths: readonly string[]): Promise<[string, Buffer][]> {
  const files: [string, Buffer][] = [];
  async function visit(path: string): Promise<void> {
    const target = join(root, path);
    if ((await stat(target)).isDirectory()) {
      for (const name of (await readdir(target)).sort()) await visit(`${path}/${name}`);
    } else {
      files.push([path, await readFile(target)]);
    }
  }
  for (const path of paths) await visit(path);
  return files;
}

// Run this typed probe in a fresh process so recovery cannot reuse loaded ESM
// namespaces. It observes the real production build through the existing witness.
async function observeColdBuild(): Promise<void> {
  const assert: typeof import("node:assert/strict") = (await import("node:assert/strict")).default;
  const { readFile, realpath } = await import("node:fs/promises");
  const { createRequire } = await import("node:module");
  const { join } = await import("node:path");
  const { pathToFileURL } = await import("node:url");
  const root = process.cwd();
  const core = join(root, "packages/core");
  const buildRoot = join(core, "dist-stage0");
  async function exported(path: string, name: string): Promise<unknown> {
    const namespace: unknown = await import(pathToFileURL(join(root, path)).href);
    assert.ok(typeof namespace === "object" && namespace !== null && Object.hasOwn(namespace, name));
    const value: unknown = Reflect.get(namespace, name);
    return value;
  }
  function invoke(value: unknown, args: readonly unknown[]): unknown {
    assert.ok(typeof value === "function");
    const result: unknown = Reflect.apply(value, undefined, args);
    return result;
  }
  const seed = "packages/core/dist-stage0/self-composition/";
  const direct = await exported(`${seed}stage0-entry.js`, "compileComposition");
  const production = await exported("packages/core/dist/index.js", "compileComposition");
  assert.notEqual(production, direct);
  const input = {
    declarations: await exported(`${seed}own-profile.js`, "ownDeclarations"),
    profile: await exported(`${seed}own-profile.js`, "ownProfile"),
  };
  const p0 = await invoke(direct, [input]);
  const p1 = await invoke(production, [input]);
  assert.ok(typeof p0 === "object" && p0 !== null && "ok" in p0 && p0.ok === true && "plan" in p0);
  assert.ok(typeof p1 === "object" && p1 !== null && "ok" in p1 && p1.ok === true && "plan" in p1);
  assert.deepEqual(p1, p0);
  const emit = await exported(`${seed}emit.js`, "emitComposition");
  const allowlist = await exported(`${seed}allowlist.js`, "allowlist");
  const w0 = invoke(emit, [p0, allowlist]);
  const w1 = invoke(emit, [p1, allowlist]);
  assert.equal(w0, await readFile(join(core, "src/composition/generated/stage1.ts"), "utf8"));
  assert.equal(w1, w0);
  const verify = await exported("tests/qualification/support/construction-witness.ts", "verifyConstruction");
  const mapping = { packageRoot: core, buildRoot, allowlistPath: "self-composition/allowlist.ts" };
  const directWitness = await invoke(verify, [{ ...mapping, compositionPath: "src/composition/stage0.ts", plan: p0.plan }]);
  const generatedWitness = await invoke(verify, [{ ...mapping, compositionPath: "src/composition/generated/stage1.ts", plan: p1.plan }]);
  assert.deepEqual(generatedWitness, directWitness);
  const require = createRequire(join(root, "package.json"));
  const compilerPath = await realpath(require.resolve("typescript/package.json"));
  process.stdout.write(JSON.stringify({
    p0, p1, w0, w1, directWitness, generatedWitness,
    node: { executable: await realpath(process.execPath), version: process.version },
    compiler: { path: compilerPath, metadata: await readFile(compilerPath, "utf8") },
  }) + "\n");
}

async function bounded<T>(promise: Promise<T>, milliseconds: number, message: () => string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message())), milliseconds);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hasErrorCode(error: unknown, codes: readonly string[]): boolean {
  return error instanceof Error && "code" in error
    && typeof error.code === "string" && codes.includes(error.code);
}

async function fixtureCleanup(directory: string): Promise<() => Promise<unknown>> {
  const namespace: unknown = await import(
    pathToFileURL(join(directory, "architecture/tooling/generate-core.ts")).href
  );
  assert.ok(typeof namespace === "object" && namespace !== null && "cleanProduction" in namespace);
  const cleanProduction: unknown = namespace.cleanProduction;
  assert.ok(typeof cleanProduction === "function");
  return async () => {
    const result: unknown = Reflect.apply(cleanProduction, undefined, []);
    return await result;
  };
}

interface LockFailure {
  readonly type: string;
  readonly hresult: number;
  readonly message: string;
}

type LockReadiness = { readonly acquired: true }
  | { readonly acquired: false; readonly failure: LockFailure };

const LOCK_FAILED_PREFIX = "LOCK_FAILED ";
const LOCK_ACQUISITION_FAILED_EXIT = 3;

// A failed exclusive open is an acknowledged terminal outcome of the child
// protocol, distinct from a missing or late LOCK_READY, which stays a rejection.
class LockAcquisitionError extends Error {
  readonly failure: LockFailure;

  constructor(failure: LockFailure, status: string) {
    super(`Windows lock acquisition failed: ${JSON.stringify(failure)}; ${status}`);
    this.name = "LockAcquisitionError";
    this.failure = failure;
  }
}

// The child emits exactly these three fields; any other payload is a protocol
// violation, never an acquisition failure.
function parseLockFailure(line: string): LockFailure {
  let value: unknown;
  try {
    value = JSON.parse(line.slice(LOCK_FAILED_PREFIX.length));
  } catch (error) {
    throw new Error(`malformed LOCK_FAILED record ${JSON.stringify(line)}`, { cause: error });
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).sort().join() !== "hresult,message,type"
    || !("type" in value) || typeof value.type !== "string" || value.type === ""
    || !("hresult" in value) || typeof value.hresult !== "number" || !Number.isInteger(value.hresult)
    || !("message" in value) || typeof value.message !== "string") {
    throw new Error(`invalid LOCK_FAILED record shape ${JSON.stringify(line)}`);
  }
  return { type: value.type, hresult: value.hresult, message: value.message };
}

// Both fixture-owned paths travel through the environment, never script text.
// FileShare.None denies deletion while the child owns the open handle. A failed
// open is reported on stdout as LOCK_FAILED and exits with a dedicated code,
// strictly before any LOCK_READY.
const windowsLockScript = `
    $ErrorActionPreference = 'Stop'
    # Refs #148: distinguish shell startup from an exclusive-open stall.
    [Console]::Error.WriteLine('LOCK_OPENING')
    [Console]::Error.Flush()
    try {
      $stream = [System.IO.File]::Open(
        $env:GM_CLEANUP_LOCK_PATH,
        [System.IO.FileMode]::Open,
        [System.IO.FileAccess]::ReadWrite,
        [System.IO.FileShare]::None
      )
    } catch {
      [Console]::Error.WriteLine('LOCK_OPEN_FAILED')
      [Console]::Error.Flush()
      $failure = $_.Exception
      if ($null -ne $failure.InnerException) { $failure = $failure.InnerException }
      $detail = @{
        type = $failure.GetType().FullName
        hresult = [int]$failure.HResult
        message = $failure.Message
      }
      [Console]::Error.WriteLine('LOCK_FAILURE_SERIALIZING')
      [Console]::Error.Flush()
      $detail = $detail | Microsoft.PowerShell.Utility\\ConvertTo-Json -Compress
      [Console]::Error.WriteLine('LOCK_FAILURE_SERIALIZED')
      [Console]::Error.Flush()
      [Console]::Out.WriteLine("${LOCK_FAILED_PREFIX}$detail")
      [Console]::Out.Flush()
      exit ${LOCK_ACQUISITION_FAILED_EXIT}
    }
    try {
      [Console]::Out.WriteLine('LOCK_READY')
      [Console]::Out.Flush()
      $watchdog = [System.Diagnostics.Stopwatch]::StartNew()
      while (-not [System.IO.File]::Exists($env:GM_CLEANUP_RELEASE_PATH)) {
        if ($watchdog.ElapsedMilliseconds -ge 25000) {
          throw 'Windows lock release marker watchdog expired'
        }
        Start-Sleep -Milliseconds 50
      }
    } finally {
      $stream.Dispose()
      [Console]::Error.WriteLine('LOCK_RELEASED')
      [Console]::Error.Flush()
    }
  `;

const spawnPowerShellLock = (env: NodeJS.ProcessEnv) => spawn("powershell.exe", [
  "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", windowsLockScript,
], {
  // A Node intermediary can carry PowerShell 7 module paths into Windows
  // PowerShell 5.1. Let this child rebuild its own module search path.
  env: Object.fromEntries(Object.entries(env).filter(([key]) => key.toUpperCase() !== "PSMODULEPATH")),
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
  // Allow 30s for the first acknowledgment, then the existing 25s held-lock
  // watchdog and both 5s close/termination phases without an earlier process kill.
  timeout: 65_000,
});

// spawnLock is replaceable only so the host-side protocol can be exercised
// without Windows; the physical lock behavior is covered by the real child.
async function withWindowsFileLock(
  path: string, action: () => Promise<void>, spawnLock = spawnPowerShellLock,
): Promise<void> {
  const started = performance.now();
  const releasePath = `${path}.${randomUUID()}.release`;
  const child = spawnLock({
    ...process.env, GM_CLEANUP_LOCK_PATH: path, GM_CLEANUP_RELEASE_PATH: releasePath,
  });
  let output = "";
  let diagnostics = "";
  let childError: Error | undefined;
  let spawnedAt: number | undefined;
  let exitedAt: number | undefined;
  let closedAt: number | undefined;
  let didClose = false;
  let markerCreated = false;
  const errors: unknown[] = [];
  const elapsed = () => Math.round(performance.now() - started);
  // Spawn confirms OS process creation, not PowerShell script execution or a
  // file lock. Only the existing stdout acknowledgment authorizes the action.
  child.once("spawn", () => { spawnedAt = elapsed(); });
  child.once("exit", () => { exitedAt = elapsed(); });
  const status = () => `elapsedMs=${elapsed()}, spawnedAtMs=${spawnedAt ?? "absent"}, ` +
    `exitedAtMs=${exitedAt ?? "absent"}, closedAtMs=${closedAt ?? "absent"}; ` +
    `exitCode=${child.exitCode}, signalCode=${child.signalCode}; ` +
    `stdoutEnded=${child.stdout.readableEnded}, stderrEnded=${child.stderr.readableEnded}; ` +
    `protocol=${JSON.stringify(protocol)}; ` +
    `stdout=${JSON.stringify(output)}; stderr=${JSON.stringify(diagnostics)}`;
  // Chronology and violations persist until natural close: the first decisive
  // line settles readiness, but a later contradictory line is still a failure.
  const protocol: string[] = [];
  const protocolErrors: Error[] = [];
  const counts = { ready: 0, failed: 0 };
  let pending = "";
  const violation = (message: string) => {
    const error = new Error(`lock child protocol violation: ${message}: ${status()}`);
    protocolErrors.push(error);
    return error;
  };
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    diagnostics = (diagnostics + chunk).slice(-8_192);
  });
  const closed = new Promise<{ readonly code: number | null; readonly signal: NodeJS.Signals | null }>(resolve => {
    child.once("close", (code, signal) => {
      closedAt = elapsed();
      didClose = true;
      resolve({ code, signal });
    });
  });
  const ready = new Promise<LockReadiness>((resolve, reject) => {
    child.once("error", error => {
      childError = error;
      reject(error);
    });
    child.stdout.setEncoding("utf8");
    // Settling is idempotent, so a rejection after the first outcome only
    // reaches the final report through protocolErrors.
    const handleLine = (line: string) => {
      if (line === "LOCK_READY") {
        counts.ready += 1;
        protocol.push(`${elapsed()}ms READY`);
        if (counts.ready > 1) reject(violation("duplicate LOCK_READY"));
        else if (counts.failed > 0) reject(violation("LOCK_READY after LOCK_FAILED"));
        else resolve({ acquired: true });
      } else if (line.startsWith(LOCK_FAILED_PREFIX)) {
        counts.failed += 1;
        protocol.push(`${elapsed()}ms FAILED`);
        if (counts.failed > 1) reject(violation("duplicate LOCK_FAILED"));
        else if (counts.ready > 0) reject(violation("LOCK_FAILED after LOCK_READY"));
        else {
          try {
            resolve({ acquired: false, failure: parseLockFailure(line) });
          } catch (error) {
            reject(violation(errorMessage(error)));
          }
        }
      }
    };
    child.stdout.on("data", (chunk: string) => {
      output = (output + chunk).slice(-8_192);
      // Only complete lines count; the unterminated tail may be a partial record.
      const lines = (pending + chunk).split(/\r?\n/u);
      pending = lines.pop() ?? "";
      lines.forEach(handleLine);
    });
    child.once("close", () => {
      if (pending !== "") violation(`unterminated stdout record ${JSON.stringify(pending)}`);
      reject(new Error(`lock child exited before readiness: ${status()}`));
    });
  });
  let acquisitionFailure: LockFailure | undefined;
  try {
    // Native Windows CI has exceeded the former 10s first-ack allowance.
    // Only LOCK_READY or a valid LOCK_FAILED still settles readiness.
    const outcome = await bounded(ready, 30_000, () => `Windows lock child readiness timed out: ${status()}`);
    if (outcome.acquired) {
      assert.equal(child.exitCode, null);
      assert.equal(child.signalCode, null);
      await action();
    } else {
      // The child owns no handle and never waits for the marker; the action stays unrun.
      acquisitionFailure = outcome.failure;
    }
  } catch (error) {
    errors.push(error);
  } finally {
    try {
      if (acquisitionFailure === undefined) {
        await writeFile(releasePath, "", { flag: "wx" });
        markerCreated = true;
      }
      const result = await bounded(closed, 5_000, () => `Windows lock child release timed out: ${status()}`);
      assert.ifError(childError);
      assert.equal(result.signal, null, status());
      assert.equal(result.code,
        acquisitionFailure === undefined ? 0 : LOCK_ACQUISITION_FAILED_EXIT, status());
    } catch (error) {
      errors.push(error);
      if (!didClose) {
        try {
          child.kill();
          await bounded(closed, 5_000, () => `Windows lock child termination timed out: ${status()}`);
        } catch (terminationError) {
          errors.push(terminationError);
        }
      }
    } finally {
      if (didClose && markerCreated) {
        try {
          await rm(releasePath);
        } catch (markerError) {
          errors.push(markerError);
        }
      }
    }
  }
  for (const error of protocolErrors) {
    if (!errors.includes(error)) errors.push(error);
  }
  // A clean, acknowledged failed acquisition is the only expected rejection; any
  // protocol or teardown failure beside it is reported together with it.
  if (acquisitionFailure !== undefined) {
    errors.unshift(new LockAcquisitionError(acquisitionFailure, status()));
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) {
    // Inner messages are inlined because assertion output stringifies only the wrapper.
    throw new AggregateError(errors, "Windows file lock action/readiness and teardown failed: " +
      errors.map(errorMessage).join(" | "));
  }
}

test("Windows lock helper reports failed acquisition and settles without running the action", {
  skip: process.platform !== "win32",
}, async t => {
  const directory = await mkdtemp(join(tmpdir(), "gm-lock-acquisition-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let called = false;
  await assert.rejects(withWindowsFileLock(join(directory, "missing.ts"), async () => {
    called = true;
  }), (error: unknown) => {
    // A timeout, early exit or teardown failure is an AggregateError or another
    // type and fails here with its nested messages in the assertion output.
    assert.ok(error instanceof LockAcquisitionError,
      error instanceof Error ? `${error}\n${error.stack}` : String(error));
    assert.match(error.failure.type, /^System\.IO\.FileNotFoundException$/u, String(error));
    assert.match(error.message, /LOCK_OPENING/u);
    assert.doesNotMatch(error.message, /LOCK_READY/u);
    return true;
  });
  assert.equal(called, false);
  assert.deepEqual(await readdir(directory), []);
});

// Platform-neutral host protocol checks; the child below only emits the lines
// under test and holds no file lock.
const probeFailure = { type: "Probe.Failure", hresult: 1, message: "nested" };
const nodeLockChild = (source: string) => (env: NodeJS.ProcessEnv) => spawn(process.execPath, ["-e", source], {
  env, stdio: ["ignore", "pipe", "pipe"], timeout: 30_000,
});

test("lock host treats an acknowledged failed open as the one expected rejection", async t => {
  const directory = await mkdtemp(join(tmpdir(), "gm-lock-protocol-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let called = false;
  await assert.rejects(withWindowsFileLock(join(directory, "missing.ts"), async () => {
    called = true;
  }, nodeLockChild(`
    console.error("LOCK_OPENING");
    console.log('${LOCK_FAILED_PREFIX}' + JSON.stringify({ type: "Probe.Failure", hresult: 1, message: "nested" }));
    process.exitCode = ${LOCK_ACQUISITION_FAILED_EXIT};
  `)), (error: unknown) => {
    assert.ok(error instanceof LockAcquisitionError, String(error));
    assert.deepEqual(error.failure, { type: "Probe.Failure", hresult: 1, message: "nested" });
    return true;
  });
  assert.equal(called, false);
  assert.deepEqual(await readdir(directory), []);
});

test("lock host still rejects a child that exits before any acknowledgment", async t => {
  const directory = await mkdtemp(join(tmpdir(), "gm-lock-protocol-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let called = false;
  await assert.rejects(withWindowsFileLock(join(directory, "missing.ts"), async () => {
    called = true;
  }, nodeLockChild(`
    console.error("LOCK_OPENING");
    process.exitCode = ${LOCK_ACQUISITION_FAILED_EXIT};
  `)), (error: unknown) => {
    assert.equal(error instanceof LockAcquisitionError, false);
    assert.match(errorMessage(error), /lock child exited before readiness:/u);
    return true;
  });
  assert.equal(called, false);
  assert.deepEqual(await readdir(directory), []);
});

test("lock host rejects a failed-open acknowledgment with an unexpected exit code", async t => {
  const directory = await mkdtemp(join(tmpdir(), "gm-lock-protocol-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await assert.rejects(withWindowsFileLock(join(directory, "missing.ts"), async () => {},
    nodeLockChild(`
      console.log('${LOCK_FAILED_PREFIX}' + JSON.stringify(${JSON.stringify(probeFailure)}));
      process.exitCode = 0;
    `)), (error: unknown) => {
    assert.ok(error instanceof AggregateError, String(error));
    assert.ok(error.errors[0] instanceof LockAcquisitionError);
    assert.match(error.message, /exitCode=0/u);
    return true;
  });
  assert.deepEqual(await readdir(directory), []);
});

test("lock host rejects malformed and non-record failure payloads as protocol errors", async t => {
  const directory = await mkdtemp(join(tmpdir(), "gm-lock-protocol-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const cases: readonly (readonly [string, RegExp])[] = [
    ["{not json", /malformed LOCK_FAILED record/u],
    ["null", /invalid LOCK_FAILED record shape/u],
    ["[]", /invalid LOCK_FAILED record shape/u],
    ['"text"', /invalid LOCK_FAILED record shape/u],
    [JSON.stringify({ type: "Probe.Failure" }), /invalid LOCK_FAILED record shape/u],
    [JSON.stringify({ ...probeFailure, hresult: "1" }), /invalid LOCK_FAILED record shape/u],
  ];
  for (const [payload, expected] of cases) {
    let called = false;
    await assert.rejects(withWindowsFileLock(join(directory, "missing.ts"), async () => {
      called = true;
    }, nodeLockChild(`
      console.log(${JSON.stringify(LOCK_FAILED_PREFIX + payload)});
      process.exitCode = ${LOCK_ACQUISITION_FAILED_EXIT};
    `)), (error: unknown) => {
      assert.equal(error instanceof LockAcquisitionError, false, payload);
      assert.match(errorMessage(error), expected, payload);
      return true;
    });
    assert.equal(called, false, payload);
    assert.deepEqual(await readdir(directory), [], payload);
  }
});

test("lock host rejects readiness and failure split across stdout chunks in either order", async t => {
  const directory = await mkdtemp(join(tmpdir(), "gm-lock-protocol-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const failed = LOCK_FAILED_PREFIX + JSON.stringify(probeFailure);
  // The pause between writes keeps the two records in separate chunks, after the
  // first one has already settled readiness.
  const splitChild = (first: string, second: string, exitCode: number) => nodeLockChild(`
    const lines = ${JSON.stringify([first, second])};
    process.stdout.write(lines[0] + "\\n", () => setTimeout(() => {
      process.stdout.write(lines[1] + "\\n", () => { process.exitCode = ${exitCode}; });
    }, 200));
  `);
  const orders: readonly (readonly [string, string, string, number, RegExp])[] = [
    ["failed then ready", failed, "LOCK_READY", LOCK_ACQUISITION_FAILED_EXIT, /LOCK_READY after LOCK_FAILED/u],
    ["ready then failed", "LOCK_READY", failed, 0, /LOCK_FAILED after LOCK_READY/u],
  ];
  for (const [name, first, second, exitCode, expected] of orders) {
    await assert.rejects(withWindowsFileLock(join(directory, "missing.ts"), async () => {},
      splitChild(first, second, exitCode)), (error: unknown) => {
      assert.match(errorMessage(error), expected, name);
      assert.match(errorMessage(error), /protocol=\["\d+ms (READY|FAILED)","\d+ms (READY|FAILED)"\]/u, name);
      return true;
    });
    assert.deepEqual(await readdir(directory), [], name);
  }
});

test("Windows lock helper releases its real handle and marker after an action failure", {
  skip: process.platform !== "win32",
}, async t => {
  const directory = await mkdtemp(join(tmpdir(), "gm-lock-release-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "owned.ts");
  await writeFile(path, "owned fixture\n");
  const actionError = new Error("owned action failure");
  await assert.rejects(withWindowsFileLock(path, async () => {
    await assert.rejects(rm(path), (error: unknown) => {
      assert.ok(hasErrorCode(error, ["EPERM", "EACCES", "EBUSY"]), String(error));
      return true;
    });
    throw actionError;
  }), (error: unknown) => error === actionError);
  assert.equal(await readFile(path, "utf8"), "owned fixture\n");
  await rm(path);
  assert.deepEqual(await readdir(directory), []);
});

test("generated cleanup failure still removes stale production output", async t => {
  const f = await fixture(t);
  const cleanProduction = await fixtureCleanup(f.directory);
  if (process.platform === "win32") {
    await f.poison();
    await withWindowsFileLock(join(f.core, generated), async () => {
      await assert.rejects(cleanProduction(), (error: unknown) => {
        assert.ok(hasErrorCode(error, ["EPERM", "EACCES", "EBUSY"]), String(error));
        assert.equal(error instanceof AggregateError, false);
        return true;
      });
      await assert.rejects(readFile(join(f.core, "dist/index.js")), { code: "ENOENT" });
    });
    assert.equal(await readFile(join(f.core, generated), "utf8"),
      "invalid stale generated source !!!\n");
  } else {
    // A regular-file ancestor produces ENOTDIR on POSIX, including under root.
    // Windows rm(force) can treat this path as missing, so it uses a real lock.
    const blocker = "src/composition/generated";
    await f.put(blocker, "not a directory\n");
    await f.put("dist/index.js", "export const stale = true;\n");
    await assert.rejects(cleanProduction(), (error: unknown) => {
      assert.ok(hasErrorCode(error, ["ENOTDIR"]), String(error));
      assert.equal(error instanceof AggregateError, false);
      return true;
    });
    await assert.rejects(readFile(join(f.core, "dist/index.js")), { code: "ENOENT" });
    assert.equal(await readFile(join(f.core, blocker), "utf8"), "not a directory\n");
    await rm(join(f.core, blocker));
  }
  await f.poison();
  await cleanProduction();
  await f.absent();
  await cleanProduction();
});

test("permission failures attempt both removals and retain every cleanup error", {
  // The cleanup regression above uses a real failure backend on both platforms.
  skip: process.platform === "win32"
    ? "POSIX permission fixture is not applicable on Windows; exclusive-lock cleanup is tested separately"
    : process.getuid?.() === 0
      ? "requires a non-root process; POSIX permission cases are unproven under root"
      : false,
}, async t => {
  const f = await fixture(t);
  const cleanProduction = await fixtureCleanup(f.directory);
  const generatedDirectory = dirname(join(f.core, generated));
  const dist = join(f.core, "dist");
  const denied = (error: unknown) => {
    assert.ok(hasErrorCode(error, ["EACCES", "EPERM"]), String(error));
    return true;
  };
  for (const blockGenerated of [false, true]) {
    await f.poison();
    // An empty dist isolates the failing operation to removal of the directory
    // entry from its unwritable parent, rather than removal of its children.
    await rm(dist, { recursive: true, force: true });
    await mkdir(dist);
    try {
      if (blockGenerated) await chmod(generatedDirectory, 0o555);
      await chmod(f.core, 0o555);
      await assert.rejects(cleanProduction(), (error: unknown) => {
        if (!blockGenerated) {
          assert.equal(error instanceof AggregateError, false);
          return denied(error);
        }
        assert.ok(error instanceof AggregateError);
        const failures: readonly unknown[] = error.errors;
        assert.equal(failures.length, 2);
        failures.forEach(denied);
        const [generatedFailure, distFailure] = failures;
        assert.ok(generatedFailure instanceof Error && "path" in generatedFailure);
        assert.ok(distFailure instanceof Error && "path" in distFailure);
        assert.equal(generatedFailure.path, join(f.core, generated));
        assert.equal(distFailure.path, dist);
        assert.ok(error.message.includes(join(f.core, generated)));
        assert.ok(error.message.includes(dist));
        return true;
      });
      if (blockGenerated) {
        assert.equal(await readFile(join(f.core, generated), "utf8"),
          "invalid stale generated source !!!\n");
      } else {
        await assert.rejects(readFile(join(f.core, generated)), { code: "ENOENT" });
      }
    } finally {
      await chmod(f.core, 0o755);
      await chmod(generatedDirectory, 0o755);
    }
    await cleanProduction();
    await f.absent();
  }
});

test("witness projection drift fails before compilation and removes stale production output", async t => {
  const { core, build, put, absent, poison } = await fixture(t);
  await poison();
  const projection = "tests/qualification-support/support/construction-witness.ts";
  const drift = "export const staleProjection = true;\n";
  await put(projection, drift);
  fails(build(), /build\.construction-witness-projection-drift/u);
  await absent();
  await assert.rejects(readFile(join(core, "dist-stage0/self-composition/stage0-entry.js")), { code: "ENOENT" });
  assert.equal(await readFile(join(core, projection), "utf8"), drift, "checking must not repair the projection");
});

test("cold production executes generated M2 and retains direct qualification", async t => {
  const f = await fixture(t);
  // Component and all-source checks must ignore a materialized variant, while
  // the direct seed remains independent of both generated roots.
  await f.put("src/composition/generated/stage1.variant.ts", "invalid variant syntax !!!\n");
  succeeds(f.build());
  const first = await readFile(join(f.core, generated), "utf8");
  assert.match(first, /^\/\/ generated by the self-composition emitter/u);
  await assert.rejects(readFile(join(f.core, "dist/composition/stage0.js")), { code: "ENOENT" });
  succeeds(f.run(["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import * as production from "./packages/core/dist/index.js";
    import * as direct from "./packages/core/dist-stage0/self-composition/stage0-entry.js";
    import { ownDeclarations, ownProfile } from "./packages/core/dist-stage0/self-composition/own-profile.js";
    const input = { declarations: ownDeclarations, profile: ownProfile };
    const result = await production.compileComposition(input);
    assert.equal(result.ok, true);
    assert.equal(result.plan.selections.length, 6);
    assert.equal(result.plan.bindings.length, 6);
    assert.deepEqual(result.plan.dependencyOrder, [
      "get-modular/canonicalization/owned-jcs",
      "get-modular/composition-semantics/default",
      "get-modular/plan-output/default",
      "get-modular/raw-scanner/owned-iterative",
      "get-modular/input-admission/default",
      "get-modular/compiler-facade/default",
    ]);
    assert.deepEqual(result, await direct.compileComposition(input));
    const encode = value => new TextEncoder().encode(JSON.stringify(value));
    const raw = { declarations: ownDeclarations.map(encode), profile: encode(ownProfile) };
    assert.deepEqual(await production.compileCompositionJson(raw), result);
    assert.deepEqual(await direct.compileCompositionJson(raw), result);
    assert.notEqual(production.compileComposition, direct.compileComposition);
  `]));
  await f.poison();
  succeeds(f.build());
  assert.equal(await readFile(join(f.core, generated), "utf8"), first);
});

test("two cold workspaces reproduce production after exact-input recovery", async t => {
  const reference = await fixture(t);
  const recovered = await fixture(t);
  assert.notEqual(reference.directory, recovered.directory);
  const stages = ["src/composition/generated", "dist", "dist-stage0", "dist-seed", "dist-test", "dist-qualification"];
  async function assertCold(core: string): Promise<void> {
    for (const path of stages) await assert.rejects(stat(join(core, path)), { code: "ENOENT" });
    assert.equal((await readdir(core)).some(path => path.endsWith(".tsbuildinfo")), false);
  }
  async function removeStages(core: string): Promise<void> {
    for (const path of stages) await rm(join(core, path), { recursive: true, force: true });
    await assertCold(core);
  }
  function observe(f: typeof reference): unknown {
    const result = f.run(["--input-type=module", "-e", `await (${observeColdBuild.toString()})();`]);
    succeeds(result);
    const value: unknown = JSON.parse(result.stdout);
    return value;
  }
  await assertCold(reference.core);
  await assertCold(recovered.core);
  const originalInputs = await fileBytes(reference.directory, fixtureInputs);
  assert.deepEqual(await fileBytes(recovered.directory, fixtureInputs), originalInputs);
  succeeds(reference.build());
  const expected = observe(reference);
  const expectedClosure = await fileBytes(reference.core, ["dist"]);
  // The second workspace cannot borrow the first workspace's compiled seed or
  // generated output. Only the unchanged installed toolchain is shared.
  await removeStages(reference.core);
  assert.deepEqual(await fileBytes(reference.directory, fixtureInputs), originalInputs);
  succeeds(recovered.build());
  assert.deepEqual(observe(recovered), expected);
  assert.deepEqual(await fileBytes(recovered.core, ["dist"]), expectedClosure);

  const source = join(recovered.core, "src/index.ts");
  const originalSource = await readFile(source);
  const brokenSource = Buffer.concat([originalSource, Buffer.from('\nexport const broken: number = "wrong";\n')]);
  await writeFile(source, brokenSource);
  fails(recovered.build(), /TS2322/u);
  await recovered.absent();
  assert.deepEqual(await readFile(source), brokenSource, "failure must not silently restore authored input");

  // Deliberate recovery restores the exact source bytes and discards every
  // stage. No generated wiring or previous output is restored from a snapshot.
  await writeFile(source, originalSource);
  await removeStages(recovered.core);
  assert.deepEqual(await fileBytes(recovered.directory, fixtureInputs), originalInputs);
  succeeds(recovered.build());
  assert.deepEqual(observe(recovered), expected);
  assert.deepEqual(await fileBytes(recovered.core, ["dist"]), expectedClosure);
});

test("standalone typecheck prepares cold wiring and rejects unselected source", async t => {
  const f = await fixture(t);
  succeeds(f.typecheck());
  assert.match(await readFile(join(f.core, generated), "utf8"), /createOwnedRawScanner/u);
  await assert.rejects(readFile(join(f.core, "dist/index.js")), { code: "ENOENT" });
  await f.poison();
  succeeds(f.typecheck());
  await f.put("src/features/unselected/probe.ts", 'export const probe: number = "wrong";\n');
  fails(f.typecheck(), /TS2322/u);
  await f.absent();
});

test("correspondence fails before rendering or publishing and recovers in a fresh process", async t => {
  const f = await fixture(t);
  succeeds(f.generate());
  const path = "self-composition/allowlist.ts";
  const original = await readFile(join(f.core, path), "utf8");
  const changed = original.replace('factoryExport: "createOwnedJcs"', 'factoryExport: "createWrongJcs"');
  assert.notEqual(changed, original);
  await f.put(path, changed);
  // If rendering precedes full correspondence this sentinel wins instead.
  const emitterPath = "self-composition/emit.ts";
  const emitter = await readFile(join(f.core, emitterPath), "utf8");
  const marker = "  const qualification = options.qualification === true;";
  assert.ok(emitter.includes(marker));
  await f.put(emitterPath, emitter.replace(marker,
    '  if (Object.is(1, 1)) throw new Error("renderer-ran-before-correspondence");\n' + marker));
  await f.poison();
  fails(f.generate(), /witness\.allowlist-correspondence/u);
  await f.absent();
  await f.put(path, original);
  await f.put(emitterPath, emitter);
  succeeds(f.generate());
});

test("rendered wrong construction fails before designated publication", async t => {
  const f = await fixture(t);
  const path = "self-composition/emit.ts";
  const original = await readFile(join(f.core, path), "utf8");
  const marker = '  return lines.join("\\n");';
  assert.ok(original.includes(marker));
  await f.put(path, original.replace(marker,
    '  return lines.join("\\n").replace("scanner: scanner", "scanner: canonicalizer");'));
  await f.poison();
  fails(f.build(), /witness\.invalid-construction/u);
  await f.absent();
});

test("production compilation failure removes verified wiring and every production output", async t => {
  const f = await fixture(t);
  const path = "src/index.ts";
  const original = await readFile(join(f.core, path), "utf8");
  await f.put(path, original + '\nexport const broken: number = "wrong";\n');
  await f.poison();
  fails(f.build(), /TS2322/u);
  await f.absent();
  await f.put(path, original);
  succeeds(f.build());
});
