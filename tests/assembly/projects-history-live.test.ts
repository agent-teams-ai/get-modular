import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { createProcessExecutor } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";
import { resolveNpmCli } from "../qualification/support/npm-cli.mjs";

const repository = resolve(import.meta.dirname, "../..");
const fixturePath = "tests/qualification/consumer-fixtures/projects-history";
const fixture = join(repository, fixturePath);
const variant = join(fixture, "variants/live");
const executor = createProcessExecutor(createNodeProcessAdapter());
const archiveDirectory = process.env.GM_PROJECTS_LIVE_ARCHIVE_DIR;
const archivePins = [
  ["get-modular-core-0.9.0.tgz", "28af90220718db68f400362dfb081302631803ea37401ebf0c8e1d61326ff63f"],
  ["get-modular-assembly-0.9.0.tgz", "f90a3d31064cc09cc9fe16eee57c9d4018439cfb760aa6fc6caac717ddf0a11d"],
  ["get-modular-resources-0.3.0.tgz", "aab43a315247050ac2315913bdbcbce6304196265b940d367d86042810266a7b"],
  ["get-modular-conformance-0.7.0.tgz", "7b34524444c53145b01692e3fd7e9dc28d6f3b667eeac857d727e26809d5ce53"],
  ["live-module-updates-0.6.0.tgz", "daa5d5ba5bb9ba3d320178658fbb716912e24a5de1f8d881ab62d31d68272963"],
] as const;
const liveSources = [
  "src/composition/create-projects-live-preparation.ts",
  "tests/live-host.ts",
  "tests/live-preparation.test.ts",
  "tests/live-publication.test.ts",
  "tests/live-replacement.test.ts",
  "tests/roots/projects-live-preparation.test.ts",
] as const;

async function copySources(root: string, consumer: string): Promise<void> {
  for (const folder of ["src", "tests"]) {
    const entries = await readdir(join(root, folder), { recursive: true, withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
      const source = join(entry.parentPath, entry.name);
      const destination = join(consumer, relative(root, source));
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(source, destination);
    }
  }
}

async function runNode(args: readonly string[], cwd: string): Promise<string> {
  const environment = Object.fromEntries(Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[0] !== "NODE_TEST_CONTEXT" && entry[1] !== undefined,
  ));
  const result = await executor.run({ command: process.execPath, args, cwd, timeoutMs: 120_000,
    maxCaptureBytesTotal: 4 * 1024 * 1024, environment: { ...environment, NODE_PATH: "", NODE_OPTIONS: "" } });
  assert.equal(result.signal, null);
  assert.equal(result.exitCode, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

test("Projects live profile runs against the frozen offline LMU 0.6.0 installation", {
  skip: archiveDirectory === undefined && "Set GM_PROJECTS_LIVE_ARCHIVE_DIR and GM_PROJECTS_LIVE_NPM_CACHE to qualify the installed profile",
  timeout: 300_000,
}, async (context) => {
  const npmCache = process.env.GM_PROJECTS_LIVE_NPM_CACHE;
  assert.ok(archiveDirectory, "projects.live.archive-directory-required");
  assert.ok(npmCache, "projects.live.npm-cache-required");
  const temporary = await mkdtemp(join(tmpdir(), "gm-projects-live-TEST-"));
  context.after(() => rm(temporary, { recursive: true, force: true }));
  const consumer = join(temporary, "consumer");
  const archives = join(temporary, "archives");
  await mkdir(consumer);
  await mkdir(archives);
  for (const [filename, sha256] of archivePins) {
    const archive = join(archiveDirectory, filename);
    assert.ok((await lstat(archive)).isFile(), `projects.live.archive-not-file: ${filename}`);
    const bytes = await readFile(archive);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256, `projects.live.archive-digest: ${filename}`);
    await writeFile(join(archives, filename), bytes);
  }

  const lock = await readFile(join(variant, "package-lock.json"));
  const manifest = await readFile(join(variant, "package.json.fixture"));
  await writeFile(join(consumer, "package.json"), manifest);
  await writeFile(join(consumer, "package-lock.json"), lock);
  await runNode([await resolveNpmCli(), "ci", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--engine-strict",
    "--workspaces=false", "--registry=https://registry.npmjs.org/", "--cache", resolve(npmCache)], consumer);
  assert.deepEqual(await readFile(join(consumer, "package-lock.json")), lock);
  assert.deepEqual(await readFile(join(consumer, "package.json")), manifest);
  assert.ok((await lstat(join(consumer, "node_modules/live-module-updates"))).isDirectory());

  // Preserve the layout test’s relative import with its single compiler helper.
  const compilerHelper = "architecture/tooling/codemods/project.ts";
  await mkdir(dirname(join(consumer, compilerHelper)), { recursive: true });
  await copyFile(join(repository, compilerHelper), join(consumer, compilerHelper));
  const subject = join(consumer, fixturePath);
  await copySources(fixture, subject);
  for (const path of liveSources) {
    const target = join(subject, path);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(join(variant, `${path}.fixture`), target);
  }
  await writeFile(join(consumer, "tsconfig.json"), JSON.stringify({
    extends: resolve(import.meta.dirname, "../tsconfig.native-tooling.json"),
    files: [], include: [`${fixturePath}/src/**/*.ts`, `${fixturePath}/tests/**/*.ts`],
  }));
  await runNode([join(consumer, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.json"], consumer);
  const report = await runNode(["--test", "--test-reporter=tap", "tests/**/*.test.ts"], subject);
  const total = /^# tests (\d+)$/mu.exec(report)?.[1];
  assert.ok(total && Number(total) >= 78, report);
  assert.match(report, new RegExp(`^# pass ${total}$`, "mu"));
  for (const outcome of ["fail", "cancelled", "skipped", "todo"]) {
    assert.match(report, new RegExp(`^# ${outcome} 0$`, "mu"));
  }
  context.diagnostic(`Frozen public LMU 0.6.0 and Projects fixture: ${total} tests passed; strict TypeScript passed.`);
});
