import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readBytes, readJson, readJournal, retainedLimits } from "./support/m1-retained-observations.mjs";
import { verifyM3RuntimeObservations } from "./support/m3-runtime-observations.mjs";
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
const M3_TYPE_CASE_IDS = [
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
const M3_TYPE_SCALE_CASE_IDS = [
  "typescript/typescript/NodeNext/mts",
  "typescript/typescript/Node16/mts",
  "typescript/typescript/NodeNext/cts",
  "typescript/typescript/Bundler/mts",
] as const;

export function assertM3TypeConsumerCaseInventory(value: readonly unknown[]) {
  const rows = value.map(record);
  const typeCases = rows.filter(row => row.kind === "typescript");
  const ids = typeCases.map(row => row.id);
  assert.deepEqual(ids, M3_TYPE_CASE_IDS, "complete ADR-0012/0018 packed TypeScript case inventory");
  const byId = new Map<string, Record<string, unknown>>(typeCases.map(row => [String(row.id), row] as const));
  for (const id of ["typescript/typescript/diagnostic-contract", "typescript/typescript/jsdoc-checkjs"]) {
    assert.deepEqual(record(byId.get(id)?.expected), { status: 0, diagnosticCodes: [] },
      "supported TypeScript contract consumer must compile");
  }
  for (const id of M3_TYPE_SCALE_CASE_IDS) {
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
  return Object.freeze({ caseIds: [...ids], typeScaleCaseIds: [...M3_TYPE_SCALE_CASE_IDS] });
}

interface RetainedNodeConsumersOptions {
  readonly runtimeCaseId?: "node-24-linux" | "node-24-macos" | "node-24-windows";
  readonly captureDirectory: string;
  readonly executionDirectory: string;
  readonly summarySha256: string;
  readonly sourceCommit: string;
  readonly runnerCommit: string;
  readonly archiveIdentity: ArchiveIdentity;
  readonly archiveInventory: readonly unknown[];
  readonly toolchainEvidencePath: string;
}

/**
 * Reinterpret the existing M2 Node row's parent-sealed observations after transport.
 * The caller authenticates summarySha256 through the runtime row and supplies the
 * pack-subject inventory already bound by the retained construction join. This
 * preserves the original cooperative capture boundary; it establishes no custody.
 */
export async function verifyRetainedNodeConsumers(options: RetainedNodeConsumersOptions) {
  const capture = options.captureDirectory, execution = options.executionDirectory;
  const runtimeCaseId = options.runtimeCaseId ?? "node-24-linux";
  const platforms = { "node-24-linux": "linux", "node-24-macos": "darwin", "node-24-windows": "win32" } as const;
  assert.ok(Object.hasOwn(platforms, runtimeCaseId), "fixed retained Node runtime row");
  assert.equal(options.runnerCommit, options.sourceCommit, "exact dispatch runner");
  const summaryBytes = await readBytes(join(capture, "summary.json"), retainedLimits.jsonBytes);
  assert.equal(digest(summaryBytes), options.summarySha256, "retained Node summary row binding");
  const summary = record(JSON.parse(summaryBytes.toString("utf8")));
  assert.deepEqual(summaryBytes, Buffer.from(json(summary)), "canonical retained Node summary");
  assert.equal(summary.status, "not-claimed");
  assert.equal(summary.scope, "partial-Node272-only");
  assert.equal(summary.capture, "cooperative-parent-owned");
  assert.equal(summary.runtimeCaseId, runtimeCaseId, "retained Node row binding");
  assert.equal(summary.sourceCommit, options.sourceCommit, "retained Node source binding");
  assert.equal(summary.outcome, "verified", "retained Node execution must complete");
  const verified = record(summary.verified);
  assert.equal(verified.status, "not-claimed");
  assert.equal(verified.scope, "reviewed-archive-runtime-diagnostics");
  assert.equal(verified.runtimeCaseId, summary.runtimeCaseId);
  assert.equal(verified.sourceCommit, options.sourceCommit);
  assert.equal(verified.trustedCommit, options.runnerCommit);
  assert.deepEqual(verified.archiveIdentity, options.archiveIdentity, "retained Node archive binding");
  const sealSha256 = verified.sealSha256, observationsSha256 = verified.observationsSha256;
  assert.ok(typeof sealSha256 === "string" && typeof observationsSha256 === "string");
  for (const hash of [sealSha256, observationsSha256]) assert.match(hash, /^[a-f0-9]{64}$/u);

  const expectedBytes = await readBytes(join(capture, "expected.json"), retainedLimits.jsonBytes);
  assert.equal(digest(expectedBytes), sealSha256, "captured expected plan matches outside seal");
  const expected = record(JSON.parse(expectedBytes.toString("utf8")));
  assert.deepEqual(expectedBytes, Buffer.from(json(expected)), "canonical captured expected plan");
  assert.deepEqual(await readBytes(join(execution, "seal.json"), retainedLimits.jsonBytes), expectedBytes,
    "execution seal matches parent-retained expected plan");
  assert.deepEqual(await readJson(join(capture, "seal-anchor.json")), {
    sealSha256, outputDirectory: expected.outputDirectory,
  });
  assert.deepEqual(await readJson(join(capture, "observations-anchor.json")), {
    sealSha256, observationsSha256, outputDirectory: expected.outputDirectory,
  });
  assert.equal(expected.formatVersion, 2);
  assert.equal(expected.javascriptProfile, "m2-generated");
  assert.equal(expected.runtimeCaseId, summary.runtimeCaseId);
  assert.equal(expected.sourceCommit, options.sourceCommit);
  assert.equal(record(expected.trustedRunner).commit, options.runnerCommit);
  assert.deepEqual(record(expected.archive).identity, options.archiveIdentity);
  assert.deepEqual(expected.inventory, options.archiveInventory, "same source-bound packed member inventory");
  assert.deepEqual(expected.platform, verified.platform);
  assert.equal(record(expected.platform).platform, platforms[runtimeCaseId], "retained Node platform binding");
  assert.deepEqual(expected.toolchain, await readJson(options.toolchainEvidencePath),
    "retained Node toolchain matches the selected row tools");

  const plan = record(expected.plan);
  assert.ok(Array.isArray(plan.cases));
  const cases = plan.cases.map(record);
  assert.equal(cases.length, 272, "complete current packed M2 inventory");
  assert.equal(new Set(cases.map(row => row.id)).size, 272);
  const typeInventory = assertM3TypeConsumerCaseInventory(cases);
  const interpreted = verifyM3RuntimeObservations({
    expectedPlan: { cases }, events: await readJournal(join(execution, "observations")),
    anchor: sealSha256, observationsSha256, contextId: expected.contextId,
    archive: expected.archive, inventory: expected.inventory, runtimePlatform: platforms[runtimeCaseId],
  });
  assert.deepEqual(verified.completed, interpreted.completed);
  return {
    status: "verified", scope: "sealed-m3-node-and-typescript-consumers", claim: "not-claimed",
    capture: "cooperative-parent-owned", runtimeCaseId: summary.runtimeCaseId,
    sourceCommit: options.sourceCommit, runnerCommit: options.runnerCommit,
    archiveIdentity: options.archiveIdentity, sealSha256, observationsSha256,
    caseCount: cases.length, completed: interpreted.completed,
    typeScriptCaseIds: typeInventory.caseIds, typeScaleCaseIds: typeInventory.typeScaleCaseIds,
  };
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
      ["assembly", "sha256", "m1Groups", "m2Calls", "concurrentCalls", "archiveRecordSha256", "structuralCounters"].sort(), "closed retained subject");
    const admitted = input.archives[index];
    assert.equal(observed.assembly, admitted.assembly, "retained subject order");
    assert.equal(observed.sha256, admitted.sha256, "retained subject bytes");
    assert.equal(observed.m2Calls, 1903);
    assert.equal(observed.concurrentCalls, 8);
    assert.equal(observed.m1Groups, RETAINED_M1_GROUPS, "complete authored M1 group inventory");
    assert.equal(typeof observed.archiveRecordSha256, "string");
    assert.match(observed.archiveRecordSha256 as string, /^[a-f0-9]{64}$/u);
    const counters = record(observed.structuralCounters);
    assert.deepEqual(Object.keys(counters).sort(), ["path", "sha256"]);
    assert.equal(counters.path, `${admitted.assembly}/structural-counters.json`);
    assert.equal(typeof counters.sha256, "string");
    assert.match(counters.sha256 as string, /^[a-f0-9]{64}$/u);
  }
  return result;
}

/** Recheck private counter observations after the caller binds the parity input/result. */
export async function verifyRetainedStructuralCounters(
  directory: string, inputBytes: Buffer, result: Record<string, unknown>,
  runtime: { readonly nodeVersion: string; readonly platform: string; readonly arch: string },
  generatedArchivePath: string,
) {
  const { verifyM3StructuralCounters } = await import("./m3-structural-counters.ts");
  const input = validateInput(JSON.parse(inputBytes.toString("utf8")));
  assert.ok(Array.isArray(result.subjects) && result.subjects.length === 2);
  // The workflow uploads the generated archive once, separately from diagnostics.
  const generatedBytes = await readBytes(generatedArchivePath, 16 * 1024 * 1024);
  assert.equal(digest(generatedBytes), input.archives[1].sha256, "downloaded generated counter archive SHA256 binding");
  assert.equal(`sha512-${createHash("sha512").update(generatedBytes).digest("base64")}`,
    input.archives[1].integrity, "downloaded generated counter archive integrity binding");
  const verified = [];
  for (const [index, value] of result.subjects.entries()) {
    const subject = record(value), admitted = input.archives[index];
    assert.ok(admitted.assembly === "direct" || admitted.assembly === "generated");
    assert.equal(subject.assembly, admitted.assembly);
    const directoryForSubject = join(directory, admitted.assembly);
    const archiveBytes = admitted.assembly === "generated" ? generatedBytes
      : await readBytes(join(directoryForSubject, "archive.tgz"), 16 * 1024 * 1024);
    assert.equal(digest(archiveBytes), admitted.sha256, "counter archive SHA256 binding");
    assert.equal(`sha512-${createHash("sha512").update(archiveBytes).digest("base64")}`,
      admitted.integrity, "counter archive integrity binding");
    const archiveRecordBytes = await readBytes(join(directoryForSubject, "archive.json"), 1024 * 1024);
    assert.equal(digest(archiveRecordBytes), subject.archiveRecordSha256, "counter archive inventory binding");
    const archive = record(JSON.parse(archiveRecordBytes.toString("utf8")));
    assert.deepEqual(archiveRecordBytes, Buffer.from(json(archive)), "canonical counter archive record");
    for (const field of ["assembly", "sourceCommit", "sha256", "integrity"])
      assert.equal(archive[field], admitted[field], `counter archive ${field} binding`);
    assert.ok(Array.isArray(archive.inventory));
    const inventory = archive.inventory.map((entry: unknown) => {
      const row = record(entry);
      assert.deepEqual(Object.keys(row).sort(), ["path", "size", "mode", "sha256"].sort());
      assert.equal(typeof row.path, "string");
      assert.equal(typeof row.size, "number");
      assert.equal(typeof row.mode, "number");
      assert.equal(typeof row.sha256, "string");
      return { path: row.path as string, size: row.size as number,
        mode: row.mode as number, sha256: row.sha256 as string };
    });
    const binding = record(subject.structuralCounters);
    assert.equal(binding.path, `${admitted.assembly}/structural-counters.json`);
    // The closed counter inventory retains full callback paths (~1.31 MiB).
    const counterBytes = await readBytes(join(directoryForSubject, "structural-counters.json"), 2 * 1024 * 1024);
    assert.equal(digest(counterBytes), binding.sha256, "retained structural counter binding");
    const counters: unknown = JSON.parse(counterBytes.toString("utf8"));
    assert.deepEqual(counterBytes, Buffer.from(json(counters)), "canonical retained structural counters");
    await verifyM3StructuralCounters(counters, {
      assembly: admitted.assembly,
      archiveIdentity: { sha256: admitted.sha256, integrity: admitted.integrity },
      archiveInventory: inventory, sourceCommit: admitted.sourceCommit,
      runnerCommit: input.trustedRunner.sourceCommit, runtime,
    });
    verified.push({ assembly: admitted.assembly, status: "verified",
      scope: "private-component-structural-counters", claim: "not-claimed",
      archiveSha256: admitted.sha256, archiveRecordSha256: subject.archiveRecordSha256,
      structuralCountersSha256: binding.sha256 });
  }
  return verified;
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
  const { provisionedPnpmCli } = await import("../../architecture/tooling/runtime/command.ts");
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
    const pnpmPath = provisionedPnpmCli({ PATH: join(root, "node_modules/.bin") });
    const pnpmBytes = await readFile(pnpmPath);
    const version = spawnSync(nodePath, [pnpmPath, "--pm-on-fail=ignore", "--version"], {
      cwd: staged.stagingDir, env, shell: false, encoding: "utf8", timeout: 30_000, maxBuffer: 1024 * 1024,
    });
    assert.ok(!version.error && version.status === 0 && version.signal === null, "direct packer must execute");
    assert.equal(version.stdout.trim(), "11.20.0", "same pinned publisher packer for both subjects");
    assert.equal(env.npm_config_ignore_scripts, "true", "direct pack lifecycle scripts are disabled");
    const args = [pnpmPath, "--pm-on-fail=ignore", "pack", "--json", "--pack-destination", join(output, "archive")];
    const packed = spawnSync(nodePath, args, { cwd: staged.stagingDir, env, shell: false,
      encoding: "utf8", timeout: 120_000, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024 });
    await put("direct-pack-command.json", { executable: nodePath, args, cwd: staged.stagingDir, env,
      status: packed.status, signal: packed.signal, error: packed.error?.message ?? null,
      stdout: packed.stdout, stderr: packed.stderr, packInvocations: 1,
      pnpm: { path: pnpmPath, version: version.stdout.trim(), sha256: digest(pnpmBytes) } });
    assert.ok(!packed.error && packed.status === 0 && packed.signal === null, "direct pack failed");
    const report = record(JSON.parse(packed.stdout) as unknown);
    assert.deepEqual(Object.keys(report).sort(), ["filename", "files", "name", "version"]);
    const stagedManifest = record(JSON.parse(await readFile(join(staged.stagingDir, "package.json"), "utf8")) as unknown);
    assert.equal(report.name, "@get-modular/core");
    assert.equal(report.version, stagedManifest["version"]);
    assert.ok(typeof report.version === "string" && /^0\.\d+\.\d+$/u.test(report.version));
    const filename = `get-modular-core-${report.version}.tgz`;
    assert.deepEqual(await readdir(join(output, "archive")), [filename], "one direct archive");
    const directPath = join(output, "archive", filename);
    assert.equal(report.filename, directPath, "exact pnpm pack destination");
    const stat = await lstat(directPath);
    assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 && stat.size <= 16 * 1024 * 1024);
    const bytes = await readFile(directPath);
    const directIdentity = { sha256: digest(bytes), integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}` };
    const audited = readPackageArchive(bytes, directIdentity);
    assert.ok(audited);
    assert.ok(Array.isArray(report.files));
    const paths = report.files.map((value: unknown) => {
      const entry = record(value); assert.deepEqual(Object.keys(entry), ["path"]);
      assert.equal(typeof entry.path, "string"); return entry.path as string;
    }).sort();
    assert.deepEqual(paths, audited.inventory.map(({ path }) => path), "exact pnpm direct member inventory");
    assert.ok(audited.inventory.every(({ mode }) => mode === 0o644), "direct member modes");
    assert.deepEqual(audited.inventory.map(({ path, size, sha256 }) =>
      ({ path, size, sha256 })), staged.inventory, "direct archive preserves staged closure");
    assert.deepEqual(await readFile(pnpmPath), pnpmBytes, "direct packer bytes stay unchanged");
    await put("direct-pack.json", report);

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
