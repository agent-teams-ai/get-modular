import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { pinnedPnpmCli } from "../../packages/resources/tests/support/pinned-pnpm.ts";

const repository = resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);

function run(command: string, args: readonly string[], cwd: string): string {
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_PATH: "", NODE_OPTIONS: "" };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(command, args, { cwd, encoding: "utf8", env, timeout: 180_000, maxBuffer: 4 * 1024 * 1024 });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

test("the copyable TypeScript starter runs against installed archives without workspace resolution", { timeout: 600_000 }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), "gm-typescript-starter-TEST-"));
  try {
    const consumer = join(temporary, "consumer");
    await cp(join(repository, "tests/qualification/consumer-fixtures/typescript-starter"), consumer, { recursive: true });
    const pnpm = await pinnedPnpmCli(repository);
    for (const name of ["core", "assembly", "resources"]) {
      const output = run(process.execPath, [pnpm, "--pm-on-fail=ignore", "pack", "--pack-destination", temporary],
        join(repository, "packages", name));
      const filename = output.trim().split(/\r?\n/u).at(-1);
      assert.ok(filename && filename.endsWith(".tgz"));
      const installed = join(consumer, "node_modules/@get-modular", name);
      await mkdir(installed, { recursive: true });
      run("tar", ["-xzf", resolve(temporary, filename), "--strip-components=1", "-C", installed], temporary);
      assert.equal((await lstat(installed)).isSymbolicLink(), false);
      // This lane qualifies current candidate archives, separately from the starter's npm pins.
      const expected = JSON.parse(await readFile(join(repository, "packages", name, "package.json"), "utf8")) as {
        name: string; version: string;
      };
      const actual = JSON.parse(await readFile(join(installed, "package.json"), "utf8")) as { name: string; version: string };
      assert.deepEqual({ name: actual.name, version: actual.version }, { name: expected.name, version: expected.version });
    }
    // Stage exact repository test tools, not workspace links or a network installation.
    const nodeManifest = await realpath(require.resolve("@types/node/package.json"));
    const nodeRequire = createRequire(nodeManifest);
    await mkdir(join(consumer, "node_modules/@types"), { recursive: true });
    await cp(dirname(nodeManifest), join(consumer, "node_modules/@types/node"), { recursive: true });
    await cp(dirname(nodeRequire.resolve("undici-types/package.json")), join(consumer, "node_modules/undici-types"), { recursive: true });
    await writeFile(join(consumer, "resolve.ts"), `
      import assert from "node:assert/strict";
      import { fileURLToPath } from "node:url";
      import { join } from "node:path";
      for (const name of ["core", "assembly", "resources"]) {
        assert.equal(fileURLToPath(import.meta.resolve("@get-modular/" + name)),
          join(import.meta.dirname, "node_modules/@get-modular", name, "dist/index.js"));
      }
    `);
    run(process.execPath, [fileURLToPath(new URL("../../node_modules/typescript/bin/tsc", import.meta.url)), "-p", "tsconfig.json"], consumer);
    run(process.execPath, ["resolve.ts"], consumer);
    assert.match(run(process.execPath, ["diagnose.ts"], consumer), /assembly\.prepare\.unresolved-binding/u);
    assert.equal(run(process.execPath, ["main.ts"], consumer).trim(), "Hello modules\nOne selected formatter, one file owner.");
    const report = run(process.execPath, ["--test", "--test-reporter=tap", "starter.test.ts"], consumer);
    for (const summary of ["# tests 5", "# pass 5", "# fail 0", "# cancelled 0", "# skipped 0", "# todo 0"]) {
      assert.ok(report.split("\n").includes(summary), `${summary}\n${report}`);
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
