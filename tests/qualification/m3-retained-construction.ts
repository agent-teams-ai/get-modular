import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import {
  createProductionFixture, productionFixtureInputs, recoverColdConstruction,
  type FileObservation,
} from "./support/production-construction.ts";

const digest = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");
const encode = (value: unknown): Buffer => Buffer.from(`${JSON.stringify(value)}\n`);
export const COLD_CONSTRUCTION_LIMITATION = "Two independent source/output roots share the unchanged installed toolchain and inherited environment; no network isolation, immutable dependency custody, conformance or promotion is established.";

interface ArchiveIdentity { readonly sha256: string; readonly integrity: string }
interface ConstructionExpected {
  readonly sourceCommit: string;
  readonly runnerCommit: string;
  readonly archiveIdentity: ArchiveIdentity;
  readonly subjectSha256: string;
  readonly resultSha256: string;
}
function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return value as Record<string, unknown>;
}
function fields(value: Record<string, unknown>, names: readonly string[]): void {
  assert.deepEqual(Object.keys(value).sort(), [...names].sort(), "closed construction diagnostic fields");
}
function text(value: unknown): string { assert.equal(typeof value, "string"); return String(value); }
function hash(value: unknown): string { const result = text(value); assert.match(result, /^[a-f0-9]{64}$/u); return result; }
function integer(value: unknown): number {
  assert.ok(typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
  return value;
}
function identity(value: unknown): ArchiveIdentity {
  const row = record(value);
  fields(row, ["sha256", "integrity"]);
  const integrity = text(row.integrity);
  assert.match(integrity, /^sha512-[A-Za-z0-9+/]{86}==$/u);
  assert.equal(Buffer.from(integrity.slice(7), "base64").toString("base64"), integrity.slice(7));
  return { sha256: hash(row.sha256), integrity };
}
function fileRows(value: unknown, size = "bytes"): FileObservation[] {
  assert.ok(Array.isArray(value) && value.length > 0 && value.length <= 4096);
  const rows = value.map(item => {
    const row = record(item), path = text(row.path);
    assert.ok(!isAbsolute(path) && !/[\\\0\r\n]/u.test(path)
      && path.split("/").every(part => part !== "" && part !== "." && part !== ".."));
    return { path, bytes: integer(row[size]), sha256: hash(row.sha256) };
  });
  assert.equal(new Set(rows.map(row => row.path)).size, rows.length, "unique construction files");
  assert.deepEqual(rows, [...rows].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return rows;
}
function subject(bytes: Buffer) {
  assert.ok(bytes.length <= 2 * 1024 * 1024, "bounded pack subject");
  const value = record(JSON.parse(bytes.toString("utf8")));
  assert.equal(value.status, "prepared");
  assert.equal(value.claim, "not-claimed");
  assert.equal(value.packInvocations, 1, "one generated pack");
  const input = record(value.input), source = record(value.source), node = record(value.node);
  const generated = record(value.generatedWiring), archive = record(value.archive);
  const commit = text(source.commit);
  assert.match(commit, /^[a-f0-9]{40}$/u);
  assert.equal(input.exactSourceSHA, commit);
  assert.equal(hash(source.sha256), digest(`${JSON.stringify(source.entries, null, 2)}\n`), "pack source inventory binding");
  assert.equal(generated.path, "packages/core/src/composition/generated/stage1.ts");
  fields(node, ["path", "version", "sha256"]);
  return {
    commit, sourceSha256: hash(source.sha256), source: fileRows(source.entries),
    repositoryRoot: text(input.repositoryRoot), archivePath: text(archive.path),
    archiveIdentity: identity(archive.identity), inventory: fileRows(value.inventory, "size"),
    generated: { bytes: integer(generated.bytes), sha256: hash(generated.sha256) },
    node: { path: text(node.path), version: text(node.version), sha256: hash(node.sha256) },
  };
}
function command(value: unknown, success: boolean): Record<string, unknown> {
  const row = record(value);
  fields(row, ["status", "signal", "error", "stdout", "stderr"]);
  assert.equal(row.signal, null, "construction child must close naturally");
  assert.equal(row.error, null, "construction child must execute");
  const status = integer(row.status);
  if (success) assert.equal(status, 0, "successful construction child");
  else assert.notEqual(status, 0, "broken source must fail");
  for (const key of ["stdout", "stderr"]) assert.ok(text(row[key]).length <= 4_000_000);
  return row;
}
function observation(value: unknown, packed: ReturnType<typeof subject>): Record<string, unknown> {
  const row = record(value);
  fields(row, ["p0", "p1", "w0", "w1", "directWitness", "generatedWitness", "node", "compiler"]);
  const p0 = record(row.p0);
  assert.equal(p0.ok, true, "complete successful own plan");
  assert.ok(typeof p0.plan === "object" && p0.plan !== null);
  assert.equal(typeof p0.digest, "string");
  assert.deepEqual(row.p1, row.p0, "retained P0/P1 equality");
  assert.equal(text(row.w1), text(row.w0), "retained W0/W1 equality");
  assert.equal(Buffer.byteLength(text(row.w0)), packed.generated.bytes);
  assert.equal(digest(text(row.w0)), packed.generated.sha256, "wiring belongs to packed source");
  const witness = record(row.directWitness);
  fields(witness, ["tuples", "digest"]);
  assert.ok(Array.isArray(witness.tuples) && witness.tuples.length > 0);
  assert.match(text(witness.digest), /^sha256:[a-f0-9]{64}$/u);
  assert.deepEqual(row.generatedWitness, row.directWitness, "retained construction witness equality");
  assert.deepEqual(row.node, { executable: packed.node.path, version: packed.node.version }, "same construction Node");
  const compiler = record(row.compiler);
  fields(compiler, ["path", "metadata"]);
  assert.ok(isAbsolute(text(compiler.path)));
  const metadata = record(JSON.parse(text(compiler.metadata)));
  assert.equal(metadata.name, "typescript");
  assert.equal(metadata.version, "7.0.2");
  return row;
}

/** Transport join only. The existing cold operation and witness own execution. */
export function verifyRetainedConstructionJoin(
  subjectBytes: Buffer, resultBytes: Buffer, expected: ConstructionExpected,
): Record<string, unknown> {
  assert.ok(resultBytes.length <= 2 * 1024 * 1024, "bounded construction result");
  assert.equal(digest(subjectBytes), hash(expected.subjectSha256), "pack subject binding");
  assert.equal(digest(resultBytes), hash(expected.resultSha256), "construction result binding");
  const packed = subject(subjectBytes), result = record(JSON.parse(resultBytes.toString("utf8")));
  assert.equal(expected.runnerCommit, expected.sourceCommit, "exact construction runner");
  assert.equal(packed.commit, expected.sourceCommit, "same construction source");
  assert.deepEqual(packed.archiveIdentity, expected.archiveIdentity, "same retained construction archive");
  fields(result, ["status", "purpose", "claim", "custody", "promotion", "limitation", "sourceCommit",
    "runnerCommit", "sourceSha256", "archiveIdentity", "node", "inputs", "rows", "failure", "members"]);
  for (const [key, value] of Object.entries({ status: "verified", purpose: "diagnostic", claim: "not-claimed",
    custody: "not-established", promotion: "none", limitation: COLD_CONSTRUCTION_LIMITATION })) assert.equal(result[key], value);
  assert.equal(result.sourceCommit, packed.commit);
  assert.equal(result.runnerCommit, expected.runnerCommit);
  assert.equal(result.sourceSha256, packed.sourceSha256, "same full source inventory");
  assert.deepEqual(result.archiveIdentity, packed.archiveIdentity);
  assert.deepEqual(result.node, packed.node, "same construction executable bytes");
  const selected = packed.source.filter(row => productionFixtureInputs.some(root => row.path === root || row.path.startsWith(root + "/")));
  assert.ok(productionFixtureInputs.every(root => selected.some(row => row.path === root || row.path.startsWith(root + "/"))),
    "every cold fixture input is retained");
  assert.deepEqual(result.inputs, selected, "complete exact cold source inputs");
  assert.ok(Array.isArray(result.rows) && result.rows.length === 3, "three cold construction rows");
  const rows = result.rows.map(record);
  assert.deepEqual(rows.map(row => row.id), ["reference", "isolated", "recovered"], "closed cold construction rows");
  let baseline: Record<string, unknown> | undefined, outputs: FileObservation[] | undefined;
  for (const row of rows) {
    fields(row, ["id", "build", "probe", "observation", "outputs"]);
    command(row.build, true);
    const probe = command(row.probe, true);
    assert.deepEqual(JSON.parse(text(probe.stdout)), row.observation, "retained probe output");
    const observed = observation(row.observation, packed), current = fileRows(row.outputs);
    assert.deepEqual(row.outputs, current, "closed emitted file observations");
    assert.ok(current.every(file => file.path.startsWith("dist/")), "only emitted production outputs");
    baseline ??= observed; outputs ??= current;
    assert.deepEqual(observed, baseline, "same cold construction after recovery");
    assert.deepEqual(current, outputs, "same emitted production after recovery");
  }
  const failure = record(result.failure);
  fields(failure, ["id", "build", "path", "beforeSha256", "brokenSha256", "restoredSha256"]);
  assert.equal(failure.id, "broken-source");
  assert.equal(failure.path, "packages/core/src/index.ts");
  const failed = command(failure.build, false);
  assert.match(text(failed.stdout) + text(failed.stderr), /TS2322/u);
  const original = selected.find(row => row.path === failure.path);
  assert.ok(original, "recovery input is in the source inventory");
  assert.equal(failure.beforeSha256, original.sha256);
  assert.equal(failure.restoredSha256, original.sha256, "restore exact authored source");
  assert.notEqual(hash(failure.brokenSha256), original.sha256, "actual source failure injection");
  const members = packed.inventory.filter(row => row.path.startsWith("dist/"));
  assert.ok(members.some(row => row.path === "dist/composition/generated/stage1.js"));
  assert.deepEqual(result.members, members, "complete archived production member inventory");
  for (const member of members) assert.deepEqual(outputs?.find(row => row.path === member.path), member, "archived bytes equal cold emitted bytes");
  return result;
}


/** Re-read the retained emitted members; transport hashes alone do not check disk bytes. */
export async function verifyRetainedConstructionMembers(directory: string, value: unknown): Promise<void> {
  for (const member of fileRows(record(value).members)) {
    assert.ok(member.path.startsWith("dist/"), "only retained production members");
    const path = join(directory, "emitted", member.path);
    const info = await lstat(path);
    assert.ok(info.isFile() && !info.isSymbolicLink());
    assert.equal(await realpath(path), path, "retained member physical path");
    assert.equal(info.size, member.bytes);
    const bytes = await readFile(path);
    assert.equal(bytes.length, member.bytes);
    assert.equal(digest(bytes), member.sha256, "retained emitted member bytes");
  }
}

interface ConstructionOptions {
  readonly repositoryRoot: string;
  readonly sourceCommit: string;
  readonly subjectPath: string;
  readonly outputDirectory: string;
}

/** Rebuild disposable roots only; the retained generated archive is read, never replaced or repacked. */
export async function joinRetainedConstruction(options: ConstructionOptions) {
  const { readPackageArchive } = await import("./support/package-archive.mjs");
  const { readM3NodeExecutable } = await import("./m3-pack-subject.mjs");
  const { physicalOutputDestination } = await import("./m3-retained-parity.mjs");
  const subjectBytes = await readFile(options.subjectPath), packed = subject(subjectBytes);
  assert.equal(packed.commit, options.sourceCommit);
  assert.equal(packed.repositoryRoot, await realpath(options.repositoryRoot));
  assert.equal(packed.node.path, await realpath(process.execPath));
  assert.equal(digest(await readM3NodeExecutable(packed.node.path)), packed.node.sha256);
  const archiveBytes = await readFile(packed.archivePath);
  const archive = readPackageArchive(archiveBytes, packed.archiveIdentity);
  assert.ok(archive, "retained package archive is readable");
  assert.deepEqual(fileRows(archive.inventory, "size"), packed.inventory, "actual retained archive inventory");
  const output = await physicalOutputDestination(options.repositoryRoot, options.outputDirectory);
  await mkdir(output, { mode: 0o700 });
  const put = (name: string, value: unknown) => writeFile(join(output, name), encode(value), { flag: "wx", mode: 0o600 });
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "gm-retained-construction-")));
  try {
    for (const name of ["reference", "recovery"]) await mkdir(join(temporary, name));
    const reference = await createProductionFixture(options.repositoryRoot, join(temporary, "reference"));
    const recovered = await createProductionFixture(options.repositoryRoot, join(temporary, "recovery"));
    const observed = await recoverColdConstruction(reference, recovered, row => put(`${row.id}.json`, row));
    const emitted = new Map(observed.emittedBytes);
    const members = packed.inventory.filter(row => row.path.startsWith("dist/"));
    for (const member of members) {
      const actual = archive.files.get(member.path), cold = emitted.get(member.path);
      assert.ok(Buffer.isBuffer(actual) && cold, "every archived output was emitted cold");
      assert.deepEqual(actual, cold, "actual archive member differs from cold production bytes");
      const retained = join(output, "emitted", member.path);
      await mkdir(dirname(retained), { recursive: true });
      await writeFile(retained, cold, { flag: "wx", mode: 0o600 });
    }
    assert.deepEqual(await readFile(packed.archivePath), archiveBytes, "retained archive unchanged after recovery");
    assert.deepEqual(await readFile(options.subjectPath), subjectBytes, "pack subject unchanged after recovery");
    assert.equal(digest(await readM3NodeExecutable(packed.node.path)), packed.node.sha256);
    const result = {
      status: "verified", purpose: "diagnostic", claim: "not-claimed", custody: "not-established", promotion: "none",
      limitation: COLD_CONSTRUCTION_LIMITATION, sourceCommit: packed.commit, runnerCommit: options.sourceCommit,
      sourceSha256: packed.sourceSha256, archiveIdentity: packed.archiveIdentity, node: packed.node,
      inputs: observed.inputs, rows: observed.rows, failure: observed.failure, members,
    };
    const resultBytes = encode(result);
    const binding = { sourceCommit: options.sourceCommit, runnerCommit: options.sourceCommit,
      archiveIdentity: packed.archiveIdentity, subjectSha256: digest(subjectBytes), resultSha256: digest(resultBytes) };
    verifyRetainedConstructionJoin(subjectBytes, resultBytes, binding);
    await verifyRetainedConstructionMembers(output, result);
    await writeFile(join(output, "result.json"), resultBytes, { flag: "wx", mode: 0o600 });
    return binding;
  } catch (error) {
    await put("failure.json", { status: "failed", claim: "not-claimed", error: error instanceof Error ? error.stack : String(error) });
    throw error;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
