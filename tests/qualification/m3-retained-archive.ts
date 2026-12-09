import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import {
  ORDERED_SHA, ORDERED_MANY_AUTHORITY, RETAINED_M1_GROUPS, RETAINED_M1_SCOPE,
  physicalOutputDestination, validateInput,
} from "./m3-retained-parity.mjs";

interface ArchiveIdentity {
  readonly sha256: string;
  readonly integrity: string;
}

interface ArchiveJoinExpected {
  readonly sourceCommit: string;
  readonly runnerCommit: string;
  readonly archiveIdentity: ArchiveIdentity;
  readonly inputSha256: string;
  readonly resultSha256: string;
}

const digest = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const json = (value: unknown): string => `${JSON.stringify(value)}\n`;
const M1_TYPE_CASE_IDS = [
  "typescript/typescript/diagnostic-contract",
  "typescript/typescript/jsdoc-checkjs",
  "typescript/typescript/NodeNext/mts",
  "typescript/typescript/Node16/mts",
  "typescript/typescript/NodeNext/cts",
  "typescript/typescript/Bundler/mts",
  "typescript/typescript/Node16/cts",
  "typescript/typescript/Node10/mts",
  "typescript/typescript/Classic/mts",
] as const;
const M1_TYPE_SCALE_CASE_IDS = [
  "typescript/typescript/NodeNext/mts",
  "typescript/typescript/Node16/mts",
  "typescript/typescript/NodeNext/cts",
  "typescript/typescript/Bundler/mts",
] as const;

export function assertM1TypeConsumerCaseInventory(value: readonly unknown[]) {
  const rows = value.map(record);
  const typeCases = rows.filter(row => row.kind === "typescript");
  const ids = typeCases.map(row => row.id);
  assert.deepEqual(ids, M1_TYPE_CASE_IDS, "complete ADR-0012/0018 packed TypeScript case inventory");
  const byId = new Map<string, Record<string, unknown>>(typeCases.map(row => [String(row.id), row] as const));
  for (const id of M1_TYPE_SCALE_CASE_IDS) {
    const row = byId.get(id);
    assert.ok(row);
    assert.match(String(row.title), /1000 literal declarations/u,
      "four accepted modes include the 1000-declaration type-scale fixture");
    assert.deepEqual(record(row.expected), { status: 0, diagnosticCodes: [] },
      "supported TypeScript mode must compile");
  }
  assert.deepEqual(record(byId.get("typescript/typescript/Node16/cts")?.expected),
    { status: "nonzero", diagnosticCodes: ["TS1479"] });
  assert.deepEqual(record(byId.get("typescript/typescript/Node10/mts")?.expected),
    { status: "nonzero", diagnosticCodes: ["TS5108"] });
  assert.deepEqual(record(byId.get("typescript/typescript/Classic/mts")?.expected),
    { status: "nonzero", diagnosticCodes: ["TS5108"] });
  return Object.freeze({ caseIds: [...ids], typeScaleCaseIds: [...M1_TYPE_SCALE_CASE_IDS] });
}

async function readM1ConsumerEvidence(path: string, maximum: number): Promise<{ bytes: Buffer; value: unknown }> {
  const info = await lstat(path);
  assert.ok(info.isFile() && !info.isSymbolicLink() && info.size <= maximum,
    "bounded regular retained consumer evidence");
  const bytes = await readFile(path);
  assert.equal(bytes.length, info.size);
  const value: unknown = JSON.parse(bytes.toString("utf8"));
  assert.deepEqual(bytes, Buffer.from(json(value)), "canonical retained consumer evidence");
  return { bytes, value };
}

async function verifyM1ConsumerToolchain(toolchain: unknown): Promise<void> {
  const value = record(toolchain);
  const programs = [record(value.node), record(value.npm), ...(value.compilers as unknown[]).map(record)];
  for (const program of programs) {
    const path = String(program.path);
    assert.equal(await realpath(path), path, "physical packed-consumer toolchain");
    const bytes = await readFile(path);
    assert.equal(bytes.length, program.bytes);
    assert.equal(digest(bytes), program.sha256, "packed-consumer toolchain identity");
  }
}

export async function runRetainedTypeConsumers(options: {
  repositoryRoot: string;
  sourceCommit: string;
  trustedRunner: { path: string; sourceCommit: string; sha256: string };
  archivePath: string;
  archiveIdentity: ArchiveIdentity;
  toolchain: unknown;
  outputDirectory: string;
}) {
  const [{ prepareM1PackedConsumers }, { readPackageArchive },
    { rowDigest, retainedLimits, verifyM1Observations }] = await Promise.all([
      import("./support/m1-packed-consumers.mjs"),
      import("./support/package-archive.mjs"),
      import("./support/m1-retained-observations.mjs"),
    ]);
  const root = await realpath(options.repositoryRoot);
  assert.equal(root, options.repositoryRoot);
  assert.equal(options.trustedRunner.path, root);
  assert.equal(options.trustedRunner.sourceCommit, options.sourceCommit);
  assert.match(options.trustedRunner.sha256, /^[a-f0-9]{64}$/u);
  assert.match(options.sourceCommit, /^[a-f0-9]{40}$/u);
  const archivePath = await realpath(options.archivePath);
  const archiveBytes = await readFile(archivePath);
  assert.ok(archiveBytes.length > 0 && archiveBytes.length <= 16 * 1024 * 1024);
  const identity = {
    sha256: digest(archiveBytes),
    integrity: "sha512-" + createHash("sha512").update(archiveBytes).digest("base64"),
  };
  assert.deepEqual(identity, options.archiveIdentity, "exact M3 generated archive identity");
  const audited = readPackageArchive(archiveBytes, identity);
  assert.ok(audited, "generated archive audit");
  const output = await physicalOutputDestination(root, options.outputDirectory);
  await mkdir(output, { mode: 0o700 });
  const workspace = await realpath(await mkdtemp(join(tmpdir(), "gm-m3-packed-consumers-")));
  try {
    const workspaceRelative = relative(root, workspace);
    assert.ok(workspaceRelative === ".." || workspaceRelative.startsWith(".." + sep),
      "consumer workspace is outside trusted source");
    const contextId = "m3-" + options.sourceCommit + "-" + identity.sha256;
    const prepare = (directory: string) => prepareM1PackedConsumers({
      diagnosticGeneration: 2,
      surface: "m1",
      archive: { path: archivePath, identity, files: audited.files },
      workspace: directory,
      toolchain: options.toolchain,
      contextId,
    });
    const prepared = await prepare(workspace);
    const typeInventory = assertM1TypeConsumerCaseInventory(prepared.cases);
    const caseIds = prepared.cases.map((row: { id: string }) => row.id);
    const byId = new Map<string, { id: string }>(prepared.cases.map((row: { id: string }) => [row.id, row] as const));
    const anchor = digest(Buffer.from(json({
      sourceCommit: options.sourceCommit, runnerSha256: options.trustedRunner.sha256,
      archiveIdentity: identity, contextId, caseIds,
    })));
    const events: Record<string, unknown>[] = [];
    let journalBytes = 0;
    const observe = async (event: unknown) => {
      const { case: rowValue, contextId: actualContext, archiveIdentity, kind, ...details } = record(event);
      assert.equal(actualContext, contextId);
      assert.deepEqual(archiveIdentity, identity);
      const row = rowValue === undefined || rowValue === null ? null : record(rowValue);
      const caseId = row ? String(row.id) : typeof details.caseId === "string" ? details.caseId : null;
      if (row) assert.deepEqual(row, byId.get(caseId), "observed case belongs to the sealed inventory");
      assert.equal(typeof kind, "string");
      const retained = {
        sequence: events.length, anchor, contextId, archiveIdentity: identity, caseId,
        rowSha256: row ? rowDigest(row) : null, kind, details,
      };
      const bytes = Buffer.from(json(retained));
      assert.ok(events.length < retainedLimits.records && bytes.length <= retainedLimits.recordBytes
        && journalBytes + bytes.length <= retainedLimits.journalBytes, "bounded packed-consumer journal");
      journalBytes += bytes.length;
      events.push(retained);
    };
    for (const row of prepared.cases) await prepared.runCase(row.id, observe);
    assert.deepEqual(prepared.progress(), { completed: caseIds, failed: null, pending: [] });
    events.push({
      sequence: events.length, anchor, contextId, archiveIdentity: identity,
      caseId: null, rowSha256: null, kind: "session-ended", details: { completed: caseIds },
    });
    const archiveEvidence = { path: archivePath, bytes: archiveBytes.length, identity };
    const verified = verifyM1Observations({
      expectedPlan: { cases: prepared.cases }, events, anchor, contextId,
      archive: archiveEvidence, inventory: audited.inventory,
    });
    assert.deepEqual(verified.completed, caseIds);
    assert.deepEqual(await readFile(archivePath), archiveBytes, "generated archive unchanged by packed consumers");
    await verifyM1ConsumerToolchain(prepared.toolchain);
    for (const source of prepared.trustedSources) {
      const path = String(source.path);
      assert.equal(await realpath(path), path);
      const bytes = await readFile(path);
      assert.equal(bytes.length, source.bytes);
      assert.equal(digest(bytes), source.sha256, "trusted packed-consumer source unchanged");
    }

    // Regenerate the complete expected plan in a fresh workspace at the same
    // physical path; no observed command result is reused as the oracle.
    await rm(workspace, { recursive: true, force: true });
    await mkdir(workspace, { mode: 0o700 });
    const regenerated = await prepare(workspace);
    assert.deepEqual(regenerated.cases, prepared.cases, "independent packed-consumer case regeneration");
    assert.deepEqual(regenerated.trustedSources, prepared.trustedSources);
    assert.deepEqual(regenerated.toolchain, prepared.toolchain);
    assert.deepEqual(regenerated.archive, prepared.archive);
    for (const artifact of regenerated.artifacts) {
      const bytes = await readFile(artifact.path);
      assert.equal(bytes.length, artifact.bytes);
      assert.equal(digest(bytes), artifact.sha256);
      assert.deepEqual(bytes, Buffer.from(artifact.content));
    }

    const plan = {
      cases: prepared.cases, archive: prepared.archive, toolchain: prepared.toolchain,
      trustedSources: prepared.trustedSources,
      artifacts: prepared.artifacts.map(({ kind, path, bytes, sha256 }: {
        kind: string; path: string; bytes: number; sha256: string;
      }) => ({ kind, path, bytes, sha256 })),
    };
    const planBytes = Buffer.from(json(plan));
    const eventsBytes = Buffer.from(json(events));
    const archiveBytesEvidence = Buffer.from(json({ ...archiveEvidence, inventory: audited.inventory }));
    assert.ok(planBytes.length <= retainedLimits.jsonBytes && eventsBytes.length <= retainedLimits.journalBytes);
    const summary = {
      status: "verified", scope: "m1-packed-node-and-typescript-consumers",
      sourceCommit: options.sourceCommit, runnerCommit: options.trustedRunner.sourceCommit,
      runnerSha256: options.trustedRunner.sha256, archiveIdentity: identity, contextId, anchor,
      caseCount: caseIds.length, caseIds, completed: verified.completed,
      typeScriptCaseIds: typeInventory.caseIds, typeScaleCaseIds: typeInventory.typeScaleCaseIds,
      planSha256: digest(planBytes), eventsSha256: digest(eventsBytes),
      archiveEvidenceSha256: digest(archiveBytesEvidence), toolchain: prepared.toolchain,
    };
    await writeFile(join(output, "plan.json"), planBytes, { flag: "wx", mode: 0o600 });
    await writeFile(join(output, "events.json"), eventsBytes, { flag: "wx", mode: 0o600 });
    await writeFile(join(output, "archive.json"), archiveBytesEvidence, { flag: "wx", mode: 0o600 });
    await writeFile(join(output, "summary.json"), Buffer.from(json(summary)), { flag: "wx", mode: 0o600 });
    return summary;
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}

export async function verifyRetainedTypeConsumers(options: {
  repositoryRoot: string;
  sourceCommit: string;
  trustedRunner: { path: string; sourceCommit: string; sha256: string };
  archivePath: string;
  expectedArchiveIdentity: ArchiveIdentity;
  evidenceDirectory: string;
  toolchainEvidencePath: string;
}) {
  const [{ readPackageArchive }, { verifyM1Observations, retainedLimits }] = await Promise.all([
    import("./support/package-archive.mjs"),
    import("./support/m1-retained-observations.mjs"),
  ]);
  const root = await realpath(options.repositoryRoot);
  assert.equal(options.trustedRunner.path, root);
  assert.equal(options.trustedRunner.sourceCommit, options.sourceCommit);
  assert.match(options.trustedRunner.sha256, /^[a-f0-9]{64}$/u);
  const archivePath = await realpath(options.archivePath);
  const archiveBytes = await readFile(archivePath);
  const identity = {
    sha256: digest(archiveBytes),
    integrity: "sha512-" + createHash("sha512").update(archiveBytes).digest("base64"),
  };
  assert.deepEqual(identity, options.expectedArchiveIdentity, "collector downloaded exact M3 archive");
  const audited = readPackageArchive(archiveBytes, identity);
  assert.ok(audited);
  const evidence = await realpath(options.evidenceDirectory);
  const planRecord = await readM1ConsumerEvidence(join(evidence, "plan.json"), retainedLimits.jsonBytes);
  const eventsRecord = await readM1ConsumerEvidence(join(evidence, "events.json"), retainedLimits.journalBytes);
  const archiveRecord = await readM1ConsumerEvidence(join(evidence, "archive.json"), retainedLimits.jsonBytes);
  const summaryRecord = await readM1ConsumerEvidence(join(evidence, "summary.json"), retainedLimits.jsonBytes);
  const plan = record(planRecord.value), events = eventsRecord.value as Record<string, unknown>[];
  const archived = record(archiveRecord.value), summary = record(summaryRecord.value);
  assert.equal(summary.status, "verified");
  assert.equal(summary.scope, "m1-packed-node-and-typescript-consumers");
  assert.equal(summary.sourceCommit, options.sourceCommit);
  assert.equal(summary.runnerCommit, options.trustedRunner.sourceCommit);
  assert.equal(summary.runnerSha256, options.trustedRunner.sha256);
  assert.deepEqual(summary.archiveIdentity, identity);
  assert.equal(summary.planSha256, digest(planRecord.bytes));
  assert.equal(summary.eventsSha256, digest(eventsRecord.bytes));
  assert.equal(summary.archiveEvidenceSha256, digest(archiveRecord.bytes));
  assert.equal(archived.path, record(plan.archive).path);
  assert.equal(archived.bytes, archiveBytes.length);
  assert.deepEqual(archived.identity, identity);
  assert.deepEqual(archived.inventory, audited.inventory);
  const planArchive = record(plan.archive);
  assert.equal(planArchive.sha256, identity.sha256);
  assert.equal(planArchive.integrity, identity.integrity);
  const planFiles = (planArchive.files as Record<string, unknown>[]).map(file => ({
    path: file.path, bytes: file.bytes, sha256: file.sha256,
  })).sort((left, right) => String(left.path).localeCompare(String(right.path)));
  const archiveFiles = audited.inventory.map((file: { path: string; size: number; sha256: string }) => ({
    path: file.path, bytes: file.size, sha256: file.sha256,
  })).sort((left, right) => left.path.localeCompare(right.path));
  assert.deepEqual(planFiles, archiveFiles);
  const cases = plan.cases as Record<string, unknown>[];
  const typeInventory = assertM1TypeConsumerCaseInventory(cases);
  const caseIds = cases.map(row => row.id);
  assert.equal(summary.caseCount, cases.length);
  assert.deepEqual(summary.caseIds, caseIds);
  assert.deepEqual(summary.completed, caseIds);
  assert.deepEqual(summary.typeScriptCaseIds, typeInventory.caseIds);
  assert.deepEqual(summary.typeScaleCaseIds, typeInventory.typeScaleCaseIds);
  assert.deepEqual(summary.toolchain, plan.toolchain);
  const toolchain = record(plan.toolchain);
  const expectedTools = record((await readM1ConsumerEvidence(options.toolchainEvidencePath, retainedLimits.jsonBytes)).value);
  const actualNode = record(toolchain.node), actualNpm = record(toolchain.npm);
  const expectedNode = record(expectedTools.node), expectedNpm = record(expectedTools.npm);
  for (const [actual, expected] of [[actualNode, expectedNode], [actualNpm, expectedNpm]]) {
    for (const key of ["path", "version", "sha256"]) assert.equal(actual[key], expected[key]);
  }
  const actualCompilers = toolchain.compilers as Record<string, unknown>[];
  const expectedCompilers = expectedTools.compilers as Record<string, unknown>[];
  assert.deepEqual(actualCompilers.map(value => ({
    name: value.name, path: value.path, version: value.version, sha256: value.sha256,
  })), expectedCompilers.map(value => ({
    name: value.name, path: value.path, version: value.version, sha256: value.sha256,
  })));
  assert.equal(actualNode.version, "v24.21.0");
  assert.deepEqual(actualCompilers.map(value => [value.name, value.version]), [["typescript", "7.0.2"]]);
  for (const sourceValue of plan.trustedSources as Record<string, unknown>[]) {
    const path = String(sourceValue.path);
    assert.equal(await realpath(path), path);
    const rel = relative(root, path);
    assert.ok(!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep),
      "trusted source remains in exact checkout");
    const bytes = await readFile(path);
    assert.equal(bytes.length, sourceValue.bytes);
    assert.equal(digest(bytes), sourceValue.sha256, "trusted packed-consumer source identity");
  }
  const verified = verifyM1Observations({
    expectedPlan: { cases }, events, anchor: String(summary.anchor), contextId: String(summary.contextId),
    archive: { path: String(planArchive.path), bytes: archiveBytes.length, identity }, inventory: audited.inventory,
  });
  assert.deepEqual(verified.completed, caseIds);
  return { ...summary, verified: verified.scope };
}

function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return value as Record<string, unknown>;
}

/** Join existing diagnostic records to the one archive dispatched to runtime jobs. */
export function verifyRetainedArchiveJoin(
  inputBytes: Buffer,
  resultBytes: Buffer,
  expected: ArchiveJoinExpected,
): Record<string, unknown> {
  assert.ok(inputBytes.length <= 1024 * 1024 && resultBytes.length <= 1024 * 1024);
  for (const value of [expected.inputSha256, expected.resultSha256]) assert.match(value, /^[a-f0-9]{64}$/u);
  assert.equal(digest(inputBytes), expected.inputSha256, "retained parity input binding");
  assert.equal(digest(resultBytes), expected.resultSha256, "retained parity result binding");
  const input = validateInput(JSON.parse(inputBytes.toString("utf8")));
  assert.equal(expected.runnerCommit, expected.sourceCommit, "exact dispatch runner");
  assert.equal(input.trustedRunner.sourceCommit, expected.runnerCommit, "retained parity runner");
  const [direct, generated] = input.archives;
  assert.equal(direct.sourceCommit, expected.sourceCommit, "retained direct source");
  assert.equal(generated.sourceCommit, expected.sourceCommit, "retained generated source");
  assert.deepEqual({ sha256: generated.sha256, integrity: generated.integrity },
    expected.archiveIdentity, "retained parity must use the dispatched generated archive");
  const result = record(JSON.parse(resultBytes.toString("utf8")));
  assert.deepEqual(Object.keys(result).sort(), [
    "status", "purpose", "claim", "promotion", "custody", "sourceCommit", "runnerCommit",
    "runnerSha256", "orderedManySha256", "orderedManyAuthority", "m2CallsPerSubject", "m2CallsPair",
    "concurrentCallsPerSubject", "concurrentOrdersPerSubject", "m1", "subjects",
  ].sort(), "existing retained parity result fields");
  assert.equal(result.status, "verified", "retained parity must complete");
  assert.equal(result.purpose, "diagnostic");
  assert.equal(result.claim, "not-claimed");
  assert.equal(result.promotion, "none");
  assert.equal(result.custody, "not-established");
  assert.equal(result.sourceCommit, expected.sourceCommit, "retained parity source");
  assert.equal(result.runnerCommit, expected.runnerCommit, "retained parity runner");
  assert.equal(result.runnerSha256, input.trustedRunner.sha256, "retained runner inventory");
  assert.equal(result.orderedManySha256, ORDERED_SHA, "retained independent expectations");
  assert.equal(result.orderedManyAuthority, ORDERED_MANY_AUTHORITY);
  assert.equal(result.m1, RETAINED_M1_SCOPE);
  assert.equal(result.m2CallsPerSubject, 1903);
  assert.equal(result.m2CallsPair, 3806);
  assert.equal(result.concurrentCallsPerSubject, 8);
  assert.equal(result.concurrentOrdersPerSubject, 4);
  assert.ok(Array.isArray(result.subjects) && result.subjects.length === 2);
  for (const [index, subject] of result.subjects.entries()) {
    const observed = record(subject);
    assert.deepEqual(Object.keys(observed).sort(),
      ["assembly", "sha256", "m1Groups", "m2Calls", "concurrentCalls"].sort(), "closed retained subject");
    const admitted = input.archives[index];
    assert.equal(observed.assembly, admitted.assembly, "retained subject order");
    assert.equal(observed.sha256, admitted.sha256, "retained subject bytes");
    assert.equal(observed.m2Calls, 1903);
    assert.equal(observed.concurrentCalls, 8);
    assert.equal(observed.m1Groups, RETAINED_M1_GROUPS, "complete authored M1 group inventory");
  }
  return result;
}

interface RetainedArchiveOptions {
  readonly repositoryRoot: string;
  readonly sourceCommit: string;
  readonly nodePath: string;
  readonly npmPath: string;
  readonly generatedArchive: { readonly path: string; readonly identity: ArchiveIdentity };
  readonly outputDirectory: string;
}

/**
 * The caller has just built and packed generated production with runPackSubject.
 * Stage and pack its direct qualification sibling once, then reuse the existing
 * retained replay. This function never rebuilds or repacks generated production.
 */
export async function joinRetainedArchive(options: RetainedArchiveOptions) {
  // The collector uses only the Node-only join and installs no build dependencies.
  const { stageDirectSubject } = await import("./m3-stage-direct.mjs");
  const { sourceIdentity, runRetainedParity } = await import("./m3-retained-parity.mjs");
  const { readPackageArchive } = await import("./support/package-archive.mjs");
  const { m1NodeEnvironment } = await import("./support/m1-packed-consumers.mjs");
  const { repositoryRoot: root, sourceCommit, nodePath, npmPath, generatedArchive } = options;
  assert.equal(await realpath(process.execPath), nodePath, "selected controller Node");
  const output = await physicalOutputDestination(root, options.outputDirectory);
  await mkdir(output, { mode: 0o700 });
  const put = (name: string, value: unknown) =>
    writeFile(join(output, name), json(value), { flag: "wx", mode: 0o600 });
  const stagingParent = await realpath(await mkdtemp(join(tmpdir(), "m3-direct-staging-")));
  try {
    const staged = await stageDirectSubject({
      sourceCheckout: root, expectedSha: sourceCommit, stagingDir: join(stagingParent, "package"),
      javascriptEntry: join(root, "packages/core/dist-stage0/self-composition/stage0-entry.js"),
      declarationEntry: join(root, "packages/core/dist-stage0/self-composition/stage0-entry.d.ts"),
    });
    await put("direct-staging.json", staged);
    for (const name of ["archive", "tmp", "cache"]) await mkdir(join(output, name));
    for (const name of ["user.npmrc", "global.npmrc"]) {
      await writeFile(join(output, name), "", { flag: "wx", mode: 0o600 });
    }
    const env = m1NodeEnvironment({ node: nodePath, temporary: join(output, "tmp"),
      cache: join(output, "cache"), userconfig: join(output, "user.npmrc"),
      globalconfig: join(output, "global.npmrc") });
    const args = [npmPath, "pack", "--json", "--ignore-scripts", "--pack-destination", join(output, "archive")];
    const packed = spawnSync(nodePath, args, { cwd: staged.stagingDir, env, shell: false,
      encoding: "utf8", timeout: 120_000, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024 });
    await put("direct-pack-command.json", { executable: nodePath, args, cwd: staged.stagingDir, env,
      status: packed.status, signal: packed.signal, error: packed.error?.message ?? null,
      stdout: packed.stdout, stderr: packed.stderr, packInvocations: 1 });
    assert.ok(!packed.error && packed.status === 0 && packed.signal === null, "direct pack failed");
    const reports: unknown = JSON.parse(packed.stdout);
    assert.ok(Array.isArray(reports) && reports.length === 1);
    const report = record(reports[0]);
    assert.equal(typeof report.filename, "string");
    const filename = report.filename as string;
    assert.match(filename, /^[A-Za-z0-9][A-Za-z0-9._-]*\.tgz$/u);
    assert.deepEqual(await readdir(join(output, "archive")), [filename], "one direct archive");
    const directPath = join(output, "archive", filename);
    const stat = await lstat(directPath);
    assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 && stat.size <= 16 * 1024 * 1024);
    const bytes = await readFile(directPath);
    const directIdentity = { sha256: digest(bytes), integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}` };
    assert.equal(report.integrity, directIdentity.integrity);
    assert.equal(report.shasum, createHash("sha1").update(bytes).digest("hex"));
    assert.equal(report.size, bytes.length);
    const audited = readPackageArchive(bytes, directIdentity);
    assert.ok(audited);
    assert.deepEqual(audited.inventory.map(({ path, size, sha256 }) =>
      ({ path, size, sha256 })), staged.inventory, "direct archive preserves staged closure");
    await put("direct-pack.json", reports);

    const runner = await sourceIdentity(root);
    assert.equal(runner.sourceCommit, sourceCommit, "same source for runner and both archives");
    const parityOutput = join(output, "replay");
    await runRetainedParity({
      trustedRunner: { path: root, sourceCommit, sha256: runner.sha256 },
      archives: [
        { assembly: "direct", path: directPath, sourceCommit, ...directIdentity },
        { assembly: "generated", path: generatedArchive.path, sourceCommit, ...generatedArchive.identity },
      ],
      outputDir: parityOutput, nodePath, npmPath,
      orderedManyPath: join(root, "packages/core/tests/qualification-support/m3-ordered-many.json"),
    });
    const inputBytes = await readFile(join(parityOutput, "input.json"));
    const resultBytes = await readFile(join(parityOutput, "result.json"));
    const hashes = { inputSha256: digest(inputBytes), resultSha256: digest(resultBytes) };
    verifyRetainedArchiveJoin(inputBytes, resultBytes, { sourceCommit, runnerCommit: sourceCommit,
      archiveIdentity: generatedArchive.identity, ...hashes });
    return { ...hashes, inputPath: join(parityOutput, "input.json"), resultPath: join(parityOutput, "result.json") };
  } finally {
    await rm(stagingParent, { recursive: true, force: true });
  }
}
