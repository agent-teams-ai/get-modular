import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { Header } from "tar";
import test from "node:test";
import { parse, stringify } from "yaml";
import {
  archiveHashes, assertArchive, assertQualifiedCi, assertRegistryReceipt, assertRetainedBuildInputs, expectedCiJobNames,
  json, list, manifestFrom, packageIds, record, releasePackageIds, repository, requiresRelease, retainedBuildPaths, retainedPackage, retainedSource, text, type ReleaseManifest,
} from "../architecture/tooling/npm-release/policy.ts";
import { lanesForTier } from "../architecture/tooling/ci-impact.mjs";

import { registryArchive, registryIdentity, registryVersion } from "../architecture/tooling/npm-release/registry.ts";
import { sourcePackages } from "../architecture/tooling/npm-release/source-packages.ts";
import { hooks, packArguments } from "../architecture/tooling/npm-release/pack-manifest.ts";
import { pinnedPnpmCli } from "./qualification/support/pinned-pnpm.ts";
import { readPackageArchive } from "./qualification/support/package-archive.mjs";
import { assertArchivePayload, assertCurrentArchiveSource, currentArchivesFor, currentOriginalArchives,
  metadataCohort, qualifyCurrentArchive, qualifyRegistryArchive } from "../architecture/tooling/npm-release/current-archives.ts";
import { metadataDecision } from "../architecture/tooling/release-candidate/metadata-authority.ts";
import { git } from "../architecture/tooling/release-candidate/io.ts";

const source = "a".repeat(40);
const workflow = await readFile(resolve(".github/workflows/ci.yml"), "utf8");
const expected = expectedCiJobNames(workflow);
function ciRun(): Record<string, unknown> {
  return { head_sha: source, head_branch: "main", path: ".github/workflows/ci.yml", event: "push",
    repository: { full_name: repository }, head_repository: { full_name: repository }, status: "completed", conclusion: "success" };
}
function jobs(): Record<string, unknown>[] {
  return expected.map(name => ({ name, head_sha: source, status: "completed", conclusion: "success" }));
}
function manifest(): ReleaseManifest {
  return { schemaVersion: 1, repository, source, packages: packageIds.map(id => ({
    name: `@get-modular/${id}`, version: "1.2.3", file: `get-modular-${id}-1.2.3.tgz`, ...archiveHashes(Buffer.from(id)),
  })) };
}

test("lifecycle and cli enter the release inventory only after their exact leaf is public", () => {
  const candidate = { id: "lifecycle-kernel", name: "@get-modular/lifecycle-kernel",
    root: "packages/lifecycle-kernel", publication: "private-candidate" as const };
  const executable = { id: "cli", name: "@get-modular/cli", root: "packages/cli", publication: "public" as const };
  assert(!releasePackageIds([candidate, executable]).includes("lifecycle-kernel"));
  assert(releasePackageIds([{ ...candidate, publication: "public" }, executable]).includes("lifecycle-kernel"));
  assert(releasePackageIds([candidate, executable]).includes("cli"));
  assert.throws(() => releasePackageIds([]), /release.lifecycle-classification/u);
  assert.throws(() => releasePackageIds([candidate, candidate]), /release.lifecycle-classification/u);
  assert.throws(() => releasePackageIds([{ ...candidate, name: "@foreign/lifecycle-kernel", publication: "public" }, executable]), /release.lifecycle-name/u);
  assert.throws(() => releasePackageIds([{ ...candidate, root: "packages/other", publication: "public" }, executable]), /release.lifecycle-root/u);
  assert.throws(() => releasePackageIds([candidate]), /release.cli-classification/u);
  assert.throws(() => releasePackageIds([candidate, executable, executable]), /release.cli-classification/u);
  assert.throws(() => releasePackageIds([candidate, { ...executable, name: "@foreign/cli" }]), /release.cli-name/u);
  assert.throws(() => releasePackageIds([candidate, { ...executable, root: "packages/other" }]), /release.cli-root/u);
  assert.throws(() => releasePackageIds([candidate, { ...executable, publication: "private-candidate" }]), /release.cli-publication/u);
});

test("admitted lifecycle source is inventoried and accepted in the release manifest", () => {
  const root = mkdtempSync(join(tmpdir(), "lifecycle-release-admission-TEST-"));
  try {
    for (const path of ["architecture/tooling/npm-release/policy.ts", "architecture/tooling/npm-release/source-packages.ts", "architecture/tooling/npm-release/registry.ts",
      "architecture/checks/leaf-packages.ts", "architecture/tooling/ci-workflow.ts", "architecture/foundation/ci-workflows.yaml"]) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      let sourceText = readFileSync(path, "utf8");
      if (path.endsWith("leaf-packages.ts")) {
        const before = 'id: "lifecycle-kernel",';
        assert.equal(sourceText.split(before).length, 2);
        sourceText = sourceText.replace("publication: PRIVATE_CANDIDATE,", "publication: PUBLIC,");
      }
      writeFileSync(join(root, path), sourceText);
    }
    mkdirSync(join(root, "node_modules"));
    cpSync(resolve("node_modules/yaml"), join(root, "node_modules/yaml"), { recursive: true, dereference: true });
    mkdirSync(join(root, "node_modules/@agent-teams"));
    cpSync(resolve("node_modules/@agent-teams/engineering-foundation"), join(root, "node_modules/@agent-teams/engineering-foundation"), { recursive: true, dereference: true });
    const ids = ["core", "assembly", "resources", "conformance", "observation", "effect", "lifecycle-kernel", "cli"];
    for (const id of ids) {
      const dir = join(root, "packages", id); mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: `@get-modular/${id}`,
        version: id === "core" || id === "assembly" ? "0.8.0" : "0.1.0" }));
    }
    git(root, "init", "--quiet");
    git(root, "add", "packages");
    const settings = ["-c", "user.name=iliya", "-c", "user.email=iliyazelenkog@gmail.com"];
    for (const role of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) {
      assert.match(git(root, ...settings, "var", role), /^iliya <iliyazelenkog@gmail\.com> \d+ [+-]\d{4}\n$/u);
    }
    git(root, ...settings, "commit", "--quiet", "-m", "test(release): create lifecycle admission fixture");
    const program = `
      import assert from 'node:assert/strict';
      import { sourcePackages } from './architecture/tooling/npm-release/source-packages.ts';
      import { archiveHashes, manifestFrom, repository } from './architecture/tooling/npm-release/policy.ts';
      import { registryArchive } from './architecture/tooling/npm-release/registry.ts';
      const source = 'a'.repeat(40);
      const inventory = await sourcePackages(process.cwd());
      assert.equal(inventory.pendingAdmission, false);
      assert(inventory.packages.some(item => item.name === '@get-modular/lifecycle-kernel'));
      const packages = inventory.packages.map(item => ({name:item.name, version:item.version,
        file:'get-modular-' + item.id + '-' + item.version + '.tgz', ...archiveHashes(Buffer.from(item.id))}));
      assert.equal(manifestFrom({schemaVersion:1, repository, source, packages}, source).packages.length, 8);
      const url = 'https://registry.npmjs.org/@get-modular/lifecycle-kernel/-/lifecycle-kernel-0.1.0.tgz';
      assert.equal((await registryArchive(url, {request: async () => new Response('archive')})).toString(), 'archive');
      await assert.rejects(registryArchive(url.replace('/-/lifecycle-kernel-', '/-/other-')), /release.registry-archive-url/);
    `;
    execFileSync(process.execPath, ["--input-type=module", "--eval", program], { cwd: root, stdio: "pipe" });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("release qualification requires the complete actual CI matrix and successful exact-source jobs", () => {
  const independentNames = ["ubuntu-24.04", "macos-15", "windows-2025"].flatMap(host =>
    ["", ", Node 24", ", Node 26 rollback"].flatMap(runtime => [
      `check (${host}${runtime})`,
      ...["core", "assembly", "packaging", "governance", "static", "observation"].map(lane => `check lane (${host}${runtime}, ${lane})`),
    ]));
  independentNames.push(
    "Node 24 package root compatibility",
    "CI impact selection",
    "CI impact contract tests",
    "Scoped docs protocol",
  );
  assert.equal(independentNames.length, 67);
  assert.deepEqual(expected, independentNames.sort());
  assertQualifiedCi(ciRun(), jobs(), expected, source);
  for (const name of independentNames.filter(name => name.includes("Node 26 rollback"))) {
    assert.throws(() => assertQualifiedCi(ciRun(), jobs().filter(row => row.name !== name), expected, source),
      /release\.ci-/u, `missing rollback job: ${name}`);
  }
  for (const mutate of [
    (rows: Record<string, unknown>[]) => { rows.pop(); },
    (rows: Record<string, unknown>[]) => { rows.push({ ...rows[0] }); },
    (rows: Record<string, unknown>[]) => { rows[0] = { ...rows[0], conclusion: "skipped" }; },
    (rows: Record<string, unknown>[]) => { rows[0] = { ...rows[0], head_sha: "b".repeat(40) }; },
    (rows: Record<string, unknown>[]) => { rows[0] = { ...rows[0], conclusion: "cancelled" }; },
  ]) {
    const rows = jobs(); mutate(rows);
    assert.throws(() => assertQualifiedCi(ciRun(), rows, expected, source), /release\.ci-/u);
  }
  for (const mutation of [{ event: "pull_request" }, { head_sha: "b".repeat(40) }, { head_branch: "release" },
    { path: ".github/workflows/other.yml" }, { conclusion: "failure" }, { head_repository: { full_name: "foreign/fork" } }]) {
    assert.throws(() => assertQualifiedCi({ ...ciRun(), ...mutation }, jobs(), expected, source), /release\.ci-/u);
  }
  const fullLanes = ["core", "assembly", "packaging", "governance", "static", "observation"];
  assert.deepEqual(lanesForTier("full"), fullLanes, "main/release roster remains the complete lane set");
  assert.deepEqual(lanesForTier("observation"), ["packaging", "observation"], "the pilot retains its live source-graph gate");
  const laneExpression = "${{ fromJSON(needs.impact.outputs.lanes) }}";
  assert.throws(
    () => expectedCiJobNames(workflow.replace(laneExpression, "${{ fromJSON(github.event.inputs.lanes) }}")),
    /release\.ci-lane-expression/u,
  );
  const decisionsOutput = "lane_decisions: ${{ steps.select.outputs.lane_decisions }}";
  assert.ok(workflow.includes(decisionsOutput), "the trusted selector must export per-lane decisions");
  assert.throws(
    () => expectedCiJobNames(workflow.replace(decisionsOutput, "lane_decisions: ${{ steps.select.outputs.lanes }}")),
    /release\.ci-lane-decisions/u,
  );
  const fullDefault = "'" + JSON.stringify(fullLanes) + "'";
  const invalidDefault = workflow.replace(fullDefault, "'[]'");
  assert.notEqual(invalidDefault, workflow, "full lane fallback must be present in the workflow");
  assert.throws(() => expectedCiJobNames(invalidDefault), /release\.ci-lane-default/u);
  // Current expressions are owned by Foundation; mutate observed fields rather
  // than maintaining a second consumer expression builder.
  const mutateWorkflow = (change: (value: Record<string, unknown>) => void): string => {
    const parsed: unknown = parse(workflow);
    const value = record(parsed);
    change(value);
    return stringify(value, { lineWidth: 0 });
  };
  const job = (value: Record<string, unknown>, id: string) => record(record(value.jobs)[id]);
  const mutations: ((value: Record<string, unknown>) => void)[] = [
    value => { const gate = job(value, "check-ubuntu"); gate.name = text(gate.name).replace("deferred check", "check"); },
    value => { job(value, "check-ubuntu").name = "check (ubuntu-24.04)"; },
    value => { job(value, "check-ubuntu").if = "success()"; },
    value => { record(job(value, "impact").outputs).requested = "$" + "{{ false }}"; },
    value => { job(value, "impact").if = "$" + "{{ false }}"; },
    value => { job(value, "check-ubuntu").needs = ["ci-impact-tests", "docs-protocol", "lanes-ubuntu"]; },
    value => { record(list(job(value, "check-ubuntu").steps)[0]).run = "exit 0"; },
  ];
  for (const change of mutations) {
    assert.throws(() => expectedCiJobNames(mutateWorkflow(change)), /release\.ci-workflow-contract/u);
  }
  const deferred = jobs().map(row => row.name === "check (ubuntu-24.04)" ? { ...row, name: "deferred check (ubuntu-24.04)" } : row);
  assert.throws(() => assertQualifiedCi(ciRun(), deferred, expected, source), /release\.ci-incomplete-roster/u);
  assert.throws(() => expectedCiJobNames("name: CI\njobs:\n  arbitrary:\n    name: $" + "{{ github.sha }}\n"), /release\.ci-name-expression/u);
  const staticMatrixFixture = [
    "name: CI",
    "jobs:",
    "  fixture:",
    "    name: check ($" + "{{ matrix.os }})",
    "    strategy:",
    "      matrix:",
    "        include:",
    "          - os: linux",
    "          - os: windows",
  ].join("\n");
  assert.deepEqual(expectedCiJobNames(staticMatrixFixture), ["check (linux)", "check (windows)"]);
});

test("automatic release finds pending versions after newer source CI and refuses tag regression", () => {
  assert.equal(requiresRelease("0.6.0", "0.6.0", "0.6.0"), false);
  assert.equal(requiresRelease("0.7.0", undefined, "0.6.0"), true, "superseding docs CI must still publish the pending version");
  assert.equal(requiresRelease("0.7.0", "0.7.0", "0.6.0"), true, "an already uploaded candidate still needs verification and promotion");
  assert.equal(requiresRelease("0.7.0", "0.7.0", undefined), true);
  assert.equal(requiresRelease("0.1.0", undefined, undefined), true);
  for (const newer of ["0.6.1", "0.7.0", "1.0.0"]) {
    assert.throws(() => requiresRelease("0.6.0", "0.6.0", newer), /release.version-regression/u);
  }
  assert.throws(() => requiresRelease("0.6.0", "0.5.0", "0.5.0"), /release.registry-version-mismatch/u);
});

test("registry reads distinguish 404 absence from bounded transient and network failures", async () => {
  const name = "@get-modular/core";
  let calls = 0;
  const pauses: number[] = [];
  const pause = async (milliseconds: number): Promise<void> => { pauses.push(milliseconds); };
  assert.equal(await registryVersion(name, "0.7.0", { request: async (url, options) => {
    calls += 1;
    assert.equal(url, "https://registry.npmjs.org/%40get-modular%2Fcore/0.7.0");
    assert.equal(options.redirect, "error"); assert(options.signal instanceof AbortSignal);
    return new Response("absent", { status: 404 });
  }, pause }), undefined);
  assert.equal(calls, 1); assert.deepEqual(pauses, []);
  calls = 0;
  await assert.rejects(() => registryVersion(name, "latest", { request: async () => {
    calls += 1; throw new Error("offline");
  }, pause }), /release.registry-read-unavailable/u);
  assert.equal(calls, 3); assert.deepEqual(pauses, [1000, 2000]);
  calls = 0; pauses.length = 0;
  assert.equal(await registryVersion(name, "latest", { request: async () => {
    calls += 1;
    return calls === 1 ? new Response("busy", { status: 503 })
      : Response.json({ name, version: "0.7.0" });
  }, pause }), "0.7.0");
  assert.equal(calls, 2); assert.deepEqual(pauses, [1000]);
  await assert.rejects(() => registryVersion(name, "latest", {
    request: async () => new Response("denied", { status: 403 }), pause,
  }), /release.registry-http:403/u);
});

test("release manifest and registry receipt reject package, source, run and archive substitution", () => {
  const valid = manifestFrom(manifest(), source);
  for (const mutation of [
    { ...valid, source: "b".repeat(40) },
    { ...valid, candidateTag: "candidate" },
    { ...valid, packages: valid.packages.slice(1) },
    { ...valid, packages: [...valid.packages.slice(1), { ...valid.packages[0], name: "@get-modular/lifecycle-kernel" }] },
    { ...valid, packages: valid.packages.map((entry, i) => i === 0 ? { ...entry, file: "../archive.tgz" } : entry) },
  ]) assert.throws(() => manifestFrom(mutation, source), /release\./u);
  const receipt = { ...valid, complete: true, runId: "123", candidateTag: "candidate-run-123" };
  assertRegistryReceipt(receipt, valid, "123");
  assert.throws(() => assertRegistryReceipt({ ...receipt, complete: false }, valid, "123"), /release.receipt-incomplete/u);
  assert.throws(() => assertRegistryReceipt({ ...receipt, candidateTag: "candidate-run-124" }, valid, "123"), /release.candidate-tag/u);
  assert.throws(() => assertRegistryReceipt(receipt, valid, "124"), /release.receipt-run/u);
  assert.throws(() => assertRegistryReceipt({ ...receipt, source: "b".repeat(40) }, valid, "123"), /release.source-mismatch/u);
  for (const [index, id] of packageIds.entries()) {
    const entry = valid.packages[index]; assert(entry);
    assertArchive(entry, Buffer.from(id));
    assert.throws(() => assertArchive(entry, Buffer.from(`${id}-changed`)), /release.archive-mismatch/u);
  }
});

test("qualified retained archives require their exact package trees, versions and both byte hashes", async () => {
  const qualifiedInputs: Record<string, string> = {};
  for (const path of retainedBuildPaths) {
    qualifiedInputs[path] = execFileSync("git", ["rev-parse", `${retainedSource}:${path}`], { encoding: "utf8" }).trim();
  }
  const qualifiedPolicy = json(execFileSync("git", ["show", `${retainedSource}:package.json`], { encoding: "utf8" }));
  assertRetainedBuildInputs({ ...qualifiedInputs }, qualifiedInputs, qualifiedPolicy, qualifiedPolicy);
  assert.throws(() => assertRetainedBuildInputs({ ...qualifiedInputs, "tsconfig.base.json": "changed" }, qualifiedInputs, qualifiedPolicy, qualifiedPolicy), /release.retained-build-input-drift/u);
  assert.throws(() => assertRetainedBuildInputs(qualifiedInputs, qualifiedInputs, { ...record(qualifiedPolicy), packageManager: "pnpm@1.0.0" }, qualifiedPolicy), /release.retained-build-policy-drift/u);
  const checksums = await readFile("research/releases/observation-0.1.0/SHA256SUMS", "utf8");
  const integrities = await readFile("research/releases/observation-0.1.0/INTEGRITY", "utf8");
  for (const id of ["core", "assembly", "resources", "conformance", "observation"] as const) {
    const tree = { core: "07c13c9fdd7b69282f5b46aabc7c7f410894c70b", assembly: "cd42707e48907a231c46895d247d243579dbc3f6", resources: "44aab0974d2f88e30d362f609a5095bd4bbc78bb", conformance: "8edceba6669c4202bdb796f7c77bc26c9d20201b", observation: "2c5f9124db7d5f3874994a06d5d9aa883a987c42" }[id];
    const version = { core: "0.6.0", assembly: "0.6.0", resources: "0.2.0", conformance: "0.4.0", observation: "0.1.0" }[id];
    const retained = retainedPackage(`@get-modular/${id}`, version, tree); assert(retained);
    assert(checksums.includes(`${retained.sha256}  ${retained.file}\n`));
    assert(integrities.includes(`${retained.file} ${retained.integrity}\n`));
    const bytes = await readFile(resolve("research/releases/observation-0.1.0", retained.file));
    assertArchive(retained, bytes);
    assert.throws(() => retainedPackage(retained.name, retained.version, "b".repeat(40)), /release.retained-source-drift/u);
    assert.throws(() => assertArchive(retained, Buffer.concat([bytes, Buffer.from("drift")])), /release.archive-mismatch/u);
    assert.throws(() => manifestFrom({ ...manifest(), packages: manifest().packages.map(entry => entry.name === retained.name ? { name: retained.name, version: "9.9.9", file: retained.file, sha256: retained.sha256, integrity: retained.integrity } : entry) }, source), /release\./u);
    assert.equal(retainedPackage(retained.name, "9.9.9", tree), undefined);

  }
});

test("retained inputs admit only the accepted Resources validation declaration successor", () => {
  const historicalSource = "2cd561688bb223f944425718cc093e55ff4bc20d";
  const acceptedSource = "ddf1e0b0053f546f12ca70190b237b4f7e78d09d";
  const path = "architecture/checks/leaf-packages.mjs";
  const git = (...args: string[]): string => execFileSync("git", args, { encoding: "utf8" }).trim();
  const historical = execFileSync("git", ["show", `${historicalSource}:${path}`], { encoding: "utf8" });
  const accepted = execFileSync("git", ["show", `${acceptedSource}:${path}`], { encoding: "utf8" });
  const blob = (value: string): string => {
    const bytes = Buffer.from(value);
    return createHash("sha1").update(`blob ${bytes.byteLength}\0`).update(bytes).digest("hex");
  };
  assert.equal(retainedSource, historicalSource);
  assert.equal(blob(historical), "d998b031c65e7f5065e618552f429588569c094f");
  assert.equal(blob(accepted), "5c450cb84c9a077d7203313eb18e2eee8d24faf7");
  let expected = historical;
  for (const [before, after] of [
    ['      "packages/resources/tests/scope.test.mjs",\n',
      '      "packages/resources/tests/scope.test.mjs",\n      "packages/resources/tests/close-reentrancy.test.ts",\n'],
    ['        + " packages/resources/tsconfig.types.bundler.json",',
      '        + " packages/resources/tsconfig.types.bundler.json packages/resources/tsconfig.test-tooling.json",'],
    ['      "resources:test": "node --test packages/resources/tests/scope.test.mjs tests/resources/assembly-scope.test.mjs",',
      '      "resources:test": "node --test packages/resources/tests/scope.test.mjs packages/resources/tests/close-reentrancy.test.ts tests/resources/assembly-scope.test.mjs",'],
  ] as const) {
    assert.equal(expected.split(before).length, 2, "Each independently stated validation edit must occur exactly once");
    expected = expected.replace(before, after);
  }
  assert.equal(accepted, expected, "The complete module changes only the three Resources validation declarations");
  const qualified = Object.fromEntries(retainedBuildPaths.map(input => [input, git("rev-parse", `${historicalSource}:${input}`)]));
  const policy = json(execFileSync("git", ["show", `${historicalSource}:package.json`], { encoding: "utf8" }));
  const current = { ...qualified, [path]: blob(accepted) };
  assertRetainedBuildInputs(current, qualified, policy, policy);
  assert.throws(() => assertRetainedBuildInputs(current, { ...qualified, [path]: blob(`${historical}\n`) }, policy, policy), /retained-build-input-drift/u);
  assert.throws(() => assertRetainedBuildInputs({ ...current, [path]: blob(`${accepted}\n`) }, qualified, policy, policy), /retained-build-input-drift/u);
  for (const [name, before, after] of [
    ["another validation edit", "packages/resources/tests/close-reentrancy.test.ts", "packages/resources/tests/unreviewed.test.ts"],
    ["build", '"resources:build": "node architecture/tooling/build-leaf-package.mjs resources"', '"resources:build": "node foreign-build.ts"'],
    ["root", 'root: "packages/resources"', 'root: "packages/foreign"'],
    ["subpath", 'id: "resources",', 'id: "resources", subpaths: [".", "./extra"],'],
    ["other row", 'id: "observation",', 'id: "unreviewed-observation",'],
    ["helper", "export const leafBuildOutputs = leaf => leafSubpaths(leaf)", 'export const leafBuildOutputs = leaf => [".", "./extra"]'],
    ["top-level code", "export const PUBLIC = \"public\";", "export const PUBLIC = \"public\"; process.exitCode = 1;"],
  ] as const) {
    const mutated = accepted.replace(before, after);
    assert.notEqual(mutated, accepted, `The ${name} counterexample must change actual source bytes`);
    assert.throws(() => assertRetainedBuildInputs({ ...current, [path]: blob(mutated) }, qualified, policy, policy), /retained-build-input-drift/u, name);
  }
  for (const input of ["tsconfig.base.json", "architecture/tooling/build-leaf-package.mjs"]) {
    assert.throws(() => assertRetainedBuildInputs({ ...current, [input]: blob("unreviewed input") }, qualified, policy, policy), /retained-build-input-drift/u);
  }
  const resourcesTree = git("rev-parse", `${acceptedSource}:packages/resources`);
  assert.equal(resourcesTree, "e25ed47a25ac93e26d1610602ddadee87fbaa883");
  assert.throws(() => retainedPackage("@get-modular/resources", "0.2.0", resourcesTree), /retained-source-drift/u);
});

test("OIDC effects are isolated behind downloaded-byte consumer verification", async () => {
  const release = record(parse(await readFile(".github/workflows/npm-release.yml", "utf8")));
  assert.deepEqual(record(release.concurrency), { group: "npm-release-main", "cancel-in-progress": false });
  const releaseJobs = record(release.jobs);
  assert.deepEqual(Object.keys(releaseJobs), ["prepare", "retain-custody", "publish", "verify", "promote"]);
  for (const name of ["prepare", "retain-custody", "verify"]) {
    const job = record(releaseJobs[name]);
    assert.equal(record(job.permissions)["id-token"], undefined);
  }
  for (const name of ["publish", "promote"]) {
    const job = record(releaseJobs[name]);
    assert.deepEqual(record(job.permissions), { contents: "read", actions: "write", "id-token": "write" });
    assert.equal(record(job.with).phase, name);
    assert.equal(record(job.with)["artifact-name"], "npm-release-${{ github.run_id }}-${{ github.run_attempt }}");
    assert.equal(record(job.with).environment, "npm");
    assert.match(String(job.uses), /^agent-teams-ai\/\.github\/\.github\/workflows\/npm-publish\.yml@[a-f0-9]{40}$/u);
  }
  assert.deepEqual(record(releaseJobs.publish).needs, "prepare");
  assert.deepEqual(record(releaseJobs.verify).needs, ["prepare", "publish"]);
  assert.deepEqual(record(releaseJobs.promote).needs, ["prepare", "verify"]);
});

test("current archive routing is limited to the complete admitted metadata cohort", () => {
  assert.deepEqual(currentArchivesFor(metadataCohort), currentOriginalArchives);
  assert.deepEqual(currentArchivesFor(metadataCohort.map(item => ({ ...item, version: "9.0.0" }))), []);
  for (const invalid of [metadataCohort.slice(1), [...metadataCohort, metadataCohort[0]!],
    metadataCohort.map(item => item.name === "@get-modular/core" ? { ...item, version: "0.7.2" } : item),
    metadataCohort.map(item => item.name === "@get-modular/conformance" ? { ...item, version: "0.5.0" } : item)]) {
    assert.throws(() => currentArchivesFor(invalid), /release.current-archive-cohort/u);
  }
});

function archiveFixture(rows: readonly { path: string; bytes: Buffer; mode?: number; type?: "File" | "SymbolicLink" }[]): Buffer {
  const chunks: Buffer[] = [];
  for (const row of rows) {
    const header = Buffer.alloc(512);
    new Header({ path: row.path, type: row.type ?? "File", mode: row.mode ?? 0o644, uid: 0, gid: 0,
      mtime: new Date(0), size: row.bytes.length, ...(row.type === "SymbolicLink" ? { linkpath: "foreign" } : {}) }).encode(header);
    chunks.push(header, row.bytes, Buffer.alloc((512 - row.bytes.length % 512) % 512));
  }
  chunks.push(Buffer.alloc(1024)); return gzipSync(Buffer.concat(chunks));
}

test("release packing stabilizes every workspace completion order while preserving resolved values", async () => {
  const directory = mkdtempSync(join(tmpdir(), "release-manifest-order-TEST-"));
  try {
    for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const) {
      const authored = { name: "@fixture/ordered", version: "1.0.0", [field]: {
        "@fixture/a": "workspace:^", "@fixture/b": "workspace:^", "@fixture/c": "workspace:^", effect: "catalog:",
      } };
      const original = JSON.stringify(authored); writeFileSync(join(directory, "package.json"), original);
      const values: Record<string, string> = { effect: "4.1.4", "@fixture/a": "^1.0.0", "@fixture/b": "^2.0.0", "@fixture/c": "^3.0.0" };
      const expected = JSON.stringify({ ...authored, [field]: values });
      for (const order of [["a", "b", "c"], ["a", "c", "b"], ["b", "a", "c"], ["b", "c", "a"], ["c", "a", "b"], ["c", "b", "a"]]) {
        const keys = ["effect", ...order.map(name => `@fixture/${name}`)];
        const manifest = { ...authored, [field]: Object.fromEntries(keys.map(name => [name, values[name]!])) };
        assert.equal(JSON.stringify(await hooks.beforePacking(manifest, directory)), expected);
        assert.deepEqual(Object.keys(record(manifest[field])), keys, "input remains unchanged");
      }
      assert.equal(readFileSync(join(directory, "package.json"), "utf8"), original);
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("real pinned pnpm pack uses the release hook after workspace and catalog resolution", async () => {
  const cli = await pinnedPnpmCli(resolve("."));
  const directory = mkdtempSync(join(tmpdir(), "release-pnpm-order-TEST-"));
  try {
    writeFileSync(join(directory, "package.json"), JSON.stringify({ private: true }));
    writeFileSync(join(directory, "pnpm-workspace.yaml"), 'packages:\n  - "packages/*"\ncatalog:\n  effect: 4.1.4\n');
    for (const [name, version] of [["a", "1.0.0"], ["b", "2.0.0"]]) {
      const peer = join(directory, "packages", name!); mkdirSync(peer, { recursive: true });
      writeFileSync(join(peer, "package.json"), JSON.stringify({ name: `@fixture/${name}`, version }));
    }
    const subject = join(directory, "packages", "subject"), destination = join(directory, "archives");
    mkdirSync(subject, { recursive: true }); mkdirSync(destination);
    for (const name of ["a", "b"]) {
      cpSync(join(directory, "packages", name), join(subject, "node_modules", "@fixture", name), { recursive: true });
    }
    const original = JSON.stringify({ name: "@fixture/subject", version: "1.0.0", files: ["index.js"], peerDependencies: {
      "@fixture/b": "workspace:^", "@fixture/a": "workspace:^", "z-external": "2.0.0", "a-external": "1.0.0", effect: "catalog:",
    } });
    writeFileSync(join(subject, "package.json"), original); writeFileSync(join(subject, "index.js"), "export const value = 1;\n");
    execFileSync(process.execPath, [cli, ...packArguments(subject, destination)], {
      cwd: directory, encoding: "utf8", timeout: 60_000, maxBuffer: 1024 * 1024, env: { ...process.env, NODE_OPTIONS: "" },
    });
    const bytes = readFileSync(join(destination, "fixture-subject-1.0.0.tgz"));
    const archive = readPackageArchive(bytes, archiveHashes(bytes)); assert.ok(archive);
    const manifest = archive.files.get("package.json"); assert.ok(Buffer.isBuffer(manifest));
    const expected = { ...JSON.parse(original), peerDependencies: {
      "a-external": "1.0.0", effect: "4.1.4", "z-external": "2.0.0", "@fixture/a": "^1.0.0", "@fixture/b": "^2.0.0",
    } };
    assert.equal(manifest.toString("utf8"), JSON.stringify(expected, null, 2));
    assert.equal(archive.files.get("index.js")?.toString("utf8"), "export const value = 1;\n");
    assert.equal(readFileSync(join(subject, "package.json"), "utf8"), original);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

const archiveRows = [
  { path: "package/package.json", bytes: Buffer.from(JSON.stringify({ name: "@get-modular/resources", version: "0.2.1" })) },
  { path: "package/dist/index.js", bytes: Buffer.from("export const value = 1;\n") },
] as const;

test("current payload comparison rejects content, member modes, manifests, extra paths and unsafe archive headers", () => {
  const original = archiveFixture(archiveRows);
  assert.equal(assertArchivePayload("@get-modular/resources", "0.2.1", original, original).length, 2);
  for (const rows of [
    [archiveRows[0], { ...archiveRows[1], bytes: Buffer.from("changed") }],
    [archiveRows[0], { ...archiveRows[1], mode: 0o755 }],
    [{ ...archiveRows[0], bytes: Buffer.from('{"name":"foreign","version":"0.2.1"}') }, archiveRows[1]],
    [...archiveRows, { path: "package/extra.js", bytes: Buffer.from("extra") }],
    [...archiveRows, archiveRows[1]],
    [archiveRows[0], { ...archiveRows[1], path: "package/../foreign" }],
    [archiveRows[0], { ...archiveRows[1], type: "SymbolicLink" as const, bytes: Buffer.alloc(0) }],
  ]) {
    assert.throws(() => assertArchivePayload("@get-modular/resources", "0.2.1", archiveFixture(rows), original),
      /release.current-archive-|Invalid package archive/u);
  }
});

test("equal manifest values with different serialized key order still reject archive selection", () => {
  const manifest = { name: "@get-modular/conformance", version: "0.5.3", peerDependencies: { a: "^1.0.0", b: "^2.0.0" } };
  const reordered = { ...manifest, peerDependencies: { b: "^2.0.0", a: "^1.0.0" } };
  assert.deepEqual(manifest, reordered);
  const pack = (value: unknown) => archiveFixture([{ path: "package/package.json", bytes: Buffer.from(JSON.stringify(value)) }]);
  const original = pack(manifest), fresh = pack(reordered);
  assert.throws(() => qualifyRegistryArchive(manifest.name, manifest.version, archiveHashes(original).integrity, fresh, original),
    /release.current-archive-payload/u);
});

test("existing registry version uses original bytes only after complete payload and integrity match", () => {
  const original = archiveFixture(archiveRows);
  const integrity = archiveHashes(original).integrity;
  const metadata = { name: "@get-modular/resources", version: "0.2.1", dist: {
    tarball: "https://registry.npmjs.org/@get-modular/resources/-/resources-0.2.1.tgz", integrity,
  } };
  const identity = registryIdentity(metadata.name, metadata.version, metadata);
  assert.equal(identity.integrity, integrity);
  const selection = qualifyRegistryArchive(metadata.name, metadata.version, integrity, original, original);
  assert.deepEqual(selection.bytes, original);
  assert.throws(() => qualifyRegistryArchive(metadata.name, metadata.version, archiveHashes(Buffer.from("foreign")).integrity, original, original), /release.registry-archive-integrity/u);
  const changed = archiveFixture([archiveRows[0], { ...archiveRows[1], bytes: Buffer.from("changed") }]);
  assert.throws(() => qualifyRegistryArchive(metadata.name, metadata.version, integrity, changed, original), /release.current-archive-payload/u);
  assert.throws(() => registryIdentity(metadata.name, metadata.version, { ...metadata, dist: { ...metadata.dist, tarball: "https://foreign.example/a.tgz" } }), /release.registry-archive-url/u);
  assert.throws(() => registryIdentity(metadata.name, "0.2.2", metadata), /release.registry-version-mismatch/u);
});

function archiveSourceFixture() {
  const root = mkdtempSync(join(tmpdir(), "get-modular-current-archive-unit-TEST-"));
  git(root, "init", "--quiet");
  const paths = metadataCohort.map(item => `packages/${item.name.slice("@get-modular/".length)}/package.json`);
  for (const [index, path] of paths.entries()) {
    mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), JSON.stringify(metadataCohort[index]));
  }
  for (const path of [metadataDecision, "architecture/decisions/accepted-decisions.json"]) {
    mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), readFileSync(resolve(path)));
  }
  const commit = (): string => {
    const settings = ["-c", "user.name=iliya", "-c", "user.email=iliyazelenkog@gmail.com"];
    git(root, "add", "--force", "--", ...paths, metadataDecision, "architecture/decisions/accepted-decisions.json");
    for (const role of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) {
      assert.match(git(root, ...settings, "var", role), /^iliya <iliyazelenkog@gmail\.com> \d+ [+-]\d{4}\n$/u);
    }
    git(root, ...settings, "commit", "--quiet", "-m", "test(release): retain current archive policy unit source",
      "-m", "Refs: #214, #211, agent-teams-ai/engineering-foundation#421");
    return git(root, "rev-parse", "HEAD").trim();
  };
  return { root, source: commit(), commit, dispose: () => rmSync(root, { recursive: true, force: true }) };
}

test("source inventory defers the Effect candidate and admits only a coordinated source", async () => {
  const subject = archiveSourceFixture();
  const writeManifest = (id: string, value: unknown): void => {
    const path = join(subject.root, "packages", id, "package.json");
    mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify(value));
  };
  const candidate = { name: "@get-modular/effect", version: "0.0.0" };
  try {
    const lifecyclePublic = packageIds.includes("lifecycle-kernel");
    writeManifest("lifecycle-kernel", { name: "@get-modular/lifecycle-kernel", version: "0.1.0",
      ...(lifecyclePublic ? {} : { private: true }) });
    writeManifest("cli", { name: "@get-modular/cli", version: "0.1.0" });
    writeManifest("effect", candidate);
    git(subject.root, "add", "--force", "packages/effect/package.json", "packages/cli/package.json",
      ...(lifecyclePublic ? ["packages/lifecycle-kernel/package.json"] : []));
    const settings = ["-c", "user.name=iliya", "-c", "user.email=iliyazelenkog@gmail.com"];
    for (const role of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) assert.match(git(subject.root, ...settings, "var", role), /^iliya <iliyazelenkog@gmail\.com> \d+ [+-]\d{4}\n$/u);
    git(subject.root, ...settings, "commit", "--quiet", "-m", "test(release): add effect fixture");
    assert.equal((await sourcePackages(subject.root)).pendingAdmission, true);
    for (const mutation of [{ name: "@foreign/effect" }, { private: true }]) {
      writeManifest("effect", { ...candidate, ...mutation });
      await assert.rejects(sourcePackages(subject.root), /release.(?:package-name|private-package)/u);
    }
    writeManifest("effect", { ...candidate, version: "0.1.0" });
    await assert.rejects(sourcePackages(subject.root), /release.effect-assembly-version/u);
    writeManifest("core", { name: "@get-modular/core", version: "0.8.0" });
    writeManifest("assembly", { name: "@get-modular/assembly", version: "0.8.0" });
    assert.equal((await sourcePackages(subject.root)).pendingAdmission, false);
    writeManifest("assembly", { name: "@get-modular/assembly", version: "0.9.0" });
    await assert.rejects(sourcePackages(subject.root), /release.effect-paired-version/u);
    writeManifest("assembly", { name: "@get-modular/assembly", version: "0.8.0" });
    writeManifest("effect", { ...candidate, version: "0.0.1" });
    await assert.rejects(sourcePackages(subject.root), /release.effect-version/u);
    writeManifest("effect", candidate);
    writeManifest("z-foreign", { name: "@foreign/public", version: "0.0.0" });
    await assert.rejects(sourcePackages(subject.root), /release.unclassified-public-package/u);
  } finally { subject.dispose(); }
});

test("current archive selection rejects foreign source, tracked drift, changed authority and nonpublic byte pins", () => {
  const subject = archiveSourceFixture();
  try {
    assertCurrentArchiveSource(subject.root, subject.source, metadataCohort);
    assert.throws(() => assertCurrentArchiveSource(subject.root, "a".repeat(40), metadataCohort), /release.current-archive-source/u);
    const unpinned = archiveFixture(archiveRows);
    assert.throws(() => qualifyCurrentArchive(subject.root, subject.source, metadataCohort,
      "@get-modular/resources", unpinned, unpinned), /release.archive-mismatch/u);
    writeFileSync(join(subject.root, metadataDecision), "foreign authority");
    assert.throws(() => assertCurrentArchiveSource(subject.root, subject.source, metadataCohort), /release.current-archive-source-drift/u);
    const changed = subject.commit();
    assert.throws(() => assertCurrentArchiveSource(subject.root, changed, metadataCohort), /candidate.metadata-release-authority/u);
  } finally {subject.dispose();}
});

test("public archive reads are fixed-origin, bounded, and retry only read-only transient requests", async () => {
  const url = currentOriginalArchives[0]!.url;
  let calls = 0;
  assert.deepEqual(await registryArchive(url, { pause: async () => undefined, request: async (_url, options) => {
    calls += 1; assert.equal(options.redirect, "error");
    return calls === 1 ? new Response(null, { status: 503 }) : new Response(new Uint8Array([1, 2, 3]));
  } }), Buffer.from([1, 2, 3]));
  assert.equal(calls, 2);
  await assert.rejects(registryArchive("https://foreign.example/package.tgz"), /release.registry-archive-url/u);
  await assert.rejects(registryArchive(url, { request: async () => new Response("x", { headers: { "content-length": "16777217" } }) }),
    /release.registry-archive-size/u);
  await assert.rejects(registryArchive(url, { request: async () => new Response(new Uint8Array(16 * 1024 * 1024 + 1)) }),
    /release.registry-archive-size/u);
  await assert.rejects(registryArchive(url, { request: async () => new Response("x", { headers: { "content-length": "2" } }) }),
    /release.registry-archive-size/u);
});
