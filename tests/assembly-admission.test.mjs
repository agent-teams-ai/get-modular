import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { parse, stringify } from "yaml";
import { readCurrentM2Authority } from "../architecture/checks/m2-lock-witness.mjs";
import { promisify } from "node:util";
import {
  ASSEMBLY_PAIR_DECISIONS, ASSEMBLY_MODULE_ENTRIES_DECISION_PATH, ASSEMBLY_PROFILE_COMPLETION_DECISION_PATH, ASSEMBLY_PUBLICATION_DECISION_PATH, ASSEMBLY_DECISION_PATH, ASSEMBLY_MANIFEST_PATH,
  ASSEMBLY_RUN_SCOPE_DECISION_PATH, ASSEMBLY_COMPILER_FLOOR_DECISION_PATH, M2_HISTORICAL_LOCK_DIGEST,
  RELEASE_POLICY_DECISION, createHistoricalM2EvidenceReader, validateAssemblyAdmission, validateLeafPackageWorkspaceAdmission,
} from "../architecture/checks/assembly-admission.mjs";
import { LEAF_PACKAGES, leafManifestPath, PUBLIC } from "../architecture/checks/leaf-packages.ts";
import {
  packageIdentityViolations, packageManifestInventory,
  productionArtifactPaths, productionArtifactSymlinkPaths,
} from "../architecture/checks/production-artifacts.mjs";
import { validatePrivateCoreStart } from "../architecture/checks/private-core-start.mjs";
import { M2_EVIDENCE_LEDGER } from "../architecture/checks/m2-evidence.mjs";
import {
  assertGitIndexSnapshotCurrent, captureGitIndexSnapshot, readIndexSnapshotFile,
} from "../architecture/checks/tracked-file-custody.ts";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root));
// Synthetic legacy manifests retain first-release identity independently of current SemVer.
const historicalManifestRead = path => path === ASSEMBLY_MANIFEST_PATH
  ? Buffer.from(JSON.stringify({ ...JSON.parse(read(path)), version: "0.1.0" })) : read(path);
const sha = bytes => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const ledgerBytes = read(M2_EVIDENCE_LEDGER);
const expectedLedgerDigest = "sha256:3781993b5714d8f8928ca2a2082353f93bc42b0e69a3373bd9cfaa41963f7f61";
const ledger = JSON.parse(ledgerBytes.toString("utf8"));
const currentLock = read("pnpm-lock.yaml");
const importer =
  "  packages/assembly:\n"
  + "    dependencies:\n"
  + "      '@get-modular/core':\n"
  + "        specifier: workspace:*\n"
  + "        version: link:../core\n\n";
const artifacts = [
  "packages/core/package.json", "packages/core/src/index.ts",
  ASSEMBLY_MANIFEST_PATH, "packages/assembly/src/index.ts",
];
const inputs = {
  productionArtifacts: artifacts, readBytes: read,
  readPackageManifest: async path => JSON.parse(read(path).toString("utf8")),
};
const witnessAuthority = await readCurrentM2Authority(read);
const evidenceInput = { ledgerBytes, expectedLedgerDigest, readBytes: witnessAuthority.readBytes };
const admit = extra => validateAssemblyAdmission({ ...inputs, ...extra });
const changeLock = (before, after) => {
  const text = currentLock.toString("utf8");
  assert(text.includes(before));
  const changed = text.replace(before, after);
  assert.notEqual(changed, text);
  return Buffer.from(changed);
};

test("Assembly admission subtracts only independently admitted paths from Core", async () => {
  const original = [...artifacts];
  const admitted = await admit();
  assert.deepEqual(admitted, artifacts.slice(2));
  assert(Object.isFrozen(admitted));
  assert.deepEqual(artifacts, original);
  const record = {
    repository: "agent-teams-ai/get-modular", baseCommit: "a".repeat(40),
    authorityDigest: "sha256:" + "1".repeat(64),
    approvedBy: "product-owner", approvedOn: "2026-09-04", status: "authorized",
    package: "@get-modular/core",
    scope: ["semantics", "object-entry", "publication-not-claimed"],
    excluded: ["raw-carriers", "raw-entry-export", "runtime-lifecycle",
      "conformance-claims", "proposed-contract-claims", "generated-self-composition-claims"],
  };
  const markdown = '<!-- get-modular:private-core-start -->\n```json\n'
    + JSON.stringify(record) + '\n```\n<!-- /get-modular:private-core-start -->';
  const core = productionArtifacts => validatePrivateCoreStart({
    markdown, productionArtifacts, authorityDigest: record.authorityDigest,
    isStartingBase: async () => true, readPackageManifest: inputs.readPackageManifest,
  });
  await core(artifacts.filter(path => !admitted.includes(path)));
  await assert.rejects(core(artifacts), /outside the authorized package root/u);
  for (const path of ["packages/rogue/src/index.ts", "packages/conformance/package.json",
    "packages/assembly-other/index.ts"]) {
    const all = [...artifacts, path];
    const allowed = await admit({ productionArtifacts: all });
    await assert.rejects(core(all.filter(candidate => !allowed.includes(candidate))),
      /outside the authorized package root/u);
  }
});

test("pre-metadata 0.7.0 pair admits absent optional leaves and their exact tooling edges", async () => {
  const rootManifest = JSON.parse(read("package.json"));
  const lock = parse(currentLock.toString("utf8"));
  for (const leaf of LEAF_PACKAGES) {
    delete rootManifest.devDependencies[leaf.name];
    delete lock.importers["."].devDependencies[leaf.name];
    delete lock.importers[leaf.root];
  }
  const readBytes = path => path === "package.json"
    ? Buffer.from(JSON.stringify(rootManifest))
    : path === "pnpm-lock.yaml" ? Buffer.from(stringify(lock)) : read(path);
  const leafManifests = new Set(LEAF_PACKAGES.map(leafManifestPath));
  assert.deepEqual(await admit({ readBytes,
    readPackageManifest: async path => {
      if (leafManifests.has(path)) throw Error("leaf package absent");
      const manifest = JSON.parse(read(path));
      // ADR-0042 requires its coordinated leaves; optional absence belongs to the earlier pair.
      return [ASSEMBLY_MANIFEST_PATH, "packages/core/package.json"].includes(path)
        ? { ...manifest, version: "0.7.0" } : manifest;
    },
  }), artifacts.slice(2));
});

test("Assembly admission rejects malformed manifests, dependencies and package roots", async () => {
  const manifest = JSON.parse(read(ASSEMBLY_MANIFEST_PATH).toString("utf8"));
  for (const mutation of [
    { name: "@rogue/package" }, ...[false, null, "true", 1, undefined].map(privateValue => ({ private: privateValue })),
    ...[undefined, null, {}, { access: "restricted", registry: "https://registry.npmjs.org/" },
      { access: "public", registry: "https://example.com/" },
      { access: "public", registry: "https://registry.npmjs.org/", tag: "latest" }]
      .map(publishConfig => ({ publishConfig })),
    ...[undefined, null, {}, { type: "git", url: "https://example.com/", directory: "packages/assembly" }]
      .map(repository => ({ repository })), { version: "0.8.0-rc.0" },
    ...[undefined, null, [], {}, true].map(dependencies => ({ dependencies })),
    { dependencies: { "@get-modular/core": "^0.1.0" } },
    { dependencies: { ...manifest.dependencies, extra: "1.0.0" } },
    ...["devDependencies", "optionalDependencies", "peerDependencies"]
      .flatMap(field => [null, [], { extra: "1.0.0" }].map(value => ({ [field]: value }))),
    { scripts: null }, { scripts: { install: "node install.mjs" } },
  ]) {
    await assert.rejects(admit({
      readPackageManifest: async path => path === ASSEMBLY_MANIFEST_PATH
        ? { ...manifest, ...mutation } : inputs.readPackageManifest(path),
    }), /Assembly admission/u);
  }
  for (const productionArtifacts of [
    artifacts.filter(path => path !== ASSEMBLY_MANIFEST_PATH),
    [...artifacts, "packages/assembly/nested/package.json"],
    [...artifacts, "packages/assembly/../rogue/index.ts"],
    artifacts.filter(path => path !== "packages/core/package.json"),
  ]) await assert.rejects(admit({ productionArtifacts }), /Assembly admission/u);
});

test("Assembly requires the exact accepted ADR-0023 and its registry entry", async () => {
  const original = read(ASSEMBLY_DECISION_PATH).toString("utf8");
  for (const bytes of [
    undefined, Buffer.from(original.replace("status: accepted", "status: proposed")),
    Buffer.from(original + "\n"),
  ]) await assert.rejects(admit({
    readBytes: path => path === ASSEMBLY_DECISION_PATH ? bytes : read(path),
  }));
  const path = "architecture/decisions/accepted-decisions.json";
  const registry = JSON.parse(read(path).toString("utf8"));
  for (const decisions of [
    registry.decisions.filter(entry => entry.id !== "ADR-0023"),
    registry.decisions.map(entry => entry.id === "ADR-0023" ? { ...entry, immutableDigest: "sha256:" + "0".repeat(64) } : entry),
  ]) await assert.rejects(admit({
    readBytes: candidate => candidate === path
      ? Buffer.from(JSON.stringify({ ...registry, decisions })) : read(candidate),
  }), /registered ADR-0023/u);
});

test("current admission rejects malformed, missing, extra and redirected importers", async () => {
  const current = parse(currentLock.toString("utf8"));
  const encode = value => Buffer.from(stringify(value));
  const locks = [Buffer.from("importers: [\n"),
    changeLock(importer, importer + importer)];
  for (const replacement of [undefined, null, [], {}, true]) {
    locks.push(encode({ ...current, importers: replacement }));
  }
  for (const name of [".", "packages/core", "packages/assembly"]) {
    const changed = structuredClone(current);
    delete changed.importers[name];
    locks.push(encode(changed));
    for (const value of [null, [], true]) {
      locks.push(encode({ ...current, importers: { ...current.importers, [name]: value } }));
    }
  }
  locks.push(encode({ ...current, importers: { ...current.importers, "packages/extra": {} } }));
  locks.push(encode({ ...current, lockfileVersion: "8.0" }));
  locks.push(encode({
    ...current,
    importers: {
      ...current.importers,
      "packages/core": {
        ...current.importers["packages/core"],
        dependencies: { rogue: { specifier: "1.0.0", version: "1.0.0" } },
      },
    },
  }));
  locks.push(encode({
    ...current,
    importers: {
      ...current.importers,
      "packages/core": {},
    },
  }));
  locks.push(encode({
    ...current,
    importers: {
      ...current.importers,
      "packages/core": {
        devDependencies: {
          ...current.importers["packages/core"].devDependencies,
          rogue: { specifier: "catalog:", version: "1.0.0" },
        },
      },
    },
  }));
  for (const assembly of [
    {}, { dependencies: {} }, { dependencies: null }, { dependencies: [] },
    { optionalDependencies: current.importers["packages/assembly"].dependencies },
    { ...current.importers["packages/assembly"], devDependencies: {} },
    { ...current.importers["packages/assembly"], dependenciesMeta: {} },
    { dependencies: { ...current.importers["packages/assembly"].dependencies, rogue: {} } },
    { dependencies: { "@get-modular/core": { specifier: "^0.1.0", version: "link:../core" } } },
    { dependencies: { "@get-modular/core": { specifier: "workspace:*", version: "link:../other" } } },
    { dependencies: { "@get-modular/core": { specifier: "workspace:*", version: "link:../core", injected: true } } },
  ]) locks.push(encode({ ...current, importers: { ...current.importers, "packages/assembly": assembly } }));
  for (const bytes of locks) await assert.rejects(admit({
    readBytes: path => path === "pnpm-lock.yaml" ? bytes : read(path),
  }));
});

// A row with peers must declare exactly them: none missing, none extra, none optional, none loosely ranged.
const peerMutations = leaf => {
  const peers = leaf.peers ?? [];
  if (peers.length === 0) return [];
  const ranged = range => Object.fromEntries(peers.map(name => [name, range]));
  return [
    { peerDependencies: Object.fromEntries(peers.slice(1).map(name => [name, "workspace:^"])) },
    { peerDependencies: ranged("^0.3.0") },
    { peerDependencies: ranged("workspace:*") },
    { peerDependencies: { ...ranged("workspace:^"), "@get-modular/lifecycle-kernel": "workspace:^" } },
    { peerDependenciesMeta: { [peers[0]]: { optional: true } } },
    { peerDependencies: undefined },
  ];
};

for (const leaf of LEAF_PACKAGES) {
  const manifestPath = leafManifestPath(leaf);
  const leafAdmission = new RegExp(`${leaf.name} admission`, "u");

  test(`${leaf.id}: workspace admission keeps the leaf of its publication class and declared peers`, async () => {
    const candidateArtifacts = [manifestPath, `${leaf.root}/src/index.ts`];
    assert.deepEqual(await validateLeafPackageWorkspaceAdmission({
      ...inputs, productionArtifacts: [...artifacts, ...candidateArtifacts],
    }), candidateArtifacts);
    const manifest = JSON.parse(read(manifestPath));
    // Each publication class rejects the other class's shape and any partial publication.
    const classMutations = leaf.publication === PUBLIC
      ? [{ private: true }, { private: false }, { publishConfig: undefined }, { repository: undefined },
        { repository: { ...manifest.repository, directory: "packages/core" } }, { files: ["dist"] }]
      : [{ private: false }, { private: undefined }];
    for (const mutation of [
      ...classMutations,
      ...["0.2.0", "1.0.0"].filter(version => !leaf.version.test(version)).map(version => ({ version })),
      { publishConfig: { access: "public" } },
      ...["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]
        .map(field => ({ [field]: { "@get-modular/core": "workspace:*" } })),
      ...peerMutations(leaf),
      { scripts: { postinstall: "node install.mjs" } },
      { exports: { "./internal": "./dist/internal.js" } },
    ]) {
      // Check the leaf boundary directly: whole-pair admission may reject a version
      // earlier under ADR-0042, masking the leaf carrier rule this mutation proves.
      await assert.rejects(validateLeafPackageWorkspaceAdmission({
        ...inputs, productionArtifacts: [...artifacts, ...candidateArtifacts],
        readPackageManifest: async path => path === manifestPath
          ? { ...manifest, ...mutation } : inputs.readPackageManifest(path),
      }),
      leafAdmission, JSON.stringify(mutation));
    }
    for (const productionArtifacts of [
      [...artifacts, `${leaf.root}/src/index.ts`],
      [...artifacts, ...candidateArtifacts, `${leaf.root}/nested/package.json`],
      [...artifacts, ...candidateArtifacts, `${leaf.root}/../rogue/index.ts`],
    ]) await assert.rejects(validateLeafPackageWorkspaceAdmission({
      ...inputs, productionArtifacts,
    }), leafAdmission);
    // An implemented root needs its root development edge even when the root
    // manifest and lock consistently omit it.
    const rootManifest = JSON.parse(read("package.json"));
    delete rootManifest.devDependencies[leaf.name];
    const lock = parse(currentLock.toString("utf8"));
    delete lock.importers["."].devDependencies[leaf.name];
    delete lock.importers[leaf.root];
    await assert.rejects(validateLeafPackageWorkspaceAdmission({
      ...inputs, productionArtifacts: [...artifacts, ...candidateArtifacts],
      readBytes: path => path === "package.json" ? Buffer.from(JSON.stringify(rootManifest))
        : path === "pnpm-lock.yaml" ? Buffer.from(stringify(lock)) : read(path),
    }), new RegExp(`${leaf.name} admission requires the root development workspace edge`, "u"));
    const unknownRoot = "packages/rogue/package.json";
    const inventory = await packageManifestInventory([unknownRoot], {
      readPackageManifest: async () => manifest,
    });
    assert.deepEqual(packageIdentityViolations(inventory), [unknownRoot]);
  });

  test(`${leaf.id}: root edge and importer reject every additional lock edge`, async () => {
    const current = parse(currentLock.toString("utf8"));
    const encode = value => Buffer.from(stringify(value));
    const rootManifest = JSON.parse(read("package.json"));
    for (const mutation of [
      { devDependencies: { ...rootManifest.devDependencies, [leaf.name]: "^0.1.0" } },
      ...["dependencies", "optionalDependencies", "peerDependencies"]
        .map(field => ({ [field]: { [leaf.name]: "workspace:*" } })),
    ]) await assert.rejects(admit({ readBytes: path => path === "package.json"
      ? Buffer.from(JSON.stringify({ ...rootManifest, ...mutation })) : read(path) }),
    leafAdmission);
    const locks = [];
    for (const value of [undefined, null, [], { dependencies: {} },
      { devDependencies: {} }, { dependencies: { "@get-modular/core": {
        specifier: "workspace:*", version: "link:../core",
      } } }]) {
      const changed = structuredClone(current);
      if (value === undefined) delete changed.importers[leaf.root];
      else changed.importers[leaf.root] = value;
      locks.push(encode(changed));
    }
    // The importer of a row with peers holds exactly their workspace links.
    const peerLinks = current.importers[leaf.root].dependencies;
    if (peerLinks !== undefined) {
      const [first] = Object.keys(peerLinks);
      for (const importer of [
        { dependencies: Object.fromEntries(Object.entries(peerLinks).slice(1)) },
        { dependencies: { ...peerLinks, [first]: { ...peerLinks[first], specifier: "workspace:*" } } },
        { dependencies: { ...peerLinks, [first]: { ...peerLinks[first], specifier: "^0.3.0" } } },
        { dependencies: { ...peerLinks, [first]: { ...peerLinks[first], version: "link:../other" } } },
        { dependencies: { ...peerLinks, [first]: { ...peerLinks[first], injected: true } } },
        { dependencies: { ...peerLinks, "@get-modular/lifecycle-kernel": { specifier: "workspace:^", version: "link:../lifecycle-kernel" } } },
        { devDependencies: peerLinks },
        { dependencies: peerLinks, devDependencies: peerLinks },
      ]) {
        const changed = structuredClone(current);
        changed.importers[leaf.root] = importer;
        locks.push(encode(changed));
      }
    }
    for (const edge of [
      { specifier: "^0.1.0", version: `link:${leaf.root}` },
      { specifier: "workspace:*", version: "link:packages/other" },
      { specifier: "workspace:*", version: `link:${leaf.root}`, injected: true },
    ]) {
      const changed = structuredClone(current);
      changed.importers["."].devDependencies[leaf.name] = edge;
      locks.push(encode(changed));
    }
    for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      const changed = structuredClone(current);
      changed.importers["."][field] = { [leaf.name]: {
        specifier: "workspace:*", version: `link:${leaf.root}`,
      } };
      locks.push(encode(changed));
    }
    for (const bytes of locks) await assert.rejects(admit({
      readBytes: path => path === "pnpm-lock.yaml" ? bytes : read(path),
    }), new RegExp(`${leaf.name} admission|current workspace importers`, "u"));
  });
}

for (const leaf of LEAF_PACKAGES) test(`${leaf.id}: build output is omitted only with source and unstaged file custody`, async () => {
  // A regression that hides authored or staged dist files, or exposes ordinary
  // untracked build files as source, changes this inventory on the Git boundary.
  const fixture = await mkdtemp(join(tmpdir(), `gm-${leaf.id}-output-`));
  const exec = promisify(execFile);
  const git = (...args) => exec("git", args, { cwd: fixture });
  const write = async (path, content) => {
    await mkdir(dirname(join(fixture, path)), { recursive: true });
    await writeFile(join(fixture, path), content);
  };
  const output = `${leaf.root}/dist/index.js`;
  const declaration = `${leaf.root}/dist/index.d.ts`;
  try {
    await git("init", "--quiet", "--initial-branch=main");
    await write("package.json", '{"private":true}\n');
    await write(leafManifestPath(leaf), read(leafManifestPath(leaf)));
    await write(output, "export const built = true;\n");
    await write(declaration, "export declare const built: boolean;\n");
    await git("add", "package.json", leafManifestPath(leaf));
    let snapshot = await captureGitIndexSnapshot(fixture);
    assert((await productionArtifactPaths(fixture, snapshot)).includes(output),
      "orphan dist output remains visible");
    await write(`${leaf.root}/src/index.ts`, "export const built = true;\n");
    await git("add", `${leaf.root}/src/index.ts`);
    snapshot = await captureGitIndexSnapshot(fixture);
    let paths = await productionArtifactPaths(fixture, snapshot);
    assert(!paths.includes(output) && !paths.includes(declaration),
      "ordinary untracked output is excluded when source exists");
    assert((await productionArtifactPaths(fixture)).includes(output),
      "the unsnapshotted inventory does not assume build provenance");
    await write(`${leaf.root}/dist/handwritten.ts`, "export const x = 1;\n");
    await write(`${leaf.root}/dist/nested/package.json`, "{}\n");
    await symlink("index.js", join(fixture, `${leaf.root}/dist/link.js`));
    paths = await productionArtifactPaths(fixture, snapshot);
    for (const path of [`${leaf.root}/dist/handwritten.ts`,
      `${leaf.root}/dist/nested/package.json`,
      `${leaf.root}/dist/link.js`]) assert(paths.includes(path), path);
    assert.deepEqual(await productionArtifactSymlinkPaths(fixture, snapshot),
      [`${leaf.root}/dist/link.js`]);
    await git("add", "--force", output);
    snapshot = await captureGitIndexSnapshot(fixture);
    assert((await productionArtifactPaths(fixture, snapshot)).includes(output),
      "staged output remains visible");
  } finally { await rm(fixture, { recursive: true, force: true }); }
});

test("current workspace and Core manifest cannot bypass Assembly admission", async () => {
  for (const packages of [undefined, null, [], ["packages/assembly"], ["packages/*", "other/*"],
    ["packages/*", "!packages/core"]]) {
    const workspace = { ...parse(read("pnpm-workspace.yaml").toString()), packages };
    await assert.rejects(admit({ readBytes: path => path === "pnpm-workspace.yaml"
      ? Buffer.from(stringify(workspace)) : read(path) }), /workspace package scope/u);
  }
  const corePath = "packages/core/package.json";
  const core = JSON.parse(read(corePath));
  const dependencyFields = ["dependencies", "optionalDependencies", "peerDependencies"];
  const dependencyMutations = [
    ...dependencyFields.flatMap(field =>
      [{ rogue: "1.0.0" }, null, [], "malformed"].map(value => ({ [field]: value }))),
    { devDependencies: {} },
    { devDependencies: { rogue: "1.0.0" } },
    { devDependencies: { ...core.devDependencies, rogue: "catalog:" } },
  ];
  for (const mutation of [{ name: "@rogue/core" }, { type: "commonjs" },
    ...dependencyMutations, { scripts: { install: "node bypass.mjs" } },
    { exports: { "./bypass": "./dist/index.js" } }]) {
    await assert.rejects(admit({ readPackageManifest: async path => path === corePath
      ? { ...core, ...mutation } : inputs.readPackageManifest(path) }), /Assembly admission/u,
    JSON.stringify(mutation));
  }
  const emptyProduction = Object.fromEntries(dependencyFields.map(field => [field, {}]));
  await admit({ readPackageManifest: async path => path === corePath
    ? { ...core, ...emptyProduction } : inputs.readPackageManifest(path) });
});

test("root tooling lock upgrades admit independently and compose with historical custody", async () => {
  // A structurally consistent catalog/tool resolution update is admission input,
  // not a claim that this hypothetical version has been installed or qualified.
  const workspace = parse(read("pnpm-workspace.yaml").toString());
  const previous = workspace.catalog.yaml;
  const next = previous + "-m2-admission-fixture";
  const changedLock = Buffer.from(currentLock.toString().replaceAll(previous, next));
  workspace.catalog.yaml = next;
  const changedWorkspace = Buffer.from(stringify(workspace));
  assert.notDeepEqual(changedLock, currentLock);
  const readBytes = path => path === "pnpm-lock.yaml" ? changedLock
    : path === "pnpm-workspace.yaml" ? changedWorkspace : read(path);
  assert.deepEqual(await admit({ readBytes }), artifacts.slice(2));
  const authority = await readCurrentM2Authority(readBytes);
  const historicalRead = await createHistoricalM2EvidenceReader({ ...evidenceInput,
    readBytes: authority.readBytes });
  for (const entry of ledger.artifacts) {
    assert.equal(sha(await historicalRead(entry.path)), entry.immutableDigest, entry.path);
  }
  assert.equal(authority.toolingEvidence.inputs.find(row => row.path === "pnpm-lock.yaml").digest,
    sha(changedLock));
  await assert.rejects(createHistoricalM2EvidenceReader({ ...evidenceInput,
    readBytes: path => path === ASSEMBLY_MANIFEST_PATH ? historicalManifestRead(path) : readBytes(path) }),
    /differs beyond the sole importer addition/u);
  await admit({ readBytes: path => path === "pnpm-lock.yaml"
    ? Buffer.concat([currentLock, Buffer.from("\n# tooling formatting\n")]) : read(path) });
});

test("legacy Assembly reader still authenticates its closed historical delta", async () => {
  const historical = await witnessAuthority.readBytes("pnpm-lock.yaml");
  const legacy = Buffer.from(historical.toString().replace("  packages/core: {}", importer + "  packages/core: {}"));
  assert.equal(sha(legacy), "sha256:3ae75433a52d071775c9688fb41a2f24331c9ac05b01dadf0278be7788192562");
  const legacyRead = await createHistoricalM2EvidenceReader({ ...evidenceInput,
    readBytes: path => path === "pnpm-lock.yaml" ? legacy : historicalManifestRead(path) });
  assert.deepEqual(await legacyRead("pnpm-lock.yaml"), historical);
  for (const bytes of [Buffer.concat([legacy, Buffer.from("\n")]),
    Buffer.from(legacy.toString().replace("version: link:../core", "version: link:../other"))]) {
    await assert.rejects(createHistoricalM2EvidenceReader({ ...evidenceInput,
      readBytes: path => path === "pnpm-lock.yaml" ? bytes : historicalManifestRead(path) }));
  }
});

test("only the historical evidence reader supplies historical lock bytes; history stays unchanged", async () => {
  const before = new Map(ledger.artifacts.map(entry => [entry.path, read(entry.path)]));
  const historicalRead = await createHistoricalM2EvidenceReader(evidenceInput);
  assert.equal(sha(await historicalRead("pnpm-lock.yaml")), M2_HISTORICAL_LOCK_DIGEST);
  assert.deepEqual(read("pnpm-lock.yaml"), currentLock);
  for (const entry of ledger.artifacts) {
    assert.equal(sha(await historicalRead(entry.path)), entry.immutableDigest, entry.path);
    assert.deepEqual(read(entry.path), before.get(entry.path), entry.path);
  }
  const originalRead = await createHistoricalM2EvidenceReader({
    ...evidenceInput, readBytes: historicalRead,
  });
  assert.deepEqual(await originalRead("pnpm-lock.yaml"), await historicalRead("pnpm-lock.yaml"));
});

test("Assembly admission retains captured-index custody for every admission input", async () => {
  const directory = await mkdtemp(join(tmpdir(), "gm-assembly-admission-"));
  const exec = promisify(execFile);
  const git = (...args) => exec("git", args, { cwd: directory });
  // This fixture exercises the current stable pair, including versions with no
  // historical table entry. Mutating the release policy must always fail custody.
  const paths = [ASSEMBLY_MANIFEST_PATH, ASSEMBLY_DECISION_PATH, ASSEMBLY_PUBLICATION_DECISION_PATH,
    RELEASE_POLICY_DECISION.path,
    "architecture/decisions/accepted-decisions.json", "pnpm-lock.yaml",
    "pnpm-workspace.yaml", "package.json", "packages/core/package.json",
    ...LEAF_PACKAGES.map(leafManifestPath)];
  try {
    for (const path of paths) {
      await mkdir(dirname(join(directory, path)), { recursive: true });
      await writeFile(join(directory, path), read(path));
    }
    await git("init", "--quiet", "--initial-branch=main");
    await git("add", ".");
    const snapshot = await captureGitIndexSnapshot(directory);
    const readBytes = path => readIndexSnapshotFile(snapshot, path, "Assembly admission fixture");
    const check = () => admit({ readBytes,
      readPackageManifest: async path => JSON.parse((await readBytes(path)).toString("utf8")),
    });
    await check();
    await assertGitIndexSnapshotCurrent(snapshot);
    for (const path of paths) {
      await writeFile(join(directory, path), Buffer.concat([read(path), Buffer.from("\n")]));
      await assert.rejects(check(), /TRACKED_FILE_CUSTODY_FAILED/u);
      await writeFile(join(directory, path), read(path));
    }
    await writeFile(join(directory, "pnpm-lock.yaml"),
      Buffer.concat([currentLock, Buffer.from("\n")]));
    await git("add", "pnpm-lock.yaml");
    await assert.rejects(assertGitIndexSnapshotCurrent(snapshot), /Git index changed/u);
  } finally { await rm(directory, { recursive: true, force: true }); }
});


test("public admission authenticates publication authority in current and legacy historical readers", async () => {
  const registryPath = "architecture/decisions/accepted-decisions.json";
  const registry = JSON.parse(read(registryPath));
  const decision = read(ASSEMBLY_PUBLICATION_DECISION_PATH);
  const mutations = [
    [ASSEMBLY_PUBLICATION_DECISION_PATH, undefined],
    [ASSEMBLY_PUBLICATION_DECISION_PATH, Buffer.concat([decision, Buffer.from("\n")])],
    [ASSEMBLY_PUBLICATION_DECISION_PATH, Buffer.from(decision.toString().replace("status: accepted", "status: proposed"))],
    ...[
      registry.decisions.filter(entry => entry.id !== "ADR-0025"),
      registry.decisions.map(entry => entry.id === "ADR-0025" ? { ...entry, immutableDigest: "sha256:" + "0".repeat(64) } : entry),
      [...registry.decisions, registry.decisions.find(entry => entry.id === "ADR-0025")],
    ].map(decisions => [registryPath, Buffer.from(JSON.stringify({ ...registry, decisions }))]),
  ];
  for (const [target, bytes] of mutations) {
    const readBytes = path => path === target ? bytes : read(path);
    await assert.rejects(admit({ readBytes }));
    await assert.rejects(createHistoricalM2EvidenceReader({ ...evidenceInput, readBytes }));
  }
});

test("historical private Assembly remains admitted without publication authority", async () => {
  const manifest = { ...JSON.parse(historicalManifestRead(ASSEMBLY_MANIFEST_PATH)), private: true };
  delete manifest.publishConfig;
  delete manifest.repository;
  const readBytes = path => {
    assert.notEqual(path, ASSEMBLY_PUBLICATION_DECISION_PATH);
    if (path === ASSEMBLY_MANIFEST_PATH) return Buffer.from(JSON.stringify(manifest));
    if (path === "architecture/decisions/accepted-decisions.json") {
      const registry = JSON.parse(read(path));
      return Buffer.from(JSON.stringify({ ...registry,
        decisions: registry.decisions.filter(entry => entry.id !== "ADR-0025") }));
    }
    return read(path);
  };
  await admit({ readBytes, readPackageManifest: async path => path === ASSEMBLY_MANIFEST_PATH
    ? manifest : { ...await inputs.readPackageManifest(path), version: "0.1.0" } });
  // Current tooling reaches historical evidence through ADR-0024's authenticated witness.
  const authority = await readCurrentM2Authority(readBytes);
  const currentHistorical = await createHistoricalM2EvidenceReader({ ...evidenceInput,
    readBytes: authority.readBytes });
  for (const entry of ledger.artifacts) {
    assert.equal(sha(await currentHistorical(entry.path)), entry.immutableDigest, entry.path);
  }
  assert.equal(authority.toolingEvidence.inputs.find(row => row.path === "pnpm-lock.yaml").digest,
    sha(currentLock));

  // Exercise private package validation in the legacy reader with its exact lock delta.
  const witness = await authority.readBytes("pnpm-lock.yaml");
  const legacy = Buffer.from(witness.toString().replace("  packages/core: {}", importer + "  packages/core: {}"));
  assert.equal(sha(legacy), "sha256:3ae75433a52d071775c9688fb41a2f24331c9ac05b01dadf0278be7788192562");
  const historical = await createHistoricalM2EvidenceReader({ ...evidenceInput,
    readBytes: path => path === "pnpm-lock.yaml" ? legacy : readBytes(path) });
  assert.equal(sha(await historical("pnpm-lock.yaml")), M2_HISTORICAL_LOCK_DIGEST);
});

test("next pair requires the exact accepted successor and retains first-release authority", async () => {
  const decisionPath = "docs/decisions/0027-admit-the-core-and-assembly-0-2-0-correction-pair.md";
  // A synthetic acceptance projection exercises pending admission without accepting
  // a decision or writing a registry/baseline in this feature workspace.
  const proposed = read(decisionPath).toString("utf8")
    .replace(/^status: accepted$/mu, "status: proposed")
    .replace(/^approved_by:.*\n/mu, "").replace(/^accepted_at:.*\n/mu, "");
  const accepted = Buffer.from(proposed.replace("status: proposed",
    "status: accepted\napproved_by: product-owner-delegated-orchestrator\naccepted_at: 2026-09-13"));
  const registryPath = "architecture/decisions/accepted-decisions.json";
  const registry = JSON.parse(read(registryPath));
  registry.decisions = registry.decisions.filter(entry => entry.id !== "ADR-0027"
    && entry.path !== decisionPath);
  const pending = path => path === decisionPath ? Buffer.from(proposed)
    : path === registryPath ? Buffer.from(JSON.stringify(registry)) : read(path);
  const entry = { id: "ADR-0027", path: decisionPath,
    immutableDigest: "sha256:18d5bb55016d4c38856d415dc62599f0cbc445f0856d8365ff6e6b3535d6e505" };
  const bytes = new Map([[decisionPath, accepted],
    [registryPath, Buffer.from(JSON.stringify({ ...registry, decisions: [...registry.decisions, entry] }))]]);
  const next = {
    readBytes: path => bytes.get(path) ?? read(path),
    // The next Core/Assembly pair leaves every leaf package at its own version.
    readPackageManifest: async path => LEAF_PACKAGES.some(leaf => leafManifestPath(leaf) === path)
      ? JSON.parse(read(path)) : { ...JSON.parse(read(path)), version: "0.2.0" },
  };
  assert.deepEqual(await admit(next), artifacts.slice(2));
  await assert.rejects(admit({ ...next, readBytes: pending }), /accepted ADR-0027/u);
  for (const [path, replacement] of [
    [decisionPath, Buffer.from(accepted.toString().replace("0.2.0", "0.3.0"))],
    [ASSEMBLY_DECISION_PATH, Buffer.from("changed history")],
    [ASSEMBLY_PUBLICATION_DECISION_PATH, Buffer.from("changed first release")],
    [registryPath, pending(registryPath)],
    [registryPath, Buffer.from(JSON.stringify({ ...registry, decisions: [...registry.decisions,
      { ...entry, immutableDigest: "sha256:" + "0".repeat(64) }] }))],
    [registryPath, Buffer.from(JSON.stringify({ ...registry, decisions: [...registry.decisions, entry, entry] }))],
  ]) await assert.rejects(admit({ ...next,
    readBytes: candidate => candidate === path ? replacement : next.readBytes(candidate),
  }), /ADR-002[357]/u);
  for (const [coreVersion, assemblyVersion] of [["0.1.0", "0.2.0"], ["0.2.0", "0.1.0"],
    ["0.7.1", "0.7.0"], ["0.7.0", "0.7.1"], ["0.7.2", "0.7.2"], ["1.0.0", "1.0.0"], ["0.7.0", "0.6.0"], ["0.6.0", "0.7.0"], ["0.4.0", "0.3.0"], ["0.3.0", "0.2.0"], ["0.2.0", "0.3.0"], ["0.2.0-rc.0", "0.2.0-rc.0"]]) {
    await assert.rejects(admit({ ...next, readPackageManifest: async path => ({
      ...JSON.parse(read(path)), version: path === ASSEMBLY_MANIFEST_PATH ? assemblyVersion : coreVersion,
    }) }), /pair|manifest violates/u);
  }
  for (const change of [{ private: true }, { dependencies: { "@get-modular/core": "^0.2.0" } },
    { dependencies: { "@get-modular/core": "workspace:*", extra: "1.0.0" } }]) {
    await assert.rejects(admit({ ...next, readPackageManifest: async path => ({
      ...await next.readPackageManifest(path), ...(path === ASSEMBLY_MANIFEST_PATH ? change : {}),
    }) }), /manifest violates/u);
  }
});

test("0.3.0 pair requires the exact accepted ADR-0031 and retains earlier authority", async () => {
  const accepted = read(ASSEMBLY_RUN_SCOPE_DECISION_PATH);
  // A synthetic projection without approval metadata stands for the pending decision.
  const proposed = Buffer.from(accepted.toString("utf8")
    .replace(/^status: accepted$/mu, "status: proposed")
    .replace(/^approved_by:.*\n/mu, "").replace(/^accepted_at:.*\n/mu, ""));
  const registryPath = "architecture/decisions/accepted-decisions.json";
  const registry = JSON.parse(read(registryPath));
  const entry = registry.decisions.find(row => row.id === "ADR-0031");
  const others = registry.decisions.filter(row => row.id !== "ADR-0031"
    && row.path !== ASSEMBLY_RUN_SCOPE_DECISION_PATH);
  const withDecisions = decisions => Buffer.from(JSON.stringify({ ...registry, decisions }));
  const next = {
    // The next Core/Assembly pair leaves every leaf package at its own version.
    readPackageManifest: async path => LEAF_PACKAGES.some(leaf => leafManifestPath(leaf) === path)
      ? JSON.parse(read(path)) : { ...JSON.parse(read(path)), version: "0.3.0" },
  };
  assert.deepEqual(await admit(next), artifacts.slice(2));
  for (const [path, replacement, message] of [
    [ASSEMBLY_RUN_SCOPE_DECISION_PATH, Buffer.from(accepted.toString("utf8").replace("0.3.0", "0.4.0")),
      /accepted ADR-0031/u],
    [ASSEMBLY_RUN_SCOPE_DECISION_PATH, proposed, /accepted ADR-0031/u],
    [registryPath, withDecisions(others), /registered ADR-0031/u],
    [registryPath, withDecisions([...others, { ...entry, immutableDigest: "sha256:" + "0".repeat(64) }]),
      /registered ADR-0031/u],
    [registryPath, withDecisions([...others, entry, entry]), /registered ADR-0031/u],
    [ASSEMBLY_DECISION_PATH, Buffer.from("changed history"), /ADR-0023/u],
    [ASSEMBLY_PUBLICATION_DECISION_PATH, Buffer.from("changed first release"), /ADR-0025/u],
  ]) {
    await assert.rejects(admit({ ...next,
      readBytes: candidate => candidate === path ? replacement : read(candidate),
    }), message);
  }
});

test("0.4.0 pair requires the exact accepted ADR-0035 and retains earlier authority", async () => {
  const accepted = read(ASSEMBLY_PROFILE_COMPLETION_DECISION_PATH);
  // A synthetic projection without approval metadata stands for the pending decision.
  const proposed = Buffer.from(accepted.toString("utf8")
    .replace(/^status: accepted$/mu, "status: proposed")
    .replace(/^approved_by:.*\n/mu, "").replace(/^accepted_at:.*\n/mu, ""));
  const registryPath = "architecture/decisions/accepted-decisions.json";
  const registry = JSON.parse(read(registryPath));
  const entry = registry.decisions.find(row => row.id === "ADR-0035");
  const others = registry.decisions.filter(row => row.id !== "ADR-0035"
    && row.path !== ASSEMBLY_PROFILE_COMPLETION_DECISION_PATH);
  const withDecisions = decisions => Buffer.from(JSON.stringify({ ...registry, decisions }));
  const next = {
    // The next Core/Assembly pair leaves every leaf package at its own version.
    readPackageManifest: async path => LEAF_PACKAGES.some(leaf => leafManifestPath(leaf) === path)
      ? JSON.parse(read(path)) : { ...JSON.parse(read(path)), version: "0.4.0" },
  };
  assert.deepEqual(await admit(next), artifacts.slice(2));
  for (const [path, replacement, message] of [
    [ASSEMBLY_PROFILE_COMPLETION_DECISION_PATH, Buffer.from(accepted.toString("utf8").replace("0.4.0", "0.5.0")),
      /accepted ADR-0035/u],
    [ASSEMBLY_PROFILE_COMPLETION_DECISION_PATH, proposed, /accepted ADR-0035/u],
    [registryPath, withDecisions(others), /registered ADR-0035/u],
    [registryPath, withDecisions([...others, { ...entry, immutableDigest: "sha256:" + "0".repeat(64) }]),
      /registered ADR-0035/u],
    [registryPath, withDecisions([...others, entry, entry]), /registered ADR-0035/u],
    [ASSEMBLY_DECISION_PATH, Buffer.from("changed history"), /ADR-0023/u],
    [ASSEMBLY_PUBLICATION_DECISION_PATH, Buffer.from("changed first release"), /ADR-0025/u],
  ]) {
    await assert.rejects(admit({ ...next,
      readBytes: candidate => candidate === path ? replacement : read(candidate),
    }), message);
  }
});

test("0.5.0 pair requires the exact accepted ADR-0036 and retains earlier authority", async () => {
  const accepted = read(ASSEMBLY_MODULE_ENTRIES_DECISION_PATH);
  // A synthetic projection without approval metadata stands for the pending decision.
  const proposed = Buffer.from(accepted.toString("utf8")
    .replace(/^status: accepted$/mu, "status: proposed")
    .replace(/^approved_by:.*\n/mu, "").replace(/^accepted_at:.*\n/mu, ""));
  const registryPath = "architecture/decisions/accepted-decisions.json";
  const registry = JSON.parse(read(registryPath));
  const entry = registry.decisions.find(row => row.id === "ADR-0036");
  const others = registry.decisions.filter(row => row.id !== "ADR-0036"
    && row.path !== ASSEMBLY_MODULE_ENTRIES_DECISION_PATH);
  const withDecisions = decisions => Buffer.from(JSON.stringify({ ...registry, decisions }));
  const next = {
    // The next Core/Assembly pair leaves every leaf package at its own version.
    readPackageManifest: async path => LEAF_PACKAGES.some(leaf => leafManifestPath(leaf) === path)
      ? JSON.parse(read(path)) : { ...JSON.parse(read(path)), version: "0.5.0" },
  };
  assert.deepEqual(await admit(next), artifacts.slice(2));
  for (const [path, replacement, message] of [
    [ASSEMBLY_MODULE_ENTRIES_DECISION_PATH, Buffer.from(accepted.toString("utf8").replace("0.5.0", "0.6.0")),
      /accepted ADR-0036/u],
    [ASSEMBLY_MODULE_ENTRIES_DECISION_PATH, proposed, /accepted ADR-0036/u],
    [registryPath, withDecisions(others), /registered ADR-0036/u],
    [registryPath, withDecisions([...others, { ...entry, immutableDigest: "sha256:" + "0".repeat(64) }]),
      /registered ADR-0036/u],
    [registryPath, withDecisions([...others, entry, entry]), /registered ADR-0036/u],
    [ASSEMBLY_DECISION_PATH, Buffer.from("changed history"), /ADR-0023/u],
    [ASSEMBLY_PUBLICATION_DECISION_PATH, Buffer.from("changed first release"), /ADR-0025/u],
  ]) {
    await assert.rejects(admit({ ...next,
      readBytes: candidate => candidate === path ? replacement : read(candidate),
    }), message);
  }
});

for (const [version, decision] of [["0.6.0", "ADR-0038"], ["0.7.0", "ADR-0040"], ["0.7.1", "ADR-0042"]]) {
const decisionPath = ASSEMBLY_PAIR_DECISIONS[version].path;
test(`${version} pair requires the exact accepted ${decision} and retains earlier authority`, async () => {
  const accepted = read(decisionPath);
  // A synthetic projection without approval metadata stands for the pending decision.
  const proposed = Buffer.from(accepted.toString("utf8")
    .replace(/^status: accepted$/mu, "status: proposed")
    .replace(/^approved_by:.*\n/mu, "").replace(/^accepted_at:.*\n/mu, ""));
  const registryPath = "architecture/decisions/accepted-decisions.json";
  const registry = JSON.parse(read(registryPath));
  const entry = registry.decisions.find(row => row.id === decision);
  const others = registry.decisions.filter(row => row.id !== decision
    && row.path !== decisionPath);
  const withDecisions = decisions => Buffer.from(JSON.stringify({ ...registry, decisions }));
  const metadataLeaves = new Map([
    ["packages/conformance/package.json", "0.5.1"],
    ["packages/resources/package.json", "0.2.1"],
    ["packages/observation/package.json", "0.2.0"],
  ]);
  const next = {
    // The metadata-only cohort retains its three historical leaf versions.
    readPackageManifest: async path => version === "0.7.1" && metadataLeaves.has(path)
      ? { ...JSON.parse(read(path)), version: metadataLeaves.get(path) }
      : LEAF_PACKAGES.some(leaf => leafManifestPath(leaf) === path)
        ? JSON.parse(read(path)) : { ...JSON.parse(read(path)), version },
  };
  assert.deepEqual(await admit(next), artifacts.slice(2));
  for (const [path, replacement, message] of [
    [decisionPath, Buffer.from(accepted.toString("utf8").replace(version, "0.8.0")),
      new RegExp(`accepted ${decision}`, "u")],
    [decisionPath, proposed, new RegExp(`accepted ${decision}`, "u")],
    [registryPath, withDecisions(others), new RegExp(`registered ${decision}`, "u")],
    [registryPath, withDecisions([...others, { ...entry, immutableDigest: "sha256:" + "0".repeat(64) }]),
      new RegExp(`registered ${decision}`, "u")],
    [registryPath, withDecisions([...others, entry, entry]), new RegExp(`registered ${decision}`, "u")],
    [ASSEMBLY_DECISION_PATH, Buffer.from("changed history"), /ADR-0023/u],
    [ASSEMBLY_PUBLICATION_DECISION_PATH, Buffer.from("changed first release"), /ADR-0025/u],
  ]) {
    await assert.rejects(admit({ ...next,
      readBytes: candidate => candidate === path ? replacement : read(candidate),
    }), message);
  }
});

}

test("stable public 0.8+ pairs authenticate the release policy without weakening historical admission", async () => {
  const authority = ASSEMBLY_PAIR_DECISIONS["0.8.0"];
  const registryPath = "architecture/decisions/accepted-decisions.json";
  const registry = JSON.parse(read(registryPath));
  const decision = read(authority.path);
  const manifests = version => async path => {
    const manifest = JSON.parse(read(path));
    return [ASSEMBLY_MANIFEST_PATH, "packages/core/package.json"].includes(path)
      ? { ...manifest, version } : manifest;
  };
  for (const version of ["0.8.0", "0.8.1", "0.9.0", "0.10.0"]) {
    assert.deepEqual(await admit({ readPackageManifest: manifests(version) }), artifacts.slice(2));
  }
  for (const [path, replacement, message] of [
    [authority.path, Buffer.from(`${decision.toString("utf8")}\nchanged`), /accepted ADR-0044/u],
    [registryPath, Buffer.from(JSON.stringify({ ...registry, decisions: registry.decisions.filter(row => row.id !== "ADR-0044") })), /registered ADR-0044/u],
    [registryPath, Buffer.from(JSON.stringify({ ...registry, decisions: registry.decisions.map(row => row.id === "ADR-0044"
      ? { ...row, immutableDigest: `sha256:${"0".repeat(64)}` } : row) })), /registered ADR-0044/u],
  ]) {
    await assert.rejects(admit({ readPackageManifest: manifests("0.8.1"),
      readBytes: candidate => candidate === path ? replacement : read(candidate) }), message);
  }
  for (const [coreVersion, assemblyVersion, change] of [
    ["0.8.0", "0.8.1", {}], ["0.8.0-rc.0", "0.8.0-rc.0", {}], ["1.0.0", "1.0.0", {}],
    ["0.8.1", "0.8.1", { private: true }],
  ]) {
    await assert.rejects(admit({ readPackageManifest: async path => {
      const manifest = JSON.parse(read(path));
      return path === ASSEMBLY_MANIFEST_PATH ? { ...manifest, version: assemblyVersion, ...change }
        : path === "packages/core/package.json" ? { ...manifest, version: coreVersion } : manifest;
    } }), /pair|manifest violates/u);
  }
});

test("metadata pair requires every exact coordinated leaf manifest", async () => {
  const versions = new Map([
    [ASSEMBLY_MANIFEST_PATH, "0.7.1"], ["packages/core/package.json", "0.7.1"],
    ["packages/conformance/package.json", "0.5.1"],
    ["packages/resources/package.json", "0.2.1"],
    ["packages/observation/package.json", "0.2.0"],
  ]);
  const readPackageManifest = async path => {
    const manifest = JSON.parse(read(path));
    return { ...manifest, version: versions.get(path) ?? manifest.version };
  };
  assert.deepEqual(await admit({ readPackageManifest }), artifacts.slice(2));
  for (const leaf of ["conformance", "resources", "observation"]) {
    const manifestPath = `packages/${leaf}/package.json`;
    await assert.rejects(admit({ readPackageManifest: async path => ({
      ...await readPackageManifest(path), ...(path === manifestPath ? { version: "0.9.0" } : {}),
    }) }), /exact coordinated leaf profile/u);
    await assert.rejects(admit({ readPackageManifest: async path => path === manifestPath
      ? undefined : readPackageManifest(path) }), /exact coordinated leaf profile/u);
    const missing = Error(`${leaf} package absent`);
    await assert.rejects(admit({ readPackageManifest: async path => {
      if (path === manifestPath) throw missing;
      return readPackageManifest(path);
    } }), error => error === missing);
  }
});
