import assert from "node:assert/strict";
import { assertCompilerFloor, assertFoundationCompilerFloor } from "../../architecture/checks/compiler-floor.ts";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { retainSdkGrowthFailure } from "./sdk-growth-failure-retention.ts";
import { assertLegacyProvenanceRefusal, extractNativeSyntheticPredecessor } from "./sdk-growth-synthetic-predecessor.ts";

const execute = promisify(execFile);
const workspace = resolve(import.meta.dirname, "../..");
assertCompilerFloor(workspace);
const { extractorVersion } = assertFoundationCompilerFloor(workspace);
const foundationManifestPath = resolve(workspace, "node_modules/@agent-teams/engineering-foundation/package.json");
const foundationManifest = JSON.parse(await readFile(foundationManifestPath, "utf8"));
const foundationRoot = dirname(foundationManifestPath);
const foundationCli = resolve(foundationRoot, foundationManifest.bin["agent-teams-foundation"]);
const packageName = "@fixture/sdk-growth";
const packagePolicy = {
  packageName,
  packageRoot: "packages/sdk",
  manifestPath: "packages/sdk/package.json",
  entrypoints: [{ exportPath: ".", declarationEntryPoint: "packages/sdk/dist/index.d.ts" }],
  nonTypeExports: [],
  tsconfigPath: "packages/sdk/tsconfig.json",
  releasedBaselinePath: "architecture/public-api/sdk-growth.json",
  approvedBreakingChanges: [],
};
const foundationModule = path => import(pathToFileURL(join(foundationRoot, path)));
const [{ createGrowthObservation }, { createPublicApiExtractor }, { NodeChangeFingerprint }] = await Promise.all([
  foundationModule("dist/capabilities/public-api-compatibility/application/use-cases/observe-sdk-growth.js"),
  foundationModule("dist/capabilities/public-api-compatibility/module.js"),
  foundationModule("dist/capabilities/public-api-compatibility/adapters/outbound/crypto/node-change-fingerprint.js"),
]);
const fixedDigest = `sha256:${"0".repeat(64)}`;
const observationInvocation = Object.freeze({
  repository: "fixture:sdk-growth-qualification",
  sourceCommit: "0".repeat(40),
  sourceTree: "0".repeat(40),
  topologyDigest: fixedDigest,
  lockDigest: fixedDigest,
  toolchainDigest: fixedDigest,
  artifactDigests: Object.freeze([fixedDigest]),
  tool: Object.freeze({ version: foundationManifest.version, artifactDigest: fixedDigest,
    extractorVersion }),
});
const cancellation = Object.freeze({ throwIfCancelled() {} });
const fixtureGitEnv = Object.freeze({ ...process.env,
  GIT_AUTHOR_NAME: "iliya", GIT_AUTHOR_EMAIL: "iliyazelenkog@gmail.com",
  GIT_COMMITTER_NAME: "iliya", GIT_COMMITTER_EMAIL: "iliyazelenkog@gmail.com" });

async function put(root, path, content) {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), content);
}

async function commit(root, message, paths) {
  await execute("git", ["add", "--", ...paths], { cwd: root });
  await execute("git", ["commit", "--quiet", "-m", message], { cwd: root, env: fixtureGitEnv });
}

async function commitPackages(root, message) {
  await execute("git", ["add", "--", "packages/sdk/package.json", "packages/sdk/dist/index.d.ts"], { cwd: root });
  await execute("git", ["commit", "--quiet", "-m", message], { cwd: root, env: fixtureGitEnv });
}

async function runGrowth(root) {
  let result;
  try {
    result = { ...await execute(process.execPath, [foundationCli, "check", "package.public-api-compatibility",
      "--consumer", root, "--format", "json"], { cwd: root, timeout: 120_000, maxBuffer: 8_000_000 }), code: 0 };
  } catch (error) {
    result = error;
  }
  if (process.env.SDK_GROWTH_FAILURE_ARTIFACT && (result.code ?? result.status) !== 2) {
    let checkoutSha;
    try {
      const { stdout } = await execute("git", ["rev-parse", "HEAD"], { cwd: workspace, timeout: 5_000, maxBuffer: 1024 });
      if (stdout.trim() === process.env.SDK_GROWTH_CHECKOUT_SHA) checkoutSha = stdout.trim();
    } catch { /* Invalid checkout metadata fails retention, preserving the assertion below. */ }
    await retainSdkGrowthFailure(result, {
      artifact: process.env.SDK_GROWTH_FAILURE_ARTIFACT, directory: process.env.RUNNER_TEMP,
      checkoutSha, producerVersion: foundationManifest.version,
    });
  }
  assert.equal(result.code ?? result.status, 2, `${result.stdout ?? ""}\n${result.stderr ?? ""}`);
  const commandReport = JSON.parse(result.stdout);
  assert.equal(commandReport.capabilities[0].problem.code, "SDK_GROWTH_EVIDENCE_INCOMPLETE", JSON.stringify(commandReport));
  const report = JSON.parse(await readFile(join(root, "reports/sdk.json"), "utf8"));
  assert.equal(report.verdict, "incomplete");
  assert.equal(report.releaseEligible, false);
  assert.deepEqual(report.transitionReceipts, []);
  assert.equal(report.authority.status, "unverified");
  assert.equal(report.trustedBaseComparison.status, "incomplete");
  assert.equal(report.candidate.status, "available", JSON.stringify(report.candidate));
  const typedCoverage = report.coverage.find(row => row.packageName === packageName)
    ?.dimensions.find(row => row.dimension === "typed");
  assert.equal(typedCoverage?.status, "limited", `typed report coverage missing: ${JSON.stringify(typedCoverage)}`);
  assert.deepEqual(Object.keys(report.candidate.value).toSorted(), [
    "artifactDigests", "lockDigest", "sourceCommit", "sourceTree", "surfaceDigest", "toolchainDigest", "topologyDigest",
  ], `Foundation ${foundationManifest.version} reports a candidate observation reference, not invented surface entries`);
  return report;
}

async function observeTypedSurface(root) {
  const manifest = JSON.parse(await readFile(join(root, "packages/sdk/package.json"), "utf8"));
  const policy = packagePolicy;
  const observer = createGrowthObservation({ consumerRoot: root, workspaceManifestPath: "pnpm-workspace.yaml",
    subjects: [{ packageVersion: manifest.version, policy }] }, {
    workspace: { async read() {
      return { packages: [{ name: packageName, rootPath: policy.packageRoot, manifestPath: policy.manifestPath,
        moduleType: manifest.type, dependencies: [], bundledDependencies: [],
        exportSurface: { explicit: true, entries: [{ subpath: ".", target: manifest.exports["."], availability: "available" }] } }],
      catalogs: [] };
    } },
    typed: createPublicApiExtractor(),
    artifact: { async inspect() {
      return [{ schemaVersion: 1, packageName, packageVersion: manifest.version, status: "release-candidate",
        wildcardExports: [], jsonSchemas: [] }];
    } },
    fingerprint: new NodeChangeFingerprint(),
  });
  const execution = await observer.observe(observationInvocation, cancellation);
  assert.equal(execution.surface.status, "available", JSON.stringify(execution.surface));
  const coverage = execution.surface.value.coverage.find(row => row.packageName === packageName)
    ?.dimensions.find(row => row.dimension === "typed");
  assert.equal(coverage?.status, "limited", `typed growth observation missing: ${JSON.stringify(coverage)}`);
  const compatibility = execution.compatibilitySnapshots.find(row => row.packageName === packageName)?.typed;
  assert.equal(compatibility?.kind, "typed", "typed compatibility observation missing");
  assert.equal(compatibility.snapshot.status, "available", JSON.stringify(compatibility.snapshot));
  const coordinates = execution.surface.value.entries
    .filter(row => row.coordinate.packageName === packageName && row.coordinate.subject.kind === "typed")
    .map(row => row.coordinate);
  const items = compatibility.snapshot.value.entrypoints.flatMap(entry => entry.items);
  return { coordinates, items, entries: execution.surface.value.entries.filter(row => row.coordinate.subject.kind === "typed") };
}

function typedCoordinate(canonicalReference) {
  return { packageName, exportPath: ".", resolutionBranch: [{ condition: "import" }, { condition: "types" }],
    subject: { kind: "typed", canonicalReference } };
}

function interfaceItems(name, member, type) {
  const interfaceReference = `${packageName}!${name}:interface`;
  return [{
    canonicalReference: `${packageName}!${name}#${member}:member`,
    kind: "PropertySignature",
    parentReference: interfaceReference,
    parentKind: "Interface",
    signature: `readonly ${member}: ${type};`,
  }, {
    canonicalReference: interfaceReference,
    kind: "Interface",
    parentReference: `${packageName}!`,
    parentKind: "EntryPoint",
    signature: `export interface ${name}`,
  }];
}

function assertTypedSymbols(observation, expectedItems, label) {
  assert.deepEqual(observation.items, expectedItems, `${label}: exact typed member values`);
  assert.deepEqual(observation.coordinates, expectedItems.map(item => typedCoordinate(item.canonicalReference)),
    `${label}: exact typed growth coordinates`);
  assert.deepEqual(observation.entries.map(entry => entry.value.state), expectedItems.map(() => "present"),
    `${label}: typed coordinates must carry observed values`);
}

function valuesByReference(observation) {
  return new Map(observation.entries.map(entry => [entry.coordinate.subject.canonicalReference, entry.value.digest]));
}

async function prepareLegacyFixture(temporary, dependencyWorkspace) {
  await symlink(join(dependencyWorkspace, "node_modules"), join(temporary, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  await put(temporary, ".gitignore", "node_modules/\n");
  await put(temporary, "package.json", `${JSON.stringify({ name: "sdk-growth-qualification-root", private: true, version: "0.0.0" }, null, 2)}\n`);
  await put(temporary, "pnpm-workspace.yaml", "packages:\n  - packages/*\n");
  await put(temporary, "pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
  await put(temporary, "foundation.config.yaml", `schemaVersion: 1
project:
  id: sdk-growth-qualification
capabilities:
  package.public-api-compatibility:
    configPath: policy.yaml
`);
  await put(temporary, "policy.yaml", `schemaVersion: 2
acceptedDecisionBaselinePath: architecture/decisions/accepted-decisions.json
governanceConfigPath: architecture/foundation/governance-architecture-decisions.yaml
changesetDirectory: .changeset
packages:
  - packageName: "${packageName}"
    packageRoot: packages/sdk
    manifestPath: packages/sdk/package.json
    entrypoints:
      - exportPath: "."
        declarationEntryPoint: packages/sdk/dist/index.d.ts
    nonTypeExports: []
    tsconfigPath: packages/sdk/tsconfig.json
    releasedBaselinePath: architecture/public-api/sdk-growth.json
    approvedBreakingChanges: []
sdkGrowth:
  contractRevision: foundation:sdk-growth:c0:5
  policyVersion: foundation:sdk-growth:policy:1
  comparison:
    trustedBasePath: evidence/base.json
    released:
      - packageName: "${packageName}"
        kind: released
        observationPath: evidence/released.json
  decisionsPath: evidence/decisions.json
  reportPath: reports/sdk.json
`);
  await put(temporary, "architecture/foundation/governance-architecture-decisions.yaml", `schemaVersion: 1
adrRoots:
  - docs/decisions
index:
  path: docs/decisions/README.md
  sections:
    proposed: Proposed decisions
    accepted: Accepted decisions
    superseded: Superseded decisions
acceptedBaselinePath: architecture/decisions/accepted-decisions.json
`);
  await put(temporary, "architecture/decisions/accepted-decisions.json", `${JSON.stringify({ schemaVersion: 1, algorithm: "sha256", decisions: [] }, null, 2)}\n`);
  await put(temporary, "docs/decisions/README.md", "# Decisions\n\n## Proposed decisions\n\n## Accepted decisions\n\n## Superseded decisions\n");
  await put(temporary, ".changeset/config.json", `${JSON.stringify({ $schema: "https://unpkg.com/@changesets/config@3.1.2/schema.json", changelog: false,
    commit: false, fixed: [], linked: [], access: "restricted", baseBranch: "main", updateInternalDependencies: "patch", ignore: [] }, null, 2)}\n`);
  await put(temporary, "packages/sdk/package.json", `${JSON.stringify({ name: packageName, version: "0.2.0", type: "module",
    exports: { ".": { import: { types: "./dist/index.d.ts", default: "./dist/index.js" }, default: "./dist/index.js" } } }, null, 2)}\n`);
  await put(temporary, "packages/sdk/tsconfig.json", `${JSON.stringify({ compilerOptions: { target: "ES2022", module: "NodeNext", moduleResolution: "NodeNext", strict: true },
    include: ["dist/index.d.ts"] }, null, 2)}\n`);
  await put(temporary, "packages/sdk/dist/index.js", "export const stable = value => value;\n");
  const stableDeclaration = "export interface Stable { readonly value: string; }\n";
  await put(temporary, "packages/sdk/dist/index.d.ts", stableDeclaration);
  const emptySnapshot = { schemaVersion: 1, packageName, packageVersion: "0.1.0", extractorVersion: "7.58.12",
    entrypoints: [{ exportPath: ".", items: [] }] };
  const legacyBaselineBytes = `${JSON.stringify(emptySnapshot, null, 2)}\n`;
  const legacyReleasedBytes = `${JSON.stringify({ typed: emptySnapshot,
    artifact: { ...emptySnapshot, extractorVersion: "package-artifact-inventory/1" } }, null, 2)}\n`;
  await put(temporary, "architecture/public-api/sdk-growth.json", legacyBaselineBytes);
  await put(temporary, "evidence/released.json", legacyReleasedBytes);
  await put(temporary, "evidence/legacy-synthetic-baseline.json", legacyBaselineBytes);
  await put(temporary, "evidence/legacy-synthetic-released.json", legacyReleasedBytes);
  await put(temporary, "evidence/decisions.json", "[]\n");
  await mkdir(join(temporary, "reports"), { recursive: true });
  await execute("git", ["init", "--quiet"], { cwd: temporary });
  await commit(temporary, "retain the legacy synthetic provenance refusal fixture", [
    ".gitignore", "package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", "foundation.config.yaml", "policy.yaml",
    "architecture/foundation/governance-architecture-decisions.yaml", "architecture/decisions/accepted-decisions.json",
    "docs/decisions/README.md", ".changeset/config.json", "packages/sdk/package.json", "packages/sdk/tsconfig.json",
    "packages/sdk/dist/index.js", "packages/sdk/dist/index.d.ts", "architecture/public-api/sdk-growth.json",
    "evidence/released.json", "evidence/legacy-synthetic-baseline.json", "evidence/legacy-synthetic-released.json", "evidence/decisions.json",
  ]);

  return { stableDeclaration, legacyBaselineBytes, legacyReleasedBytes };
}

// Branch-only diagnostic; never replace the existing admission or production pins.
async function diagnoseWindowsLegacyLaunch() {
  assert.equal(process.platform, "win32");
  assert.equal(process.version, "v26.11.1");
  assert.equal(process.env.ROOT_CI_RUNTIME_PROFILE, "node");
  assert.equal(foundationManifest.version, "3.0.0");
  const fms = "@agent-teams/feature-module-standard";
  const json = async path => JSON.parse(await readFile(path, "utf8"));
  assert.equal((await json(join(workspace, "node_modules", fms, "package.json"))).version, "0.3.0");
  const pins = [
    { name: "@agent-teams/engineering-foundation", version: "4.2.3",
      filename: "agent-teams-engineering-foundation-4.2.3.tgz",
      sha256: "f030f2ed0d7c2321ef8bc75f942fefc1db1cea1b5b056987581b5a41b09044d1",
      integrity: "sha512-bUqhhxxQoLgnMpEzljWrklT2YKAyzh1L7DIf3r55u78W90/wyawoQBKX3+FZURp+auzCiUZO7SZqUhIhjmX6EA==" },
    { name: fms, version: "0.4.10", filename: "agent-teams-feature-module-standard-0.4.10.tgz",
      sha256: "1fb40f1fc4755464266748cd74c4c658184a2f93a0e6c1b362f61a6424dde686",
      integrity: "sha512-S11szTAqjQX+6cduHu2bU4RJrqW70LdGExiNoKemowIucWYR7w/dzajOFy7Jn9qLAi6lhxd44wRpld2X6alAhw==" },
  ];
  const source = (await execute("git", ["rev-parse", "HEAD"], {
    cwd: workspace, timeout: 5_000, maxBuffer: 1024,
  })).stdout.trim();
  assert.match(source, /^[a-f0-9]{40}$/u);
  assert.equal(source, process.env.GITHUB_SHA);
  assert.ok(process.env.RUNNER_TEMP);
  const root = await mkdtemp(join(tmpdir(), "gm-sdk-launch-diagnostic-"));
  const observations = [];
  const receipt = { source, nodeVersion: process.version, comparison: "two-paired-fresh-fixtures",
    baseline: { foundation: "3.0.0", fms: "0.3.0", install: "existing-frozen-workspace" },
    candidate: pins.map(({ name, version, sha256, integrity }) => ({ name, version, sha256, integrity })),
    observations, phase: "verify-candidate-archives", outcome: "incomplete" };
  const environment = { ...process.env, npm_config_cache: join(root, "npm-cache"), npm_config_update_notifier: "false" };
  let firstTree;
  let failed = false;
  const launchCodes = new Set(["EACCES", "EBUSY", "E2BIG", "EINVAL", "EMFILE", "ENFILE", "ENOENT",
    "ENOTDIR", "EISDIR", "ENOEXEC", "EPERM", "EIO", "UNKNOWN", "unknown"]);
  const launchPhases = new Set(["helper-source-read", "helper-compile", "helper-load", "bootstrap-request",
    "managed-run", "managed-command", "unreported"]);
  async function trial(producer, dependencyWorkspace, cli, version, index) {
    const fixture = await mkdtemp(join(root, "fixture-"));
    try {
      await prepareLegacyFixture(fixture, dependencyWorkspace);
      const tree = (await execute("git", ["rev-parse", "HEAD^{tree}"], {
        cwd: fixture, timeout: 5_000, maxBuffer: 1024,
      })).stdout.trim();
      assert.match(tree, /^[a-f0-9]{40}$/u);
      firstTree ??= tree;
      assert.equal(tree, firstTree, "same committed legacy fixture inputs");
      const row = { producer, index, fixtureTree: tree, outcome: "unexpected-result" };
      try {
        // Exact original assertion: no process failure is accepted as semantic refusal.
        await assertLegacyProvenanceRefusal(fixture, cli, version, workspace);
        row.outcome = "semantic-refusal";
      } catch (error) {
        failed = true;
        // Read only the bounded semantic fields from the existing assertion.
        // Never retain raw reports, exceptions, command paths, environment or stderr.
        const report = error instanceof assert.AssertionError ? error.actual : undefined;
        const capability = Array.isArray(report?.capabilities) && report.capabilities.length === 1
          ? report.capabilities[0] : undefined;
        const problem = capability?.problem;
        if (report?.reportSchemaVersion === 1 && report.foundationVersion === version
          && capability?.capabilityId === "package.public-api-compatibility" && capability.outcome === "failed"
          && problem?.code === "UNEXPECTED_PROCESS_FAILURE"
          && problem.phase === "public-api-compatibility-execution" && problem.retryable === false) {
          row.outcome = "process-failure";
          const message = problem.message;
          if (version === "4.2.3" && typeof message === "string" && message.length <= 256) {
            const match = /^The process could not be started\. \[windows-launch=([A-Za-z0-9]+);wrapper-phase=([a-z-]+)\]$/u.exec(message);
            if (match && launchCodes.has(match[1]) && launchPhases.has(match[2])) {
              row.launchCode = match[1];
              row.launchPhase = match[2];
            }
          }
        }
      }
      observations.push(row);
      console.log(JSON.stringify(row));
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  }
  try {
    const { resolveNpmCli } = await import("./support/npm-cli.mjs");
    const npm = await resolveNpmCli();
    const candidate = join(root, "candidate");
    const registry = "--registry=https://registry.npmjs.org/";
    await mkdir(candidate);
    await writeFile(join(candidate, "package.json"), '{"name":"gm-sdk-launch-diagnostic","private":true,"type":"module"}\n');
    await execute(process.execPath, [npm, "pack", ...pins.map(pin => pin.name + "@" + pin.version),
      "--ignore-scripts", "--pack-destination", candidate, registry],
      { cwd: candidate, timeout: 120_000, maxBuffer: 8_000_000, env: environment });
    for (const pin of pins) {
      const archive = await readFile(join(candidate, pin.filename));
      assert.equal(createHash("sha256").update(archive).digest("hex"), pin.sha256);
      assert.equal("sha512-" + createHash("sha512").update(archive).digest("base64"), pin.integrity);
    }
    receipt.phase = "install-isolated-pair";
    await execute(process.execPath, [npm, "install", "--ignore-scripts", "--engine-strict", "--strict-peer-deps",
      "--package-lock=true", "--no-audit", "--no-fund", registry, ...pins.map(pin => "./" + pin.filename)],
      { cwd: candidate, timeout: 180_000, maxBuffer: 8_000_000, env: environment });
    const lock = await json(join(candidate, "package-lock.json"));
    for (const pin of pins) {
      const manifest = await json(join(candidate, "node_modules", pin.name, "package.json"));
      assert.equal(manifest.name, pin.name);
      assert.equal(manifest.version, pin.version);
      const locked = lock.packages["node_modules/" + pin.name];
      assert.equal(locked.version, pin.version);
      assert.equal(locked.integrity, pin.integrity);
    }
    assertFoundationCompilerFloor(candidate);
    const candidateManifestPath = join(candidate, "node_modules", pins[0].name, "package.json");
    const candidateManifest = await json(candidateManifestPath);
    const candidateCli = resolve(dirname(candidateManifestPath), candidateManifest.bin["agent-teams-foundation"]);
    receipt.phase = "paired-refusal-experiment";
    for (let index = 1; index <= 2; index++) {
      await trial("frozen-baseline", workspace, foundationCli, foundationManifest.version, index);
      await trial("verified-diagnostic-pair", candidate, candidateCli, candidateManifest.version, index);
    }
    assert.equal(observations.length, 4);
    receipt.phase = "completed";
    receipt.outcome = failed ? "unexpected-refusal-observed" : "semantic-refusal-in-all-four-trials";
  } catch {
    failed = true;
    receipt.outcome = "experiment-incomplete";
  } finally {
    await writeFile(join(process.env.RUNNER_TEMP, "sdk-launch-diagnostic.json"),
      JSON.stringify(receipt, null, 2) + "\n", { flag: "wx" });
    await rm(root, { recursive: true, force: true });
    console.log(JSON.stringify(receipt));
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[2] === "--diagnose-windows-legacy-launch") {
  assert.equal(process.argv.length, 3);
  await diagnoseWindowsLegacyLaunch();
} else {
const temporary = await mkdtemp(join(tmpdir(), "gm-sdk-growth-admission-"));
try {
  const { stableDeclaration, legacyBaselineBytes, legacyReleasedBytes } = await prepareLegacyFixture(temporary, workspace);
  // The old synthetic input remains a current refusal control. It is not
  // relabeled as a native observation or presented as historical publication.
  await assertLegacyProvenanceRefusal(temporary, foundationCli, foundationManifest.version, workspace);
  const nativePredecessor = await extractNativeSyntheticPredecessor(temporary,
    () => createPublicApiExtractor().extract(temporary, packagePolicy, "0.1.0"), extractorVersion);
  const nativePredecessorBytes = `${JSON.stringify(nativePredecessor, null, 2)}\n`;
  await put(temporary, "evidence/native-synthetic-predecessor.json", nativePredecessorBytes);
  await put(temporary, "architecture/public-api/sdk-growth.json", nativePredecessorBytes);
  await put(temporary, "evidence/released.json", `${JSON.stringify({ typed: nativePredecessor,
    artifact: { ...nativePredecessor, extractorVersion: "package-artifact-inventory/1" } }, null, 2)}\n`);
  await commit(temporary, "observe the distinct native synthetic predecessor", [
    "architecture/public-api/sdk-growth.json", "evidence/released.json", "evidence/native-synthetic-predecessor.json",
    "packages/sdk/package.json", "packages/sdk/dist/index.d.ts", "packages/sdk/dist/index.js",
  ]);

  await runGrowth(temporary);
  const first = await observeTypedSurface(temporary);
  const stableItems = interfaceItems("Stable", "value", "string");
  assertTypedSymbols(first, stableItems, "baseline");

  await put(temporary, "packages/sdk/dist/index.d.ts", "export interface Stable { readonly value: number; }\n");
  await commitPackages(temporary, "change interface member type");
  await runGrowth(temporary);
  const memberChange = await observeTypedSurface(temporary);
  const changedMemberItems = interfaceItems("Stable", "value", "number");
  assertTypedSymbols(memberChange, changedMemberItems, "member change");
  const firstValues = valuesByReference(first), memberChangeValues = valuesByReference(memberChange);
  assert.notEqual(memberChangeValues.get(`${packageName}!Stable#value:member`),
    firstValues.get(`${packageName}!Stable#value:member`), "changed member value must change its observed digest");
  assert.equal(memberChangeValues.get(`${packageName}!Stable:interface`),
    firstValues.get(`${packageName}!Stable:interface`), "unchanged interface value must retain its observed digest");

  await put(temporary, "packages/sdk/dist/index.d.ts", `${stableDeclaration}export interface Added { readonly enabled: boolean; }\n`);
  await commitPackages(temporary, "add API member");
  await runGrowth(temporary);
  const addition = await observeTypedSurface(temporary);
  const addedItems = [...interfaceItems("Added", "enabled", "boolean"), ...stableItems];
  assertTypedSymbols(addition, addedItems, "addition");
  const additionValues = valuesByReference(addition);
  for (const item of stableItems) {
    assert.equal(additionValues.get(item.canonicalReference), firstValues.get(item.canonicalReference),
      `addition must retain ${item.canonicalReference}`);
  }

  await put(temporary, "packages/sdk/dist/index.d.ts", "export interface Replacement { readonly value: string; }\n");
  await commitPackages(temporary, "replace API at the same symbol count");
  await runGrowth(temporary);
  const replacement = await observeTypedSurface(temporary);
  assert.equal(replacement.items.length, first.items.length, "replacement fixture must preserve the typed symbol count");
  assertTypedSymbols(replacement, interfaceItems("Replacement", "value", "string"), "same-count replacement");

  await put(temporary, "packages/sdk/dist/index.d.ts", "export {};\n");
  await commitPackages(temporary, "remove API");
  await runGrowth(temporary);
  const removal = await observeTypedSurface(temporary);
  assertTypedSymbols(removal, [], "removal");

  assert.equal(await readFile(join(temporary, "evidence/legacy-synthetic-baseline.json"), "utf8"), legacyBaselineBytes);
  assert.equal(await readFile(join(temporary, "evidence/legacy-synthetic-released.json"), "utf8"), legacyReleasedBytes);
  assert.equal(await readFile(join(temporary, "evidence/native-synthetic-predecessor.json"), "utf8"), nativePredecessorBytes);

  process.stdout.write(`${JSON.stringify({ status: "passed", subject: `Foundation ${foundationManifest.version} v2 admission`,
    authority: "unverified", activation: "hold", observedTypedSurfaces: 5, observedTransitions: 4,
    legacyProvenanceRefusals: 1, nativeSyntheticPredecessor: {
      packageVersion: nativePredecessor.packageVersion, extractorVersion: nativePredecessor.extractorVersion,
      sha256: createHash("sha256").update(nativePredecessorBytes).digest("hex"),
      snapshot: nativePredecessor,
    },
    transitionComparison: "unavailable-without-trusted-base" })}\n`);
} finally {
  await rm(temporary, { recursive: true, force: true });
}

}
