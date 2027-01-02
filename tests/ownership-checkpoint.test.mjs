import { assertCompilerFloor } from "../architecture/checks/compiler-floor.ts";
import { supportedCompilers } from "../architecture/tooling/test-assembly-types.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import test from "node:test";
import Ajv from "ajv";
import * as ts from "typescript/unstable/ast";
import { parseTypeScript } from "./qualification/support/typescript-project.ts";
import { parse } from "yaml";
import { packageIdentityViolations, packageManifestInventory } from "../architecture/checks/production-artifacts.mjs";
import { expectedLeafImporter, LEAF_PACKAGES, leafManifestPath } from "../architecture/checks/leaf-packages.ts";

const directory = "architecture/contracts/ownership/";
const checkpoint = JSON.parse(readFileSync(`${directory}checkpoint.json`, "utf8"));
const schema = JSON.parse(readFileSync(`${directory}checkpoint.schema.json`, "utf8"));
const validate = new Ajv({ allErrors: true, strict: true }).compile(schema);
const digest = bytes => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const declaration = readFileSync(checkpoint.contract.path, "utf8");
// Separately decided leaf packages beside Core and Assembly whose root exists.
const presentLeafRoots = () => LEAF_PACKAGES
  .filter(leaf => existsSync(leafManifestPath(leaf))).map(leaf => leaf.root);

test("the complete gate runs the ownership checkpoint suite with failure propagation", () => {
  const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(scripts.precheck, "node architecture/tooling/runtime/command.ts run ownership:checkpoint:test",
    "the complete gate must run the checkpoint suite through its precheck lifecycle");
  assert.equal(scripts["ownership:checkpoint:test"],
    "node architecture/checks/compiler-floor.ts && node --test tests/ownership-checkpoint.test.mjs",
    "the checkpoint script must execute the focused suite, not a no-op");
});

test("the scoped decision is accepted and earlier accepted decisions retain exact bytes", () => {
  const path = "docs/decisions/0028-authorize-the-optional-ownership-contract-checkpoint.md";
  const markdown = readFileSync(path, "utf8");
  const metadata = parse(markdown.match(/^---\n([\s\S]*?)\n---/u)[1]);
  assert.equal(metadata.id, checkpoint.decision);
  assert.equal(metadata.status, "accepted");
  assert.equal(metadata.owner, checkpoint.owner);
  assert.equal(metadata.approved_by, "product-owner");
  const indexPath = "architecture/decisions/accepted-decisions.json";
  const index = JSON.parse(readFileSync(indexPath, "utf8"));
  const previousIndex = JSON.parse(execFileSync("git", ["show",
    `${checkpoint.evidence.base}:${indexPath}`], { encoding: "utf8" }));
  assert.deepEqual(index.decisions.slice(0, previousIndex.decisions.length),
    previousIndex.decisions);
  // ADR-0030 supersedes ADR-0028 in its own text. ADR-0028 keeps its accepted
  // bytes and status because the frozen checkpoint authenticates the whole file.
  assert.deepEqual(index.decisions.slice(previousIndex.decisions.length), [
    {
      id: "ADR-0028", path,
      immutableDigest: "sha256:69e001cd3334aa37d1c94cf3df945ceef86bde4475eedcf8d2b3460ba7fa8d86",
    },
    {
      id: "ADR-0029",
      path: "docs/decisions/0029-admit-an-optional-lifecycle-kernel-candidate.md",
      immutableDigest: "sha256:4162e78542ac053ee03e3b330880495ddd9ffd261c0a578fe100035bdf910d64",
    },
    {
      id: "ADR-0030",
      path: "docs/decisions/0030-admit-the-module-resource-scope-package.md",
      immutableDigest: "sha256:9ab491290ea3614714f6f3d17bb44ba31c578e37e68e8f68e87575567291c5c9",
    },
    {
      id: "ADR-0031",
      path: "docs/decisions/0031-pass-a-per-run-scope-and-declared-inputs-to-assembly-runs.md",
      immutableDigest: "sha256:6576e43b28adc8643a3443a84412096fe465f26ab6768215c9ac8947f5743a74",
    },
    {
      id: "ADR-0032",
      path: "docs/decisions/0032-give-assembly-an-authoring-builder-and-capability-scoped-handles.md",
      immutableDigest: "sha256:8d929a7f40c1864f3fc898e68700c51ea171bcf48ec9fa32a967d4d4d2e1066a",
    },
    {
      id: "ADR-0033",
      path: "docs/decisions/0033-admit-the-module-conformance-kit.md",
      immutableDigest: "sha256:41e6d18087f5fe147b5a843b37fa5be925fa2f87cb1dc83c949a80520e7dbeb5",
    },
    {
      id: "ADR-0034",
      path: "docs/decisions/0034-admit-the-module-change-observation-package.md",
      immutableDigest: "sha256:62653b314316c336067c18d6a4562b50042d5b548c0da93bdae18eea6ecadf95",
    },
    {
      id: "ADR-0035",
      path: "docs/decisions/0035-complete-composition-profiles-in-prepare-and-make-capabilitiesof-linear.md",
      immutableDigest: "sha256:f229a2067471f7e49e7243d8d1ba5174fab699e1fbcdb298384aaafd6a27e81d",
    },
    {
      id: "ADR-0036",
      path: "docs/decisions/0036-compose-roots-from-module-entries-and-static-groups.md",
      immutableDigest: "sha256:2ab03f4cd3844bfe5a9673c3da719a4bd7c29a745dfb11b6d5c8f0783142e675",
    },
    {
      id: "ADR-0037",
      path: "docs/decisions/0037-pin-providers-not-completed-rows-in-the-binding-oracle.md",
      immutableDigest: "sha256:1c49f7bbfd5ec7df2dbfaefbfd58da7ea2c3583421fc22a3122acd15648718a6",
    },
    {
      id: "ADR-0038",
      path: "docs/decisions/0038-require-typescript-7-for-current-package-qualification.md",
      immutableDigest: "sha256:f2eab8aea2b07c8b6d2b3207314da91531689fa2bb6039e9e963aee315f7fd52",
    },
    {
      id: "ADR-0039",
      path: "docs/decisions/0039-retain-observation-load-drain-until-its-run-settles.md",
      immutableDigest: "sha256:a87281033d7381aabd956dbf772a10b0c2f2025365a9611faed1cb7d6137707f",
    },
    {"id": "ADR-0040", "path": "docs/decisions/0040-admit-the-core-and-assembly-0-7-diagnostic-release-pair.md", "immutableDigest": "sha256:3b157ee807f65a6d58a91ab9540232e71a9ac0df84872dad775f90869a0ed305"},
    {"id": "ADR-0041", "path": "docs/decisions/0041-preserve-complete-feature-maps-with-descriptor-unions.md", "immutableDigest": "sha256:1876caeaec5aa79bc8a007e544f9c9303dda6a6f40f82e0de6e42ac37e02fdb2"},
    {"id": "ADR-0042", "path": "docs/decisions/0042-admit-the-coordinated-0-7-1-metadata-release.md", "immutableDigest": "sha256:1abf9f97ebe089f82c2183dc45a15f8528b09322184b6c19ecdc95df1dd0557f"},
    {"id": "ADR-0043", "path": "docs/decisions/0043-plan-optional-native-effect-composition.md", "immutableDigest": "sha256:765fae287d9e893618fb5a4b1259810281323c76a6f6aad1a1c5a93af4daa716"},
    {"id": "ADR-0044", "path": "docs/decisions/0044-admit-checked-public-release-automation-and-effect.md", "immutableDigest": "sha256:b20b22948285a90f914cd0e20d3ccda30e9bafa00db13787767726fd37e9e565"},
    {"id": "ADR-0045", "path": "docs/decisions/0045-admit-public-lifecycle-kernel-releases.md", "immutableDigest": "sha256:cbc27e9ddb05dfe4f377a88acd7c1231d23e84b778e269f08d701f8045b550f2"},
    {"id": "ADR-0046", "path": "docs/decisions/0046-admit-ordinary-0-x-retained-release-custody.md", "immutableDigest": "sha256:728dfe36f2da95828503afff36eca90f90d63ac310f60b0bd7e0fba3065171bb"},
    {"id": "ADR-0047", "path": "docs/decisions/0047-validate-declared-resource-scope-before-promise-construction.md", "immutableDigest": "sha256:f7c035042588ae63099d5c08467148c7ca542cddcbf7fd1f634924ada91406fc"},
    {"id": "ADR-0048", "path": "docs/decisions/0048-qualify-the-effect-adapter-on-effect-4-2-2.md", "immutableDigest": "sha256:0587b0c2ae26ac2542f6cdc0c8c9fa141c96ec94d5750042c29dbed0f3de6770"},
    {"id": "ADR-0049", "path": "docs/decisions/0049-admit-the-testing-subpath-of-the-native-effect-adapter.md", "immutableDigest": "sha256:f047910e824b601272836bf70715bf0eedaad342e4a0a99c86a5b0c7d4d4ecb4"},
    {"id": "ADR-0050", "path": "docs/decisions/0050-reject-incompatible-descriptors-in-capability-unions.md", "immutableDigest": "sha256:55f1bec9f1bcf17a1ab7e38f88d821568f587eb7af9f5a2ebaa03854d801798a"},
    {"id": "ADR-0051", "path": "docs/decisions/0051-admit-the-public-cli-package.md", "immutableDigest": "sha256:1077a5c2d0c5a7ca2b35fa373dbae60f373dcc35439449c7b60a2670759534d1"},
  ]);
  const paths = execFileSync("git", ["ls-tree", "-r", "--name-only", checkpoint.evidence.base,
    "docs/decisions"], { encoding: "utf8" }).trim().split("\n");
  for (const previous of paths.filter(path => /\/\d{4}-/u.test(path))) {
    const bytes = execFileSync("git", ["show", `${checkpoint.evidence.base}:${previous}`]);
    assert.deepEqual(readFileSync(previous), bytes, previous);
  }
});

// Exercise the installed EF parser and immutable metadata/body fingerprint through
// its real governance boundary. The independent reviewed value above prevents a
// coordinated change to the document and registry from silently blessing itself.
test("installed Foundation authenticates the accepted decision fingerprint", () => {
  assertCompilerFloor();
  const report = JSON.parse(execFileSync(process.execPath, [
    resolve("node_modules/@agent-teams/engineering-foundation/dist/cli.js"),
    "check", "governance.architecture-decisions", "--consumer", process.cwd(),
    "--format", "json",
  ], { encoding: "utf8" }));
  assert.equal(report.outcome, "passed");
  assert.deepEqual(report.capabilities.map(item => [item.capabilityId, item.outcome]),
    [["governance.architecture-decisions", "passed"]]);
});

test("C0 schema admits the observed checkpoint and rejects premature activation", () => {
  assert.equal(validate(checkpoint), true, JSON.stringify(validate.errors));
  const mutations = [
    c => { c.phase = "K1"; },
    c => { c.package.materialized = true; },
    c => { c.package.root = "packages/core/ownership"; },
    c => { c.package.name = "@get-modular/core"; },
    c => { c.package.runtimeDependencies = ["@get-modular/core"]; },
    c => { c.package.callbacks = true; },
    c => { c.contract.path = "packages/ownership/src/index.ts"; },
    c => { c.contract.digest = "sha256:bad"; },
    c => { delete c.contractRevision; },
    c => { c.evidence.plan.digest = "sha256:" + "0".repeat(64); },
    c => { c.consumers.push("unapproved"); },
    c => { c.evidence.ar.scopeEligibility = "eligible"; },
    ...Object.keys(checkpoint.activation).map(key => c => { c.activation[key] = "active"; }),
  ];
  for (const mutate of mutations) {
    const candidate = structuredClone(checkpoint);
    mutate(candidate);
    assert.equal(validate(candidate), false, JSON.stringify(candidate));
  }
});

test("observations bind historical lock bytes, production importers and reviewed CMS successor", () => {
  assert.equal(checkpoint.evidence.base, "ac49bb3374946330ec820591f8195a22d2c90900");
  assert.equal(digest(declaration), checkpoint.contract.digest);
  assert.equal(digest(readFileSync(checkpoint.contract.decisionPath)), checkpoint.contract.decisionDigest);
  // ADR-0028 records the lock at its observed base, not a perpetual tooling pin.
  // Authenticate those bytes while retaining the same production workspace graph.
  const historicalLockBytes = execFileSync("git", ["show",
    `${checkpoint.evidence.base}:pnpm-lock.yaml`]);
  assert.equal(digest(historicalLockBytes), checkpoint.evidence.lockDigest);
  const historicalImporters = parse(historicalLockBytes.toString("utf8")).importers;
  const currentImporters = parse(readFileSync("pnpm-lock.yaml", "utf8")).importers;
  const leafRoots = presentLeafRoots();
  assert.deepEqual(Object.keys(currentImporters).sort(), [
    ...Object.keys(historicalImporters), ...leafRoots,
  ].sort());
  for (const leaf of LEAF_PACKAGES.filter(leaf => leafRoots.includes(leaf.root))) {
    assert.deepEqual(currentImporters[leaf.root], expectedLeafImporter(leaf),
      `the separately decided leaf package ${leaf.root} adds only the peer links of its row`);
  }
  for (const [path, importer] of Object.entries(historicalImporters)) {
    for (const field of ["dependencies", "optionalDependencies"]) {
      assert.deepEqual(currentImporters[path][field], importer[field], `${path}:${field}`);
    }
  }
  const cmsPath = checkpoint.evidence.cms.path;
  const historicalCms = execFileSync("git", ["show", `${checkpoint.evidence.base}:${cmsPath}`]);
  assert.equal(digest(historicalCms), checkpoint.evidence.cms.digest,
    "C0 retains the CMS bytes observed at its base");
  // Preserve the reviewed subscription-custody predecessor as well as the
  // publication successor; neither promotes a historical C0 observation.
  assert.equal(digest(readFileSync("architecture/sdk-growth/evidence/cms-guidance-subscriptions-20261124/common-assembly.txt")),
    "sha256:ef5044eef1da7a01f3ca40323cd17d9f2597fc22b5abb905c7c77e5318b408d7");
  assert.equal(digest(readFileSync("architecture/sdk-growth/evidence/cms-guidance-lifecycle-release-20261203/common-assembly.txt")),
    "sha256:c54d74ee921f892c0982c7551402e4dcc9b17b5ec10e0d8e5ea191b8756df7e3");
  const currentCms = readFileSync(cmsPath);
  assert.equal(digest(readFileSync("architecture/sdk-growth/evidence/cms-guidance-candidate-bounds-20261213/common-assembly.txt")),
    "sha256:10ab5f59997da8163b24fdab534d73782ef3bfe0af6365f110f99ad1b8a2de4c");
  assert.equal(digest(readFileSync("architecture/sdk-growth/evidence/cms-guidance-scope-preflight-20261214/common-assembly.txt")),
    "sha256:2fd49347b46b6b32c57cf3c04021c66116bbfd21311ef7491e38601918920317");
  assert.equal(digest(readFileSync("architecture/sdk-growth/evidence/cms-guidance-native-smoke-inputs-20261228/common-assembly.txt")),
    "sha256:71911b822e9de8ec3124bf53151429a84e48b39f999bcf390bbc75e898ae6f2f");
  assert.equal(digest(readFileSync("architecture/sdk-growth/evidence/cms-guidance-capability-unions-20270101/common-assembly.txt")), digest(currentCms));
  assert.equal(digest(currentCms),
    "sha256:3b2b25674363859371f102a3a16a2dba7192e4eab5c96343671290b8b0b99096",
    "the current CMS successor must match its separately reviewed bytes");
  // Package versions are observations at the evidence base; later releases move the working tree.
  for (const [name, version] of Object.entries(checkpoint.evidence.packages)) {
    const observed = execFileSync("git", ["show", `${checkpoint.evidence.base}:packages/${name}/package.json`],
      { encoding: "utf8" });
    assert.equal(JSON.parse(observed).version, version);
  }
});

test("C0 preserves rejecting runtime package admission until K1", async () => {
  assert.equal(existsSync("packages/ownership"), false);
  const inventory = await packageManifestInventory(["packages/ownership/package.json"], {
    readPackageManifest: async () => ({ name: "@get-modular/ownership", private: true }),
  });
  assert.deepEqual(packageIdentityViolations(inventory), ["packages/ownership/package.json"]);
  const policy = parse(readFileSync("architecture/foundation/source-dependencies.yaml", "utf8"));
  assert.equal(policy.schemaVersion, 3);
  assert.equal(policy.rootPackage, true);
  assert.deepEqual(policy.packageRoots, [
    "packages/assembly", "packages/core", ...presentLeafRoots(),
  ].sort());
  for (const boundary of policy.boundaries.filter(b => b.dependencyMode !== "development")) {
    assert.equal(boundary.allow.packages.includes("@get-modular/ownership"), false);
  }
});

test("pseudo-contract has one closed synchronous surface without resource callbacks", async () => {
  const { source, diagnostics } = await parseTypeScript("contract.d.ts", declaration);
  assert.deepEqual(diagnostics, []);
  const interfaces = source.statements.filter(ts.isInterfaceDeclaration);
  const scope = interfaces.find(node => node.name.text === "OwnershipScope");
  assert.deepEqual(scope.members.map(member => member.name.text), [
    "reserve", "fulfill", "reject", "transfer", "seal", "beginCleanup", "settleCleanup", "snapshot",
  ]);
  assert.equal(scope.members.find(member => member.name.text === "transfer").parameters.length, 1);
  function inspect(node) {
    assert.equal(ts.isImportDeclaration(node) || ts.isImportTypeNode(node), false);
    assert.equal(ts.isFunctionTypeNode(node), false, "no callback types");
    if (ts.isTypeReferenceNode(node)) assert.notEqual(node.typeName.getText(source), "Promise");
    node.forEachChild(inspect);
  }
  inspect(source);
});

test("declarations reject forged identities, callbacks, unsafe settlement and live snapshots", () => {
  const temp = mkdtempSync(join(tmpdir(), "gm-ownership-contract-"));
  try {
    writeFileSync(join(temp, "contract.d.ts"), declaration);
    writeFileSync(join(temp, "consumer.ts"), `
import { createOwnershipScope, type OwnershipTicket, type CleanupClaim } from "./contract.js";
const scope = createOwnershipScope();
const reserved = scope.reserve();
if (reserved.ok) {
  scope.fulfill(reserved.value);
  const cleanup = scope.beginCleanup(reserved.value);
  if (cleanup.ok) {
    scope.settleCleanup(cleanup.value, "unresolved");
    scope.settleCleanup(cleanup.value, "retry-safe");
    // @ts-expect-error An observer deadline is not raw settlement.
    scope.settleCleanup(cleanup.value, "timeout");
  }
  // @ts-expect-error Transfer never invokes a receiver callback.
  scope.transfer(reserved.value, () => {});
  // @ts-expect-error An acquisition ticket is not a cleanup claim.
  scope.settleCleanup(reserved.value, "released");
}
// @ts-expect-error Tickets cannot be structurally manufactured.
const ticket: OwnershipTicket = {};
// @ts-expect-error Claims are not numeric attempt IDs.
const claim: CleanupClaim = 1;
const snapshot = scope.snapshot();
// @ts-expect-error Counts are immutable.
snapshot.counts.owned = 0;
// @ts-expect-error Snapshots carry no resource capabilities.
snapshot.dispose();
scope.seal();
`);
    writeFileSync(join(temp, "tsconfig.json"), JSON.stringify({
      compilerOptions: {
        noEmit: true, strict: true, skipLibCheck: false,
        module: "NodeNext", target: "ES2022", types: [],
      },
      files: ["consumer.ts"],
    }));
    for (const { path: compiler } of supportedCompilers()) {
      execFileSync(process.execPath, [compiler,
        "--project", join(temp, "tsconfig.json")], { cwd: temp, stdio: "pipe" });
    }
  } finally { rmSync(temp, { recursive: true, force: true }); }
});

// Operator input is supplied for C0 reconciliation, not shipped in source clones.
// An explicitly supplied path must exist; ordinary clones report absent input as skipped.
const planPath = process.env.GM_C0_PLAN_PATH
  ?? ".codex-inputs/sdk-and-owned-lifetime-implementation-plan.md";
test("canonical plan bytes match the reviewed identity independently of the checkpoint", {
  skip: !process.env.GM_C0_PLAN_PATH && !existsSync(planPath)
    ? "C0 operator plan input unavailable in this source clone" : false,
}, () => {
  const bytes = readFileSync(planPath);
  assert.equal(digest(bytes), "sha256:e025978dcf3cfac12b7795fa3aafc96f06838620e124df4cc091ebee45352864");
});

for (const [label, mutate] of [
  ["stale GM revision", c => { c.evidence.base = "669a750d8db451e04f075cdeb36576c6606fba6e"; }],
  ["zero GM revision", c => { c.evidence.base = "0".repeat(40); }],
  ["stale AR revision", c => { c.evidence.ar.revision = "527d5fe93bfb02bde287beae2b9f7bfb44ba1988"; }],
  ["zero AR revision", c => { c.evidence.ar.revision = "0".repeat(40); }],
  ["altered source digest", c => { c.evidence.ar.candidateSites[0].digest = "sha256:" + "1".repeat(64); }],
  ["altered CMS digest", c => { c.evidence.cms.digest = "sha256:" + "1".repeat(64); }],
  ["altered retained CMS digest", c => { c.evidence.ar.activeStandard.sha256 = "1".repeat(64); }],
  ["altered profile digest", c => { c.evidence.ar.profile.digest = "sha256:" + "1".repeat(64); }],
  ["duplicate path with different digest", c => { c.evidence.ar.candidateSites[1].path = c.evidence.ar.candidateSites[0].path; }],
]) {
  test(`frozen C0 evidence rejects ${label}`, () => {
    const candidate = structuredClone(checkpoint);
    mutate(candidate);
    assert.equal(validate(candidate), false);
  });
}
