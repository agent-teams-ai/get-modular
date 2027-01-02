import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import test from "node:test";

import { build, runtimeLockEntries, supportsNode, supportsNpm } from "../qualification/gm-cli-package/build.ts";

const tool = process.env.GM_CLI_BUILDER_TOOL_ROOT;
const cache = process.env.GM_CLI_BUILDER_NPM_CACHE;
const npm = process.env.GM_CLI_BUILDER_NPM_CLI;
const minFree = process.env.GM_CLI_BUILDER_MIN_FREE_BYTES ?? "0";
const required = process.argv.includes("--required");
const repository = resolve(import.meta.dirname, "../..");

function invoke(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv) {
  const result = spawnSync(process.execPath, args, {
    cwd, env: { ...env, NODE_OPTIONS: "", NODE_PATH: "" }, encoding: "utf8",
    timeout: 120_000, maxBuffer: 4 * 1024 * 1024,
  });
  assert.equal(result.signal, null, result.stderr);
  assert.ifError(result.error);
  return result;
}

test("runtime lock rejects unexpected graph metadata and version ranges fail closed", async () => {
  const frozen = JSON.parse(await readFile(join(repository, "tests/qualification/gm-cli-foundation/package-lock.json"), "utf8")) as {
    packages: Record<string, Record<string, unknown>>;
  };
  assert.equal(Object.keys(runtimeLockEntries(frozen.packages)).length, 23);
  for (const key of ["dependencies", "peerDependencies", "peerDependenciesMeta", "bundledDependencies",
    "bundleDependencies", "devOptional", "inBundle", "hasInstallScript", "optional", "os", "cpu"]) {
    const mutant = structuredClone(frozen.packages);
    mutant["node_modules/semver"]![key] = key === "hasInstallScript" || key === "optional" ? true : {};
    assert.throws(() => runtimeLockEntries(mutant), /builder\.runtime-lock-unsupported/u, key);
  }
  const extraPlatform = structuredClone(frozen.packages);
  (extraPlatform["node_modules/typescript"]!["optionalDependencies"] as Record<string, unknown>)["@typescript/typescript-unknown"] = "7.0.2";
  assert.throws(() => runtimeLockEntries(extraPlatform), /builder\.runtime-lock-unsupported/u);
  const wrongPlatform = structuredClone(frozen.packages);
  wrongPlatform["node_modules/@typescript/typescript-linux-x64"]!["cpu"] = ["arm64"];
  assert.throws(() => runtimeLockEntries(wrongPlatform), /builder\.runtime-lock-unsupported/u);
  for (const version of ["24.20.9", "25.0.0", "26.9.99", "27.0.0", "26.10.0-fake"])
    assert.equal(supportsNode(version), false, version);
  for (const version of ["24.21.0", "26.10.0", "26.15.1"]) assert.equal(supportsNode(version), true, version);
  for (const version of ["11.19.9", "12.0.0", "11.20.0-fake"]) assert.equal(supportsNpm(version), false, version);
  assert.equal(supportsNpm("11.20.0"), true);
  assert.equal(supportsNpm("11.21.3"), true);
});

test("private CLI archive runs without the producing checkout", {
  skip: !(tool && cache && npm) && !required && "Set GM_CLI_BUILDER_TOOL_ROOT, GM_CLI_BUILDER_NPM_CACHE and GM_CLI_BUILDER_NPM_CLI",
  timeout: 300_000,
}, async context => {
  assert.ok(tool && cache && npm, "private-cli-builder.required-input-missing");
  assert.match(minFree, /^\d+$/u);
  const root = await mkdtemp(join(tmpdir(), "gm-private-cli-installed-TEST-"));
  try {
    const output = join(root, "built");
    await assert.rejects(build(tool, cache, npm, join(root, "guarded"), 1n << 120n), /builder\.disk-guard/u);
    await assert.rejects(access(join(root, "guarded")), { code: "ENOENT" });
    const untrusted = join(root, "untrusted");
    await mkdir(untrusted);
    await writeFile(join(untrusted, "package.json"), "{}\n");
    await writeFile(join(untrusted, "package-lock.json"), "{}\n");
    await assert.rejects(build(untrusted, cache, npm, join(root, "refused"), BigInt(minFree)), /builder\.tool-lock-mismatch/u);
    await assert.rejects(access(join(root, "refused")), { code: "ENOENT" });
    const existing = join(root, "existing");
    await mkdir(existing);
    await writeFile(join(existing, "sentinel"), "keep");
    await assert.rejects(build(tool, cache, npm, existing, BigInt(minFree)), { code: "EEXIST" });
    assert.equal(await readFile(join(existing, "sentinel"), "utf8"), "keep");

    const brokenTool = join(root, "broken-tool");
    await mkdir(join(brokenTool, "node_modules/typescript/bin"), { recursive: true });
    await cp(join(tool, "package.json"), join(brokenTool, "package.json"));
    await cp(join(tool, "package-lock.json"), join(brokenTool, "package-lock.json"));
    await writeFile(join(brokenTool, "node_modules/typescript/package.json"), '{"version":"7.0.2"}\n');
    await writeFile(join(brokenTool, "node_modules/typescript/bin/tsc"), "process.exit(17);\n");
    const beforeWork = (await readdir(root)).filter(name => name.startsWith(".gm-cli-builder-TEST-"));
    const partial = join(root, "partial");
    await assert.rejects(build(brokenTool, cache, npm, partial, BigInt(minFree)), /builder\.command-failed/u);
    assert.deepEqual((await readdir(root)).filter(name => name.startsWith(".gm-cli-builder-TEST-")), beforeWork);
    await assert.rejects(access(join(partial, "receipt.json")), { code: "ENOENT" });
    await build(tool, cache, npm, output, BigInt(minFree));
    const receipt = JSON.parse(await readFile(join(output, "receipt.json"), "utf8")) as {
      archive: { path: string; sha256: string }; consumerLockSha256: string;
      verifierSha256: string;
      inputs: readonly { path: string; sha256: string }[];
    };
    const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
    assert.equal(digest(await readFile(join(output, receipt.archive.path))), receipt.archive.sha256);
    assert.equal(digest(await readFile(join(output, "verify.mjs"))), receipt.verifierSha256);
    assert.ok(receipt.inputs.length > 10);
    for (const input of receipt.inputs) assert.equal(digest(await readFile(join(repository, input.path))), input.sha256);
    const originalLock = await readFile(join(output, "consumer/package-lock.json"));
    assert.equal(digest(originalLock), receipt.consumerLockSha256);
    const repeatedOutput = join(root, "built-again");
    await build(tool, cache, npm, repeatedOutput, BigInt(minFree));
    const repeated = JSON.parse(await readFile(join(repeatedOutput, "receipt.json"), "utf8")) as typeof receipt;
    assert.deepEqual(repeated.inputs, receipt.inputs);
    assert.equal(repeated.archive.sha256, receipt.archive.sha256);
    assert.equal(repeated.consumerLockSha256, receipt.consumerLockSha256);

    // A separate directory gets only the distributable and lock, with no checkout in its resolution ancestry.
    const isolated = join(root, "isolated");
    await mkdir(isolated);
    const producer = await realpath(repository);
    const outside = relative(producer, await realpath(isolated));
    assert.ok(outside === ".." || outside.startsWith(".." + sep) || isAbsolute(outside),
      "consumer must not be inside the producing checkout");
    for (let parent = dirname(root); ; parent = dirname(parent)) {
      await assert.rejects(access(join(parent, "node_modules")), { code: "ENOENT" });
      if (dirname(parent) === parent) break;
    }
    await cp(join(output, "artifacts"), join(isolated, "artifacts"), { recursive: true });
    await cp(join(output, "consumer"), join(isolated, "consumer"), { recursive: true });
    await cp(join(output, "receipt.json"), join(isolated, "receipt.json"));
    await cp(join(output, "verify.mjs"), join(isolated, "verify.mjs"));
    const consumer = join(isolated, "consumer");
    const userConfig = join(root, "userconfig");
    const globalConfig = join(root, "globalconfig");
    await writeFile(userConfig, "");
    await writeFile(globalConfig, "");
    const env: NodeJS.ProcessEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      !/^npm_config_/iu.test(key) && key !== "NODE_COMPILE_CACHE")), npm_config_cache: cache };
    const verified = invoke([join(isolated, "verify.mjs")], isolated, env);
    assert.equal(verified.status, 0, verified.stderr);
    assert.match(verified.stdout, /bundle\.integrity-ok/u);
    const install = invoke([npm, "ci", "--offline", "--ignore-scripts", "--strict-peer-deps", "--engine-strict",
      "--no-audit", "--no-fund", "--workspaces=false", "--cache", cache, "--userconfig", userConfig, "--globalconfig", globalConfig],
    consumer, env);
    assert.equal(install.status, 0, install.stderr);
    assert.deepEqual(await readFile(join(consumer, "package-lock.json")), originalLock);
    const cli = join(consumer, "node_modules/@get-modular/private-cli-test/bin/gm-test.mjs");
    const installed = JSON.parse(await readFile(join(consumer, "node_modules/@get-modular/private-cli-test/package.json"), "utf8")) as {
      name: string; version: string; private: boolean;
    };
    assert.deepEqual([installed.name, installed.version, installed.private], ["@get-modular/private-cli-test", "0.0.0-test.0", true]);

    const poison = join(root, "poison");
    const marker = join(root, "global-was-run");
    await mkdir(poison);
    const poisonedBin = process.platform === "win32" ? "gm-test.cmd" : "gm-test";
    const poisonedSource = process.platform === "win32" ? `@echo poison > "${marker}"\r\n` : `#!/bin/sh\nprintf poison > "${marker}"\n`;
    await writeFile(join(poison, poisonedBin), poisonedSource, { mode: 0o755 });
    const toolEnv = { ...env, PATH: poison + delimiter + (env.PATH ?? "") };
    const help = invoke([cli, "--help"], consumer, toolEnv);
    assert.equal(help.status, 0, help.stderr);
    await assert.rejects(access(marker), { code: "ENOENT" });

    const starter = join(consumer, "starter");
    const init = invoke([cli, "init", starter, "--write", "--json"], consumer, toolEnv);
    assert.equal(init.status, 0, init.stderr);
    assert.equal((JSON.parse(init.stdout) as { status: string }).status, "ok");
    const starterInstall = invoke([npm, "ci", "--offline", "--ignore-scripts", "--strict-peer-deps", "--no-audit",
      "--no-fund", "--cache", cache, "--userconfig", userConfig, "--globalconfig", globalConfig], starter, env);
    assert.equal(starterInstall.status, 0, starterInstall.stderr);
    const start = invoke([npm, "start"], starter, env);
    assert.equal(start.status, 0, start.stderr);
    assert.match(start.stdout, /Hello modules/u);
    const starterTests = invoke([npm, "test"], starter, env);
    assert.equal(starterTests.status, 0, starterTests.stderr);
    const doctor = invoke(["--experimental-import-meta-resolve", cli, "doctor", "--project", starter, "--json"], consumer, toolEnv);
    assert.equal(doctor.status, 0, doctor.stderr);
    assert.equal((JSON.parse(doctor.stdout) as { status: string }).status, "ok");

    const migrateSource = [
      'import { declareModule, implement } from "@get-modular/assembly";',
      'import { scoped } from "@get-modular/resources";',
      "export const declaration = declareModule({",
      '  moduleId: "synthetic/value", implementationId: "synthetic/value/default",',
      '  owner: { authority: "synthetic", path: ["value"] }, provides: [], slots: [],',
      "});",
      "// USER EDIT: keep the chosen label exactly as written.",
      'export const authoredLabel = "owner choice: cafe";',
      "export const value = implement<{}>()(declaration, scoped(declaration.implementationId, async () => ({",
      "  instance: { label: authoredLabel }, capabilities: {},",
      "})));",
      "",
    ].join("\n");
    const gitHooks = join(root, "git-hooks");
    const gitConfig = join(root, "empty.gitconfig");
    await mkdir(gitHooks);
    await writeFile(gitConfig, "");
    const gitEnv: NodeJS.ProcessEnv = {
      ...Object.fromEntries(Object.entries(env).filter(([key]) => !/^GIT_/iu.test(key))),
      GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_SYSTEM: gitConfig,
      GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: gitHooks,
      GIT_CONFIG_KEY_1: "commit.gpgsign", GIT_CONFIG_VALUE_1: "false",
      GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid",
      GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid",
    };
    const git = (cwd: string, ...args: string[]) => {
      const result = spawnSync("git", args, { cwd, encoding: "utf8", env: gitEnv });
      assert.equal(result.status, 0, result.stderr);
    };
    const migrateProject = join(isolated, "migrate-project");
    await mkdir(migrateProject);
    const migrateValue = join(migrateProject, "value.ts");
    await writeFile(migrateValue, migrateSource);
    git(migrateProject, "init", "-q");
    git(migrateProject, "add", "value.ts");
    git(migrateProject, "commit", "-q", "-m", "baseline");
    const migrate = (...args: string[]) =>
      invoke([cli, "migrate", "0.8-0.9", "--project", ".", ...args], migrateProject, toolEnv);
    const preview = migrate("--json");
    assert.equal(preview.status, 0, preview.stderr);
    assert.deepEqual(JSON.parse(preview.stdout), {
      version: 1, command: "migrate", status: "ok", checks: ["source-analysis"], issues: [],
      data: { pair: "0.8-0.9", mode: "dry", files: [{ path: "value.ts", edits: 1 }], manual: [], unparsed: [] },
    });
    assert.equal(await readFile(migrateValue, "utf8"), migrateSource);
    const drift = migrate("--check", "--json");
    assert.equal(drift.status, 1, drift.stderr);
    assert.equal((JSON.parse(drift.stdout) as { issues: readonly { code: string }[] }).issues[0]?.code, "migrate.drift");
    const write = migrate("--write", "--json");
    assert.equal(write.status, 0, write.stderr);
    assert.deepEqual((JSON.parse(write.stdout) as { data: { written: readonly string[] } }).data.written, ["value.ts"]);
    const migratedSource = await readFile(migrateValue, "utf8");
    assert.ok(migratedSource.includes("}), scoped);"), migratedSource);
    assert.ok(migratedSource.includes("// USER EDIT: keep the chosen label exactly as written."));
    const clean = migrate("--check", "--json");
    assert.equal(clean.status, 0, clean.stderr);
    assert.equal((JSON.parse(clean.stdout) as { data: { files: readonly unknown[] } }).data.files.length, 0);
    const repeat = migrate("--write", "--json");
    assert.equal(repeat.status, 0, repeat.stderr);
    assert.deepEqual((JSON.parse(repeat.stdout) as { data: unknown }).data, {
      pair: "0.8-0.9", mode: "write", files: [], manual: [], unparsed: [], written: [], unchanged: [],
    });
    assert.equal(await readFile(migrateValue, "utf8"), migratedSource);

    const manualProject = join(isolated, "migrate-manual");
    await mkdir(manualProject);
    const manualSource = migrateSource.replace("scoped(declaration.implementationId, ", 'scoped("historic-label", ');
    await writeFile(join(manualProject, "value.ts"), manualSource);
    git(manualProject, "init", "-q");
    git(manualProject, "add", "value.ts");
    git(manualProject, "commit", "-q", "-m", "baseline");
    const manual = invoke([cli, "migrate", "0.8-0.9", "--project", ".", "--write", "--json"], manualProject, toolEnv);
    assert.equal(manual.status, 1, manual.stderr);
    assert.equal((JSON.parse(manual.stdout) as { issues: readonly { code: string }[] }).issues[0]?.code, "migrate.manual-work");
    assert.equal(await readFile(join(manualProject, "value.ts"), "utf8"), manualSource);
    assert.deepEqual((await readdir(manualProject)).filter(name => name !== ".git"), ["value.ts"]);

    const missing = join(isolated, "missing");
    await mkdir(missing);
    await writeFile(join(missing, "package.json"), JSON.stringify({ name: "missing-peer-test", version: "1.0.0",
      type: "module", exports: "./index.mjs", peerDependencies: { "@get-modular/core": "0.9.0" } }));
    await writeFile(join(missing, "index.mjs"), "export {};\n");
    const negative = invoke(["--experimental-import-meta-resolve", cli, "doctor", "--project", missing, "--json"], consumer, toolEnv);
    const missingReport = JSON.parse(negative.stdout) as { issues: readonly { code: string; subject?: string }[] };
    assert.equal(negative.status, 1, negative.stderr);
    assert.ok(missingReport.issues.some(issue => issue.code === "graph.dependency-missing" && issue.subject === "@get-modular/core"));

    const corrupt = join(root, "corrupt");
    await mkdir(corrupt);
    await cp(join(output, "artifacts"), join(corrupt, "artifacts"), { recursive: true });
    await cp(join(output, "consumer"), join(corrupt, "consumer"), { recursive: true });
    await cp(join(output, "receipt.json"), join(corrupt, "receipt.json"));
    await cp(join(output, "verify.mjs"), join(corrupt, "verify.mjs"));
    const corruptArchive = join(corrupt, receipt.archive.path);
    const corruptBytes = await readFile(corruptArchive);
    corruptBytes[corruptBytes.length - 1] = corruptBytes[corruptBytes.length - 1]! ^ 1;
    await writeFile(corruptArchive, corruptBytes);
    const invalidBundle = invoke([join(corrupt, "verify.mjs")], corrupt, env);
    assert.equal(invalidBundle.status, 2, invalidBundle.stderr);
    assert.match(invalidBundle.stderr, /bundle\.integrity-mismatch/u);
    await cp(join(output, receipt.archive.path), corruptArchive);
    const lockPath = join(corrupt, "consumer/package-lock.json");
    const corruptLock = JSON.parse(await readFile(lockPath, "utf8")) as {
      packages: Record<string, { integrity?: string }>;
    };
    corruptLock.packages["node_modules/@get-modular/private-cli-test"]!.integrity = "sha512-" + Buffer.alloc(64).toString("base64");
    await writeFile(lockPath, JSON.stringify(corruptLock));
    const refused = invoke([npm, "ci", "--offline", "--ignore-scripts", "--strict-peer-deps", "--engine-strict",
      "--no-audit", "--no-fund", "--fetch-retries=0", "--workspaces=false", "--cache", cache,
      "--userconfig", userConfig, "--globalconfig", globalConfig],
    join(corrupt, "consumer"), env);
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /EINTEGRITY/u);

    const foundation = invoke(["--experimental-import-meta-resolve", cli, "check", "--project", starter, "--foundation", "--json"], consumer, toolEnv);
    const foundationReport = JSON.parse(foundation.stdout) as { status: string; issues: readonly { code: string }[] };
    assert.equal(foundation.status, 2, foundation.stderr);
    assert.equal(foundationReport.status, "incomplete");
    assert.ok(foundationReport.issues.some(issue => issue.code === "foundation.private-tool-unsupported"));
    await assert.rejects(access(marker), { code: "ENOENT" });
    context.diagnostic(`Private TEST archive SHA-256 ${receipt.archive.sha256}; lock SHA-256 ${receipt.consumerLockSha256}.`);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
