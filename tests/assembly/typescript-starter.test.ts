import assert from "node:assert/strict";
import { copyFile, cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createProcessExecutor } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";
import { pinnedPnpmCli } from "../qualification/support/pinned-pnpm.ts";

const repository = resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
// This test entrypoint deliberately selects Node for finite bounded commands.
const executor = createProcessExecutor(createNodeProcessAdapter());

// Maintained starter inputs only: never copy a developer's installed packages, build output or extra files.
const starterFiles = [
  "README.md", "composition.ts", "diagnose.ts", "document.ts", "index.mjs", "main.ts", "package-lock.json",
  "package.json.fixture", "starter.test.ts", "tsconfig.json",
] as const;

async function copyStarter(source: string, destination: string): Promise<void> {
  await mkdir(destination, { recursive: true });
  for (const name of starterFiles) {
    const path = join(source, name);
    assert.ok((await lstat(path)).isFile(), `starter.input.not-file: ${name}`);
    await copyFile(path, join(destination, name));
  }
}

async function run(command: string, args: readonly string[], cwd: string): Promise<string> {
  const environment = Object.fromEntries(Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[0] !== "NODE_TEST_CONTEXT" && entry[1] !== undefined,
  ));
  const result = await executor.run({ command, args, cwd, timeoutMs: 180_000,
    maxCaptureBytesTotal: 4 * 1024 * 1024, environment: { ...environment, NODE_PATH: "", NODE_OPTIONS: "" } });
  assert.equal(result.signal, null);
  assert.equal(result.exitCode, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

test("the copyable TypeScript starter runs against installed archives without workspace resolution", { timeout: 600_000 }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), "gm-typescript-starter-TEST-"));
  try {
    const consumer = join(temporary, "consumer");
    await assert.rejects(run(process.execPath, ["-e", "process.exit(17)"], temporary),
      { code: "ERR_ASSERTION", actual: 17, expected: 0 });
    const source = join(temporary, "starter-source");
    await copyStarter(join(repository, "tests/qualification/consumer-fixtures/typescript-starter"), source);
    await writeFile(join(source, "package.json"), '{"name":"accidental-workspace"}\n');
    await mkdir(join(source, "node_modules"));
    await mkdir(join(source, "dist"));
    await writeFile(join(source, "node_modules", "untracked.ts"), "const accidental: boolean = 42;\n");
    await writeFile(join(source, "dist", "untracked.ts"), "const accidental: boolean = 42;\n");
    await writeFile(join(source, "untracked.ts"), "const accidental: boolean = 42;\n");
    await symlink(join(source, "dist"), join(source, "untracked-link"), "junction");
    await copyStarter(source, consumer);
    assert.deepEqual((await readdir(consumer)).sort(), [...starterFiles].sort());
    await rm(join(source, "diagnose.ts"));
    await symlink(join(source, "dist"), join(source, "diagnose.ts"), "junction");
    await assert.rejects(copyStarter(source, join(temporary, "refused")), /starter\.input\.not-file: diagnose\.ts/u);
    await copyFile(join(consumer, "package.json.fixture"), join(consumer, "package.json"));
    const pnpm = await pinnedPnpmCli(repository);
    for (const name of ["core", "assembly", "resources"]) {
      const output = await run(process.execPath, [pnpm, "--pm-on-fail=ignore", "pack", "--pack-destination", temporary],
        join(repository, "packages", name));
      const filename = output.trim().split(/\r?\n/u).at(-1);
      assert.ok(filename && filename.endsWith(".tgz"));
      const installed = join(consumer, "node_modules/@get-modular", name);
      await mkdir(installed, { recursive: true });
      await run("tar", ["-xzf", resolve(temporary, filename), "--strip-components=1", "-C", installed], temporary);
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
    await run(process.execPath, [fileURLToPath(new URL("../../node_modules/typescript/bin/tsc", import.meta.url)), "-p", "tsconfig.json"], consumer);
    await run(process.execPath, ["resolve.ts"], consumer);
    assert.match(await run(process.execPath, ["diagnose.ts"], consumer), /assembly\.prepare\.unresolved-binding/u);
    assert.equal((await run(process.execPath, ["main.ts"], consumer)).trim(), "Hello modules\nOne selected formatter, one file owner.");
    assert.equal((await run(process.execPath, ["index.mjs"], consumer)).trim(), "Hello modules\nOne selected formatter, one file owner.");
    const report = await run(process.execPath, ["--test", "--test-reporter=tap", "starter.test.ts"], consumer);
    const summary = (name: string): number => {
      const matches = [...report.matchAll(new RegExp(`^# ${name} (\\d+)$`, "gm"))];
      assert.equal(matches.length, 1, `Missing or duplicated ${name} summary.\n${report}`);
      return Number(matches[0]?.[1]);
    };
    const count = summary("tests");
    assert.ok(summary("suites") >= 0, report);
    assert.ok(count > 0, report);
    assert.equal(summary("pass"), count, report);
    for (const name of ["fail", "cancelled", "skipped", "todo"]) assert.equal(summary(name), 0, report);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
