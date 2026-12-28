import assert from "node:assert/strict";
import { copyFile, cp, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { createProcessExecutor } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";
import { resolveNpmCli } from "../qualification/support/npm-cli.mjs";

const repository = resolve(import.meta.dirname, "../..");
const qualification = join(repository, "tests/qualification/gm-cli-foundation");
const cache = process.env.GM_CLI_FOUNDATION_NPM_CACHE;
const requested = cache !== undefined || process.argv.includes("--required");
const executor = createProcessExecutor(createNodeProcessAdapter());

async function runNode(args: readonly string[], cwd: string): Promise<string> {
  const environment = Object.fromEntries(Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[0] !== "NODE_TEST_CONTEXT" && entry[1] !== undefined,
  ));
  const result = await executor.run({
    command: process.execPath, args, cwd, timeoutMs: 120_000, maxCaptureBytesTotal: 2 * 1024 * 1024,
    environment: { ...environment, NODE_PATH: "", NODE_OPTIONS: "" },
  });
  assert.equal(result.signal, null);
  assert.equal(result.exitCode, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

test("Foundation source graph uses a separate frozen offline tool installation", {
  skip: !requested && "Set GM_CLI_FOUNDATION_NPM_CACHE or run the explicit qualification command",
  timeout: 300_000,
}, async context => {
  assert.ok(cache, "foundation.qualification.npm-cache-required");
  const cacheRoot = await realpath(cache);
  assert.ok((await stat(cacheRoot)).isDirectory(), "foundation.qualification.npm-cache-invalid");
  const temp = await mkdtemp(join(await realpath(tmpdir()), "gm-foundation-tool-"));
  context.after(() => rm(temp, { recursive: true, force: true }));

  const manifest = await readFile(join(qualification, "package.json.fixture"));
  const lock = await readFile(join(qualification, "package-lock.json"));
  await writeFile(join(temp, "package.json"), manifest);
  await writeFile(join(temp, "package-lock.json"), lock);
  const userConfig = join(temp, "npm-user-config");
  const globalConfig = join(temp, "npm-global-config");
  await writeFile(userConfig, "");
  await writeFile(globalConfig, "");
  await runNode([await resolveNpmCli(), "ci", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
    "--strict-peer-deps", "--engine-strict", "--workspaces=false", "--registry=https://registry.npmjs.org/",
    "--userconfig", userConfig, "--globalconfig", globalConfig, "--cache", cacheRoot], temp);
  assert.deepEqual(await readFile(join(temp, "package.json")), manifest);
  assert.deepEqual(await readFile(join(temp, "package-lock.json")), lock);

  // Install the trusted tool before copying the example's source as test data.
  const cli = "architecture/tooling/gm-cli-test";
  const codemod = "architecture/tooling/codemods";
  const fixture = "tests/qualification/consumer-fixtures/projects-history/src";
  const suite = "tests/gm-cli-test/foundation-source.test.ts";
  const ownProfile = join(repository, "architecture/feature-module-standard-profile.json");
  const originalProfile = await readFile(ownProfile);
  await mkdir(join(temp, codemod), { recursive: true });
  await mkdir(join(temp, "tests/gm-cli-test"), { recursive: true });
  await mkdir(join(temp, "tests/qualification/consumer-fixtures/projects-history"), { recursive: true });
  await cp(join(repository, cli), join(temp, cli), { recursive: true });
  await copyFile(join(repository, codemod, "project.ts"), join(temp, codemod, "project.ts"));
  await cp(join(repository, fixture), join(temp, fixture), { recursive: true });
  await copyFile(join(qualification, "foundation-source.test.ts.fixture"), join(temp, suite));

  const nativePolicy = JSON.parse(await readFile(join(repository, "tests/tsconfig.native-tooling.json"), "utf8"));
  await writeFile(join(temp, "tsconfig.json"), JSON.stringify({
    compilerOptions: nativePolicy.compilerOptions,
    files: [suite],
    include: [],
  }));
  await runNode([join(temp, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.json"], temp);
  const report = await runNode(["--test", "--test-reporter=tap", suite], temp);
  assert.match(report, /^# tests 5$/mu);
  assert.match(report, /^# pass 5$/mu);
  for (const outcome of ["fail", "cancelled", "skipped", "todo"]) {
    assert.match(report, new RegExp(`^# ${outcome} 0$`, "mu"));
  }
  assert.deepEqual(await readFile(ownProfile), originalProfile);
  context.diagnostic("Foundation 4.5.0 / FMS 0.5.0: 5 installed tests and strict TypeScript passed.");
});
