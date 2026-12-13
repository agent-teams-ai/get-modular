import assert from "node:assert/strict";
import { appendFile, copyFile, cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { collect } from "../../../tests/qualification/m3-runtime-matrix.mjs";
import { verifyRetainedRecovery, type RecoveryRun } from "../../../tests/qualification/m3-custody-recovery.ts";
import { readBytes } from "../../../tests/qualification/support/m1-retained-observations.mjs";
import { readPackageArchive } from "../../../tests/qualification/support/package-archive.mjs";
import { type RetainedMatrixInput } from "../../../tests/qualification/m3-custody-semantics.ts";
import { attestation, assetNames, capsule, evidenceKey, publisher, qualification, verifyAssets, type Run } from "./custody.ts";
import { downloadEvidence, downloadM3, evidenceAssetNames, fetchAttempt, m3ArtifactNames, replayM3, retainEvidence,
  validateAttempt, type AttemptEvidence } from "./custody-github.ts";
import { makeQualification } from "./custody-report.ts";
import { containerInventory, encode, fileRef, hash, integer, limits, packContainer, readRef, restoreContainer,
  sha256, writeJson, type Member, type Ref } from "./custody-transport.ts";
import { extractActionsZip } from "./custody-zip.ts";
import { archiveHashes, assertArchive, assertQualifiedCi, expectedCiJobNames, list, manifestFrom, record, repository, text } from "./policy.ts";
import type { prepare, RetainedPreparation, selectQualifiedCi } from "./run.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
export interface ReleaseOperations {
  readonly command: RecoveryRun;
  readonly zipCommand: RecoveryRun;
  readonly prepare: typeof prepare;
  readonly selectQualifiedCi: typeof selectQualifiedCi;
}
type ReadOperations = Pick<ReleaseOperations, "command" | "zipCommand" | "selectQualifiedCi">;
type CustodyInputs = { readonly mode: "custody-rehearse"; readonly runId: string; readonly attempt: number }
  | { readonly mode: "custody-publish"; readonly evidenceKey: string; readonly attestationSha256: string };
function environment(name: string): string {
  const value = process.env[name]; assert.ok(value, `custody.missing-environment:${name}`); return value;
}
/** Close the dispatch surface before any API call or prepared output. */
export function custodyInputs(env: NodeJS.ProcessEnv): CustodyInputs {
  if (env.CUSTODY_MODE === "custody-rehearse") {
    const runId = env.CUSTODY_M3_RUN_ID ?? "", attempt = env.CUSTODY_M3_ATTEMPT ?? "";
    assert.match(runId, /^[1-9][0-9]*$/u); integer(Number(runId), true);
    assert.match(attempt, /^[1-9][0-9]*$/u);
    assert.ok(!env.CUSTODY_EVIDENCE_KEY && !env.CUSTODY_ATTESTATION_SHA256, "custody.rehearsal-inputs");
    return { mode: "custody-rehearse", runId, attempt: integer(Number(attempt), true) };
  }
  assert.equal(env.CUSTODY_MODE, "custody-publish", "custody.explicit-mode");
  assert.ok(!env.CUSTODY_M3_RUN_ID && !env.CUSTODY_M3_ATTEMPT, "custody.publish-inputs");
  return { mode: "custody-publish", evidenceKey: hash(env.CUSTODY_EVIDENCE_KEY),
    attestationSha256: hash(env.CUSTODY_ATTESTATION_SHA256) };
}
async function output(name: string, value: string): Promise<void> {
  assert.ok(!/[\r\n]/u.test(value)); await appendFile(environment("GITHUB_OUTPUT"), `${name}=${value}\n`);
}
async function jsonFile(path: string, maximum = limits.index): Promise<Record<string, unknown>> {
  return record(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readBytes(path, maximum))));
}
async function currentSource(command: RecoveryRun): Promise<string> {
  assert.equal(environment("GITHUB_ACTIONS"), "true");
  assert.equal(environment("GITHUB_REPOSITORY"), repository);
  assert.equal(environment("GITHUB_REF"), "refs/heads/main");
  assert.equal(environment("GITHUB_EVENT_NAME"), "workflow_dispatch");
  const source = hash(environment("GITHUB_SHA"), 40);
  const git = (args: string[]) => command("custody-source", "git", ["-c", "core.fsmonitor=false", ...args], root, {}, 60_000);
  assert.equal((await git(["rev-parse", "HEAD"])).trim(), source, "custody.current-checkout");
  assert.equal((await git(["status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=none"])).trim(), "",
    "custody.clean-exact-source");
  const value = record(JSON.parse(await command("custody-main", "gh", ["api", `repos/${repository}/git/ref/heads/main`], root, {}, 60_000)));
  const target = record(value.object); assert.equal(target.type, "commit"); assert.equal(target.sha, source, "custody.current-main");
  return source;
}
async function currentCi(source: string, operations: ReadOperations) {
  const event = await jsonFile(environment("GITHUB_EVENT_PATH"));
  return operations.selectQualifiedCi(source, event);
}
const prefixed = (prefix: string, rows: readonly Ref[]): Ref[] => rows.map(row => ({ ...row, path: `${prefix}/${row.path}` }));

/** Original API bytes remain independently replayable after Actions retention expires. */
export async function readRetainedAttempt(directory: string, expected: Run): Promise<AttemptEvidence> {
  const names = (await readdir(directory)).sort(), used = new Set<string>();
  async function read(name: string): Promise<Record<string, unknown>> {
    used.add(name); return jsonFile(join(directory, name));
  }
  async function pages(kind: "jobs" | "artifacts"): Promise<Record<string, unknown>[]> {
    const rows: Record<string, unknown>[] = []; let total: number | undefined;
    for (let page = 1; page <= 10; page++) {
      const value = await read(`${kind}-${page}.json`), count = integer(value.total_count);
      assert.ok(count <= 1000, "custody.retained-api-bound");
      if (total !== undefined) assert.equal(count, total, "custody.retained-api-total"); total = count;
      const current = list(value[kind]).map(record); assert.ok(current.length <= 100);
      rows.push(...current); assert.ok(rows.length <= total, "custody.retained-api-overflow");
      if (rows.length === total) return rows;
      assert.equal(current.length, 100, "custody.retained-api-truncated");
    }
    assert.fail("custody.retained-api-page-bound");
  }
  const run = await read("run.json"), observed = await read("attempt.json");
  const jobs = await pages("jobs"), artifacts = await pages("artifacts");
  assert.deepEqual(names, [...used].sort(), "custody.exact-api-records");
  const result: AttemptEvidence = { run: expected, observed, jobs, artifacts,
    references: await Promise.all(names.map(name => fileRef(directory, name))) };
  validateAttempt(result); validateAttempt({ ...result, observed: run });
  if (expected.workflow === ".github/workflows/ci.yml") {
    assertQualifiedCi(observed, jobs, expectedCiJobNames(await readFile(join(root, ".github/workflows/ci.yml"), "utf8")), expected.sourceCommit);
  }
  return result;
}

/** Reinterpret every retained row with the existing owners, including restoration. */
async function verifyMatrix(directories: Readonly<Record<string, string>>, attempt: AttemptEvidence): Promise<RetainedPreparation> {
  validateAttempt(attempt);
  assert.deepEqual(Object.keys(directories).sort(), m3ArtifactNames);
  const selected = (name: string): string => { const path = directories[name]; assert.ok(path); return path; };
  const originalPack = selected("m3-diagnostics-pack"), archiveDirectory = selected("m3-generated-archive");
  const recoveryDirectory = selected("m3-recovery");
  assert.deepEqual(await readdir(archiveDirectory), ["core.tgz"]);
  assert.deepEqual(await readdir(recoveryDirectory), ["recovery.tar.gz"]);
  const bytes = await readBytes(join(archiveDirectory, "core.tgz"), 16 * 1024 * 1024);
  const identity = archiveHashes(bytes), parsed = readPackageArchive(bytes, identity); assert.ok(parsed);
  const manifestBytes: unknown = parsed.files.get("package.json"); assert.ok(Buffer.isBuffer(manifestBytes));
  const manifest = record(JSON.parse(manifestBytes.toString("utf8")));
  assert.equal(manifest.name, "@get-modular/core"); const version = text(manifest.version);
  assert.match(version, /^0\.[0-9]+\.[0-9]+$/u);
  const artifact = attempt.artifacts.find(row => row.name === "m3-generated-archive"); assert.ok(artifact);
  const subjectBytes = await readBytes(join(originalPack, "pack/subject.json"), 2 * 1024 * 1024);
  const retained: RetainedMatrixInput = {
    expected: { sourceCommit: attempt.run.sourceCommit, runnerCommit: attempt.run.sourceCommit,
      archiveArtifactId: String(integer(artifact.id, true)), archiveIdentity: identity },
    parityInputSha256: sha256(await readBytes(join(originalPack, "retained/replay/input.json"), limits.report)),
    parityResultSha256: sha256(await readBytes(join(originalPack, "retained/replay/result.json"), limits.report)),
    constructionSubjectSha256: sha256(subjectBytes),
    constructionResultSha256: sha256(await readBytes(join(originalPack, "construction/result.json"), 2 * 1024 * 1024)),
  };
  const workspace = await mkdtemp(join(await realpath(tmpdir()), "gm-custody-matrix-"));
  try {
    const diagnostics = join(workspace, "diagnostics");
    for (const name of ["incoming", "collected", "driver-evidence", "diagnostics"]) await mkdir(join(workspace, name));
    await copyFile(join(archiveDirectory, "core.tgz"), join(workspace, "incoming/core.tgz"));
    for (const name of m3ArtifactNames) {
      if (name.startsWith("m3-rows-")) await cp(selected(name), join(workspace, "collected", name), { recursive: true, errorOnExist: true, force: false });
      else if (name.startsWith("m3-diagnostics-") && name !== "m3-diagnostics-collector") {
        await cp(selected(name), join(workspace, "driver-evidence", name), { recursive: true, errorOnExist: true, force: false });
      }
    }
    const collection = await collect({ root: workspace, diagnostics, sourceCommit: attempt.run.sourceCommit }, retained);
    assert.deepEqual(collection, await jsonFile(join(selected("m3-diagnostics-collector"), "collection.json")), "custody.reinterpreted-collection");
    const recovery = await fileRef(recoveryDirectory, "recovery.tar.gz");
    const custodyDirectory = join(workspace, "driver-evidence/m3-diagnostics-pack/custody");
    await copyFile(join(recoveryDirectory, recovery.path), join(custodyDirectory, recovery.path));
    await verifyRetainedRecovery(custodyDirectory, { sourceCommit: attempt.run.sourceCommit,
      archiveIdentity: identity, subjectBytes, recovery });
    return { bytes, expected: { name: "@get-modular/core", version, file: `get-modular-core-${version}.tgz`, ...identity },
      inventory: parsed.inventory.map(member => ({ path: text(member.path), size: integer(member.size),
        mode: integer(member.mode), sha256: hash(member.sha256) })), sourceCommit: attempt.run.sourceCommit };
  } finally { await rm(workspace, { recursive: true, force: true }); }
}

function innerMembers(members: readonly Member[], name: string): Member[] {
  const prefix = `${name}/`;
  return members.filter(row => row.path.startsWith(prefix)).map(row => ({ ...row, path: row.path.slice(prefix.length) }));
}
/** Complete independent read-back barrier; no package build/pack or network is performed here. */
export async function verifyCustody(directory: string, sourceCommit: string, operations: Pick<ReleaseOperations, "command" | "zipCommand">,
  releaseDestination?: string): Promise<void> {
  assert.deepEqual((await readdir(directory)).sort(), evidenceAssetNames);
  const statementBytes = await readRef(directory, await fileRef(directory, "attestation.json"), limits.attestation);
  const qualified = await verifyAssets(directory, statementBytes); assert.equal(qualified.source.commit, sourceCommit);
  const tree = (await operations.command("custody-source-tree", "git", ["rev-parse", `${sourceCommit}^{tree}`], root, {}, 60_000)).trim();
  assert.equal(qualified.source.tree, tree, "custody.exact-source-tree");
  const statement = attestation(statementBytes), index = capsule(await readRef(directory, statement.capsule, limits.capsule));
  const originalQualification = await readRef(directory, statement.qualification);
  const workspace = await mkdtemp(join(await realpath(tmpdir()), "gm-custody-readback-"));
  try {
    await restoreContainer(join(directory, "evidence.tar.gz"), join(workspace, "evidence"), innerMembers(index.members, "evidence.tar.gz"));
    await restoreContainer(join(directory, "release.tar.gz"), join(workspace, "release"), innerMembers(index.members, "release.tar.gz"));
    const ci = await readRetainedAttempt(join(workspace, "evidence/api/ci"), qualified.runs.ci);
    const m3 = await readRetainedAttempt(join(workspace, "evidence/api/m3"), qualified.runs.m3);
    const replayed = join(workspace, "replayed");
    const directories = await replayM3({ attempt: m3, archiveDirectory: join(workspace, "evidence/m3/zips"), outputDirectory: replayed,
      extract: (archive, destination) => extractActionsZip(archive, destination, operations.zipCommand) });
    const replayedInventory = await packContainer(replayed, [...m3ArtifactNames], join(workspace, "replayed.tar.gz"));
    const originalInventory = innerMembers(innerMembers(index.members, "evidence.tar.gz"), "m3/expanded");
    assert.deepEqual(replayedInventory, originalInventory, "custody.original-zip-expanded-evidence");
    const selected = await verifyMatrix(directories, m3);
    assert.deepEqual(await fileRef(directories["m3-recovery"]!, "recovery.tar.gz"), await fileRef(directory, "recovery.tar.gz"),
      "custody.same-recovery-asset");
    const releaseManifest = manifestFrom(JSON.parse((await readFile(join(workspace, "release/release.json"))).toString("utf8")), sourceCommit);
    const core = releaseManifest.packages.find(row => row.name === "@get-modular/core"); assert.ok(core);
    assert.deepEqual(core, selected.expected); assertArchive(core, await readFile(join(workspace, "release", core.file)));
    await rm(join(workspace, "evidence/m3/expanded"), { recursive: true });
    await rename(replayed, join(workspace, "evidence/m3/expanded"));
    const projected = await makeQualification(workspace, sourceCommit, ci.run, m3.run,
      [...prefixed("evidence/api/ci", ci.references), ...prefixed("evidence/api/m3", m3.references)]);
    assert.ok(projected.equals(originalQualification), "custody.exact-reconstructed-qualification");
    assert.equal(evidenceKey(projected, await readFile(join(workspace, "release/release.json"))), statement.evidenceKey);
    if (releaseDestination) {
      await mkdir(releaseDestination, { recursive: false, mode: 0o700 });
      for (const name of ["release.json", ...releaseManifest.packages.map(row => row.file)]) {
        await copyFile(join(workspace, "release", name), join(releaseDestination, name));
      }
    }
    // A callback must not leave the original downloaded asset set altered.
    await verifyAssets(directory, statementBytes);
  } finally { await rm(workspace, { recursive: true, force: true }); }
}

async function freeze(workspace: string, destination: string, qualificationBytes: Buffer): Promise<{ key: string; statement: Ref }> {
  await mkdir(destination, { recursive: false, mode: 0o700 });
  const key = evidenceKey(qualificationBytes, await readFile(join(workspace, "release/release.json")));
  await copyFile(join(workspace, "evidence/m3/expanded/m3-recovery/recovery.tar.gz"), join(destination, "recovery.tar.gz"));
  await writeJson(destination, "qualification.json", qualification(qualificationBytes).row);
  const members: Member[] = [];
  for (const name of ["evidence", "release"] as const) {
    const entries = (await readdir(join(workspace, name))).sort();
    members.push(...(await packContainer(join(workspace, name), entries, join(destination, `${name}.tar.gz`)))
      .map(row => ({ ...row, path: `${name}.tar.gz/${row.path}` })));
  }
  members.push(...(await containerInventory(join(destination, "recovery.tar.gz"), true))
    .map(row => ({ ...row, path: `recovery.tar.gz/${row.path}` })));
  members.sort((a, b) => a.path < b.path ? -1 : 1);
  const capsuleRef = await writeJson(destination, "capsule.json", { kind: "gm-core-custody-capsule", schemaVersion: 1,
    evidenceKey: key, assets: await Promise.all(assetNames.map(name => fileRef(destination, name))), members });
  // Candidate bytes are transported to the retention job; issuance follows its
  // actual published read-back, and these bytes alone never set ready=true.
  const statement = await writeJson(destination, "attestation.json", { kind: "gm-core-release-attestation", schemaVersion: 1,
    repository, qualification: await fileRef(destination, "qualification.json"), evidenceKey: key, capsule: capsuleRef,
    publisher, claim: "not-claimed", custody: "established", promotion: "none", outcome: "verified" });
  await verifyAssets(destination, await readRef(destination, statement, limits.attestation));
  return { key, statement };
}

async function copyCurrentArchiveEvidence(source: string, destination: string): Promise<void> {
  const info = await lstat(source).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  });
  if (!info) return;
  assert.ok(info.isDirectory() && !info.isSymbolicLink(), "custody.release-preparation-evidence");
  await cp(source, destination, { recursive: true, errorOnExist: true, force: false });
}

/** Preserve preparation originals for the existing always-upload step before cleanup, including failure. */
export async function withCustodyWorkspace(destination: string, operation: (workspace: string) => Promise<void>): Promise<void> {
  const workspace = await mkdtemp(join(await realpath(tmpdir()), "gm-custody-prepare-"));
  let primary: { error: unknown } | undefined;
  try { await operation(workspace); }
  catch (error) { primary = { error }; throw error; }
  finally {
    try { await copyCurrentArchiveEvidence(join(workspace, "release-current-archive-evidence"), `${destination}-current-archive-evidence`); }
    catch (error) {
      if (primary) throw new AggregateError([primary.error, error], "custody.preparation-and-evidence-copy", { cause: primary.error });
      throw error;
    }
    finally { await rm(workspace, { recursive: true, force: true }); }
  }
}

export async function runCustody(destination: string, operations: ReleaseOperations): Promise<void> {
  const inputs = custodyInputs(process.env);
  assert.equal(resolve(destination), destination); assert.equal(await realpath(dirname(destination)), dirname(destination));
  await output("ready", "false"); await output("custody", "false");
  const source = await currentSource(operations.command), selectedCi = await currentCi(source, operations);
  await withCustodyWorkspace(destination, async workspace => {
    if (inputs.mode === "custody-publish") {
      const downloaded = await downloadEvidence({ evidenceKey: inputs.evidenceKey, sourceCommit: source,
        attestationSha256: inputs.attestationSha256, outputDirectory: join(workspace, "download") });
      await verifyCustody(downloaded.directory, source, operations, destination);
      await currentSource(operations.command); await currentCi(source, operations);
      const retainedReadback = `${destination}-custody-readback`;
      await mkdir(retainedReadback, { recursive: false, mode: 0o700 });
      for (const name of (await readdir(join(workspace, "download"))).filter(name => name !== "assets")) {
        assert.match(name, /^(?:api-[1-9][0-9]*|download-receipt)\.json$/u);
        await copyFile(join(workspace, "download", name), join(retainedReadback, name));
      }
      for (const name of ["attestation.json", "qualification.json"]) {
        await copyFile(join(downloaded.directory, name), join(retainedReadback, name));
      }
      await output("evidence_key", inputs.evidenceKey); await output("attestation_sha256", inputs.attestationSha256);
      await output("ready", "true");
      return;
    }
    await mkdir(join(workspace, "evidence/api"), { recursive: true });
    const ci = await fetchAttempt({ kind: "ci", sourceCommit: source, runId: selectedCi.runId, attempt: selectedCi.attempt,
      outputDirectory: join(workspace, "evidence/api/ci") });
    assertQualifiedCi(ci.observed, [...ci.jobs], expectedCiJobNames(await readFile(join(root, ".github/workflows/ci.yml"), "utf8")), source);
    const m3 = await fetchAttempt({ kind: "m3", sourceCommit: source, runId: inputs.runId, attempt: inputs.attempt,
      outputDirectory: join(workspace, "evidence/api/m3") });
    const artifacts = await downloadM3({ attempt: m3, outputDirectory: join(workspace, "evidence/m3"),
      extract: (archive, output) => extractActionsZip(archive, output, operations.zipCommand) });
    const selectedCore = await verifyMatrix(artifacts.directories, m3);
    const prepared = await operations.prepare(join(workspace, "release"), selectedCore);
    assert.ok(prepared, "custody.release-preparation-required"); assert.equal(prepared.source, source);
    // Re-selecting CI must not silently replace the run retained in this report.
    assert.equal(prepared.ci.runId, ci.run.runId); assert.equal(prepared.ci.attempt, ci.run.attempt);
    await copyCurrentArchiveEvidence(join(workspace, "release-current-archive-evidence"), join(workspace, "evidence/release-preparation"));
    const bytes = await makeQualification(workspace, source, ci.run, m3.run,
      [...prefixed("evidence/api/ci", ci.references), ...prefixed("evidence/api/m3", m3.references)]);
    const frozen = await freeze(workspace, destination, bytes);
    await currentSource(operations.command);
    await output("evidence_key", frozen.key); await output("attestation_sha256", frozen.statement.sha256);
    await output("custody", "true");
  });
}

export async function retainCustody(directory: string, readbackDirectory: string, operations: ReadOperations): Promise<void> {
  assert.equal(environment("CUSTODY_MODE"), "custody-rehearse");
  const expectedKey = hash(environment("CUSTODY_EVIDENCE_KEY")), expectedStatement = hash(environment("CUSTODY_ATTESTATION_SHA256"));
  const source = await currentSource(operations.command); await currentCi(source, operations);
  const actual = await fileRef(directory, "attestation.json"); assert.equal(actual.sha256, expectedStatement, "custody.prepared-attestation");
  assert.equal(attestation(await readRef(directory, actual, limits.attestation)).evidenceKey, expectedKey);
  await verifyCustody(directory, source, operations);
  const result = await retainEvidence({ directory, sourceCommit: source, evidenceKey: expectedKey, readbackDirectory,
    verifyReadback: bytes => verifyCustody(bytes, source, operations) });
  await output("evidence_url", result.url); await output("evidence_key", expectedKey);
  await output("attestation_sha256", expectedStatement); await output("retention_receipt_sha256", result.receipt.sha256);
}
