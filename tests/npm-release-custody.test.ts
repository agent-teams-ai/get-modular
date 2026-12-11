import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { Header } from "tar";
import { assetNames, attestation, capsule, cellIds, evidenceKey, publisher, qualification, run,
  supportLimits, verifyAssets } from "../architecture/tooling/npm-release/custody.ts";
import { containerInventory, encode, fileRef, type Member } from "../architecture/tooling/npm-release/custody-transport.ts";
import { archiveHashes, packageIds, repository } from "../architecture/tooling/npm-release/policy.ts";

// Synthetic parser/join fixtures only. No record here represents an executed runtime or issued custody.
const source = "a".repeat(40), tree = "b".repeat(40);
const sha256 = (value: Uint8Array): string => createHash("sha256").update(value).digest("hex");
const reference = (path: string, content: Buffer = Buffer.from(path)) => ({ path, sha256: sha256(content), bytes: content.length });
const references = (directory: string, names: readonly string[]) =>
  Object.fromEntries(names.map(name => [name, reference(`${directory}/${name}.json`)]));
const releaseBytes = (value: unknown): Buffer => Buffer.from(JSON.stringify(value, null, 2) + "\n");
function fixture() {
  const manifest = { schemaVersion: 1, repository, source, packages: packageIds.map(id => ({
    name: `@get-modular/${id}`, version: "0.8.0", file: `get-modular-${id}-0.8.0.tgz`, ...archiveHashes(Buffer.from(id)),
  })) };
  const runs = { repository, workflow: ".github/workflows/ci.yml", sourceCommit: source, runId: "12345", attempt: 1 };
  const report = {
    kind: "gm-core-custody-qualification", schemaVersion: 1, repository, scope: "generated-core-0x-custody",
    claim: "not-claimed", source: { commit: source, tree, manifest: reference("source/manifest.json") },
    archive: { name: "@get-modular/core", version: "0.8.0", bytes: 4, ...archiveHashes(Buffer.from("core")),
      inventory: reference("archive/inventory.json") },
    authority: references("authority", ["decision", "acceptedIndex", "contractLedger", "qualificationLedger", "applicability", "releasePolicy"]),
    verifier: { commit: source, sourceInventory: reference("source/verifier.json") },
    build: references("build", ["subject", "host", "toolsBefore", "toolsAfter", "sourceInputs"]),
    runs: { ci: runs, m3: { ...runs, workflow: ".github/workflows/m3-runtime-matrix.yml", runId: "67890" },
      observations: reference("runs/observations.json") },
    evidence: references("evidence", ["construction", "parity", "collection", "packageAudit", "structuralCounters", "restoration", "budgets"]),
    supportEnvelope: { entrypoints: ["compileComposition", "compileCompositionJson"],
      contract: reference("support/contract.json"), resources: reference("support/resources.json"), caseInputs: reference("support/cases.json"),
      cells: cellIds.map((id, index) => ({ id, runtime: {
        engine: index < 3 ? "node" : index < 5 ? "chromium" : "electron",
        version: index < 3 ? "v24.21.0" : index < 5 ? "HeadlessChrome/150.0.0.0" : "44.2.0",
        executableSha256: "c".repeat(64), osType: index === 1 ? "Darwin" : index === 2 ? "Windows_NT" : "Linux",
        osRelease: "fixture-release", osVersion: "fixture-host", architecture: "x64", realm: id.split("/")[1]!,
        browserBuild: index >= 3 && index < 5 ? "HeadlessChrome/150.0.0.0 revision-fixture" : null,
        electronVersion: index >= 5 ? "44.2.0" : null, embeddedNode: index >= 5 ? "24.21.0" : null,
        embeddedChromium: index >= 5 ? "150.0.0.0" : null,
      }, expected: reference(`cells/${index}/expected.json`), observations: reference(`cells/${index}/observations.json`),
      applicability: reference(`cells/${index}/applicability.json`) })),
      typeConsumers: reference("support/type-consumers.json"), limits: [...supportLimits] },
    releaseManifest: reference("release/release.json", releaseBytes(manifest)), outcome: "verified",
  };
  return { report, manifest };
}
type Report = ReturnType<typeof fixture>["report"];
function rejectReport(mutate: (value: Report) => void, reason?: RegExp): void {
  const { report } = fixture(); mutate(report);
  if (reason) assert.throws(() => qualification(encode(report)), reason);
  else assert.throws(() => qualification(encode(report)));
}
function statement(qualificationRef = reference("qualification.json"), capsuleRef = reference("capsule.json"), key = "d".repeat(64)) {
  return { kind: "gm-core-release-attestation", schemaVersion: 1, repository, qualification: qualificationRef,
    evidenceKey: key, capsule: capsuleRef, publisher: { ...publisher }, claim: "not-claimed",
    custody: "established", promotion: "none", outcome: "verified" };
}

test("custody report admits only its fixed seven-realm shape and preserves private claims", () => {
  const { report } = fixture(), parsed = qualification(encode(report));
  assert.equal(parsed.row.claim, "not-claimed"); assert.equal(parsed.source.commit, source);
  assert.deepEqual(report.supportEnvelope.cells.map(cell => cell.id), [
    "node-24-linux/main", "node-24-macos/main", "node-24-windows/main", "chromium-window/window",
    "chromium-dedicated-worker/dedicated-worker", "electron-desktop-smoke/main", "electron-desktop-smoke/renderer",
  ]);
  const mutations: ((value: Report) => void)[] = [
    value => { value.supportEnvelope.cells.pop(); },
    value => { value.supportEnvelope.cells.push(structuredClone(value.supportEnvelope.cells[0]!)); },
    value => { value.supportEnvelope.cells.reverse(); },
    value => { value.supportEnvelope.cells[1] = structuredClone(value.supportEnvelope.cells[0]!); },
    value => { value.supportEnvelope.cells[4]!.runtime.realm = "window"; },
    value => { value.supportEnvelope.cells[5]!.runtime.engine = "node"; },
    value => { value.supportEnvelope.cells[2]!.runtime.osType = "Linux"; },
    value => { value.supportEnvelope.cells[0]!.runtime.version = "v26.11.1"; },
    value => { value.supportEnvelope.cells[0]!.runtime.browserBuild = "inapplicable"; },
    value => { value.supportEnvelope.cells[3]!.runtime.browserBuild = null; },
    value => { value.supportEnvelope.cells[6]!.runtime.electronVersion = "44.2.1"; },
    value => { value.supportEnvelope.cells[6]!.runtime.embeddedChromium = null; },
    value => { value.supportEnvelope.entrypoints.reverse(); },
    value => { value.supportEnvelope.limits.pop(); },
  ];
  for (const mutate of mutations) rejectReport(mutate);
});

test("new custody JSON refuses duplicate fields, alternate order, whitespace, truncation and malformed UTF-8", () => {
  const valid = encode(fixture().report);
  const duplicate = Buffer.from(valid.toString("utf8").replace('"schemaVersion":1', '"schemaVersion":99,"schemaVersion":1'));
  const reordered = Buffer.from(valid.toString("utf8").replace(
    '"kind":"gm-core-custody-qualification","schemaVersion":1',
    '"schemaVersion":1,"kind":"gm-core-custody-qualification"'));
  const marker = valid.indexOf("fixture-host"); assert.ok(marker > 0);
  const invalidUtf8 = Buffer.from(valid); invalidUtf8[marker] = 0xff;
  for (const bytes of [duplicate, reordered, Buffer.from(JSON.stringify(fixture().report, null, 2) + "\n"),
    valid.subarray(0, -1), Buffer.concat([valid, Buffer.from("\n")]), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), valid]),
    invalidUtf8, Buffer.from(valid.toString("utf8").replace('"attempt":1', '"attempt":1e0'))]) {
    assert.throws(() => qualification(bytes));
  }
});

test("report source, exact CI/M3 workflows and reference identities remain bound", () => {
  for (const mutate of [
    (value: Report) => { value.verifier.commit = "f".repeat(40); },
    (value: Report) => { value.runs.ci.sourceCommit = "f".repeat(40); },
    (value: Report) => { value.runs.m3.sourceCommit = "f".repeat(40); },
    (value: Report) => { value.runs.ci.workflow = value.runs.m3.workflow; },
    (value: Report) => { value.archive.version = "1.0.0"; },
    (value: Report) => { value.archive.integrity = value.archive.integrity.slice(0, -3) + "B=="; },
    (value: Report) => { value.archive.bytes = -1; },
    (value: Report) => { value.source.commit = "A".repeat(40); },
    (value: Report) => { value.releaseManifest.path = "release/other.json"; },
    (value: Report) => { value.source.manifest.path = "../source.json"; },
    (value: Report) => { value.source.manifest.sha256 = "F".repeat(64); },
    (value: Report) => { value.claim = "runtime-conformant"; },
    (value: Report) => { Object.assign(value, { promotion: "release-eligible" }); },
  ]) rejectReport(mutate);
  const validRun = fixture().report.runs.m3;
  assert.deepEqual(run(validRun), validRun);
  for (const runId of ["0", "01", "-1", "1e5", "9007199254740993"]) assert.throws(() => run({ ...validRun, runId }));
  for (const attempt of [0, -0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => run({ ...validRun, attempt }));
});

test("attestations bind the fixed publisher and cannot promote not-claimed evidence", () => {
  assert.deepEqual(publisher, { repository: "agent-teams-ai/.github", workflow: ".github/workflows/npm-publish.yml",
    commit: "ff94f77116923d7842a37a8004a5f4e31d65201e" });
  const valid = statement(); assert.equal(attestation(encode(valid)).evidenceKey, valid.evidenceKey);
  for (const changed of [{ ...valid, claim: "conformant" }, { ...valid, promotion: "release-eligible" },
    { ...valid, custody: "not-established" }, { ...valid, outcome: "pending" },
    { ...valid, publisher: { ...publisher, commit: "f".repeat(40) } },
    { ...valid, publisher: { ...publisher, workflow: ".github/workflows/other.yml" } },
    { ...valid, publisher: { ...publisher, repository } },
    { ...valid, qualification: reference("alternate.json") }, { ...valid, capsule: reference("alternate.json") }]) {
    assert.throws(() => attestation(encode(changed)));
  }
});

test("attestations reject alternate publisher field order", () => {
  const valid = statement();
  const reordered = { ...valid, publisher: { commit: publisher.commit, workflow: publisher.workflow, repository: publisher.repository } };
  assert.throws(() => attestation(encode(reordered)), /custody.closed-ordered-fields/u);
});

test("evidence keys bind every input byte, selected Core and unchanged publisher", () => {
  const { report, manifest } = fixture();
  const q = encode(report), release = releaseBytes(manifest), key = evidenceKey(q, release);
  const expected = sha256(Buffer.concat([Buffer.from("gm-core-custody/v1\0"), encode({
    qualificationSha256: sha256(q), releaseManifestSha256: sha256(release),
    publisherCommit: "ff94f77116923d7842a37a8004a5f4e31d65201e",
  })]));
  assert.equal(key, expected); assert.equal(evidenceKey(Buffer.from(q), Buffer.from(release)), key);
  const keys = new Set([key]);
  for (const mutate of [
    (value: Report) => { value.evidence.parity = reference("evidence/parity.json", Buffer.from("changed observed outcome")); },
    (value: Report) => { value.build.toolsAfter = reference("build/toolsAfter.json", Buffer.from("changed tool inventory")); },
    (value: Report) => { value.runs.m3.attempt += 1; },
    (value: Report) => { value.supportEnvelope.cells[3]!.runtime.browserBuild += "-different"; },
    (value: Report) => { value.supportEnvelope.cells[4]!.applicability = reference("cells/4/applicability.json", Buffer.from("changed applicability")); },
  ]) {
    const changed = structuredClone(report); mutate(changed);
    const changedKey = evidenceKey(encode(changed), release); assert.ok(!keys.has(changedKey)); keys.add(changedKey);
  }
  const changedManifest = structuredClone(manifest); changedManifest.packages[1]!.sha256 = "f".repeat(64);
  const changedRelease = releaseBytes(changedManifest);
  const changedReport = { ...report, releaseManifest: reference("release/release.json", changedRelease) };
  assert.notEqual(evidenceKey(encode(changedReport), changedRelease), key);
  assert.throws(() => evidenceKey(q, changedRelease));
  assert.throws(() => evidenceKey(encode({ ...report, archive: { ...report.archive, sha256: "f".repeat(64) } }), release));
  assert.throws(() => evidenceKey(encode({ ...report, releaseManifest: { ...report.releaseManifest,
    bytes: report.releaseManifest.bytes + 1 } }), release), /custody\.manifest-byte-count/u);
});

interface TarFile { readonly path: string; readonly content: Buffer }
function tar(files: readonly TarFile[]): Buffer {
  return gzipSync(Buffer.concat([...files.flatMap(file => {
    const header = new Header({ path: file.path, type: "File", mode: 0o644, uid: 0, gid: 0,
      size: file.content.length, mtime: new Date(0) });
    header.encode(); assert.ok(header.block);
    return [header.block, file.content, Buffer.alloc((512 - file.content.length % 512) % 512)];
  }), Buffer.alloc(1024)]));
}
async function retainedFixture(directory: string, data = fixture()) {
  const { report, manifest } = data, q = encode(report), release = releaseBytes(manifest), key = evidenceKey(q, release);
  await writeFile(join(directory, "qualification.json"), q);
  for (const name of ["evidence.tar.gz", "recovery.tar.gz"]) {
    await writeFile(join(directory, name), tar([{ path: "fixture.txt", content: Buffer.from("synthetic transport only\n") }]));
  }
  await writeFile(join(directory, "release.tar.gz"), tar([{ path: "release.json", content: release },
    ...manifest.packages.map(item => ({ path: item.file, content: Buffer.from(item.name.slice("@get-modular/".length)) }))]));
  const assets = [], members: Member[] = [];
  for (const name of assetNames) {
    assets.push(await fileRef(directory, name));
    if (name !== "qualification.json") members.push(...(await containerInventory(join(directory, name)))
      .map(member => ({ ...member, path: `${name}/${member.path}` })));
  }
  const index = { kind: "gm-core-custody-capsule", schemaVersion: 1, evidenceKey: key, assets, members };
  const save = async () => {
    await writeFile(join(directory, "capsule.json"), encode(index));
    return encode(statement(await fileRef(directory, "qualification.json"), await fileRef(directory, "capsule.json"), index.evidenceKey));
  };
  return { index, save, report };
}

test("retained assets re-read identically and reject missing, changed or unlisted bytes", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "gm-custody-content-")));
  try {
    const retained = await retainedFixture(directory), statementBytes = await retained.save();
    assert.deepEqual((await verifyAssets(directory, statementBytes)).row, retained.report);
    assert.deepEqual((await verifyAssets(directory, Buffer.from(statementBytes))).row, retained.report);
    const original = await readFile(join(directory, "evidence.tar.gz"));
    await rm(join(directory, "evidence.tar.gz"));
    await assert.rejects(verifyAssets(directory, statementBytes), { code: "ENOENT" });
    await writeFile(join(directory, "evidence.tar.gz"), Buffer.from("changed"));
    await assert.rejects(verifyAssets(directory, statementBytes));
    await writeFile(join(directory, "evidence.tar.gz"), original);
    retained.index.members.pop();
    await assert.rejects(verifyAssets(directory, await retained.save()), /custody\.complete-container-set/u);
    const validIndex = capsule(encode({ ...retained.index, members: [...retained.index.members] }));
    assert.equal(validIndex.evidenceKey, retained.index.evidenceKey);
    for (const assets of [retained.index.assets.slice(1), [...retained.index.assets].reverse(),
      [retained.index.assets[0]!, ...retained.index.assets]]) {
      assert.throws(() => capsule(encode({ ...retained.index, assets })));
    }
    const duplicate = retained.index.members[0]!;
    assert.throws(() => capsule(encode({ ...retained.index, members: [duplicate, duplicate] })), /custody\.sorted-members/u);

    const wrongKey = await retainedFixture(directory);
    wrongKey.index.evidenceKey = "f".repeat(64);
    await assert.rejects(verifyAssets(directory, await wrongKey.save()), /custody\.derived-evidence-key/u);

    const wrongPackage = await retainedFixture(directory);
    const { manifest } = fixture();
    await writeFile(join(directory, "release.tar.gz"), tar([{ path: "release.json", content: releaseBytes(manifest) },
      ...manifest.packages.map(item => ({ path: item.file,
        content: Buffer.from(item.name === "@get-modular/core" ? "changed Core" : item.name.slice("@get-modular/".length)) }))]));
    const releaseIndex = wrongPackage.index.assets.findIndex(asset => asset.path === "release.tar.gz");
    wrongPackage.index.assets[releaseIndex] = await fileRef(directory, "release.tar.gz");
    wrongPackage.index.members = wrongPackage.index.members.filter(member => !member.path.startsWith("release.tar.gz/"));
    wrongPackage.index.members.push(...(await containerInventory(join(directory, "release.tar.gz")))
      .map(member => ({ ...member, path: `release.tar.gz/${member.path}` })));
    await assert.rejects(verifyAssets(directory, await wrongPackage.save()), /custody\.actual-release-package/u);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("actual retained Core size and SRI reject self-consistent rehashed metadata", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "gm-custody-core-binding-")));
  try {
    const wrongSize = fixture(); wrongSize.report.archive.bytes += 1;
    const sizeFixture = await retainedFixture(directory, wrongSize);
    await assert.rejects(verifyAssets(directory, await sizeFixture.save()), /custody\.core-byte-count/u);

    const wrongIntegrity = fixture();
    const core = wrongIntegrity.manifest.packages.find(item => item.name === "@get-modular/core");
    assert.ok(core);
    core.integrity = archiveHashes(Buffer.from("different bytes")).integrity;
    wrongIntegrity.report.archive.integrity = core.integrity;
    wrongIntegrity.report.releaseManifest = reference("release/release.json", releaseBytes(wrongIntegrity.manifest));
    const integrityFixture = await retainedFixture(directory, wrongIntegrity);
    await assert.rejects(verifyAssets(directory, await integrityFixture.save()), /release\.archive-mismatch/u);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
