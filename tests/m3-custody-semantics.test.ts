import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix, win32 } from "node:path";
import test from "node:test";
import { verifyRetainedM1Calls } from "./qualification/m3-custody-parity.ts";
import { createRetainedNativeVerifier } from "./qualification/m3-custody-semantics.ts";
import { verifyRetainedNodeConsumers } from "./qualification/m3-retained-archive.ts";
import { verifyOutcomes } from "./qualification/m3-retained-parity.mjs";
import { objectSubjectCases } from "./qualification/support/object-subject-cases.mjs";
import { produceRuntimeFixtures } from "./qualification/support/m3-runtime-fixture-producer.mjs";
import { produceSemanticRuntimeFixtures } from "./qualification/support/m3-semantic-runtime-fixtures.mjs";
import { produceDescriptorRuntimeFixtures } from "./qualification/support/m3-descriptor-runtime-fixtures.mjs";
import { produceInvocationRuntimeFixtures } from "./qualification/support/m3-invocation-runtime-fixtures.mjs";
import { prepareInvocationEvidence, prepareP500Evidence } from "./qualification/m3-chromium-consumer.mjs";
import { prepareM3NativeSupplement } from "./qualification/support/m3-object-runtime-fixtures.ts";
import { executeRuntimeFixture } from "./qualification/support/m3-runtime-executor.mjs";
import { verifyM3RuntimeObservations } from "./qualification/support/m3-runtime-observations.mjs";

type Value = Record<string, unknown>;
const bytes = (value: unknown, pretty = false): Buffer => Buffer.from(JSON.stringify(value, null, pretty ? 2 : undefined) + "\n");
const sha256 = (value: Uint8Array): string => createHash("sha256").update(value).digest("hex");
const sourceCommit = "a".repeat(40);
const archiveIdentity = { sha256: "b".repeat(64), integrity: `sha512-${Buffer.alloc(64, 1).toString("base64")}` };
function record(value: unknown): Value {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Value;
}
async function temporary(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "gm-m3-custody-")));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true }); }
}

test("retained semantic verifier loads without candidate runtime packages or native executables", () => {
  const source = `
    import { registerHooks } from 'node:module';
    registerHooks({ resolve(specifier, context, next) {
      if (/^(?:@get-modular\\/|playwright(?:\\/|$)|electron(?:\\/|$))/.test(specifier)
          || /packages\\/core\\/dist\\//.test(specifier))
        throw new Error('unexpected candidate dependency: ' + specifier);
      return next(specifier, context);
    }});
    const { createRetainedNativeVerifier } = await import(${JSON.stringify(new URL("./qualification/m3-custody-semantics.ts", import.meta.url).href)});
    if (typeof createRetainedNativeVerifier !== 'function') throw new Error('missing verifier');
  `;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", source], { encoding: "utf8", timeout: 30_000 });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.signal, null);
});

test("all three retained Node rows reject cross-row substitution even with repaired summary hashes", async () => {
  await temporary(async directory => {
    for (const runtimeCaseId of ["node-24-linux", "node-24-macos", "node-24-windows"] as const) {
      const substituted = runtimeCaseId === "node-24-linux" ? "node-24-macos" : "node-24-linux";
      const summary = { status: "not-claimed", scope: "partial-Node272-only", capture: "cooperative-parent-owned",
        runtimeCaseId: substituted, sourceCommit, outcome: "verified" };
      const encoded = bytes(summary);
      await writeFile(join(directory, "summary.json"), encoded);
      await assert.rejects(verifyRetainedNodeConsumers({ runtimeCaseId, captureDirectory: directory,
        executionDirectory: directory, summarySha256: sha256(encoded), sourceCommit,
        runnerCommit: sourceCommit, archiveIdentity, archiveInventory: [],
        toolchainEvidencePath: join(directory, "toolchain.json") }), /retained Node row binding/u);
    }
  });
});

test("retained install journals use the producing Windows or POSIX path semantics", () => {
  for (const runtimePlatform of ["linux", "darwin", "win32"] as const) {
    const native = runtimePlatform === "win32" ? win32 : posix;
    const cwd = runtimePlatform === "win32" ? "C:\\capture\\consumer" : "/capture/consumer";
    const archive = { path: native.join(cwd, "archive.tgz"), identity: archiveIdentity, bytes: 17 };
    const command = { cwd, env: { npm_config_cache: native.join(cwd, "cache") },
      maxOutputBytes: 1024, maxProtocolBytes: 1024 };
    const row = { id: "install/first", kind: "install", inputs: [], command, expected: { status: 0 } };
    const contextId = "synthetic-path-verification", anchor = "d".repeat(64);
    const observation = { error: null, spawnError: null, signal: null, timedOut: false,
      outputLimitExceeded: false, status: 0, stdout: "", stderr: "", protocol: "",
      truncated: { stdout: false, stderr: false, protocol: false },
      receivedBytes: { stdout: 0, stderr: 0, protocol: 0 } };
    const details: [string, Value][] = [
      ["case-started", {}], ["install-cache", { path: command.env.npm_config_cache, entries: [], count: 0 }],
      ["archive-file", { path: archive.path, regular: true, bytes: archive.bytes }],
      ["archive-identity", { actual: archiveIdentity }], ["command", { observation }],
      ["installed-root", { path: native.join(cwd, "node_modules/@get-modular/core"), directory: true, symlink: false }],
      ["installed-inventory", { paths: [] }], ["case-passed", {}],
    ];
    const events = details.map(([kind, details], sequence) => ({ sequence, anchor, contextId, archiveIdentity,
      caseId: row.id as string | null, rowSha256: sha256(bytes(row)) as string | null, kind, details }));
    events.push({ sequence: events.length, anchor, contextId, archiveIdentity, caseId: null, rowSha256: null,
      kind: "session-ended", details: { completed: [row.id] } });
    const verify = () => verifyM3RuntimeObservations({ expectedPlan: { cases: [row] }, events, anchor,
      observationsSha256: sha256(bytes(events)), contextId, archive, inventory: [], runtimePlatform });
    assert.deepEqual(verify().completed, [row.id]);
    const installed = events.find(event => event.kind === "installed-root");
    assert.ok(installed);
    installed.details.path = (runtimePlatform === "win32" ? posix : win32).join(cwd, "node_modules/@get-modular/core");
    assert.throws(verify, /Expected values to be strictly deep-equal/u);
  }
});

async function authoredM1Fixture() {
  const fixture = objectSubjectCases.find((row: { id: string }) => row.id === "complete-object-diagnostic-partitions");
  assert.ok(fixture);
  const manifest = record(JSON.parse(await readFile(new URL(
    "../architecture/qualification/v1/qualification-case-manifest.json", import.meta.url), "utf8")));
  const cases = record(manifest.staticConformanceProtocol).cases;
  assert.ok(Array.isArray(cases));
  const calls: unknown[] = [];
  for (const value of cases) {
    const row = record(value);
    if (!String(row.caseId).startsWith("diag.object.")) continue;
    const declarations = record(row.input).declarations;
    assert.ok(Array.isArray(declarations));
    let variants = 1;
    if (row.caseId !== "diag.object.pre-identity-index.v1") {
      for (let size = 2; size <= declarations.length; size += 1) variants *= size;
    }
    for (let index = 0; index < variants; index += 1) calls.push(structuredClone(row.expected));
  }
  return { fixture, calls };
}

test("retained M1 reinterprets complete diagnostics through the original authored case", async () => {
  const { fixture, calls } = await authoredM1Fixture();
  await verifyRetainedM1Calls(fixture, structuredClone(calls));
  const changed = structuredClone(calls);
  record(changed[0]).diagnostics = [];
  await assert.rejects(verifyRetainedM1Calls(fixture, changed));
  await assert.rejects(verifyRetainedM1Calls(fixture, calls.slice(0, -1)), /retained M1 result missing/u);
  await assert.rejects(verifyRetainedM1Calls(fixture, [...calls, calls[0]]), /retained M1 unexpected result/u);
});

async function transportedCase(directory: string, row: { id: string; suite: string }, outcome: unknown) {
  // These single-case transport fixtures exercise refusals; they are never M3 run evidence.
  const encoded = bytes(outcome);
  await writeFile(join(directory, "00000.json"), encoded);
  return [{ event: "start", count: 1 }, { event: "case", index: 0, id: row.id, file: "00000.json",
    sha256: sha256(encoded), bytes: encoded.length },
  { event: "complete", count: 1, m2Calls: 1903, concurrentCalls: 8, bytes: encoded.length }];
}

test("retained outcome verification rejects repaired hashes around wrong M1 diagnostics and raw observations", async () => {
  await temporary(async directory => {
    const { fixture, calls } = await authoredM1Fixture();
    const row = { id: `m1/${fixture.id}`, suite: "m1", run: fixture.run };
    const outcome = { id: row.id, suite: row.suite, calls: structuredClone(calls), completed: true };
    await verifyOutcomes(directory, await transportedCase(directory, row, outcome), [row]);
    record(outcome.calls[0]).diagnostics = [];
    await assert.rejects(verifyOutcomes(directory, await transportedCase(directory, row, outcome), [row]));

    const raw = produceRuntimeFixtures()[0];
    assert.ok(raw);
    const expected = structuredClone(raw.expected);
    const freeze = (value: unknown): void => {
      if (value === null || typeof value !== "object") return;
      Object.values(value).forEach(freeze); Object.freeze(value);
    };
    freeze(expected);
    const compile = () => Promise.resolve(expected);
    const rawRecord = await executeRuntimeFixture({ compileComposition: compile, compileCompositionJson: compile,
      defineModule: compile, many: compile, optional: compile, required: compile }, raw);
    const rawRow = { id: `raw/${raw.id}/raw`, suite: "raw", mode: "raw", fixture: raw };
    const rawOutcome = { id: rawRow.id, suite: "raw", record: rawRecord };
    await verifyOutcomes(directory, await transportedCase(directory, rawRow, rawOutcome), [rawRow]);
    rawRecord.observations.callerWrapperMutated = false;
    await assert.rejects(verifyOutcomes(directory, await transportedCase(directory, rawRow, rawOutcome), [rawRow]),
      /complete retained local observations/u);
  });
});

// Prepare independent transport inputs before the verifier retains its own full corpus.
// Returned metadata contains only input identities and authority hashes, not expected results.
async function writeNativeRejectionFixture(directory: string) {
  const root = join(directory, "chromium");
  await mkdir(root);
  const raw = produceRuntimeFixtures(), semantic = [...produceSemanticRuntimeFixtures()];
  const descriptors = [...produceDescriptorRuntimeFixtures()], invocations = [...produceInvocationRuntimeFixtures()];
  const invocationExpected = await prepareInvocationEvidence(invocations), p500 = await prepareP500Evidence();
  const supplement = await prepareM3NativeSupplement();
  const input = { archivePath: join(directory, "archive.tgz"), expectedSha256: archiveIdentity.sha256,
    integrity: archiveIdentity.integrity, exactSourceSHA: sourceCommit, uniqueOutputDir: root,
    chromiumExecutable: join(directory, "chromium-bin"), expectedBrowserVersion: "HeadlessChrome/150.0.0.0" };
  const metadata: Value = { input, archiveSha256: archiveIdentity.sha256, integrity: archiveIdentity.integrity,
    claim: "not-claimed", objectAuthoritySha256: supplement.authoritySha256,
    objectAuthoritySources: supplement.authoritySources };
  for (const [file, field, value] of [
    ["fixtures.json", "fixtureSha256", raw], ["semantic-fixtures.json", "semanticFixtureSha256", semantic],
    ["descriptor-fixtures.json", "descriptorFixtureSha256", descriptors],
    ["invocation-fixtures.json", "invocationFixtureSha256", invocations],
    ["invocation-expected.json", "invocationExpectedSha256", invocationExpected],
    ["p500-fixtures.json", "p500FixtureSha256", p500.fixtures], ["p500-expected.json", "p500ExpectedSha256", p500.expected],
  ] as const) {
    const encoded = bytes(value, true);
    await writeFile(join(root, file), encoded); metadata[field] = sha256(encoded);
  }
  await writeFile(join(root, "metadata.json"), bytes(metadata, true));
  await writeFile(join(directory, "chromium-input.json"), bytes(input));
  await writeFile(join(directory, "native-installation.json"), bytes({ binaries: {
    chromium: { path: input.chromiumExecutable, sha256: "c".repeat(64) } } }));
  await writeFile(join(root, "launch.json"), bytes({ executable: input.chromiumExecutable }, true));
  const version = { product: input.expectedBrowserVersion, revision: "synthetic-rejection-fixture" };
  await writeFile(join(root, "browser-version.json"), bytes(version, true));
  await writeFile(join(directory, "chromium-runtime-identity.json"), bytes(version));
  const records = raw.map((fixture: { id: string; expected: unknown }) => ({ id: fixture.id,
    result: fixture.expected, observations: { containers: 1, mutationRejections: 3, mutatedBuffers: 0,
      mutatedBytes: 0, callerWrapperMutated: true } }));
  const window = { realm: "window", secureContext: true, crossOriginIsolated: true, sharedArrayBuffer: true, records };
  // Deliberately incomplete synthetic native records may only reach rejecting paths.
  const result = { status: "verified", claim: "not-claimed", promotion: "none", exactSourceSHA: sourceCommit,
    archiveSha256: archiveIdentity.sha256, integrity: archiveIdentity.integrity, os: "linux", arch: "x64",
    observations: { version, window, worker: {} } };
  await writeFile(join(root, "result.json"), bytes(result));
  await writeFile(join(root, "window.json"), bytes(window));
  return { root, metadata };
}

test("native transport rejects changed expectations and semantic results after all enclosing hashes are repaired", async () => {
  await temporary(async directory => {
    const { root, metadata } = await writeNativeRejectionFixture(directory);
    const verifier = await createRetainedNativeVerifier();
    const electronRoot = join(directory, "electron");
    await mkdir(electronRoot);
    const electronHeader = { status: "verified", claim: "not-claimed", promotion: "none; not the six-runtime matrix",
      exactSourceSHA: sourceCommit, archiveSha256: archiveIdentity.sha256, integrity: archiveIdentity.integrity };
    const checkElectronHeader = async () => {
      const encoded = bytes(electronHeader);
      await writeFile(join(electronRoot, "result.json"), encoded);
      return verifier.verify({ directory, kind: "electron", resultSha256: sha256(encoded), sourceCommit, archiveIdentity });
    };
    // Existing Electron wording is admitted, then the missing actual evidence rejects this fixture.
    await assert.rejects(checkElectronHeader(), /ENOENT.*electron-runtime-identity\.json/u);
    electronHeader.promotion = "runtime-conformant";
    await assert.rejects(checkElectronHeader(), /existing native diagnostic promotion boundary/u);
    const resultPath = join(root, "result.json");
    const verify = async () => verifier.verify({ directory, kind: "chromium",
      resultSha256: sha256(await readFile(resultPath)), sourceCommit, archiveIdentity });
    const saveMetadata = () => writeFile(join(root, "metadata.json"), bytes(metadata, true));
    // Read the serialized fixture independently; no test mutation can alter the oracle's corpus.
    const originalRawBytes = await readFile(join(root, "fixtures.json"));
    const wrongExpected: unknown = JSON.parse(originalRawBytes.toString("utf8"));
    assert.ok(Array.isArray(wrongExpected));
    record(wrongExpected[0]).expected = { ok: false, diagnostics: [] };
    const wrongBytes = bytes(wrongExpected, true);
    await writeFile(join(root, "fixtures.json"), wrongBytes);
    metadata.fixtureSha256 = sha256(wrongBytes);
    await saveMetadata();
    await assert.rejects(verify(), /native independent fixture hash/u);
    await writeFile(join(root, "fixtures.json"), originalRawBytes);
    metadata.fixtureSha256 = sha256(originalRawBytes);
    await saveMetadata();
    const result = record(JSON.parse((await readFile(resultPath)).toString("utf8")));
    const window = record(record(result.observations).window);
    assert.ok(Array.isArray(window.records));
    record(window.records[0]).result = { ok: false, diagnostics: [] };
    await writeFile(resultPath, bytes(result));
    await writeFile(join(root, "window.json"), bytes(window));
    await assert.rejects(verify(), /full expected result/u);
  });
});
