import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, statfs, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { pinnedPnpmCli } from "../support/pinned-pnpm.ts";

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const packageRoot = join(repository, "packages/cli");
const cache = process.env.CLI_QUALIFY_NPM_CACHE;
const steps: { name: string; exit: number | null }[] = [];

function run(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv = process.env, allowFail = false) {
  const result = spawnSync(args[0]!, args.slice(1), {
    cwd, env: { ...env, NODE_OPTIONS: "", NODE_PATH: "", NODE_TEST_CONTEXT: "" }, encoding: "utf8",
    timeout: 180_000, maxBuffer: 8 * 1024 * 1024,
  });
  if (!allowFail) assert.equal(result.status, 0, `${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
  return result;
}

function step(name: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv = process.env, allowFail = false) {
  const result = run(args, cwd, env, allowFail);
  steps.push({ name, exit: result.status });
  return result;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function sri(bytes: Uint8Array): string {
  return "sha512-" + createHash("sha512").update(bytes).digest("base64");
}

async function freeBytes(path: string): Promise<bigint> {
  const info = await statfs(path, { bigint: true });
  return info.bavail * info.bsize;
}

async function main() {
  const output = process.argv[2];
  if (!output) throw new Error("qualify.usage: node qualify.ts <new-output-dir>");
  const outputPath = resolve(output);
  await mkdir(outputPath);
  const artifacts = join(outputPath, "artifacts");
  const consumer = join(outputPath, "consumer");
  await mkdir(artifacts);
  await mkdir(consumer);
  const npmConfig = ["--userconfig", join(outputPath, "npm-userconfig"), "--globalconfig", join(outputPath, "npm-globalconfig")];
  await writeFile(join(outputPath, "npm-userconfig"), "");
  await writeFile(join(outputPath, "npm-globalconfig"), "");
  const installArgs = ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--strict-peer-deps", "--engine-strict",
    ...npmConfig, ...(cache ? ["--cache", cache] : [])];
  const ciArgs = ["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--strict-peer-deps", ...npmConfig,
    ...(cache ? ["--cache", cache] : [])];

  // Build the admitted leaf package, then pack the public archive from its root.
  step("build", [process.execPath, join(repository, "node_modules/typescript/bin/tsc"), "-p", join(packageRoot, "tsconfig.json")], repository);
  await access(join(packageRoot, "dist/run.js"));
  const packed = step("pack", [process.execPath, await pinnedPnpmCli(repository), "--pm-on-fail=ignore", "pack",
    "--pack-destination", artifacts], packageRoot);
  const packedFile = packed.stdout.trim().split(/\r?\n/u).at(-1)!;
  const filename = packedFile.slice(packedFile.lastIndexOf("/") + 1);
  assert.equal(filename, "get-modular-cli-0.1.0.tgz");
  const archive = join(artifacts, filename);
  const archiveBytes = await readFile(archive);
  const archiveSha = sha256(archiveBytes);
  const archiveSri = sri(archiveBytes);

  // Install outside the producing checkout, in a fresh consumer directory.
  await writeFile(join(consumer, "package.json"), JSON.stringify({ name: "public-cli-installed-TEST", version: "0.0.0",
    private: true, type: "module", dependencies: { "@get-modular/cli": "file:../artifacts/" + filename } }, null, 2) + "\n");
  step("install", ["npm", ...installArgs, "file:../artifacts/" + filename], consumer);
  const installedManifest = JSON.parse(await readFile(join(consumer, "node_modules/@get-modular/cli/package.json"), "utf8"));
  assert.deepEqual([installedManifest.name, installedManifest.version, installedManifest.private],
    ["@get-modular/cli", "0.1.0", undefined]);
  assert.deepEqual(installedManifest.bin, { gm: "./dist/run.js" });
  const consumerLockSha256 = sha256(await readFile(join(consumer, "package-lock.json")));

  const cli = join(consumer, "node_modules/@get-modular/cli/dist/run.js");
  const resolveFlags = ["--experimental-import-meta-resolve"];
  const bin = step("bin-help", [join(consumer, "node_modules/.bin/gm"), "--help"], consumer);
  assert.match(bin.stdout, /Usage: gm doctor/u);
  for (const command of ["doctor", "check", "explain", "init", "add", "migrate"]) {
    assert.match(bin.stdout, new RegExp("gm " + command, "u"));
  }
  step("cli-help", [process.execPath, ...resolveFlags, cli, "--help"], consumer);

  // init → npm ci → npm start → npm test → doctor → check.
  const starter = join(consumer, "starter");
  const init = JSON.parse(step("init", [process.execPath, ...resolveFlags, cli, "init", "starter", "--write", "--json"], consumer).stdout);
  assert.equal(init.status, "ok");
  step("starter-install", ["npm", ...ciArgs], starter);
  const start = step("starter-start", ["npm", "start"], starter);
  assert.match(start.stdout, /Hello modules/u);
  step("starter-test", ["npm", "test"], starter);
  const doctor = JSON.parse(step("doctor", [process.execPath, ...resolveFlags, cli, "doctor", "--project", starter, "--json"], consumer).stdout);
  assert.equal(doctor.status, "ok");
  const check = JSON.parse(step("check", [process.execPath, ...resolveFlags, cli, "check", "--project", starter, "--json"], consumer).stdout);
  assert.equal(check.status, "ok");

  // explain --failure.
  await writeFile(join(consumer, "failure.json"), JSON.stringify({
    version: 1, kind: "prepare-failure", code: "assembly.prepare.unresolved-binding",
    issues: [{ consumerImplementationId: "starter/export/file", slotId: "format", capabilityId: "starter/format", cardinality: "required" }],
  }) + "\n");
  const explain = JSON.parse(step("explain", [process.execPath, ...resolveFlags, cli, "explain", "--failure", "failure.json", "--json"], consumer).stdout);
  assert.equal(explain.status, "ok");
  assert.equal(explain.data.prepareStatus, "failed");

  // add: preview then apply.
  const preview = JSON.parse(step("add-preview", [process.execPath, ...resolveFlags, cli, "add", "feature", "projects",
    "--namespace", "tutorial", "--first-module", "rename", "--project", "starter", "--json"], consumer).stdout);
  assert.equal(preview.status, "ok");
  assert.equal(preview.data.moduleId, "tutorial/projects/rename");
  await assert.rejects(access(join(starter, "src/features/projects")), { code: "ENOENT" });
  const applied = JSON.parse(step("add-write", [process.execPath, ...resolveFlags, cli, "add", "feature", "projects",
    "--namespace", "tutorial", "--first-module", "rename", "--project", "starter", "--write", "--json"], consumer).stdout);
  assert.equal(applied.status, "ok");
  await access(join(starter, "src/features/projects/composition/rename.module.ts"));

  // migrate 0.8-0.9 on a synthetic committed project (dry preview only).
  const migration = join(consumer, "migration");
  await mkdir(migration);
  const hooks = join(outputPath, "empty-hooks");
  await mkdir(hooks);
  const gitEnv: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  const git = (...args: string[]) => run(["git", "-c", "core.hooksPath=" + hooks, "-c", "user.name=qualify",
    "-c", "user.email=qualify@example.invalid", "-c", "commit.gpgsign=false", ...args], migration, gitEnv);
  git("init", "-q");
  await writeFile(join(migration, "value.ts"), [
    'import { declareModule, implement } from "@get-modular/assembly";',
    'import { scoped } from "@get-modular/resources";',
    "export const declaration = declareModule({",
    '  moduleId: "synthetic/value", implementationId: "synthetic/value/default",',
    '  owner: { authority: "synthetic", path: ["value"] }, provides: [], slots: [],',
    "});",
    "export const value = implement<{}>()(declaration, scoped(declaration.implementationId, async () => ({",
    '  instance: { label: "x" }, capabilities: {},',
    "})));",
    "",
  ].join("\n"));
  git("add", ".");
  git("commit", "-q", "-m", "baseline");
  const migrate = JSON.parse(step("migrate", [process.execPath, ...resolveFlags, cli, "migrate", "0.8-0.9", "--project", ".",
    "--json"], migration).stdout);
  assert.equal(migrate.status, "ok");
  assert.deepEqual(migrate.data, { pair: "0.8-0.9", mode: "dry", files: [{ path: "value.ts", edits: 1 }], manual: [], unparsed: [] });

  // A declared but missing peer stays a failed graph check.
  const missing = join(consumer, "missing");
  await mkdir(missing);
  await writeFile(join(missing, "package.json"), JSON.stringify({ name: "missing-peer-test", version: "1.0.0",
    type: "module", exports: "./index.mjs", peerDependencies: { "@get-modular/core": "0.9.0" } }) + "\n");
  await writeFile(join(missing, "index.mjs"), "export {};\n");
  const negative = step("missing-peer", [process.execPath, ...resolveFlags, cli, "doctor", "--project", missing, "--json"], consumer, undefined, true);
  assert.equal(negative.status, 1);
  const missingReport = JSON.parse(negative.stdout);
  assert.ok(missingReport.issues.some(issue => issue.code === "graph.dependency-missing" && issue.subject === "@get-modular/core"));

  // Foundation stays an honest incomplete result.
  const foundation = step("check-foundation", [process.execPath, ...resolveFlags, cli, "check", "--project", starter, "--foundation",
    "--json"], consumer, undefined, true);
  assert.equal(foundation.status, 2);
  const foundationReport = JSON.parse(foundation.stdout);
  assert.equal(foundationReport.status, "incomplete");
  assert.ok(foundationReport.issues.some(issue => issue.code === "foundation.package-missing"));
  assert.deepEqual(foundationReport.data.foundation.skipped,
    ["source-coverage", "export-coverage", "fms.on-disk", "conformance.module-layout"]);

  // A tampered archive is refused by its recorded integrity.
  const corrupt = join(consumer, "corrupt-archive");
  await mkdir(corrupt);
  const corruptBytes = Buffer.from(archiveBytes);
  corruptBytes[corruptBytes.length - 1] = corruptBytes[corruptBytes.length - 1]! ^ 1;
  const corruptFile = join(consumer, "corrupt-cli.tgz");
  await writeFile(corruptFile, corruptBytes);
  await writeFile(join(corrupt, "package.json"), JSON.stringify({ name: "corrupt-install-TEST", version: "0.0.0", private: true,
    dependencies: { "@get-modular/cli": "file:" + corruptFile } }, null, 2) + "\n");
  const refused = step("corrupt-archive", ["npm", ...installArgs, "file:" + corruptFile], corrupt, undefined, true);
  assert.notEqual(refused.status, 0);

  const receipt = {
    version: 1,
    scope: "installed qualification of the built public @get-modular/cli 0.1.0 archive; synthetic TEST only",
    node: process.version, npm: run(["npm", "--version"], consumer).stdout.trim(),
    platform: process.platform + "-" + process.arch, hostname: (await import("node:os")).hostname(),
    archive: { file: filename, bytes: archiveBytes.length, sha256: archiveSha, integrity: archiveSri },
    consumerLockSha256,
    packageVersion: installedManifest.version,
    steps,
  };
  await writeFile(join(outputPath, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n");
  process.stdout.write(JSON.stringify(receipt, null, 2) + "\n");
}

await main();
