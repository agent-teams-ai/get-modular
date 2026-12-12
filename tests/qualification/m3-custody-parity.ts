import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { digest, readBytes, readJson } from "./support/m1-retained-observations.mjs";
import { executeRuntimeFixture } from "./support/m3-runtime-executor.mjs";
import { executeSemanticRuntimeFixture } from "./support/m3-semantic-runtime-executor.mjs";
import { executeDescriptorRuntimeFixture } from "./support/m3-descriptor-runtime-executor.mjs";
import { executeInvocationRuntimeFixture } from "./support/m3-invocation-runtime-executor.mjs";

type Value = Record<string, unknown>;
type M1Case = { readonly run: (compile: (input: unknown) => Promise<unknown>) => Promise<void> };
interface NativeCapabilities {
  readonly descriptor: Parameters<typeof executeDescriptorRuntimeFixture>[2];
  readonly invocation: Parameters<typeof executeInvocationRuntimeFixture>[2];
}

function record(value: unknown): Value {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Value;
}

function freeze(value: unknown): void {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return;
  for (const child of Object.values(value)) freeze(child);
  Object.freeze(value);
}

/** The case function comes from the trusted authored corpus, never the record. */
export async function verifyRetainedM1Calls(fixture: M1Case, calls: readonly unknown[]): Promise<void> {
  assert.ok(Array.isArray(calls), "retained M1 calls required");
  let index = 0;
  await fixture.run(() => {
    assert.ok(index < calls.length, "retained M1 result missing");
    const result = calls[index++];
    freeze(result);
    return Promise.resolve(result);
  });
  assert.equal(index, calls.length, "retained M1 unexpected result");
}

/** Reuse the original local probes to interpret all recorded observation fields.
 * This prepares independent expectations; it does not execute or qualify Core.
 */
export async function verifyRetainedParityCase(value: unknown, outcome: unknown,
  native: NativeCapabilities): Promise<void> {
  const row = record(value), observed = record(outcome);
  if (row.suite === "m1") {
    const run = row.run;
    assert.ok(typeof run === "function");
    assert.ok(Array.isArray(observed.calls));
    await verifyRetainedM1Calls({ run: async compile => { await run(compile); } }, observed.calls);
    assert.deepEqual(Object.keys(observed), ["id", "suite", "calls", "completed"]);
    return;
  }
  const fixture = record(row.fixture);
  const compile = () => {
    const result: unknown = structuredClone(fixture.expected);
    freeze(result);
    return Promise.resolve(result);
  };
  const unused = () => { throw new Error("unexpected public helper in retained oracle preparation"); };
  const namespace = { compileComposition: compile, compileCompositionJson: compile,
    defineModule: unused, many: unused, optional: unused, required: unused };
  if (row.suite === "concurrent") {
    assert.ok(Array.isArray(row.modes));
    const records = await Promise.all(row.modes.map(mode =>
      executeSemanticRuntimeFixture(namespace, fixture, mode)));
    assert.deepEqual(observed, { id: row.id, suite: row.suite, records, independent: true },
      "complete retained concurrent local observations");
    return;
  }
  let expected: unknown;
  if (row.suite === "descriptor") expected = await executeDescriptorRuntimeFixture(namespace, fixture, native.descriptor);
  else if (row.suite === "raw") expected = await executeRuntimeFixture(namespace, fixture);
  else if (row.suite === "invocation") expected = await executeInvocationRuntimeFixture(namespace, fixture, native.invocation);
  else {
    assert.ok(["semantic", "p500", "ordered"].includes(String(row.suite)), "fixed retained parity suite");
    expected = await executeSemanticRuntimeFixture(namespace, fixture, row.mode);
  }
  assert.deepEqual(observed, { id: row.id, suite: row.suite, record: expected },
    "complete retained local observations");
}

/** Read actual transported outcomes through the existing independent oracles. */
export async function verifyRetainedParityOutcomes(directory: string, inputBytes: Buffer, result: Value) {
  const { prepareCases, validateInput, verifyOutcomes } = await import("./m3-retained-parity.mjs");
  const input = validateInput(JSON.parse(inputBytes.toString("utf8")));
  const ordered = await readBytes(fileURLToPath(new URL(
    "../../packages/core/tests/qualification-support/m3-ordered-many.json", import.meta.url)));
  const prepared = await prepareCases(ordered);
  const expectedInventory = prepared.cases.map(({ id, suite }: { id: string; suite: string }) => ({ id, suite }));
  assert.deepEqual(await readJson(join(directory, "case-inventory.json")), expectedInventory,
    "retained parity complete independent case inventory");
  const fixtureNames = prepared.cases.map((_row: unknown, index: number) => `${String(index).padStart(5, "0")}.json`);
  assert.deepEqual((await readdir(join(directory, "fixtures"))).sort(), fixtureNames,
    "complete retained independent fixtures");
  for (const [index, value] of prepared.cases.entries()) {
    const { run, ...fixture } = record(value);
    void run;
    assert.ok((await readBytes(join(directory, "fixtures", fixtureNames[index]!))).equals(
      Buffer.from(JSON.stringify(fixture) + "\n")), "retained fixtures match original trusted cases");
  }
  assert.ok(Array.isArray(result.subjects) && result.subjects.length === 2);
  const proofs = [];
  for (const [index, name] of ["direct", "generated"].entries()) {
    const subject = record(result.subjects[index]);
    assert.equal(subject.assembly, name, "retained parity subject order");
    const root = join(directory, name);
    const archiveBytes = await readBytes(join(root, "archive.json"));
    assert.equal(digest(archiveBytes), subject.archiveRecordSha256, "retained parity archive record binding");
    const archive = record(await readJson(join(root, "archive.json")));
    for (const [key, value] of Object.entries(input.archives[index])) {
      assert.deepEqual(archive[key], value, "retained parity selected archive: " + key);
    }
    assert.ok((await readBytes(join(root, "ordered-many.json"))).equals(ordered), "retained independent ordered inputs");
    const events: unknown = await readJson(join(root, "events.json"));
    assert.ok(Array.isArray(events));
    const stdout = await readBytes(join(root, "replay.stdout"), 2 * 1024 * 1024);
    assert.ok(stdout.length > 0 && stdout.at(-1) === 10, "complete retained parity event transport");
    assert.ok(stdout.equals(Buffer.from(events.map(event => JSON.stringify(event)).join("\n") + "\n")),
      "retained parity events match actual child output");
    const target = record(record(record(archive.manifest).exports)["."]).default;
    assert.ok(typeof target === "string" && target.startsWith("./"));
    assert.equal(record(events[0]).resolved,
      join(input.outputDir, name, "consumer", "node_modules/@get-modular/core", target.slice(2)),
      "retained parity original installed public root");
    assert.deepEqual(await readJson(join(root, "replay.exit.json")),
      { code: 0, signal: null, violation: null }, "retained parity child completed");
    await verifyOutcomes(join(root, "records"), events, prepared.cases);
    proofs.push({ assembly: name, cases: prepared.cases.length, archiveRecordSha256: digest(archiveBytes) });
  }
  return { claim: "not-claimed", outcome: "retained-parity-outcomes-verified", subjects: proofs };
}
