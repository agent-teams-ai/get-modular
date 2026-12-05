import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
