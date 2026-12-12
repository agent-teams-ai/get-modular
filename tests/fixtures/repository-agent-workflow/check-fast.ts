import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { appendFileSync } from "node:fs";

function marker(event: "compiler-before" | "compiler-returned", result?: SpawnSyncReturns<Buffer>): void {
  const path = process.env.GET_MODULAR_WORKFLOW_COMPILER_TRACE;
  if (path === undefined) return;
  const code = result?.error !== undefined && "code" in result.error ? result.error.code : null;
  try {
    appendFileSync(path, JSON.stringify({ event, timeMs: Date.now(), status: result?.status ?? null,
      signal: result?.signal ?? null,
      errorCode: typeof code === "string" && /^[A-Z0-9_]{1,64}$/u.test(code) ? code : null,
    }) + "\n", { encoding: "utf8", mode: 0o600 });
  } catch { /* Diagnostic I/O must preserve the real compiler's execution and outcome. */ }
}

assert.equal(process.argv.length, 2, "check:fast must not receive changed paths");
const compiler = process.env.GET_MODULAR_TEST_COMPILER;
assert.ok(compiler, "the fixture must receive its owning TypeScript compiler");
marker("compiler-before");
const result = spawnSync(process.execPath, [compiler, "-p", "tsconfig.base.json", "--noEmit"], { stdio: "inherit" });
marker("compiler-returned", result);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
