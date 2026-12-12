import assert from "node:assert/strict";
import { join } from "node:path";
import {
  containerFile, containerInventory, encode, fileRef, hash, integer, limits, object, orderedRefs,
  parse, readRef, ref, safePath, sha256, text, type Member, type Ref,
} from "./custody-transport.ts";
import { assertArchive, manifestFrom, repository } from "./policy.ts";

export const publisher = { repository: "agent-teams-ai/.github", workflow: ".github/workflows/npm-publish.yml",
  commit: "ff94f77116923d7842a37a8004a5f4e31d65201e" } as const;
export const cellIds = ["node-24-linux/main", "node-24-macos/main", "node-24-windows/main", "chromium-window/window",
  "chromium-dedicated-worker/dedicated-worker", "electron-desktop-smoke/main", "electron-desktop-smoke/renderer"] as const;
export const supportLimits = ["cooperative-inputs", "recorded-runtime-builds", "accepted-resource-ceilings",
  "measurements-not-portable-performance-promises", "product-host-lifecycle-outside-scope"] as const;
export const assetNames = ["evidence.tar.gz", "qualification.json", "recovery.tar.gz", "release.tar.gz"] as const;
export interface Run {
  readonly repository: typeof repository;
  readonly workflow: ".github/workflows/ci.yml" | ".github/workflows/m3-runtime-matrix.yml";
  readonly sourceCommit: string;
  readonly runId: string;
  readonly attempt: number;
}
export function run(value: unknown): Run {
  const row = object(value, ["repository", "workflow", "sourceCommit", "runId", "attempt"]);
  assert.equal(row.repository, repository);
  const workflow = row.workflow;
  assert.ok(workflow === ".github/workflows/ci.yml" || workflow === ".github/workflows/m3-runtime-matrix.yml");
  const runId = text(row.runId); assert.match(runId, /^[1-9][0-9]*$/u);
  assert.ok(Number.isSafeInteger(Number(runId)), "custody.run-id");
  return { repository, workflow, sourceCommit: hash(row.sourceCommit, 40), runId, attempt: integer(row.attempt, true) };
}
function references<const K extends readonly string[]>(value: unknown, keys: K): { readonly [P in K[number]]: Ref } {
  const row = object(value, keys);
  return Object.fromEntries(keys.map(key => [key, ref(row[key])])) as { readonly [P in K[number]]: Ref };
}
function integrity(value: unknown): string {
  const result = text(value); assert.match(result, /^sha512-[A-Za-z0-9+/]{86}==$/u);
  assert.equal(Buffer.from(result.slice(7), "base64").toString("base64"), result.slice(7)); return result;
}
export function runtime(value: unknown, index: number) {
  const row = object(value, ["engine", "version", "executableSha256", "osType", "osRelease", "osVersion", "architecture",
    "realm", "browserBuild", "electronVersion", "embeddedNode", "embeddedChromium"]);
  const expectedEngine = index < 3 ? "node" : index < 5 ? "chromium" : "electron";
  assert.equal(row.engine, expectedEngine);
  assert.equal(row.realm, cellIds[index]?.split("/")[1]);
  assert.equal(row.osType, ["Linux", "Darwin", "Windows_NT", "Linux", "Linux", "Linux", "Linux"][index]);
  for (const field of ["version", "osRelease", "osVersion", "architecture"]) {
    assert.ok(text(row[field]).length > 0 && text(row[field]).length <= 1024, "custody.observed-runtime-field");
  }
  hash(row.executableSha256);
  if (index < 3) {
    assert.equal(row.version, "v24.21.0");
    for (const key of ["browserBuild", "electronVersion", "embeddedNode", "embeddedChromium"]) assert.equal(row[key], null);
  } else if (index < 5) {
    assert.ok(text(row.browserBuild).length > 0);
    for (const key of ["electronVersion", "embeddedNode", "embeddedChromium"]) assert.equal(row[key], null);
  } else {
    assert.equal(row.browserBuild, null);
    assert.equal(row.electronVersion, "44.2.0");
    for (const key of ["embeddedNode", "embeddedChromium"]) assert.ok(text(row[key]).length > 0);
  }
  return row;
}
export function qualification(bytes: Buffer) {
  const row = object(parse(bytes, limits.report), ["kind", "schemaVersion", "repository", "scope", "claim", "source", "archive",
    "authority", "verifier", "build", "runs", "evidence", "supportEnvelope", "releaseManifest", "outcome"]);
  assert.equal(row.kind, "gm-core-custody-qualification"); assert.equal(row.schemaVersion, 1);
  assert.equal(row.repository, repository); assert.equal(row.scope, "generated-core-0x-custody");
  assert.equal(row.claim, "not-claimed"); assert.equal(row.outcome, "verified");
  const source = object(row.source, ["commit", "tree", "manifest"]);
  hash(source.commit, 40); hash(source.tree, 40); ref(source.manifest);
  const archive = object(row.archive, ["name", "version", "bytes", "sha256", "integrity", "inventory"]);
  assert.equal(archive.name, "@get-modular/core"); assert.match(text(archive.version), /^0\.[0-9]+\.[0-9]+$/u);
  integer(archive.bytes, true); hash(archive.sha256); integrity(archive.integrity); ref(archive.inventory);
  const authority = references(row.authority, ["decision", "acceptedIndex", "contractLedger", "qualificationLedger", "applicability", "releasePolicy"]);
  const verifier = object(row.verifier, ["commit", "sourceInventory"]);
  assert.equal(verifier.commit, source.commit); ref(verifier.sourceInventory);
  const build = references(row.build, ["subject", "host", "toolsBefore", "toolsAfter", "sourceInputs"]);
  const observedRuns = object(row.runs, ["ci", "m3", "observations"]);
  const ci = run(observedRuns.ci), m3 = run(observedRuns.m3);
  assert.equal(ci.workflow, ".github/workflows/ci.yml"); assert.equal(m3.workflow, ".github/workflows/m3-runtime-matrix.yml");
  assert.equal(ci.sourceCommit, source.commit); assert.equal(m3.sourceCommit, source.commit);
  ref(observedRuns.observations);
  const evidence = references(row.evidence, ["construction", "parity", "collection", "packageAudit", "structuralCounters", "restoration", "budgets"]);
  const envelope = object(row.supportEnvelope, ["entrypoints", "contract", "resources", "caseInputs", "cells", "typeConsumers", "limits"]);
  assert.deepEqual(envelope.entrypoints, ["compileComposition", "compileCompositionJson"]);
  for (const name of ["contract", "resources", "caseInputs", "typeConsumers"]) ref(envelope[name]);
  assert.deepEqual(envelope.limits, supportLimits);
  assert.ok(Array.isArray(envelope.cells) && envelope.cells.length === cellIds.length);
  for (const [index, value] of envelope.cells.entries()) {
    const cell = object(value, ["id", "runtime", "expected", "observations", "applicability"]);
    assert.equal(cell.id, cellIds[index]); runtime(cell.runtime, index);
    for (const key of ["expected", "observations", "applicability"]) ref(cell[key]);
  }
  const releaseManifest = ref(row.releaseManifest);
  assert.equal(releaseManifest.path, "release/release.json");
  return { row, source, archive, authority, verifier, build, runs: { ci, m3, observations: ref(observedRuns.observations) }, evidence,
    envelope, releaseManifest };
}
export function evidenceKey(qualificationBytes: Buffer, releaseManifestBytes: Buffer): string {
  const parsed = qualification(qualificationBytes);
  assert.equal(parsed.releaseManifest.sha256, sha256(releaseManifestBytes));
  assert.equal(parsed.releaseManifest.bytes, releaseManifestBytes.length, "custody.manifest-byte-count");
  const manifest = manifestFrom(JSON.parse(releaseManifestBytes.toString("utf8")), text(parsed.source.commit));
  const core = manifest.packages.find(entry => entry.name === "@get-modular/core");
  assert.ok(core); assert.equal(core.version, parsed.archive.version);
  assert.equal(core.sha256, parsed.archive.sha256); assert.equal(core.integrity, parsed.archive.integrity);
  return sha256(Buffer.concat([Buffer.from("gm-core-custody/v1\0"), encode({
    qualificationSha256: sha256(qualificationBytes), releaseManifestSha256: sha256(releaseManifestBytes), publisherCommit: publisher.commit,
  })]));
}
export function capsule(bytes: Buffer) {
  const row = object(parse(bytes, limits.capsule), ["kind", "schemaVersion", "evidenceKey", "assets", "members"]);
  assert.equal(row.kind, "gm-core-custody-capsule"); assert.equal(row.schemaVersion, 1); hash(row.evidenceKey);
  const assets = orderedRefs(row.assets); assert.deepEqual(assets.map(item => item.path), assetNames);
  assert.ok(Array.isArray(row.members));
  const members = row.members.map(value => {
    const item = object(value, ["path", "type", "mode", "bytes", "sha256", "target"]);
    const path = safePath(item.path), type = item.type;
    assert.ok(["evidence.tar.gz/", "recovery.tar.gz/", "release.tar.gz/"].some(prefix => path.startsWith(prefix)));
    assert.ok(type === "file" || type === "directory" || type === "symlink");
    const mode = integer(item.mode), count = integer(item.bytes); assert.ok(mode <= 0o777);
    if (type === "file") { hash(item.sha256); assert.equal(item.target, null); }
    else { assert.equal(count, 0); assert.equal(item.sha256, null); if (type === "directory") assert.equal(item.target, null); else text(item.target); }
    return { path, type, mode, bytes: count, sha256: item.sha256 as string | null, target: item.target as string | null } satisfies Member;
  });
  assert.deepEqual(members.map(item => item.path), [...new Set(members.map(item => item.path))].sort(), "custody.sorted-members");
  assert.ok(members.reduce((sum, item) => sum + item.bytes, 0) < limits.expanded);
  return { evidenceKey: text(row.evidenceKey), assets, members };
}
export function attestation(bytes: Buffer) {
  const row = object(parse(bytes, limits.attestation), ["kind", "schemaVersion", "repository", "qualification", "evidenceKey",
    "capsule", "publisher", "claim", "custody", "promotion", "outcome"]);
  assert.equal(row.kind, "gm-core-release-attestation"); assert.equal(row.schemaVersion, 1); assert.equal(row.repository, repository);
  const q = ref(row.qualification), c = ref(row.capsule); assert.equal(q.path, "qualification.json"); assert.equal(c.path, "capsule.json");
  hash(row.evidenceKey); assert.deepEqual(object(row.publisher, ["repository", "workflow", "commit"]), publisher);
  assert.equal(row.claim, "not-claimed");
  assert.equal(row.custody, "established"); assert.equal(row.promotion, "none"); assert.equal(row.outcome, "verified");
  return { qualification: q, evidenceKey: text(row.evidenceKey), capsule: c };
}

/** Content verification only. Issuance additionally requires the real semantic and remote barriers. */
export async function verifyAssets(directory: string, attestationBytes: Buffer): Promise<ReturnType<typeof qualification>> {
  const statement = attestation(attestationBytes);
  const q = await readRef(directory, statement.qualification), c = capsule(await readRef(directory, statement.capsule, limits.capsule));
  assert.equal(c.evidenceKey, statement.evidenceKey);
  const members: Member[] = [];
  for (const asset of c.assets) {
    assert.deepEqual(await fileRef(directory, asset.path), asset);
    if (asset.path !== "qualification.json") {
      const entries = await containerInventory(join(directory, asset.path), asset.path === "recovery.tar.gz");
      members.push(...entries.map(item => ({ ...item, path: `${asset.path}/${item.path}` })));
    }
  }
  assert.deepEqual(members, c.members, "custody.complete-container-set");
  assert.deepEqual(c.assets.find(asset => asset.path === "qualification.json"), statement.qualification);
  const qualified = qualification(q);
  const release = await containerFile(join(directory, "release.tar.gz"), "release.json", qualified.releaseManifest);
  assert.equal(evidenceKey(q, release), statement.evidenceKey, "custody.derived-evidence-key");
  const manifest = manifestFrom(JSON.parse(release.toString("utf8")), text(qualified.source.commit));
  const releaseMembers = members.filter(item => item.path.startsWith("release.tar.gz/"));
  assert.deepEqual(releaseMembers.map(item => item.path), ["release.json", ...manifest.packages.map(item => item.file)]
    .sort().map(path => `release.tar.gz/${path}`), "custody.exact-release-members");
  for (const item of manifest.packages) {
    const retained = releaseMembers.find(member => member.path === `release.tar.gz/${item.file}`);
    assert.ok(retained && retained.type === "file");
    assert.equal(retained.sha256, item.sha256, "custody.actual-release-package");
    const bytes = await containerFile(join(directory, "release.tar.gz"), item.file,
      { path: item.file, sha256: item.sha256, bytes: retained.bytes }, 16 * 1024 * 1024);
    assertArchive(item, bytes);
    if (item.name === "@get-modular/core") assert.equal(bytes.length, qualified.archive.bytes, "custody.core-byte-count");
  }
  return qualified;
}
