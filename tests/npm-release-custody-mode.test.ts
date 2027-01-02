import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parse } from "yaml";
import { installedConsumerReceipt, releaseCommand, releaseMode, releaseZipCommand } from "../architecture/tooling/npm-release/run.ts";
import { custodyInputs, readRetainedAttempt, withCustodyWorkspace } from "../architecture/tooling/npm-release/custody-run.ts";
import { encode, fileRef, type Ref } from "../architecture/tooling/npm-release/custody-transport.ts";
import { archiveHashes, expectedCiJobNames, list, packageIds, record, repository, type ReleaseManifest } from "../architecture/tooling/npm-release/policy.ts";
import type { Run } from "../architecture/tooling/npm-release/custody.ts";

const source = "a".repeat(40), digest = "b".repeat(64);
async function temporary(callback: (directory: string) => Promise<void>): Promise<void> {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "npm-custody-mode-TEST-")));
  try { await callback(directory); } finally { await rm(directory, { recursive: true, force: true }); }
}
function manifest(): ReleaseManifest {
  return { schemaVersion: 1, repository, source, packages: packageIds.map(id => ({ name: `@get-modular/${id}`,
    version: "1.2.3", file: `get-modular-${id}-1.2.3.tgz`, ...archiveHashes(Buffer.from(id)) })) };
}
function reference(path: string): Ref { return { path, sha256: digest, bytes: 10 }; }

test("ordinary automatic release and explicit custody dispatch have closed mode inputs", () => {
  assert.equal(releaseMode({ GITHUB_EVENT_NAME: "workflow_run" }), "ordinary");
  assert.equal(releaseMode({ GITHUB_EVENT_NAME: "workflow_dispatch", CUSTODY_MODE: "ordinary" }), "ordinary");
  for (const mode of ["custody-rehearse", "custody-publish"] as const) {
    assert.equal(releaseMode({ GITHUB_EVENT_NAME: "workflow_dispatch", CUSTODY_MODE: mode }), mode);
    assert.throws(() => releaseMode({ GITHUB_EVENT_NAME: "workflow_run", CUSTODY_MODE: mode }), /dispatch-only/u);
  }
  assert.throws(() => releaseMode({ GITHUB_EVENT_NAME: "pull_request" }), /release.event/u);
  assert.throws(() => releaseMode({ GITHUB_EVENT_NAME: "workflow_dispatch", CUSTODY_MODE: "publish" }), /release.mode/u);
  for (const field of ["CUSTODY_M3_RUN_ID", "CUSTODY_M3_ATTEMPT", "CUSTODY_EVIDENCE_KEY", "CUSTODY_ATTESTATION_SHA256"]) {
    assert.throws(() => releaseMode({ GITHUB_EVENT_NAME: "workflow_dispatch", [field]: "unused" }), /ordinary-custody-input/u);
  }
  const rehearsal = { CUSTODY_MODE: "custody-rehearse", CUSTODY_M3_RUN_ID: "123", CUSTODY_M3_ATTEMPT: "2" };
  assert.deepEqual(custodyInputs(rehearsal), { mode: "custody-rehearse", runId: "123", attempt: 2 });
  const publication = { CUSTODY_MODE: "custody-publish", CUSTODY_EVIDENCE_KEY: digest, CUSTODY_ATTESTATION_SHA256: "c".repeat(64) };
  assert.deepEqual(custodyInputs(publication), { mode: "custody-publish", evidenceKey: digest, attestationSha256: "c".repeat(64) });
  for (const value of ["", "0", "01", "-1", "1.2", "1e2", " 1", "9007199254740992"]) {
    assert.throws(() => custodyInputs({ ...rehearsal, CUSTODY_M3_RUN_ID: value }));
    assert.throws(() => custodyInputs({ ...rehearsal, CUSTODY_M3_ATTEMPT: value }));
  }
  for (const value of ["", "A".repeat(64), "a".repeat(63), "../evidence"]) {
    assert.throws(() => custodyInputs({ ...publication, CUSTODY_EVIDENCE_KEY: value }));
    assert.throws(() => custodyInputs({ ...publication, CUSTODY_ATTESTATION_SHA256: value }));
  }
  assert.throws(() => custodyInputs({ ...rehearsal, CUSTODY_EVIDENCE_KEY: digest }), /rehearsal-inputs/u);
  assert.throws(() => custodyInputs({ ...publication, CUSTODY_M3_ATTEMPT: "2" }), /publish-inputs/u);
  assert.throws(() => custodyInputs({ CUSTODY_MODE: "ordinary" }), /explicit-mode/u);
});

test("custody preparation preserves exact archive evidence after success or failure and removes its workspace", async () => {
  for (const fails of [false, true]) await temporary(async directory => {
    const destination = join(directory, "release"), retained = `${destination}-current-archive-evidence`;
    const originals = new Map([
      ["fresh-get-modular-conformance-0.5.3.tgz", Buffer.from([0x1f, 0x8b, 0, 0xff, 1])],
      ["registry-get-modular-conformance-0.5.3.tgz", Buffer.from([0x1f, 0x8b, 0, 0xff, 2])],
      ["conformance-failure.json", Buffer.from('{"error":"release.current-archive-payload"}\n')],
    ]);
    const failure = new Error("release.current-archive-payload"); let workspace = "";
    const preparation = withCustodyWorkspace(destination, async current => {
      workspace = current;
      const evidence = join(current, "release-current-archive-evidence"); await mkdir(evidence);
      for (const [name, bytes] of originals) await writeFile(join(evidence, name), bytes);
      if (fails) throw failure;
    });
    if (fails) await assert.rejects(preparation, error => error === failure); else await preparation;
    assert.deepEqual((await readdir(retained)).sort(), [...originals.keys()].sort());
    for (const [name, bytes] of originals) assert.deepEqual(await readFile(join(retained, name)), bytes, name);
    await assert.rejects(lstat(workspace), { code: "ENOENT" });
    await assert.rejects(lstat(destination), { code: "ENOENT" }, "evidence retention does not create a release candidate");
  });
});

test("custody evidence absence is allowed but invalid paths and copy failures still reject with workspace cleanup", async () => {
  for (const mode of ["absent", "file", "collision"] as const) await temporary(async directory => {
    const destination = join(directory, "release"), retained = `${destination}-current-archive-evidence`;
    const original = Buffer.from("existing evidence must not be overwritten"); let workspace = "";
    if (mode === "collision") { await mkdir(retained); await writeFile(join(retained, "fresh.tgz"), original); }
    const preparation = withCustodyWorkspace(destination, async current => {
      workspace = current;
      const evidence = join(current, "release-current-archive-evidence");
      if (mode === "file") await writeFile(evidence, "not a directory");
      if (mode === "collision") { await mkdir(evidence); await writeFile(join(evidence, "fresh.tgz"), "different bytes"); }
    });
    if (mode === "absent") await preparation;
    else if (mode === "file") await assert.rejects(preparation, /custody.release-preparation-evidence/u);
    else await assert.rejects(preparation, { code: "ERR_FS_CP_EEXIST" });
    await assert.rejects(lstat(workspace), { code: "ENOENT" });
    if (mode === "collision") assert.deepEqual(await readFile(join(retained, "fresh.tgz")), original);
    else await assert.rejects(lstat(retained), { code: "ENOENT" });
  });
});

test("custody retains both preparation and copy failures without overwriting existing evidence", async () => {
  for (const primary of [new Error("release.current-archive-payload"), undefined]) await temporary(async directory => {
    const destination = join(directory, "release"), retained = `${destination}-current-archive-evidence`;
    const original = Buffer.from("existing evidence must not be overwritten"); let workspace = "";
    await mkdir(retained); await writeFile(join(retained, "fresh.tgz"), original);
    const preparation = withCustodyWorkspace(destination, async current => {
      workspace = current;
      const evidence = join(current, "release-current-archive-evidence"); await mkdir(evidence);
      await writeFile(join(evidence, "fresh.tgz"), "different bytes");
      throw primary;
    });
    await assert.rejects(preparation, error => {
      assert.ok(error instanceof AggregateError); assert.equal(error.errors.length, 2);
      assert.equal(error.errors[0], primary); assert.equal(error.cause, primary); assert.ok(Object.hasOwn(error, "cause"));
      const secondary: unknown = error.errors[1]; assert.ok(secondary instanceof Error);
      assert.ok("code" in secondary); assert.equal(secondary.code, "ERR_FS_CP_EEXIST");
      return true;
    });
    assert.deepEqual(await readFile(join(retained, "fresh.tgz")), original);
    await assert.rejects(lstat(workspace), { code: "ENOENT" });
    await assert.rejects(lstat(destination), { code: "ENOENT" });
  });
});

test("existing process owner captures actual command outcomes without logging environment values", async () => {
  await temporary(async directory => {
    const secret = "private-environment-value-not-command-output";
    const stdout = await releaseCommand("observed-command", process.execPath,
      ["-e", "process.stdout.write(process.env.CUSTODY_TEST_PRESENT === 'yes' ? 'observed\\n' : 'wrong')"], directory,
      { CUSTODY_TEST_PRESENT: "yes", CUSTODY_TEST_SECRET: secret }, 10_000, directory);
    assert.equal(stdout, "observed\n");
    await assert.rejects(releaseCommand("observed-command", process.execPath,
      ["-e", "process.stdout.write('partial');process.stderr.write('expected failure');process.exit(7)"], directory, {}, 10_000, directory));
    const names = (await readdir(directory)).sort(); assert.equal(names.length, 2); assert.notEqual(names[0], names[1]);
    const rows = await Promise.all(names.map(async name => {
      const bytes = await readFile(join(directory, name), "utf8"); assert.ok(!bytes.includes(secret));
      assert.ok((await fileRef(directory, name)).bytes > 0); return record(JSON.parse(bytes));
    }));
    assert.equal(rows[0]?.status, 0); assert.equal(rows[0]?.signal, null); assert.equal(rows[0]?.error, null);
    assert.equal(rows[0]?.stdout, "observed\n"); assert.equal(rows[0]?.stderr, null);
    assert.equal(rows[0]?.stderrCapture, "failure-only"); assert.equal(rows[0]?.timeout, 10_000);
    assert.equal(rows[1]?.status, 7); assert.equal(rows[1]?.signal, null);
    assert.equal(rows[1]?.stdout, "partial"); assert.equal(rows[1]?.stderr, "expected failure");
    assert.equal(typeof rows[1]?.error, "string");
    await assert.rejects(releaseCommand("../unsafe", process.execPath, [], directory, {}, 10_000, directory), /command-name/u);
  });
});

test("ZIP command children receive only the fixed environment while ordinary commands retain inheritance",
  { skip: process.platform !== "linux" && "custody ZIP transport is Linux-only" }, async () => {
  await temporary(async directory => {
    const ambient = { UNZIP: "ambient-unzip-canary", ZIPINFO: "ambient-zipinfo-canary", GH_TOKEN: "ambient-token-canary",
      NODE_OPTIONS: "--conditions=ambient-node-canary", LANG: "ambient-language-canary", LC_ALL: "ambient-locale-canary", TZ: "Etc/GMT+8" };
    const previous = new Map(Object.keys(ambient).map(name => [name, process.env[name]]));
    const exact = { PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C", TZ: "UTC" };
    try {
      Object.assign(process.env, ambient);
      const stdout = await releaseZipCommand("zip-environment-observation", process.execPath,
        ["-e", "process.stdout.write(JSON.stringify(process.env))"], directory, exact, 10_000, directory);
      assert.deepEqual(JSON.parse(stdout), exact, "the actual child has no ambient ZIP flags, credential or Node options");
      const ordinary = await releaseCommand("ordinary-environment-observation", process.execPath,
        ["-e", "process.stdout.write(String(Boolean(process.env.GH_TOKEN && process.env.UNZIP && process.env.ZIPINFO) && process.env.NODE_OPTIONS === ''))"],
        directory, {}, 10_000, directory);
      assert.equal(ordinary, "true", "existing ordinary credential inheritance and Node option clearing remain intact");
      const observations = await Promise.all((await readdir(directory)).sort().map(async name => {
        const bytes = await readFile(join(directory, name), "utf8");
        for (const value of Object.values(ambient)) assert.ok(!bytes.includes(value), "ambient values are not logged");
        return record(JSON.parse(bytes));
      }));
      assert.deepEqual(observations.map(row => row.inheritEnvironment), [false, true]);
      assert.deepEqual(observations.map(row => row.status), [0, 0]);
    } finally {
      for (const [name, value] of previous) {
        if (value === undefined) delete process.env[name]; else process.env[name] = value;
      }
    }
  });
});

test("consumer receipt binds the cohort and complete successful command ledger", () => {
  // Synthetic receipt-validation inputs; this test does not claim an installed package qualification.
  const ids = ["installed-runtime-roots", "installed-package-install",
    ...(packageIds.includes("lifecycle-kernel") ? ["installed-lifecycle-types", "installed-lifecycle-runtime"] : []),
    "installed-public-types", "installed-public-runtime", "installed-effect-runtime",
    ...(packageIds.includes("cli") ? ["installed-cli"] : [])];
  const commands = ids.map(id => ({ id, status: 0, signal: null, error: null, log: reference(`${id}.json`) }));
  const input = { sourceCommit: source, runId: "123", attempt: 2, manifest: manifest(),
    originalManifest: reference("original-release.json"), registryManifest: reference("registry-release.json"),
    publisherReceipt: reference("publisher-receipt.json"), commands };
  const receipt = installedConsumerReceipt(input);
  assert.equal(receipt.outcome, "verified"); assert.equal(receipt.repository, repository);
  assert.equal(receipt.sourceCommit, source); assert.equal(receipt.runId, "123"); assert.equal(receipt.attempt, 2);
  assert.deepEqual(receipt.packages, input.manifest.packages); assert.deepEqual(receipt.originalManifest, input.originalManifest);
  assert.deepEqual(receipt.registryManifest, input.registryManifest); assert.deepEqual(receipt.publisherReceipt, input.publisherReceipt);
  assert.deepEqual(receipt.commands, commands.map(({ id, log }) => ({ id, log })));
  assert.throws(() => installedConsumerReceipt({ ...input, commands: commands.slice(1) }), /command-roster/u);
  assert.throws(() => installedConsumerReceipt({ ...input, commands: [...commands].reverse() }), /command-roster/u);
  for (const changed of [{ status: 7 }, { signal: "SIGTERM" }, { error: "interrupted" }]) {
    assert.throws(() => installedConsumerReceipt({ ...input, commands: commands.map((row, index) => index === 0 ? { ...row, ...changed } : row) }));
  }
  assert.throws(() => installedConsumerReceipt({ ...input, sourceCommit: "c".repeat(40) }), /source-mismatch/u);
  assert.throws(() => installedConsumerReceipt({ ...input, runId: "9007199254740992" }));
  assert.throws(() => installedConsumerReceipt({ ...input, attempt: 0 }));
  assert.throws(() => installedConsumerReceipt({ ...input, publisherReceipt: reference("../receipt.json") }));
});

test("retained original API pagination remains bounded and rejects source changes", async () => {
  await temporary(async directory => {
    const expected: Run = { repository, workflow: ".github/workflows/ci.yml", sourceCommit: source, runId: "123", attempt: 2 };
    const observed = { id: 123, run_attempt: 2, repository: { id: 42, full_name: repository }, head_repository: { id: 42, full_name: repository },
      path: expected.workflow, head_sha: source, head_branch: "main", status: "completed", conclusion: "success", event: "push" };
    const jobs = expectedCiJobNames(await readFile(".github/workflows/ci.yml", "utf8")).map((name, index) => ({ name, id: index + 1,
      run_id: 123, run_attempt: 2, head_sha: source, status: "completed", conclusion: "success" }));
    // CI artifact pages are retained observations; only the fixed M3 set admits downloads.
    const artifacts = Array.from({ length: 101 }, (_, index) => ({ id: 2000 + index }));
    const save = (name: string, value: unknown) => writeFile(join(directory, name), encode(value));
    await save("run.json", observed); await save("attempt.json", observed);
    await save("jobs-1.json", { total_count: jobs.length, jobs });
    await save("artifacts-1.json", { total_count: 101, artifacts: artifacts.slice(0, 100) });
    await save("artifacts-2.json", { total_count: 101, artifacts: artifacts.slice(100) });
    const retained = await readRetainedAttempt(directory, expected);
    assert.equal(retained.artifacts.length, 101); assert.equal(retained.references.length, 5);
    assert.deepEqual(retained.jobs, jobs); assert.deepEqual(retained.observed, observed);
    await save("artifacts-1.json", { total_count: 101, artifacts: artifacts.slice(0, 99) });
    await assert.rejects(readRetainedAttempt(directory, expected), /retained-api-truncated/u);
    await save("artifacts-1.json", { total_count: 101, artifacts: artifacts.slice(0, 100) });
    await save("artifacts-2.json", { total_count: 102, artifacts: artifacts.slice(100) });
    await assert.rejects(readRetainedAttempt(directory, expected), /retained-api-total/u);
    await save("artifacts-2.json", { total_count: 101, artifacts: artifacts.slice(100) });
    await save("extra.json", {}); await assert.rejects(readRetainedAttempt(directory, expected), /exact-api-records/u);
    await rm(join(directory, "extra.json")); await save("attempt.json", { ...observed, head_sha: "c".repeat(40) });
    await assert.rejects(readRetainedAttempt(directory, expected));
    await save("attempt.json", observed); await save("run.json", { ...observed, run_attempt: 3 });
    await assert.rejects(readRetainedAttempt(directory, expected));
  });
});

test("workflow separates read-only custody preparation, evidence retention and the pinned npm publisher", async () => {
  const workflow = record(parse(await readFile(".github/workflows/npm-release.yml", "utf8")));
  const dispatch = record(record(record(workflow.on).workflow_dispatch).inputs);
  assert.deepEqual(record(dispatch.mode), { description: "Ordinary release, custody rehearsal, or retained custody publication",
    type: "choice", required: true, default: "ordinary", options: ["ordinary", "custody-rehearse", "custody-publish"] });
  assert.deepEqual(Object.keys(dispatch), ["mode", "m3_run_id", "m3_attempt", "evidence_key", "attestation_sha256"]);
  assert.deepEqual(record(record(workflow.on).workflow_run), { workflows: ["CI"], types: ["completed"], branches: ["main"] });
  const jobs = record(workflow.jobs), prepare = record(jobs.prepare), retain = record(jobs["retain-custody"]), verify = record(jobs.verify);
  for (const job of [prepare, verify]) assert.deepEqual(job.permissions, { contents: "read", actions: "read" });
  assert.deepEqual(retain.permissions, { contents: "write", actions: "read" }); assert.equal(retain.needs, "prepare");
  assert.match(String(retain.if), /inputs.mode == 'custody-rehearse'/u); assert.match(String(retain.if), /outputs.ready != 'true'/u);
  const prepareStep = list(prepare.steps).map(record).find(step => step.id === "prepare"); assert.ok(prepareStep);
  assert.match(String(prepareStep.run), /ordinary\) node .*run\.ts prepare/u);
  assert.match(String(prepareStep.run), /custody-rehearse\|custody-publish\) node .*run\.ts custody/u);
  const candidateUpload = list(prepare.steps).map(record).find(step => step.if === "steps.prepare.outputs.custody == 'true'");
  assert.ok(candidateUpload); assert.match(String(candidateUpload.uses), /^actions\/upload-artifact@[a-f0-9]{40}$/u);
  assert.equal(record(candidateUpload.with).name, "npm-custody-${{ github.run_id }}-${{ github.run_attempt }}-candidate");
  assert.equal(record(prepare.outputs).candidate_artifact, record(candidateUpload.with).name,
    "the producer output must name its actual candidate upload");
  const archiveEvidenceUpload = list(prepare.steps).map(record)
    .find(step => record(step.with ?? {}).path === "${{ runner.temp }}/npm-release-current-archive-evidence");
  assert.ok(archiveEvidenceUpload); assert.equal(archiveEvidenceUpload.if, "always()");
  assert.equal(record(archiveEvidenceUpload.with).name, "npm-release-${{ github.run_id }}-${{ github.run_attempt }}-current-archive-evidence");
  const candidateDownload = list(retain.steps).map(record).find(step => String(step.uses).startsWith("actions/download-artifact@"));
  assert.ok(candidateDownload);
  assert.equal(record(candidateDownload.with).name, "${{ needs.prepare.outputs.candidate_artifact }}",
    "retention reruns must retain the successful preparation attempt's artifact identity");
  const retainStep = list(retain.steps).map(record).find(step => step.id === "retain"); assert.ok(retainStep);
  assert.equal(record(retainStep.env).CUSTODY_MODE, "custody-rehearse");
  assert.equal(record(retainStep.env).CUSTODY_EVIDENCE_KEY, "${{ needs.prepare.outputs.evidence_key }}");
  assert.equal(record(retainStep.env).CUSTODY_ATTESTATION_SHA256, "${{ needs.prepare.outputs.attestation_sha256 }}");
  for (const name of ["publish", "promote"]) {
    assert.equal(record(jobs[name]).uses, "agent-teams-ai/.github/.github/workflows/npm-publish.yml@ff94f77116923d7842a37a8004a5f4e31d65201e");
  }
  assert.equal(record(jobs.publish).needs, "prepare"); assert.deepEqual(record(jobs.promote).needs, ["prepare", "verify"]);
  const consumerStep = list(verify.steps).map(record).find(step => step.id === "consumers"); assert.ok(consumerStep);
  assert.match(String(consumerStep.run), /verify .*npm-release-consumer-evidence/u);
  const consumerUpload = list(verify.steps).map(record).find(step => String(record(step.with ?? {}).path).endsWith("/npm-release-consumer-evidence"));
  assert.ok(consumerUpload); assert.equal(consumerUpload.if, "always()");
  assert.match(String(record(verify.outputs).consumer_receipt_sha256), /steps.consumers.outputs.consumer_receipt_sha256/u);
});
