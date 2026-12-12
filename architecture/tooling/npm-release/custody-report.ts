import assert from "node:assert/strict";
import { mkdir, readdir, realpath, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { nativeIdentity } from "../../../tests/qualification/m3-custody-context.ts";
import { readBytes, readJournal } from "../../../tests/qualification/support/m1-retained-observations.mjs";
import { readPackageArchive } from "../../../tests/qualification/support/package-archive.mjs";
import { cellIds, qualification, supportLimits, type Run } from "./custody.ts";
import { encode, fileRef, orderedRefs, sha256, type Ref } from "./custody-transport.ts";
import { list, record, repository, text } from "./policy.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const decision = "docs/decisions/0046-admit-ordinary-0-x-retained-release-custody.md";
const acceptedIndex = "docs/decisions/README.md";
const contractLedger = "architecture/authority/diagnostic-generation-two-ledger.json";
const qualificationLedger = "architecture/authority/v1-qualification-ledger.json";
const applicability = "research/releases/custody-policy/applicability-281.json";
const budgetPaths = ["research/releases/custody-policy/budget-comment-7590354559.json",
  "research/releases/custody-policy/budget-records.json", "research/releases/custody-policy/budget-records.tar.gz"];
const releasePolicies = ["docs/decisions/0018-close-implementation-readiness-rules.md",
  "docs/decisions/0044-admit-checked-public-release-automation-and-effect.md",
  "docs/decisions/0045-admit-public-lifecycle-kernel-releases.md"];
const resourcePaths = ["architecture/contracts/v1/resource-profile.json", "architecture/qualification/v1/resource-profile-v2.json"];
const contractPaths = ["architecture/authority/diagnostic-generation-two-ledger.json",
  "architecture/authority/implementation-clarifications-ledger.json", "architecture/authority/object-resource-coverage-ledger.json",
  "architecture/qualification/generation-two/contract.json", "architecture/qualification/v1/diagnostic-contract.json"];
const nativeFixtureFiles = ["descriptor-expected.json", "descriptor-fixtures.json", "expected.json", "fixtures.json",
  "invocation-expected.json", "invocation-fixtures.json", "m3-object-inputs.json", "p500-expected.json", "p500-fixtures.json",
  "semantic-expected.json", "semantic-fixtures.json"];
async function value(path: string): Promise<unknown> {
  // Retain the owning native reader's bounded file limit for complete results.
  const bytes = await readBytes(path);
  const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
  assert.ok(bytes.equals(encode(parsed)) || bytes.equals(Buffer.from(JSON.stringify(parsed, null, 2) + "\n")),
    "custody.report-complete-json");
  return parsed;
}
const json = async (path: string): Promise<Record<string, unknown>> => record(await value(path));
const prefix = "evidence/m3/expanded/";
const pack = `${prefix}m3-diagnostics-pack/`;
const native = `${prefix}m3-diagnostics-native/`;

/** Reconstructible report projection. Semantic admission remains with the owning verifiers. */
export async function makeQualification(workspace: string, sourceCommit: string, ci: Run, m3: Run, apiReferences: readonly Ref[]): Promise<Buffer> {
  assert.equal(ci.sourceCommit, sourceCommit); assert.equal(m3.sourceCommit, sourceCommit);
  const subject = await json(join(workspace, pack, "pack/subject.json")), originalSource = record(subject.source);
  assert.equal(originalSource.commit, sourceCommit); assert.equal(record(subject.input).exactSourceSHA, sourceCommit);
  assert.deepEqual(await json(join(workspace, pack, "pack/source-inputs.json")), originalSource, "custody.report-source-inputs");
  const sourceEntries = list(originalSource.entries).map(record);
  assert.equal(originalSource.sha256, sha256(Buffer.from(JSON.stringify(sourceEntries, null, 2) + "\n")), "custody.report-source-inventory");
  assert.equal(new Set(sourceEntries.map(entry => text(entry.path))).size, sourceEntries.length, "custody.report-source-unique");
  const get = (path: string) => fileRef(workspace, path);
  async function immutable(path: string, bytes: Buffer): Promise<Ref> {
    const parent = join(workspace, dirname(path));
    await mkdir(parent, { recursive: true });
    assert.equal(await realpath(parent), parent, "custody.report-output-parent");
    try { await writeFile(join(workspace, path), bytes, { flag: "wx", mode: 0o600 }); }
    catch (error) {
      assert.ok(error instanceof Error && "code" in error && error.code === "EEXIST");
      assert.ok((await readBytes(join(workspace, path))).equals(bytes), "custody.report-projection-changed");
    }
    return get(path);
  }
  const put = (name: string, value: unknown) => immutable(`evidence/report/${name}.json`, encode(value));
  async function sourceBytes(path: string): Promise<Buffer> {
    const bytes = await readBytes(join(root, path), 16 * 1024 * 1024);
    const entry = sourceEntries.find(row => row.path === path);
    assert.ok(entry, "custody.report-source-member");
    assert.equal(entry.bytes, bytes.length, "custody.report-source-bytes");
    assert.equal(entry.sha256, sha256(bytes), "custody.report-source-sha256");
    return bytes;
  }
  async function source(path: string): Promise<Ref> {
    return immutable(`evidence/source/${path}`, await sourceBytes(path));
  }
  async function index(name: string, paths: readonly string[]): Promise<Ref> {
    return put(name, await Promise.all([...new Set(paths)].sort().map(get)));
  }
  async function sourceIndex(name: string, paths: readonly string[]): Promise<Ref> {
    return put(name, await Promise.all([...new Set(paths)].sort().map(source)));
  }
  const archiveIdentity = record(record(subject.archive).identity);
  const archivePath = `${prefix}m3-generated-archive/core.tgz`;
  const archiveBytes = await readBytes(join(workspace, archivePath), 16 * 1024 * 1024);
  assert.equal(sha256(archiveBytes), archiveIdentity.sha256);
  const archive = readPackageArchive(archiveBytes, { sha256: text(archiveIdentity.sha256), integrity: text(archiveIdentity.integrity) });
  assert.ok(archive); assert.deepEqual(archive.inventory, subject.inventory);
  const manifestBytes: unknown = archive.files.get("package.json"); assert.ok(Buffer.isBuffer(manifestBytes));
  const packageManifest = record(JSON.parse(manifestBytes.toString("utf8")));
  assert.equal(packageManifest.name, "@get-modular/core");
  const sourceManifest = record(JSON.parse((await sourceBytes("packages/core/package.json")).toString("utf8")));
  assert.equal(packageManifest.version, sourceManifest.version);
  const originalCollectionPath = `${prefix}m3-diagnostics-collector/collection.json`;
  const originalCollection = await json(join(workspace, originalCollectionPath));
  assert.equal(originalCollection.sourceCommit, sourceCommit);
  assert.equal(originalCollection.runnerCommit, sourceCommit); assert.equal(originalCollection.claim, "not-claimed");
  assert.equal(originalCollection.outcome, "six-diagnostic-rows-verified");
  assert.deepEqual(originalCollection.archiveIdentity, archiveIdentity);
  assert.deepEqual(await json(join(workspace, pack, "build-tools-before.json")), await json(join(workspace, pack, "build-tools-after.json")));
  const observedApi = orderedRefs([...apiReferences].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const reference of observedApi) assert.deepEqual(await get(reference.path), reference);
  const contextPaths = ["pack", "node-24-linux", "node-24-macos", "node-24-windows", "native", "collector"]
    .flatMap(role => ["producing-context.json", "producing-jobs.json", "host-identity.json"].map(file => `${prefix}m3-diagnostics-${role}/${file}`));
  const runObservations = await put("run-observations", [...observedApi, ...await Promise.all(contextPaths.map(get))]
    .sort((a, b) => a.path < b.path ? -1 : 1));
  const installation = await json(join(workspace, native, "native-installation.json"));
  const nativeHost = await json(join(workspace, native, "host-identity.json"));
  const chromium = await json(join(workspace, native, "chromium-runtime-identity.json"));
  const electron = await json(join(workspace, native, "electron-runtime-identity.json"));
  const nativeVersions = record(installation.versions);
  const browserVersion = /^HeadlessChrome\/(\d+\.\d+\.\d+\.\d+)$/u.exec(text(chromium.product));
  assert.ok(browserVersion, "custody.report-chromium-version");
  assert.match(text(nativeVersions.browserVersion), new RegExp(
    `^(?:Chromium|Google Chrome(?: for Testing)?|HeadlessChrome) ${browserVersion[1]!.replaceAll(".", "\\.")}$`, "u"));
  for (const kind of ["chromium", "electron"] as const) {
    const result = await json(join(workspace, native, kind, "result.json"));
    assert.equal(result.exactSourceSHA, sourceCommit); assert.equal(result.archiveSha256, archiveIdentity.sha256);
    assert.equal(result.integrity, archiveIdentity.integrity);
    assert.deepEqual(kind === "chromium" ? chromium : electron, nativeIdentity(kind, result), "custody.report-native-identity");
    const input = await json(join(workspace, native, `${kind}-input.json`));
    const binary = record(record(installation.binaries)[kind]);
    assert.equal(input[kind === "chromium" ? "chromiumExecutable" : "absoluteelectronExecutable"], binary.path);
    if (kind === "chromium") assert.equal(input.expectedBrowserVersion, chromium.product);
    else {
      assert.equal(result.executableHash, binary.sha256); assert.equal(input.expectedElectronVersion, nativeVersions.electron);
      assert.equal(nativeVersions.electronVersion, `v${text(nativeVersions.electron)}`);
    }
  }
  const parityRoot = pack + "retained/replay/";
  const parityCases = list(await value(join(workspace, parityRoot, "case-inventory.json")));
  assert.ok(parityCases.length > 0 && parityCases.length <= 20_000, "custody.report-parity-case-bound");
  const fixtureNames = parityCases.map((_item, index) => `${String(index).padStart(5, "0")}.json`);
  assert.deepEqual((await readdir(join(workspace, parityRoot, "fixtures"))).sort(), fixtureNames, "custody.report-parity-fixture-inventory");
  const cells = [], casePaths: string[] = ["input.json", "case-inventory.json", "direct/ordered-many.json", "generated/ordered-many.json"]
    .map(file => parityRoot + file).concat(fixtureNames.map(file => parityRoot + "fixtures/" + file));
  for (const [position, id] of cellIds.entries()) {
    const [rowId, realm] = id.split("/"); assert.ok(rowId && realm);
    let runtime: Record<string, unknown>, expected: Ref, observations: Ref, applicabilityEvidence: Ref;
    if (position < 3) {
      const owner = `${prefix}m3-diagnostics-${rowId}/`;
      const host = await json(join(workspace, owner, "host-identity.json"));
      const tools = await json(join(workspace, owner, "toolchain.json")), node = record(tools.node);
      assert.equal(host.nodeExecutableSha256, node.sha256); assert.equal(host.nodeVersion, node.version);
      runtime = { engine: "node", version: node.version, executableSha256: node.sha256,
        osType: host.osType, osRelease: host.osRelease, osVersion: host.osVersion, architecture: host.architecture,
        realm, browserBuild: null, electronVersion: null, embeddedNode: null, embeddedChromium: null };
      const expectedPath = `${owner}${rowId}-capture/expected.json`; casePaths.push(expectedPath);
      const plan = await json(join(workspace, expectedPath)), platform = record(plan.platform);
      assert.deepEqual(plan.toolchain, tools, "custody.report-node-toolchain");
      assert.deepEqual({ type: platform.type, release: platform.release, version: platform.version, arch: platform.arch },
        { type: host.osType, release: host.osRelease, version: host.osVersion, arch: host.architecture }, "custody.report-node-host");
      expected = await get(expectedPath);
      const journalPath = `${owner}${rowId}-execution/observations/`;
      const events: unknown[] = await readJournal(join(workspace, journalPath));
      observations = await index(`observations-${rowId}`, [
        `${owner}${rowId}-capture/observations-anchor.json`, `${owner}${rowId}-capture/seal-anchor.json`,
        `${owner}${rowId}-capture/summary.json`, `${owner}${rowId}-execution/seal.json`,
        ...events.map((_event, index) => journalPath + `${String(index).padStart(6, "0")}.json`),
      ]);
      applicabilityEvidence = expected;
    } else {
      const kind = position < 5 ? "chromium" : "electron", binary = record(record(installation.binaries)[kind]);
      const identity = position < 5 ? undefined : record(electron[realm]);
      if (identity) {
        assert.equal(identity.os, "linux"); assert.equal(identity.arch, nativeHost.architecture);
        assert.equal(identity.electron, nativeVersions.electron);
      }
      runtime = { engine: kind, version: identity ? identity.electron : browserVersion[1],
        executableSha256: binary.sha256, osType: nativeHost.osType, osRelease: nativeHost.osRelease,
        osVersion: nativeHost.osVersion, architecture: nativeHost.architecture, realm,
        browserBuild: identity ? null : `${text(chromium.product)} ${text(chromium.revision)}`,
        electronVersion: identity?.electron ?? null, embeddedNode: identity?.node ?? null, embeddedChromium: identity?.chrome ?? null };
      const fixturePaths = nativeFixtureFiles.map(file => `${native}${kind}/${file}`); casePaths.push(...fixturePaths);
      expected = await index(`expected-${kind}-${realm}`, fixturePaths);
      const actualRealm = realm === "dedicated-worker" ? "worker" : realm;
      // Electron save() emits compact main/renderer JSON without LF. Preserve
      // those bytes as references; both drivers' result.json records have LF.
      observations = await get(`${native}${kind}/${actualRealm}.json`);
      // The existing semantic oracle verifies the exact unmet IDs/reasons in
      // these original realm records against the accepted #281 disposition.
      applicabilityEvidence = observations;
    }
    cells.push({ id, runtime, expected, observations, applicability: applicabilityEvidence });
  }
  const budgetRecords = await sourceIndex("budget-inputs", [...budgetPaths, decision]);
  const budgets = await put("budgets", { inputs: budgetRecords,
    runtime: "inconclusive", daily: "unmeasured", promotion: "unmeasured", qualificationSize: "review-trigger-exceeded",
    continuation: "bounded-ordinary-0x-custody-only", conformancePromotion: "none" });
  const report = {
    kind: "gm-core-custody-qualification", schemaVersion: 1, repository, scope: "generated-core-0x-custody", claim: "not-claimed",
    source: { commit: sourceCommit, tree: originalSource.tree, manifest: await get(pack + "pack/source-inputs.json") },
    archive: { name: "@get-modular/core", version: packageManifest.version, bytes: archiveBytes.length,
      sha256: archiveIdentity.sha256, integrity: archiveIdentity.integrity, inventory: await put("archive-inventory", archive.inventory) },
    authority: { decision: await source(decision), acceptedIndex: await source(acceptedIndex),
      contractLedger: await source(contractLedger), qualificationLedger: await source(qualificationLedger),
      applicability: await source(applicability), releasePolicy: await sourceIndex("release-policy", releasePolicies) },
    verifier: { commit: sourceCommit, sourceInventory: await get(pack + "trusted-runner.json") },
    build: { subject: await get(pack + "pack/subject.json"), host: await get(pack + "pack-host.json"),
      toolsBefore: await get(pack + "build-tools-before.json"), toolsAfter: await get(pack + "build-tools-after.json"),
      sourceInputs: await get(pack + "pack/source-inputs.json") },
    runs: { ci, m3, observations: runObservations },
    evidence: { construction: await get(pack + "construction/result.json"), parity: await get(pack + "retained/replay/result.json"),
      collection: await get(originalCollectionPath), packageAudit: await get(pack + "pack/subject.json"),
      structuralCounters: await get(originalCollectionPath), restoration: await get(pack + "custody/restoration.json"), budgets },
    supportEnvelope: { entrypoints: ["compileComposition", "compileCompositionJson"],
      contract: await sourceIndex("contract-inputs", contractPaths), resources: await sourceIndex("resource-inputs", resourcePaths),
      caseInputs: await index("case-inputs", casePaths), cells, typeConsumers: await get(originalCollectionPath), limits: supportLimits },
    releaseManifest: await get("release/release.json"), outcome: "verified",
  };
  const bytes = encode(report); qualification(bytes); return bytes;
}
