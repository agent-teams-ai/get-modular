import assert from "node:assert/strict";
import { join } from "node:path";
import { nativeIdentity } from "./m3-custody-context.ts";
import { digest, readBytes } from "./support/m1-retained-observations.mjs";
import { produceRuntimeFixtures } from "./support/m3-runtime-fixture-producer.mjs";
import { produceSemanticRuntimeFixtures } from "./support/m3-semantic-runtime-fixtures.mjs";
import { produceDescriptorRuntimeFixtures } from "./support/m3-descriptor-runtime-fixtures.mjs";
import { produceInvocationRuntimeFixtures } from "./support/m3-invocation-runtime-fixtures.mjs";
import {
  prepareInvocationEvidence, prepareP500Evidence, verifyRecords, verifySemanticRecords,
  verifyP500Records, verifyDescriptorRecords, verifyInvocationRecords, validateInput as validateChromiumInput,
} from "./m3-chromium-consumer.mjs";
import { verifyElectronResults, validateInput as validateElectronInput } from "./m3-electron-consumer.mjs";
import { prepareM3NativeSupplement, verifyM3NativeSupplementRecords } from "./support/m3-object-runtime-fixtures.ts";

type Value = Record<string, unknown>;
type NativeKind = "chromium" | "electron";
export interface RetainedMatrixInput {
  readonly expected: {
    readonly sourceCommit: string;
    readonly runnerCommit: string;
    readonly archiveArtifactId: string;
    readonly archiveIdentity: { readonly sha256: string; readonly integrity: string };
  };
  readonly parityInputSha256: string;
  readonly parityResultSha256: string;
  readonly constructionSubjectSha256: string;
  readonly constructionResultSha256: string;
}
interface NativeInput {
  readonly directory: string;
  readonly kind: NativeKind;
  readonly resultSha256: string;
  readonly sourceCommit: string;
  readonly archiveIdentity: { readonly sha256: string; readonly integrity: string };
}

function record(value: unknown): Value {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Value;
}

function text(value: unknown): string {
  assert.equal(typeof value, "string");
  return String(value);
}

const encode = (value: unknown, pretty = false): Buffer =>
  Buffer.from(JSON.stringify(value, null, pretty ? 2 : undefined) + "\n");

async function retainedJson(path: string, pretty = false, newline = true): Promise<Value> {
  const bytes = await readBytes(path);
  const parsed: unknown = JSON.parse(bytes.toString("utf8"));
  const expected = encode(parsed, pretty);
  assert.ok(bytes.equals(newline ? expected : expected.subarray(0, -1)), "canonical complete retained native record: " + path);
  return record(parsed);
}

/** Preparation is always from the fixed trusted corpus, never captured expected answers. */
export async function createRetainedNativeVerifier() {
  const raw = produceRuntimeFixtures();
  const semantic = [...produceSemanticRuntimeFixtures()];
  const descriptors = [...produceDescriptorRuntimeFixtures()];
  const invocations = [...produceInvocationRuntimeFixtures()];
  const invocationExpected = await prepareInvocationEvidence(invocations);
  const p500 = await prepareP500Evidence();
  const supplement = await prepareM3NativeSupplement();
  const baseline = p500.fixtures[0];
  assert.ok(baseline, "independent native concurrency baseline");
  const fixtureFiles = [
    ["fixtures.json", "fixtureSha256", raw],
    ["semantic-fixtures.json", "semanticFixtureSha256", semantic],
    ["p500-fixtures.json", "p500FixtureSha256", p500.fixtures],
    ["p500-expected.json", "p500ExpectedSha256", p500.expected],
    ["descriptor-fixtures.json", "descriptorFixtureSha256", descriptors],
    ["invocation-fixtures.json", "invocationFixtureSha256", invocations],
    ["invocation-expected.json", "invocationExpectedSha256", invocationExpected],
  ] as const;

  async function fixtures(root: string, metadata: Value): Promise<void> {
    for (const [file, field, value] of fixtureFiles) {
      const expected = encode(value, true);
      assert.equal(metadata[field], digest(expected), "native independent fixture hash: " + field);
      assert.ok((await readBytes(join(root, file))).equals(expected), "native independent fixture bytes: " + file);
    }
    assert.equal(metadata.objectAuthoritySha256, supplement.authoritySha256, "native independent object authority");
    assert.deepEqual(metadata.objectAuthoritySources, supplement.authoritySources, "native independent object inputs");
  }

  async function chromium(observations: Value, input: Value, directory: string): Promise<void> {
    assert.deepEqual(Object.keys(observations), ["version", "window", "worker"], "complete Chromium realms");
    const version = record(observations.version);
    assert.equal(version.product, input.expectedBrowserVersion, "retained actual Chromium product");
    assert.ok(text(version.revision).length > 0, "retained actual Chromium build revision");
    assert.deepEqual(await retainedJson(join(directory, "browser-version.json"), true), version);
    for (const [name, realm] of [["window", "window"], ["worker", "dedicated-module-worker"]] as const) {
      const value = record(observations[name]);
      assert.equal(value.realm, realm, "retained Chromium realm identity");
      for (const flag of ["secureContext", "crossOriginIsolated", "sharedArrayBuffer"]) assert.equal(value[flag], true);
      assert.deepEqual(await retainedJson(join(directory, `${name}.json`)), value, "native realm record binding");
      verifyRecords(value.records, raw);
      verifySemanticRecords(value.semanticRecords, semantic);
      verifyP500Records(value.p500Records, p500);
      verifyDescriptorRecords(value.descriptors, descriptors, name === "worker");
      verifyInvocationRecords(value.invocations, invocations, invocationExpected, name);
      await verifyM3NativeSupplementRecords(value, supplement, baseline);
    }
  }

  async function electron(observations: Value, input: Value, metadata: Value, launch: Value, directory: string): Promise<void> {
    assert.deepEqual(Object.keys(observations), ["main", "renderer"], "complete Electron realms");
    assert.equal(process.platform, "linux", "retained Electron profile uses Linux native identity rules");
    assert.equal(process.arch, "x64", "retained Electron profile uses x64 identity rules");
    const config = record(launch.config);
    for (const [key, value] of Object.entries(input)) assert.deepEqual(config[key], value, "original Electron launch input");
    assert.equal(config.installedRoot, metadata.installedRoot, "original Electron installed root");
    assert.equal(config.runtimeRoot, metadata.runtimeRoot, "original Electron runtime root");
    const out = text(input.uniqueOutputDir);
    assert.equal(config.userData, join(out, "userData"));
    assert.equal(config.sessionData, join(out, "sessionData"));
    assert.deepEqual(await retainedJson(join(directory, "exit.json"), true), { code: 0, signal: null });
    const child = await retainedJson(join(directory, "process.json"), true);
    assert.equal(child.pid, record(observations.main).pid, "original Electron process");
    assert.equal(child.ownedPosixGroup, child.pid);
    for (const name of ["main", "renderer"]) {
      assert.deepEqual(await retainedJson(join(directory, `${name}.json`), false, false), observations[name], "native realm record binding");
    }
    verifyElectronResults(observations, raw, config, semantic, descriptors, invocations, invocationExpected, p500);
    for (const realm of [observations.main, observations.renderer]) {
      await verifyM3NativeSupplementRecords(realm, supplement, baseline);
    }
  }

  return Object.freeze({
    async verify(options: NativeInput) {
      assert.ok(options.kind === "chromium" || options.kind === "electron", "fixed native driver");
      assert.match(options.resultSha256, /^[a-f0-9]{64}$/u);
      const directory = join(options.directory, options.kind);
      const bytes = await readBytes(join(directory, "result.json"));
      assert.equal(digest(bytes), options.resultSha256, "native result row binding");
      const result: Value = record(JSON.parse(bytes.toString("utf8")));
      assert.ok(bytes.equals(encode(result)), "canonical complete native result");
      assert.equal(result.status, "verified");
      assert.equal(result.claim, "not-claimed");
      assert.equal(result.promotion, options.kind === "chromium" ? "none" : "none; not the six-runtime matrix",
        "existing native diagnostic promotion boundary");
      assert.equal(result.exactSourceSHA, options.sourceCommit, "retained native exact source");
      assert.equal(result.archiveSha256, options.archiveIdentity.sha256, "retained native selected archive");
      assert.equal(result.integrity, options.archiveIdentity.integrity, "retained native selected integrity");
      assert.deepEqual(await retainedJson(join(options.directory, `${options.kind}-runtime-identity.json`)), nativeIdentity(options.kind, result),
        "retained small native runtime identity matches actual realm observations");
      const metadata = await retainedJson(join(directory, "metadata.json"), true);
      const input = await retainedJson(join(options.directory, `${options.kind}-input.json`));
      (options.kind === "chromium" ? validateChromiumInput : validateElectronInput)(input);
      assert.deepEqual(metadata.input, input, "original native input binding");
      assert.equal(input.exactSourceSHA, options.sourceCommit);
      assert.equal(input.expectedSha256, options.archiveIdentity.sha256);
      assert.equal(input.integrity, options.archiveIdentity.integrity);
      assert.equal(metadata.archiveSha256, options.archiveIdentity.sha256);
      assert.equal(metadata.integrity, options.archiveIdentity.integrity);
      assert.equal(metadata.claim, "not-claimed");
      const installation = await retainedJson(join(options.directory, "native-installation.json"));
      const binary = record(record(installation.binaries)[options.kind]);
      assert.match(text(binary.sha256), /^[a-f0-9]{64}$/u);
      const launch = await retainedJson(join(directory, "launch.json"), true);
      assert.equal(launch.executable, binary.path, "selected native executable");
      assert.equal(input[options.kind === "chromium" ? "chromiumExecutable" : "absoluteelectronExecutable"], binary.path);
      await fixtures(directory, metadata);
      const observations = record(result.observations);
      if (options.kind === "chromium") {
        assert.equal(result.os, "linux");
        assert.equal(result.arch, "x64");
        await chromium(observations, input, directory);
      } else {
        assert.equal(result.executableHash, binary.sha256);
        assert.equal(metadata.executableHash, binary.sha256);
        assert.equal(result.expectedElectronVersion, input.expectedElectronVersion);
        assert.equal(record(installation.versions).electron, input.expectedElectronVersion);
        assert.deepEqual(result.teardown, { ownedProcessGroupGone: true, serverClosed: true });
        await electron(observations, input, metadata, launch, directory);
      }
      return { claim: "not-claimed", outcome: "retained-native-semantics-verified", driver: options.kind,
        realms: options.kind === "chromium" ? ["window", "dedicated-worker"] : ["main", "renderer"],
        sourceCommit: options.sourceCommit, archiveIdentity: options.archiveIdentity, resultSha256: options.resultSha256 };
    },
  });
}
