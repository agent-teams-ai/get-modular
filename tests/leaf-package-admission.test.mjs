import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { validateLeafPackageAdmission } from "../architecture/checks/leaf-package-admission.mjs";
import {
  assertLeafPackageTable, expectedLeafExports, expectedLeafImporter, expectedPeerDependencies, expectedPeerDependenciesMeta,
  LEAF_PACKAGES,
  leafBuildOutputs, leafEntrySources, leafFiles, leafImportDependencies, leafImportPeers, leafManifestPath, leafPackageById, leafSubpaths, PRIVATE_CANDIDATE,
  PUBLIC, PUBLIC_PUBLISH_CONFIG, publicRepository,
} from "../architecture/checks/leaf-packages.ts";

const registryPath = "architecture/decisions/accepted-decisions.json";
const sha256 = bytes => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const sdkGrowthStatus = JSON.parse(await readFile("architecture/sdk-growth/status.json"));
const substantiveSource = "export function createKernel() { return { generation: 1 }; }\n";

// A synthetic second row proves that every rule below follows the table rather
// than one package name. Its decision exists only in this fixture.
const exampleDecision = Buffer.from("# ADR-9999: Admit an example leaf\n");
const exampleLeaf = Object.freeze({
  id: "example-leaf",
  name: "@get-modular/example-leaf",
  root: "packages/example-leaf",
  publication: "private-candidate",
  version: /^0\.1\.0$/u,
  decision: Object.freeze({
    id: "ADR-9999",
    path: "docs/decisions/9999-admit-an-example-leaf.md",
    fileDigest: sha256(exampleDecision),
    immutableDigest: `sha256:${"a".repeat(64)}`,
  }),
  extension: Object.freeze({ id: "example", authority: "docs/decisions/9999-admit-an-example-leaf.md" }),
  requiredTests: Object.freeze(["packages/example-leaf/tests/example.test.mjs"]),
  commands: Object.freeze({
    "example:test": "node --test packages/example-leaf/tests/example.test.mjs",
    "example:check": "node architecture/tooling/runtime/command.ts run example:test",
  }),
  gate: "example:check",
});
// A synthetic public row keeps the public class rules table-driven as well.
const examplePublicDecision = Buffer.from("# ADR-9998: Admit an example public leaf\n");
const examplePublic = Object.freeze({
  ...exampleLeaf,
  id: "example-public",
  name: "@get-modular/example-public",
  root: "packages/example-public",
  publication: PUBLIC,
  version: /^0\.\d+\.\d+$/u,
  decision: Object.freeze({
    id: "ADR-9998",
    path: "docs/decisions/9998-admit-an-example-public-leaf.md",
    fileDigest: sha256(examplePublicDecision),
    immutableDigest: `sha256:${"b".repeat(64)}`,
  }),
  extension: Object.freeze({ id: "example-public", authority: "docs/decisions/9998-admit-an-example-public-leaf.md" }),
  requiredTests: Object.freeze(["packages/example-public/tests/example.test.mjs"]),
  commands: Object.freeze({
    "example-public:test": "node --test packages/example-public/tests/example.test.mjs",
    "example-public:check": "node architecture/tooling/runtime/command.ts run example-public:test",
  }),
  gate: "example-public:check",
});
// A synthetic public row with declared peers: Core, Assembly and an earlier public row.
const examplePeerDecision = Buffer.from("# ADR-9997: Admit an example public leaf with peers\n");
const examplePeer = Object.freeze({
  ...examplePublic,
  id: "example-peer",
  name: "@get-modular/example-peer",
  root: "packages/example-peer",
  decision: Object.freeze({
    id: "ADR-9997",
    path: "docs/decisions/9997-admit-an-example-public-leaf-with-peers.md",
    fileDigest: sha256(examplePeerDecision),
    immutableDigest: `sha256:${"c".repeat(64)}`,
  }),
  extension: Object.freeze({
    id: "example-peer", authority: "docs/decisions/9997-admit-an-example-public-leaf-with-peers.md",
  }),
  peers: Object.freeze(["@get-modular/core", "@get-modular/assembly", "@get-modular/example-public"]),
  requiredTests: Object.freeze(["packages/example-peer/tests/example.test.mjs"]),
  commands: Object.freeze({
    "example-peer:test": "node --test packages/example-peer/tests/example.test.mjs",
    "example-peer:check": "node architecture/tooling/runtime/command.ts run example-peer:test",
  }),
  gate: "example-peer:check",
});
const ROWS = Object.freeze([...LEAF_PACKAGES, exampleLeaf, examplePublic, examplePeer]);

const realRegistry = JSON.parse(await readFile(registryPath));
const registry = Buffer.from(JSON.stringify({ ...realRegistry, decisions: [
  ...realRegistry.decisions,
  { id: "ADR-9999", path: exampleLeaf.decision.path, immutableDigest: exampleLeaf.decision.immutableDigest },
  { id: "ADR-9998", path: examplePublic.decision.path, immutableDigest: examplePublic.decision.immutableDigest },
  { id: "ADR-9997", path: examplePeer.decision.path, immutableDigest: examplePeer.decision.immutableDigest },
] }));
const decisions = new Map([
  ...await Promise.all(LEAF_PACKAGES.map(async leaf =>
    [leaf.decision.path, await readFile(leaf.decision.path)])),
  [exampleLeaf.decision.path, exampleDecision],
  [examplePublic.decision.path, examplePublicDecision],
  [examplePeer.decision.path, examplePeerDecision],
]);
const rootExport = () => ({ ".": {
  import: { types: "./dist/index.d.ts", default: "./dist/index.js" },
  default: "./dist/index.js",
} });
// The valid manifest of each publication class.
const manifestFor = leaf => leaf.publication === PUBLIC
  ? {
    name: leaf.name, type: "module", exports: leaf.id === "observation" || leaf.id === "effect" ? twoEntryExports() : rootExport(),
    files: leafFiles(leaf),
    publishConfig: { ...PUBLIC_PUBLISH_CONFIG }, repository: publicRepository(leaf),
    ...leaf.cli === undefined ? {} : { bin: leaf.cli.bin, dependencies: leaf.cli.dependencies },
    ...expectedPeerDependencies(leaf) === undefined ? {} : { peerDependencies: expectedPeerDependencies(leaf) },
    ...expectedPeerDependenciesMeta(leaf) === undefined ? {} : { peerDependenciesMeta: expectedPeerDependenciesMeta(leaf) },
  }
  : { name: leaf.name, private: true, type: "module", exports: rootExport(), files: ["dist", "README.md", "LICENSE"] };

// Every way a manifest can differ from the peers its row declares.
const peerChanges = leaf => {
  const expected = expectedPeerDependencies(leaf) ?? {};
  const names = Object.keys(expected);
  return [
    { peerDependencies: { ...expected, "@get-modular/extra": "workspace:^" } },
    { peerDependencies: Object.fromEntries([...names, "@get-modular/core"].map(name => [name, "^0.3.0"])) },
    { peerDependencies: Object.fromEntries([...names, "@get-modular/core"].map(name => [name, "workspace:*"])) },
    { peerDependenciesMeta: { "@get-modular/core": { optional: true } } },
    ...names.map(name => ({ peerDependencies: Object.fromEntries(
      names.filter(other => other !== name).map(other => [other, "workspace:^"])) })),
    ...names.length === 0 ? [] : [{ peerDependencies: undefined }],
  ];
};

function fixture(leaf) {
  const files = new Map([[registryPath, registry], ...decisions]);
  const sourcePath = `${leaf.root}/src/index.ts`;
  const sources = new Map([[sourcePath, substantiveSource]]);
  const admitted = [leafManifestPath(leaf), sourcePath, ...leaf.requiredTests];
  if (leaf.id === "observation" || leaf.id === "effect") {
    const testingPath = `${leaf.root}/src/testing.ts`;
    sources.set(testingPath, "export {};\n");
    admitted.splice(2, 0, testingPath);
  }
  const input = {
    productionArtifacts: ["packages/core/package.json", ...admitted],
    readBytes: async path => files.get(path),
    readPackageManifest: async () => manifestFor(leaf),
    readProductionSource: async path => sources.get(path),
    packageJson: { scripts: {
      ...leaf.commands, check: `node architecture/tooling/runtime/command.ts run ${leaf.gate}`, "check:fast": `node architecture/tooling/runtime/command.ts run ${leaf.gate}`,
    } },
    sdkGrowthStatus: structuredClone(sdkGrowthStatus),
    leaves: ROWS,
  };
  return { files, sources, input, sourcePath, admitted };
}

const twoEntryExports = () => ({
  ".": {
    import: { types: "./dist/index.d.ts", default: "./dist/index.js" },
    default: "./dist/index.js",
  },
  "./testing": {
    import: { types: "./dist/testing.d.ts", default: "./dist/testing.js" },
    default: "./dist/testing.js",
  },
});

test("T95 T96 [P1] row subpaths name exact sources, carriers and build outputs", () => {
  assert.deepEqual(leafSubpaths(examplePublic), ["."]);
  assert.deepEqual(expectedLeafExports(examplePublic), rootExport());
  assert.deepEqual(leafEntrySources(examplePublic), ["packages/example-public/src/index.ts"]);
  assert.deepEqual(leafBuildOutputs(examplePublic), ["dist/index.js", "dist/index.d.ts"]);
  const row = { ...examplePublic, subpaths: [".", "./testing"] };
  assert.deepEqual(expectedLeafExports(row), twoEntryExports());
  assert.deepEqual(leafEntrySources(row), [
    "packages/example-public/src/index.ts", "packages/example-public/src/testing.ts",
  ]);
  assert.deepEqual(leafBuildOutputs(row), [
    "dist/index.js", "dist/index.d.ts", "dist/testing.js", "dist/testing.d.ts",
  ]);
});

test("T95 [P1] only explicit valid public subpaths can extend a row", () => {
  for (const subpaths of [null, ".", [], ["./testing"], [".", "."], [".", "./index"],
    [".", "./testing", "./testing"], [".", 3], [".", "./Testing"], [".", "./deep/path"],
    [".", "./../outside"], [".", "./*"], [".", "testing"], [".", ,]]) {
    assert.throws(() => assertLeafPackageTable([...LEAF_PACKAGES, { ...examplePublic, subpaths }]),
      /LEAF_PACKAGE_TABLE_INVALID: example-public: subpaths$/u);
  }
  assert.throws(() => assertLeafPackageTable([...LEAF_PACKAGES, { ...exampleLeaf, subpaths: ["."] }]),
    /LEAF_PACKAGE_TABLE_INVALID: example-leaf: subpaths$/u);
  assert.doesNotThrow(() => assertLeafPackageTable([
    ...LEAF_PACKAGES, { ...examplePublic, subpaths: [".", "./testing"] },
  ]));
});

test("T95 T98 [P1] a synthetic two-entry row requires both exports and both source entries", async () => {
  const row = { ...examplePublic, subpaths: [".", "./testing"] };
  const { input, sources } = fixture(row);
  input.leaves = ROWS.map(leaf => leaf.id === row.id ? row : leaf);
  const entry = "packages/example-public/src/testing.ts";
  input.productionArtifacts.push(entry);
  sources.set(entry, "export function inspect() { return 1; }\n");
  input.readPackageManifest = async () => ({ ...manifestFor(row), exports: twoEntryExports() });
  await validateLeafPackageAdmission(input);
  input.productionArtifacts.pop();
  await assert.rejects(validateLeafPackageAdmission(input), /requires src\/testing.ts/u);
  input.productionArtifacts.push(entry);
  for (const exports of [rootExport(), { "./testing": twoEntryExports()["./testing"] },
    { ...twoEntryExports(), "./internal": twoEntryExports()["./testing"] }]) {
    input.readPackageManifest = async () => ({ ...manifestFor(row), exports });
    await assert.rejects(validateLeafPackageAdmission(input), /exactly its row's ESM export subpaths/u);
  }
});

// The table carries the reviewed candidate chain, so editing a row is the
// only way to change it and that edit has to change this pin too.
test("the lifecycle-kernel row keeps its reviewed tests and command chain", () => {
  const kernel = leafPackageById("lifecycle-kernel");
  assert.equal(kernel.publication, "public");
  assert.equal(String(kernel.version), "/^0\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)$/u");
  assert.deepEqual(kernel.requiredTests, [
    "packages/lifecycle-kernel/tests/kernel.test.mjs",
    "packages/lifecycle-kernel/tests/packed-root.test.mjs",
  ]);
  assert.deepEqual(kernel.commands, {
    "lifecycle:build": "node architecture/tooling/build-leaf-package.ts lifecycle-kernel",
    "lifecycle:typecheck":
      "node node_modules/typescript/bin/tsc -p packages/lifecycle-kernel/tsconfig.json --noEmit"
      + " && node architecture/tooling/test-assembly-types.mjs --projects packages/lifecycle-kernel/tsconfig.types.json"
      + " packages/lifecycle-kernel/tsconfig.types.bundler.json",
    "lifecycle:test": "node --test packages/lifecycle-kernel/tests/kernel.test.mjs",
    "lifecycle:pack": "node --test packages/lifecycle-kernel/tests/packed-root.test.mjs",
    "lifecycle:check":
      "node architecture/tooling/runtime/command.ts run lifecycle:build && node architecture/tooling/runtime/command.ts run lifecycle:typecheck && node architecture/tooling/runtime/command.ts run lifecycle:test && node architecture/tooling/runtime/command.ts run lifecycle:pack",
  });
  assert.equal(kernel.gate, "lifecycle:check");
});

// ADR-0030 admits the public row; a release changes only its version within 0.x.
test("the resources row keeps its reviewed public class, tests and command chain", () => {
  const resources = leafPackageById("resources");
  assert.equal(resources.publication, PUBLIC);
  assert.equal(String(resources.version), "/^0\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)$/u");
  assert.deepEqual(resources.requiredTests, [
    "packages/resources/tests/scope.test.mjs",
    "packages/resources/tests/close-reentrancy.test.ts",
    "packages/resources/tests/closed-child-retention.test.ts",
    "packages/resources/tests/packed-root.test.mjs",
  ]);
  assert.deepEqual(Object.keys(resources.commands),
    ["resources:build", "resources:typecheck", "resources:test", "resources:pack", "resources:check"]);
  assert.equal(resources.commands["resources:typecheck"],
    "node node_modules/typescript/bin/tsc -p packages/resources/tsconfig.json --noEmit"
    + " && node architecture/tooling/test-assembly-types.mjs --projects packages/resources/tsconfig.types.json"
    + " packages/resources/tsconfig.types.bundler.json packages/resources/tsconfig.test-tooling.json");
  assert.match(resources.commands["resources:test"], /tests\/resources\/assembly-scope\.test\.mjs/u);
  assert.equal(resources.gate, "resources:check");
  for (const version of ["0.0.0", "0.1.0", "0.12.3"]) assert.match(version, resources.version);
  for (const version of ["1.0.0", "0.1", "0.1.0-rc.1", "0.01.0"]) assert.doesNotMatch(version, resources.version);
});

// ADR-0033 admits the public row with declared peers; a release changes only its version within 0.x.
test("the conformance row keeps its reviewed peers, tests and command chain", () => {
  const conformance = leafPackageById("conformance");
  assert.equal(conformance.publication, PUBLIC);
  assert.equal(String(conformance.version), "/^0\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)$/u");
  assert.deepEqual(conformance.peers, ["@get-modular/assembly", "@get-modular/core", "@get-modular/resources"]);
  assert.deepEqual(expectedPeerDependencies(conformance), {
    "@get-modular/assembly": "workspace:^", "@get-modular/core": "workspace:^", "@get-modular/resources": "workspace:^",
  });
  assert.deepEqual(conformance.requiredTests, [
    "packages/conformance/tests/conformance.test.mjs",
    "packages/conformance/tests/packed-root.test.mjs",
  ]);
  assert.deepEqual(Object.keys(conformance.commands), [
    "conformance:build", "conformance:typecheck", "conformance:test", "conformance:pack", "conformance:check",
  ]);
  assert.equal(conformance.commands["conformance:typecheck"],
    "node node_modules/typescript/bin/tsc -p packages/conformance/tsconfig.json --noEmit"
    + " && node architecture/tooling/test-assembly-types.mjs --projects packages/conformance/tsconfig.types.json"
    + " packages/conformance/tsconfig.types.bundler.json");
  assert.equal(conformance.commands["conformance:test"], "node --test packages/conformance/tests/conformance.test.mjs");
  assert.equal(conformance.gate, "conformance:check");
  // The gate order follows the row order, so the peer it depends on is checked first.
  const names = LEAF_PACKAGES.map(leaf => leaf.id);
  assert.ok(names.indexOf("resources") < names.indexOf("conformance"));
});

test("a root outside the table stays rejected", async () => {
  const { input } = fixture(exampleLeaf);
  await assert.rejects(validateLeafPackageAdmission({ ...input, leaves: LEAF_PACKAGES }),
    /unknown or differently named production root: packages\/example-leaf\//u);
});

test("the observation row binds the reviewed peer, two entries and complete gate", () => {
  const observation = leafPackageById("observation");
  assert.equal(observation.publication, PUBLIC);
  assert.deepEqual(observation.peers, ["@get-modular/resources"]);
  assert.deepEqual(observation.subpaths, [".", "./testing"]);
  assert.deepEqual(LEAF_PACKAGES.filter(leaf => leaf.subpaths !== undefined).map(leaf => leaf.id), ["observation", "effect"]);
  assert.deepEqual(expectedLeafExports(observation), twoEntryExports());
  assert.deepEqual(observation.requiredTests, [
    "packages/observation/tests/store.test.mjs", "packages/observation/tests/deep-values.test.ts",
    "packages/observation/tests/guards.test.mjs",
    "packages/observation/tests/mutations.test.mjs", "packages/observation/tests/writer-gate.test.ts",
    "packages/observation/tests/packed-root.test.mjs",
  ]);
  assert.deepEqual(Object.keys(observation.commands), [
    "observation:build", "observation:typecheck", "observation:test", "observation:evidence",
    "observation:pack", "observation:check",
  ]);
  assert.match(observation.commands["observation:typecheck"],
    /test-assembly-types\.mjs --projects packages\/observation\/tsconfig\.types\.json packages\/observation\/tsconfig\.types\.bundler\.json/u);
  assert.match(observation.commands["observation:test"], /tests\/observation\/assembly-integration\.test\.mjs/u);
  assert.match(observation.commands["observation:test"], /tests\/observation\/readme-examples\.test\.mjs/u);
  assert.match(observation.commands["observation:test"], /tests\/observation\/native-process\.test\.ts/u);
  assert.equal(observation.gate, "observation:check");
  assert.ok(LEAF_PACKAGES.indexOf(leafPackageById("resources")) < LEAF_PACKAGES.indexOf(observation));
  for (const version of ["0.0.0", "0.1.0", "0.12.3"]) assert.match(version, observation.version);
  for (const version of ["1.0.0", "0.1", "0.1.0-rc.1"]) assert.doesNotMatch(version, observation.version);
});

// A malformed row would weaken every check that reads the table, so the table
// rejects it on load and admission rejects it when rows are supplied directly.
test("the table rejects rows that would admit less than their decision requires", async () => {
  assert.doesNotThrow(() => assertLeafPackageTable(ROWS));
  for (const [problem, change] of [
    ["id", { id: "core", root: "packages/core", name: "@get-modular/core" }],
    ["id", { id: "lifecycle-kernel" }],
    ["root", { root: "packages/example-copy" }],
    ["root", { name: "@get-modular/example-copy" }],
    ["publication", { publication: "internal" }],
    ["publication", { publication: undefined }],
    ["version", { version: /.*/u }],
    ["version", { version: /0\.1\.0/u }],
    ["version", { version: /^0\.1\.0$/gu }],
    ["version", { version: /^0\.1\.0$/mu }],
    ["version", { version: "0.1.0" }],
    ["decision", { decision: LEAF_PACKAGES[0].decision }],
    ["decision", { decision: { ...exampleLeaf.decision, path: LEAF_PACKAGES[0].decision.path } }],
    ["extension", { extension: { id: "example", authority: "docs/decisions/0001-other.md" } }],
    ["commands", { commands: { "example:check": "node -e 0" } }],
    ["commands", { gate: "governance:check",
      commands: { "governance:check": "node architecture/checks/governance.mjs" } }],
    ["commands", { commands: { ...exampleLeaf.commands, "example:check": "node architecture/tooling/runtime/command.ts run example:test && echo ok" } }],
    ["commands", { commands: { "example:test": exampleLeaf.commands["example:test"],
      "governance:test": "node --test tests/governance.test.mjs",
      "example:check": "node architecture/tooling/runtime/command.ts run example:test && node architecture/tooling/runtime/command.ts run governance:test" } }],
    ["requiredTests", { requiredTests: [] }],
    ["requiredTests", { requiredTests: [...exampleLeaf.requiredTests, `${exampleLeaf.root}/tests/other.test.mjs`] }],
    ...[LEAF_PACKAGES[0].requiredTests[0], `${exampleLeaf.root}/tests/../../core/tests/x.test.mjs`]
      .map(path => ["requiredTests", { requiredTests: [path], commands: {
        "example:test": `node --test ${path}`, "example:check": "node architecture/tooling/runtime/command.ts run example:test",
      } }]),
  ]) {
    const row = { ...exampleLeaf, ...change };
    const pattern = new RegExp(`LEAF_PACKAGE_TABLE_INVALID: ${row.id}: ${problem}$`, "u");
    assert.throws(() => assertLeafPackageTable([...LEAF_PACKAGES, row]), pattern,
      `${problem}: ${JSON.stringify(change)}`);
    await assert.rejects(validateLeafPackageAdmission({
      ...fixture(exampleLeaf).input, leaves: [...LEAF_PACKAGES, row],
    }), pattern);
  }
});

// Peers belong to public rows only and name Core, Assembly or an earlier public row.
test("the table rejects peers that are not Core, Assembly or an earlier public row", async () => {
  assert.doesNotThrow(() => assertLeafPackageTable([...LEAF_PACKAGES, examplePublic, examplePeer]));
  const later = { ...examplePeer, peers: ["@get-modular/example-later"] };
  const laterRow = { ...examplePublic, id: "example-later", name: "@get-modular/example-later",
    root: "packages/example-later", decision: { ...examplePublic.decision, id: "ADR-9996",
      path: "docs/decisions/9996-later.md" },
    extension: { id: "example-later", authority: "docs/decisions/9996-later.md" },
    requiredTests: ["packages/example-later/tests/example.test.mjs"],
    commands: { "example-later:test": "node --test packages/example-later/tests/example.test.mjs",
      "example-later:check": "node architecture/tooling/runtime/command.ts run example-later:test" },
    gate: "example-later:check" };
  for (const [label, rows] of [
    ["a peer on a private candidate", [...LEAF_PACKAGES, { ...exampleLeaf, peers: ["@get-modular/core"] }]],
    ["a peer on a later row", [...LEAF_PACKAGES, later, laterRow]],
    ["a peer on a private earlier row", [...LEAF_PACKAGES.map(leaf => leaf.id === "lifecycle-kernel"
      ? { ...leaf, publication: "private-candidate" } : leaf), { ...examplePeer, peers: ["@get-modular/lifecycle-kernel"] }]],
    ["an unknown peer", [...LEAF_PACKAGES, { ...examplePeer, peers: ["@get-modular/unknown"] }]],
    ["a peer on itself", [...LEAF_PACKAGES, { ...examplePeer, peers: [examplePeer.name] }]],
    ["a foreign peer", [...LEAF_PACKAGES, { ...examplePeer, peers: ["@example/other"] }]],
    ["a repeated peer", [...LEAF_PACKAGES, { ...examplePeer, peers: ["@get-modular/core", "@get-modular/core"] }]],
    ["an empty peer list", [...LEAF_PACKAGES, { ...examplePeer, peers: [] }]],
    ["a non-array peer list", [...LEAF_PACKAGES, { ...examplePeer, peers: "@get-modular/core" }]],
  ]) {
    assert.throws(() => assertLeafPackageTable(rows), /LEAF_PACKAGE_TABLE_INVALID: example-[a-z]+: peers$/u, label);
  }
});

test("declared peers fix the manifest peers and the lock importer of a row", () => {
  assert.equal(expectedPeerDependencies(exampleLeaf), undefined);
  assert.deepEqual(expectedLeafImporter(exampleLeaf), {});
  assert.deepEqual(expectedPeerDependencies(examplePeer), {
    "@get-modular/assembly": "workspace:^", "@get-modular/core": "workspace:^",
    "@get-modular/example-public": "workspace:^",
  });
  assert.deepEqual(expectedLeafImporter(examplePeer), { dependencies: {
    "@get-modular/assembly": { specifier: "workspace:^", version: "link:../assembly" },
    "@get-modular/core": { specifier: "workspace:^", version: "link:../core" },
    "@get-modular/example-public": { specifier: "workspace:^", version: "link:../example-public" },
  } });
});

// Two implemented rows are each validated, and Core cannot import the second.
test("every implemented row is admitted and guarded at once", async () => {
  const rows = ROWS.map(leaf => fixture(leaf));
  const sources = new Map(rows.flatMap(row => [...row.sources]));
  const input = {
    ...rows[0].input,
    productionArtifacts: ["packages/core/package.json", ...rows.flatMap(row => row.admitted)],
    readPackageManifest: async path => {
      const leaf = ROWS.find(row => leafManifestPath(row) === path);
      return manifestFor(leaf);
    },
    readProductionSource: async path => sources.get(path),
    packageJson: { scripts: Object.assign({}, ...ROWS.map(leaf => leaf.commands), {
      check: ROWS.map(leaf => `node architecture/tooling/runtime/command.ts run ${leaf.gate}`).join(" && "),
      "check:fast": ROWS.map(leaf => `node architecture/tooling/runtime/command.ts run ${leaf.gate}`).join(" && "),
    }) },
  };
  assert.deepEqual(await validateLeafPackageAdmission(input), rows.flatMap(row => row.admitted));
  for (const leaf of ROWS) {
    input.productionArtifacts.push("packages/core/src/consumer.ts");
    sources.set("packages/core/src/consumer.ts", `import type { Lease } from "${leaf.name}";\n`);
    await assert.rejects(validateLeafPackageAdmission(input),
      new RegExp(`must not import the leaf package ${leaf.name}`, "u"));
    input.productionArtifacts.pop();
    const { scripts } = input.packageJson;
    const gate = scripts[leaf.gate];
    scripts[leaf.gate] = "echo ok";
    await assert.rejects(validateLeafPackageAdmission(input), new RegExp(`non-no-op ${leaf.gate}`, "u"));
    scripts[leaf.gate] = gate;
  }
});

for (const leaf of ROWS) {
  const decisionId = leaf.decision.id;

  test(`${leaf.id}: the decision is authenticated while no root exists`, async () => {
    const { input } = fixture(leaf);
    input.productionArtifacts = ["packages/core/package.json"];
    assert.deepEqual(await validateLeafPackageAdmission(input), []);
  });

  test(`${leaf.id}: the exact decision and registry cannot independently authorize a different policy`, async () => {
    const { files, input } = fixture(leaf);
    const decision = files.get(leaf.decision.path);
    files.set(leaf.decision.path, Buffer.from(decision.toString("utf8") + "\n"));
    await assert.rejects(validateLeafPackageAdmission(input),
      new RegExp(`exact accepted ${decisionId} bytes`, "u"));
    files.set(leaf.decision.path, decision);
    const changed = JSON.parse(registry);
    changed.decisions.find(entry => entry.id === decisionId).immutableDigest =
      "sha256:" + "0".repeat(64);
    files.set(registryPath, Buffer.from(JSON.stringify(changed)));
    await assert.rejects(validateLeafPackageAdmission(input),
      new RegExp(`exact registered ${decisionId}`, "u"));
  });

  test(`${leaf.id}: the root, manifest and executable source are required together`, async () => {
    const { input, sources, sourcePath, admitted } = fixture(leaf);
    assert.deepEqual(await validateLeafPackageAdmission(input), admitted);
    const missingManifest = { ...input, productionArtifacts: [sourcePath] };
    await assert.rejects(validateLeafPackageAdmission(missingManifest), /package root manifest/u);
    const missingSource = { ...input, productionArtifacts: [leafManifestPath(leaf)] };
    await assert.rejects(validateLeafPackageAdmission(missingSource), /src\/index.ts/u);
    for (const required of leaf.requiredTests) {
      const missingTest = { ...input, productionArtifacts: input.productionArtifacts.filter(
        path => path !== required,
      ) };
      await assert.rejects(validateLeafPackageAdmission(missingTest), /requires a real test/u);
    }
    sources.set(sourcePath, "export {};\n");
    await assert.rejects(validateLeafPackageAdmission(input), /substantive executable source/u);
    sources.set(sourcePath, "export function createKernel() { ; debugger; }\n");
    await assert.rejects(validateLeafPackageAdmission(input), /substantive executable source/u);
    sources.set(sourcePath, "export const createKernel = function () { return {}; };\n");
    assert.deepEqual(await validateLeafPackageAdmission(input), admitted);
    sources.set(sourcePath, "  \n");
    await assert.rejects(validateLeafPackageAdmission(input), /cannot be empty/u);
  });

  test(`${leaf.id}: unknown, differently named and nested package roots remain rejected`, async () => {
    const { input } = fixture(leaf);
    input.productionArtifacts.push(`packages/${leaf.id}-copy/src/index.ts`);
    await assert.rejects(validateLeafPackageAdmission(input), /unknown or differently named/u);
    input.productionArtifacts.pop();
    input.productionArtifacts.push(`${leaf.root}/src/nested/package.json`);
    await assert.rejects(validateLeafPackageAdmission(input), /nested manifests/u);
    input.productionArtifacts.pop();
    input.readPackageManifest = async () => ({ ...manifestFor(leaf), name: `${leaf.name}-copy` });
    await assert.rejects(validateLeafPackageAdmission(input), /exact package identity/u);
  });

  test(`${leaf.id}: untracked build output and Core or Assembly imports cannot become edges`, async () => {
    const { input, sources } = fixture(leaf);
    input.productionArtifacts.push(`${leaf.root}/dist/index.js`);
    await assert.rejects(validateLeafPackageAdmission(input), /ungoverned development output/u);
    input.productionArtifacts.pop();
    for (const path of ["packages/core/src/consumer.ts", "packages/assembly/src/consumer.ts"]) {
      input.productionArtifacts.push(path);
      for (const source of [
        `import type { Lease } from "${leaf.name}";\n`,
        `void import(\`${leaf.name}\`);\n`,
      ]) {
        sources.set(path, source);
        await assert.rejects(validateLeafPackageAdmission(input),
          /must not import the leaf package/u);
      }
      sources.set(path, "void import(candidatePath);\n");
      await assert.rejects(validateLeafPackageAdmission(input),
        /unresolved dynamic import/u);
      input.productionArtifacts.pop();
    }
  });

  test(`${leaf.id}: the Core generated output is checked by its own custody gate, not the authored-source reader`, async () => {
    const { input, admitted } = fixture(leaf);
    input.productionArtifacts.push("packages/core/src/composition/generated/stage1.ts");
    assert.deepEqual(await validateLeafPackageAdmission(input), admitted);
  });

  test(`${leaf.id}: the manifest cannot run install hooks, depend on runtime packages or claim publication`, async () => {
    const { input } = fixture(leaf);
    const classChanges = leaf.publication === PUBLIC
      ? [{ private: true }, { publishConfig: undefined }, { repository: undefined },
        { repository: { ...publicRepository(leaf), directory: "packages/core" } },
        { files: ["dist"] }, { main: "./dist/index.js" }]
      : [{ publishConfig: { access: "public" } }, { private: false }];
    for (const change of [
      { scripts: { postinstall: "node install.mjs" } },
      { dependencies: { "@get-modular/core": "workspace:*" } },
      { publishConfig: { access: "public" } },
      { exports: { ".": "./dist/index.js", "./internal": "./dist/internal.js" } },
      { files: ["**"] },
      ...classChanges,
    ]) {
      input.readPackageManifest = async () => ({ ...manifestFor(leaf), ...change });
      await assert.rejects(validateLeafPackageAdmission(input), undefined, JSON.stringify(change));
    }
    for (const change of peerChanges(leaf)) {
      input.readPackageManifest = async () => ({ ...manifestFor(leaf), ...change });
      await assert.rejects(validateLeafPackageAdmission(input),
        /exactly its row peers|optional peers/u, JSON.stringify(change));
    }
  });

  test(`${leaf.id}: type-only, runtime and deep imports cannot pierce the package boundary`, async () => {
    const { input, sources, sourcePath, admitted } = fixture(leaf);
    const peers = leafImportPeers(leaf);
    for (const edge of [
      ...[
        'import type { Core } from "@get-modular/core";',
        'type Secret = import("@get-modular/assembly").Secret;',
        'import { Effect } from "effect";',
      ].filter(edge => !peers.some(peer => edge.includes(`"${peer}"`))
        && !leafImportDependencies(leaf).some(name => edge.includes(`"${name}"`))),
      ...leaf.cli === undefined ? ['import "node:fs";'] : [],
      ...leaf.cli === undefined ? ['import type { Lease } from "@get-modular/lifecycle-kernel";'] : [],
      'export type { Secret } from "../../core/src/secret.js";',
      ...leaf.cli === undefined ? ['void import("./internal.js");'] : [],
      ...peers.flatMap(peer => [
        `import type { Deep } from "${peer}/internal";`,
        `void import("${peer}");`,
        `export * from "${peer}/dist/index.js";`,
      ]),
    ]) {
      sources.set(sourcePath, `${substantiveSource}${edge}\n`);
      await assert.rejects(validateLeafPackageAdmission(input),
        new RegExp(`forbidden|outside ${leaf.id} source|dynamic import`, "u"), edge);
    }
    // A declared executable dependency is legal through its package root and
    // its admitted subpaths only.
    for (const dependency of leafImportDependencies(leaf)) {
      for (const edge of [`import type { Dep } from "${dependency}";`, `export { dep } from "${dependency}";`,
        `void import("${dependency}");`]) {
        sources.set(sourcePath, `${substantiveSource}${edge}\n`);
        assert.deepEqual(await validateLeafPackageAdmission(input), admitted, edge);
      }
      sources.set(sourcePath, `${substantiveSource}import type { Deep } from "${dependency}/internal";\n`);
      await assert.rejects(validateLeafPackageAdmission(input), /deep import of dependency/u);
    }
    for (const subpath of leaf.cli?.dependencySubpaths ?? []) {
      sources.set(sourcePath, `${substantiveSource}import type { Sub } from "${subpath}";\n`);
      assert.deepEqual(await validateLeafPackageAdmission(input), admitted, subpath);
    }
    // A declared peer is legal through its package root, as a value or a type.
    for (const peer of peers) {
      for (const edge of [`import type { Peer } from "${peer}";`, `export { peer } from "${peer}";`,
        `type Peer = import("${peer}").Peer;`]) {
        sources.set(sourcePath, `${substantiveSource}${edge}\n`);
        assert.deepEqual(await validateLeafPackageAdmission(input), admitted, edge);
      }
    }
  });

  test(`${leaf.id}: no-op or disconnected command chain cannot satisfy source admission`, async () => {
    const { input } = fixture(leaf);
    for (const [name, command] of Object.entries(leaf.commands)) {
      input.packageJson.scripts[name] = "echo ok";
      await assert.rejects(validateLeafPackageAdmission(input), new RegExp(`non-no-op ${name}`, "u"));
      input.packageJson.scripts[name] = command;
    }
    for (const command of ["check", "check:fast"]) {
      const original = input.packageJson.scripts[command];
      input.packageJson.scripts[command] = `echo node architecture/tooling/runtime/command.ts run ${leaf.gate}`;
      await assert.rejects(validateLeafPackageAdmission(input),
        new RegExp(`must execute ${leaf.gate}`, "u"));
      input.packageJson.scripts[command] = `echo "prefix && node architecture/tooling/runtime/command.ts run ${leaf.gate} && suffix"`;
      await assert.rejects(validateLeafPackageAdmission(input),
        new RegExp(`must execute ${leaf.gate}`, "u"));
      input.packageJson.scripts[command] = original;
    }
  });

  if (leaf.publication === PRIVATE_CANDIDATE) test(`${leaf.id}: the row leaves G1 on hold even with no package`, async () => {
    const { input } = fixture(leaf);
    input.productionArtifacts = ["packages/core/package.json"];
    input.sdkGrowthStatus.activation = "active";
    await assert.rejects(validateLeafPackageAdmission(input), /must not promote G1/u);
  });
}

test("only the admitted cli class may declare a bin and exact runtime dependencies", async () => {
  const cli = leafPackageById("cli");
  assert.equal(cli.publication, PUBLIC);
  assert.deepEqual(cli.cli.bin, { gm: "./dist/run.js" });
  assert.deepEqual(cli.cli.dependencies, { "@get-modular/core": "workspace:^", semver: "catalog:", typescript: "catalog:" });
  assert.deepEqual(cli.cli.resolvedVersions, { semver: "7.8.5", typescript: "7.0.2" });
  assert.deepEqual(leafImportDependencies(cli), ["@get-modular/core", "semver", "typescript"]);
  // An arbitrary public leaf still rejects a bin and runtime dependencies at admission.
  const { input } = fixture(examplePublic);
  for (const change of [
    { bin: { gm: "./dist/run.js" } },
    { bin: { other: "./dist/other.js" } },
    { dependencies: { semver: "7.8.5" } },
    { dependencies: { "@get-modular/core": "0.10.1", semver: "7.8.5", typescript: "7.0.2" } },
  ]) {
    input.readPackageManifest = async () => ({ ...manifestFor(examplePublic), ...change });
    await assert.rejects(validateLeafPackageAdmission(input), /bin|zero dependencies|dependencies/u, JSON.stringify(change));
  }
  // Another public leaf cannot borrow the executable class.
  const other = LEAF_PACKAGES.find(row => row.id === "resources");
  assert.throws(() => assertLeafPackageTable(LEAF_PACKAGES.map(row => row.id === "resources"
    ? { ...other, cli: { ...cli.cli, dependencies: { semver: "7.8.5" } } } : row)),
  /LEAF_PACKAGE_TABLE_INVALID: resources: cli$/u);
  // A cli row with a malformed class declaration never enters the table.
  for (const change of [
    { publication: PRIVATE_CANDIDATE },
    { peers: ["@get-modular/core"] },
    { cli: { ...cli.cli, bin: {} } },
    { cli: { ...cli.cli, bin: { gm: "dist/run.js" } } },
    { cli: { ...cli.cli, bin: { Bad: "./dist/run.js" } } },
    { cli: { ...cli.cli, bin: { gm: "./dist/../escape.js" } } },
    { cli: { ...cli.cli, dependencies: {} } },
    { cli: { ...cli.cli, dependencies: { semver: "^7.8.5" } } },
    { cli: { ...cli.cli, dependencies: { ...cli.cli.dependencies, "@get-modular/effect": "workspace:^" } } },
    { cli: { ...cli.cli, dependencies: { ...cli.cli.dependencies, "@get-modular/core": "0.10.1" } } },
    { cli: { ...cli.cli, resolvedVersions: { semver: "7.8.5" } } },
    { cli: { ...cli.cli, dependencySubpaths: ["unknown/subpath"] } },
    { cli: { ...cli.cli, dependencySubpaths: [] } },
  ]) {
    const row = { ...cli, ...change };
    assert.throws(() => assertLeafPackageTable([...LEAF_PACKAGES.map(candidate => candidate.id === "cli" ? row : candidate)]),
      /LEAF_PACKAGE_TABLE_INVALID: cli: (?:cli|publication|peers|documentation)$/u, JSON.stringify(change));
  }
  // Without the admitted dependency names, a cli source edge is still forbidden.
  const broken = { ...cli, cli: { ...cli.cli, dependencies: { semver: "catalog:", typescript: "catalog:" } } };
  const brokenFixture = fixture(broken);
  brokenFixture.input.leaves = LEAF_PACKAGES.map(candidate => candidate.id === "cli" ? broken : candidate);
  brokenFixture.sources.set(brokenFixture.sourcePath, `${substantiveSource}import type { Core } from "@get-modular/core";\n`);
  await assert.rejects(validateLeafPackageAdmission(brokenFixture.input), /forbidden package or builtin import/u);
});
