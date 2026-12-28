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
const required = process.argv.includes("--required");
const executor = createProcessExecutor(createNodeProcessAdapter());

class QualificationUnavailable extends Error {}

async function executeNode(args: readonly string[], cwd: string) {
  const environment = Object.fromEntries(Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[0] !== "NODE_TEST_CONTEXT" && entry[1] !== undefined,
  ));
  return await executor.run({
    command: process.execPath, args, cwd, timeoutMs: 120_000, maxCaptureBytesTotal: 2 * 1024 * 1024,
    environment: { ...environment, NODE_PATH: "", NODE_OPTIONS: "" },
  });
}

function successfulOutput(result: Awaited<ReturnType<typeof executeNode>>): string {
  assert.equal(result.signal, null);
  assert.equal(result.exitCode, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

async function qualifyFoundation(): Promise<{ report: string; count: string }> {
  if (!cache) throw new QualificationUnavailable("foundation.qualification.npm-cache-required");
  const cacheInfo = await realpath(cache).then(async path => ({ path, status: await stat(path) })).catch(() => undefined);
  if (!cacheInfo?.status.isDirectory()) {
    throw new QualificationUnavailable("foundation.qualification.npm-cache-invalid");
  }
  const cacheRoot = cacheInfo.path;
  const temp = await mkdtemp(join(await realpath(tmpdir()), "gm-foundation-tool-"));
  try {
    const manifest = await readFile(join(qualification, "package.json.fixture"));
    const lock = await readFile(join(qualification, "package-lock.json"));
    await writeFile(join(temp, "package.json"), manifest);
    await writeFile(join(temp, "package-lock.json"), lock);
    const userConfig = join(temp, "npm-user-config");
    const globalConfig = join(temp, "npm-global-config");
    await writeFile(userConfig, "");
    await writeFile(globalConfig, "");
    const installation = await executeNode([await resolveNpmCli(), "ci", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
      "--strict-peer-deps", "--engine-strict", "--workspaces=false", "--registry=https://registry.npmjs.org/",
      "--userconfig", userConfig, "--globalconfig", globalConfig, "--cache", cacheRoot], temp);
    if (installation.exitCode !== 0 && /\bENOTCACHED\b/u.test(installation.stderr)) {
      throw new QualificationUnavailable("foundation.qualification.npm-cache-miss");
    }
    successfulOutput(installation);
    assert.deepEqual(await readFile(join(temp, "package.json")), manifest);
    assert.deepEqual(await readFile(join(temp, "package-lock.json")), lock);

    // Install the trusted tool before copying the example's source as test data.
    const cli = "architecture/tooling/gm-cli-test";
    const codemod = "architecture/tooling/codemods";
    const fixture = "tests/qualification/consumer-fixtures/projects-history/src";
    const names = ["foundation-source.test.ts", "foundation-adapter.test.ts"];
    const suites = names.map(name => "tests/gm-cli-test/" + name);
    const ownProfile = join(repository, "architecture/feature-module-standard-profile.json");
    const originalProfile = await readFile(ownProfile);
    await mkdir(join(temp, codemod), { recursive: true });
    await mkdir(join(temp, "tests/gm-cli-test"), { recursive: true });
    await mkdir(join(temp, "tests/qualification/consumer-fixtures/projects-history"), { recursive: true });
    await cp(join(repository, cli), join(temp, cli), { recursive: true });
    await copyFile(join(repository, codemod, "project.ts"), join(temp, codemod, "project.ts"));
    await cp(join(repository, fixture), join(temp, fixture), { recursive: true });
    for (const name of names) {
      await copyFile(join(qualification, name + ".fixture"), join(temp, "tests/gm-cli-test", name));
    }

    await cp(join(repository, "tests/gm-cli-test/fixtures/foundation"),
      join(temp, "tests/gm-cli-test/fixtures/foundation"), { recursive: true });

    const nativePolicy = JSON.parse(await readFile(join(repository, "tests/tsconfig.native-tooling.json"), "utf8"));
    await writeFile(join(temp, "tsconfig.json"), JSON.stringify({
      compilerOptions: nativePolicy.compilerOptions,
      files: suites,
      include: [],
    }));
    successfulOutput(await executeNode([join(temp, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.json"], temp));
    const report = successfulOutput(await executeNode(["--test", "--test-reporter=tap", ...suites], temp));
    const count = /^# tests (\d+)$/mu.exec(report)?.[1];
    assert.ok(count !== undefined && Number(count) >= 16, report);
    assert.match(report, new RegExp(`^# pass ${count}$`, "mu"));
    for (const outcome of ["fail", "cancelled", "skipped", "todo"]) {
      assert.match(report, new RegExp(`^# ${outcome} 0$`, "mu"));
    }
    assert.deepEqual(await readFile(ownProfile), originalProfile);
    return { report, count };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

if (required) {
  try {
    process.stdout.write((await qualifyFoundation()).report);
  } catch (cause) {
    if (!(cause instanceof QualificationUnavailable)) throw cause;
    process.stderr.write(cause.message + "\n");
    process.exitCode = 2;
  }
} else {
  test("Foundation source graph uses a separate frozen offline tool installation", {
    skip: cache === undefined && "Set GM_CLI_FOUNDATION_NPM_CACHE or run the explicit qualification command",
    timeout: 300_000,
  }, async context => {
    const { count } = await qualifyFoundation();
    context.diagnostic(`Foundation 4.5.0 / FMS 0.5.0: ${count} installed tests and strict TypeScript passed.`);
  });
}
