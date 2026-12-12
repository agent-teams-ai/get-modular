import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { mkdir, open, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { m3Jobs, type Role } from "../../../tests/qualification/m3-custody-context.ts";
import { attestation, run, verifyAssets, type Run } from "./custody.ts";
import { fileRef, hash, integer, limits, object, parse, readRef, sha256, text, writeJson, type Ref } from "./custody-transport.ts";
import { list, record, repository } from "./policy.ts";

interface RequestOptions extends RequestInit { readonly duplex?: "half" }
export type GitHubRequest = (url: string, options: RequestOptions) => Promise<Response>;
interface Access { readonly token?: string; readonly request?: GitHubRequest }
const apiRoot = `https://api.github.com/repos/${repository}`;
export const evidenceAssetNames = Object.freeze(["attestation.json", "capsule.json", "evidence.tar.gz", "qualification.json", "recovery.tar.gz", "release.tar.gz"] as const);
function assetBound(name: string, size: number): void {
  const maximum = name === "attestation.json" ? limits.attestation : name === "capsule.json" ? limits.capsule
    : name === "qualification.json" ? limits.report : limits.asset - 1;
  assert.ok(size > 0 && size <= maximum, "custody.github-asset-size");
}
const artifactRoles = {
  "m3-generated-archive": "pack", "m3-recovery": "pack", "m3-diagnostics-pack": "pack",
  "m3-rows-node-24-linux": "node-24-linux", "m3-diagnostics-node-24-linux": "node-24-linux",
  "m3-rows-node-24-macos": "node-24-macos", "m3-diagnostics-node-24-macos": "node-24-macos",
  "m3-rows-node-24-windows": "node-24-windows", "m3-diagnostics-node-24-windows": "node-24-windows",
  "m3-rows-native": "native", "m3-diagnostics-native": "native", "m3-diagnostics-collector": "collect",
} as const satisfies Record<string, Role>;
export const m3ArtifactNames = Object.freeze(Object.keys(artifactRoles).sort()) as readonly (keyof typeof artifactRoles)[];
export interface AttemptEvidence {
  readonly run: Run;
  readonly observed: Record<string, unknown>;
  readonly jobs: readonly Record<string, unknown>[];
  readonly artifacts: readonly Record<string, unknown>[];
  readonly references: readonly Ref[];
}
function identity(value: unknown): number { return integer(value, true); }
function headers(access: Access, accept = "application/vnd.github+json"): Record<string, string> {
  const token = access.token ?? process.env.GH_TOKEN;
  assert.ok(token && !/[\r\n]/u.test(token), "custody.github-token");
  return { Authorization: `Bearer ${token}`, Accept: accept, "X-GitHub-Api-Version": "2022-11-28" };
}
async function request(access: Access, url: string, options: RequestOptions = {}): Promise<Response> {
  return (access.request ?? fetch)(url, { redirect: "manual", signal: AbortSignal.timeout(600_000), ...options });
}
async function bounded(response: Response, maximum = limits.index): Promise<Buffer> {
  const reader = response.body?.getReader(); assert.ok(reader, "custody.github-response-body");
  const chunks: Buffer[] = []; let size = 0;
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.length; assert.ok(size <= maximum, "custody.github-response-bound");
      chunks.push(Buffer.from(part.value));
    }
    return Buffer.concat(chunks);
  } catch (error) { await reader.cancel(); throw error; }
}
async function json(access: Access, endpoint: string, method = "GET", body?: unknown): Promise<{ value: unknown; bytes: Buffer; status: number }> {
  const response = await request(access, `${apiRoot}/${endpoint}`, { method, headers: {
    ...headers(access), ...(body === undefined ? {} : { "Content-Type": "application/json" }),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const bytes = await bounded(response);
  assert.ok(response.ok || response.status === 404, `custody.github-http:${response.status}`);
  return { value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown, bytes, status: response.status };
}
async function directory(path: string): Promise<void> {
  assert.equal(resolve(path), path, "custody.github-output-path");
  assert.equal(await realpath(dirname(path)), dirname(path), "custody.github-output-parent");
  await mkdir(path, { mode: 0o700 });
}
async function save(root: string, path: string, bytes: Buffer): Promise<Ref> {
  await writeFile(join(root, path), bytes, { flag: "wx", mode: 0o600 }); return fileRef(root, path);
}
function assertRun(value: unknown, expected: Run): Record<string, unknown> {
  const actual = record(value);
  assert.equal(identity(actual["id"]), Number(expected.runId)); assert.equal(actual["run_attempt"], expected.attempt);
  assert.equal(record(actual["repository"])["full_name"], repository);
  assert.equal(record(actual["head_repository"])["full_name"], repository);
  assert.equal(identity(record(actual["repository"])["id"]), identity(record(actual["head_repository"])["id"]));
  assert.equal(actual["path"], expected.workflow); assert.equal(actual["head_sha"], expected.sourceCommit);
  assert.equal(actual["head_branch"], "main"); assert.equal(actual["status"], "completed"); assert.equal(actual["conclusion"], "success");
  assert.ok((expected.workflow.endsWith("/ci.yml") ? ["push", "workflow_dispatch"] : ["workflow_dispatch"]).includes(text(actual["event"])));
  return actual;
}
function assertJobs(jobs: readonly Record<string, unknown>[], expected: Run): void {
  assert.ok(jobs.length > 0 && new Set(jobs.map(job => identity(job["id"]))).size === jobs.length, "custody.github-job-roster");
  for (const job of jobs) {
    assert.equal(job["run_id"], Number(expected.runId)); assert.equal(job["run_attempt"], expected.attempt);
    assert.equal(job["head_sha"], expected.sourceCommit); assert.equal(job["status"], "completed"); assert.equal(job["conclusion"], "success");
  }
  if (expected.workflow.endsWith("/m3-runtime-matrix.yml")) {
    assert.deepEqual(jobs.map(job => text(job["name"])).sort(), Object.values(m3Jobs).sort(), "custody.github-complete-m3-jobs");
  }
}
/** Preserve actual API response bytes; the CI owner additionally checks its current complete expected matrix. */
export async function fetchAttempt(options: Access & {
  readonly kind: "ci" | "m3"; readonly sourceCommit: string; readonly runId: string; readonly attempt: number; readonly outputDirectory: string;
}): Promise<AttemptEvidence> {
  assert.ok(options.kind === "ci" || options.kind === "m3", "custody.github-workflow-kind");
  const expected = run({ repository, workflow: options.kind === "ci" ? ".github/workflows/ci.yml" : ".github/workflows/m3-runtime-matrix.yml",
    sourceCommit: options.sourceCommit, runId: options.runId, attempt: options.attempt });
  await directory(options.outputDirectory);
  const references: Ref[] = [], base = `actions/runs/${expected.runId}`;
  const fetchRecord = async (endpoint: string, name: string): Promise<unknown> => {
    const response = await json(options, endpoint); assert.equal(response.status, 200);
    references.push(await save(options.outputDirectory, name, response.bytes)); return response.value;
  };
  assertRun(await fetchRecord(base, "run.json"), expected);
  const observed = assertRun(await fetchRecord(`${base}/attempts/${expected.attempt}`, "attempt.json"), expected);
  const pages = async (kind: "jobs" | "artifacts"): Promise<Record<string, unknown>[]> => {
    const rows: Record<string, unknown>[] = []; let total: number | undefined;
    for (let page = 1; page <= 10; page++) {
      const endpoint = kind === "jobs" ? `${base}/attempts/${expected.attempt}/jobs` : `${base}/artifacts`;
      const response = record(await fetchRecord(`${endpoint}?per_page=100&page=${page}`, `${kind}-${page}.json`));
      const count = integer(response["total_count"]); assert.ok(count <= 1000, "custody.github-roster-bound");
      if (total !== undefined) assert.equal(count, total, "custody.github-roster-changed"); total = count;
      const current = list(response[kind]).map(record); assert.ok(current.length <= 100);
      rows.push(...current); assert.ok(rows.length <= total, "custody.github-roster-overflow");
      if (rows.length === total) return rows;
      assert.equal(current.length, 100, "custody.github-roster-truncated");
    }
    assert.fail("custody.github-roster-bound");
  };
  const jobs = await pages("jobs"), artifacts = await pages("artifacts"); assertJobs(jobs, expected);
  return { run: expected, observed, jobs, artifacts, references: references.sort((a, b) => a.path < b.path ? -1 : 1) };
}
function instant(value: unknown): number {
  const result = Date.parse(text(value)); assert.ok(Number.isFinite(result), "custody.github-timestamp"); return result;
}
function artifactSet(attempt: AttemptEvidence): Map<string, Record<string, unknown>> {
  assert.equal(attempt.run.workflow, ".github/workflows/m3-runtime-matrix.yml"); assertRun(attempt.observed, attempt.run); assertJobs(attempt.jobs, attempt.run);
  assert.deepEqual(attempt.artifacts.map(row => text(row["name"])).sort(), m3ArtifactNames, "custody.github-fixed-twelve-artifacts");
  assert.equal(new Set(attempt.artifacts.map(row => identity(row["id"]))).size, m3ArtifactNames.length);
  for (const artifact of attempt.artifacts) {
    const id = identity(artifact["id"]), name = text(artifact["name"]) as keyof typeof artifactRoles;
    const parent = record(artifact["workflow_run"]), repositoryId = record(attempt.observed["repository"])["id"];
    assert.equal(parent["id"], Number(attempt.run.runId)); assert.equal(parent["repository_id"], repositoryId);
    assert.equal(parent["head_repository_id"], repositoryId); assert.equal(parent["head_sha"], attempt.run.sourceCommit);
    assert.equal(parent["head_branch"], "main"); assert.equal(artifact["expired"], false);
    assert.equal(artifact["url"], `${apiRoot}/actions/artifacts/${id}`);
    assert.equal(artifact["archive_download_url"], `${apiRoot}/actions/artifacts/${id}/zip`);
    assert.ok(identity(artifact["size_in_bytes"]) < limits.asset); assert.match(text(artifact["digest"]), /^sha256:[a-f0-9]{64}$/u);
    const job = attempt.jobs.find(row => row["name"] === m3Jobs[artifactRoles[name]]); assert.ok(job);
    assert.ok(instant(artifact["created_at"]) >= instant(job["started_at"])
      && instant(artifact["updated_at"]) <= instant(job["completed_at"]), "custody.github-artifact-attempt-window");
  }
  return new Map(attempt.artifacts.map(row => [text(row["name"]), row]));
}
/** Replayable API admission; retained original observations remain usable after Actions artifact expiry. */
export function validateAttempt(attempt: AttemptEvidence): void {
  const expected = run(attempt.run); assertRun(attempt.observed, expected); assertJobs(attempt.jobs, expected);
  if (expected.workflow === ".github/workflows/m3-runtime-matrix.yml") artifactSet(attempt);
}
async function download(access: Access, endpoint: string, accept: "application/vnd.github+json" | "application/octet-stream",
  root: string, path: string, expected: { sha256: string; bytes: number }): Promise<Ref> {
  assert.ok(expected.bytes > 0 && expected.bytes < limits.asset); hash(expected.sha256);
  let response = await request(access, `${apiRoot}/${endpoint}`, { headers: headers(access, accept) });
  if (response.status === 302) {
    const target = new URL(text(response.headers.get("location"))); await response.body?.cancel();
    assert.ok(target.protocol === "https:" && !target.username && !target.password && !target.port
      && (target.hostname.endsWith(".blob.core.windows.net") || target.hostname.endsWith(".actions.githubusercontent.com")
        || ["release-assets.githubusercontent.com", "objects.githubusercontent.com"].includes(target.hostname)), "custody.github-download-host");
    response = await request(access, target.href, { headers: { Accept: "application/octet-stream" }, redirect: "error" });
  }
  assert.equal(response.status, 200, "custody.github-download-status");
  const length = response.headers.get("content-length");
  if (length !== null) assert.equal(Number(length), expected.bytes, "custody.github-download-size");
  const reader = response.body?.getReader(); assert.ok(reader);
  const destination = join(root, path), output = await open(destination, "wx", 0o600), digest = createHash("sha256"); let size = 0;
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.length; assert.ok(size <= expected.bytes, "custody.github-download-bound");
      digest.update(part.value); await output.writeFile(part.value);
    }
    assert.equal(size, expected.bytes, "custody.github-download-size");
    assert.equal(digest.digest("hex"), expected.sha256, "custody.github-download-digest");
    return { path, sha256: expected.sha256, bytes: size };
  } catch (error) { await reader.cancel(); await rm(destination, { force: true }); throw error; }
  finally { await output.close(); }
}
/** archiveDirectory contains the exact twelve original <artifact-name>.zip files, with no network dependency. */
export async function replayM3(options: {
  readonly attempt: AttemptEvidence; readonly archiveDirectory: string; readonly outputDirectory: string;
  readonly extract: (archive: string, destination: string) => Promise<void>;
}): Promise<Record<string, string>> {
  const artifacts = artifactSet(options.attempt); await directory(options.outputDirectory);
  assert.deepEqual((await readdir(options.archiveDirectory)).sort(), m3ArtifactNames.map(name => `${name}.zip`));
  const directories: Record<string, string> = {};
  for (const name of m3ArtifactNames) {
    const artifact = artifacts.get(name)!;
    const actual = await fileRef(options.archiveDirectory, `${name}.zip`);
    assert.equal(actual.sha256, text(artifact["digest"]).slice(7), "custody.github-retained-zip-digest");
    assert.equal(actual.bytes, artifact["size_in_bytes"], "custody.github-retained-zip-size");
    const destination = join(options.outputDirectory, name);
    await options.extract(join(options.archiveDirectory, actual.path), destination); directories[name] = destination;
  }
  for (const [role, jobName] of Object.entries(m3Jobs)) {
    const name = role === "collect" ? "m3-diagnostics-collector" : `m3-diagnostics-${role}`;
    const destination = directories[name]; assert.ok(destination);
    const contextBytes = await readRef(destination, await fileRef(destination, "producing-context.json"), limits.attestation);
    const context = object(parse(contextBytes, limits.attestation), ["run", "jobId", "role"]);
    assert.deepEqual(run(context["run"]), options.attempt.run); assert.equal(context["role"], role);
    const job = options.attempt.jobs.find(row => row["name"] === jobName); assert.ok(job);
    assert.equal(context["jobId"], String(identity(job["id"])), "custody.github-producing-job-binding");
  }
  return directories;
}
/** Raw ZIPs remain unchanged; the caller supplies the repository's fixed, bounded ZIP extraction owner. */
export async function downloadM3(options: Access & {
  readonly attempt: AttemptEvidence; readonly outputDirectory: string;
  readonly extract: (archive: string, destination: string) => Promise<void>;
}): Promise<{ directories: Record<string, string>; archives: Ref[]; references: Ref[] }> {
  const artifacts = artifactSet(options.attempt); await directory(options.outputDirectory);
  const archiveDirectory = join(options.outputDirectory, "zips"); await mkdir(archiveDirectory);
  const archives: Ref[] = [];
  for (const name of m3ArtifactNames) {
    const artifact = artifacts.get(name)!;
    archives.push(await download(options, `actions/artifacts/${identity(artifact["id"])}/zip`, "application/vnd.github+json", options.outputDirectory,
      `zips/${name}.zip`, { sha256: text(artifact["digest"]).slice(7), bytes: identity(artifact["size_in_bytes"]) }));
  }
  const directories = await replayM3({ attempt: options.attempt, archiveDirectory,
    outputDirectory: join(options.outputDirectory, "expanded"), extract: options.extract });
  const index = await writeJson(options.outputDirectory, "artifacts.json", m3ArtifactNames.map(name => ({
    name, id: String(identity(artifacts.get(name)!["id"])), archive: archives.find(row => row.path === `zips/${name}.zip`),
  })));
  return { directories, archives, references: [...archives, index] };
}

function release(value: unknown, tag: string, source: string): Record<string, unknown> {
  const row = record(value); identity(row["id"]); assert.equal(row["tag_name"], tag);
  assert.equal(row["target_commitish"], source); assert.equal(row["prerelease"], true);
  assert.equal(typeof row["draft"], "boolean"); return row;
}
function assets(value: unknown, expected: readonly Ref[], complete: boolean): Record<string, unknown>[] {
  const rows = list(value).map(record); assert.ok(rows.length <= evidenceAssetNames.length);
  assert.equal(new Set(rows.map(row => text(row["name"]))).size, rows.length, "custody.github-duplicate-asset");
  assert.equal(new Set(rows.map(row => identity(row["id"]))).size, rows.length, "custody.github-duplicate-asset-id");
  for (const row of rows) {
    const wanted = expected.find(item => item.path === row["name"]); assert.ok(wanted, "custody.github-unknown-asset");
    assetBound(wanted.path, wanted.bytes);
    assert.equal(row["state"], "uploaded"); assert.equal(row["size"], wanted.bytes);
    assert.equal(row["digest"], `sha256:${wanted.sha256}`, "custody.github-existing-asset-mismatch");
    assert.equal(row["url"], `${apiRoot}/releases/assets/${identity(row["id"])}`);
  }
  if (complete) assert.deepEqual(rows.map(row => text(row["name"])).sort(), evidenceAssetNames, "custody.github-complete-six-assets");
  return rows;
}
async function assertMain(access: Access, source: string): Promise<void> {
  const result = await json(access, "git/ref/heads/main"); assert.equal(result.status, 200);
  const target = record(record(result.value)["object"]); assert.equal(target["type"], "commit");
  assert.equal(target["sha"], source, "custody.github-stale-main");
}
async function assertTag(access: Access, tag: string, source: string, required: boolean): Promise<void> {
  const result = await json(access, `git/ref/tags/${tag}`);
  if (!required && result.status === 404) return;
  assert.equal(result.status, 200); const target = record(record(result.value)["object"]);
  assert.equal(target["type"], "commit"); assert.equal(target["sha"], source, "custody.github-tag-source");
}
/** Evidence retention only. The caller issues its attestation after this post-publication read-back barrier. */
export async function retainEvidence(options: Access & {
  readonly directory: string; readonly evidenceKey: string; readonly sourceCommit: string; readonly readbackDirectory: string;
  readonly verifyReadback: (directory: string) => Promise<void>;
}): Promise<{ releaseId: string; tag: string; url: string; assets: Ref[]; receipt: Ref }> {
  hash(options.evidenceKey); hash(options.sourceCommit, 40);
  assert.deepEqual((await readdir(options.directory)).sort(), evidenceAssetNames, "custody.github-local-six-assets");
  const expected = await Promise.all(evidenceAssetNames.map(name => fileRef(options.directory, name)));
  for (const item of expected) assetBound(item.path, item.bytes);
  const statementBytes = await readFile(join(options.directory, "attestation.json")), statement = attestation(statementBytes);
  assert.equal(statement.evidenceKey, options.evidenceKey);
  assert.equal((await verifyAssets(options.directory, statementBytes)).source.commit, options.sourceCommit);
  await directory(options.readbackDirectory);
  const observations: Ref[] = []; let sequence = 0;
  const observed = async (endpoint: string, method = "GET", body?: unknown) => {
    const result = await json(options, endpoint, method, body);
    observations.push(await save(options.readbackDirectory, `api-${++sequence}.json`, result.bytes)); return result;
  };
  const tag = `gm-custody-${options.evidenceKey}`; let selected: Record<string, unknown> | undefined;
  for (let page = 1; page <= 10; page++) {
    const response = await observed(`releases?per_page=100&page=${page}`); assert.equal(response.status, 200);
    const rows = list(response.value).map(record); assert.ok(rows.length <= 100);
    const matches = rows.filter(row => row["tag_name"] === tag); assert.ok(matches.length <= 1 && !(selected && matches.length));
    if (matches[0]) selected = release(matches[0], tag, options.sourceCommit);
    if (rows.length < 100) break;
    assert.ok(page < 10, "custody.github-release-list-bound");
  }
  await assertTag(options, tag, options.sourceCommit, selected?.["draft"] === false);
  if (!selected) {
    await assertMain(options, options.sourceCommit);
    const response = await observed("releases", "POST", { tag_name: tag, target_commitish: options.sourceCommit,
      name: tag, body: "Private generated Core 0.x custody evidence. Public conformance remains not-claimed.",
      draft: true, prerelease: true, make_latest: "false", generate_release_notes: false });
    assert.equal(response.status, 201); selected = release(response.value, tag, options.sourceCommit); assert.equal(selected["draft"], true);
  }
  const id = identity(selected["id"]);
  const roster = async (complete: boolean) => {
    const response = await observed(`releases/${id}/assets?per_page=100&page=1`); assert.equal(response.status, 200);
    return assets(response.value, expected, complete);
  };
  const readBack = async (rows: readonly Record<string, unknown>[], phase: string, complete: boolean) => {
    const destination = join(options.readbackDirectory, phase); await directory(destination);
    for (const row of rows) {
      const wanted = expected.find(item => item.path === row["name"]); assert.ok(wanted);
      await download(options, `releases/assets/${identity(row["id"])}`, "application/octet-stream", destination, wanted.path, wanted);
    }
    if (complete) { await verifyAssets(destination, await readFile(join(destination, "attestation.json"))); await options.verifyReadback(destination); }
  };
  let remote = await roster(selected["draft"] === false);
  await readBack(remote, "existing", remote.length === evidenceAssetNames.length);
  if (selected["draft"] === true) {
    for (const wanted of expected.filter(item => !remote.some(row => row["name"] === item.path))) {
      await assertMain(options, options.sourceCommit);
      const stream = createReadStream(join(options.directory, wanted.path));
      try {
        const response = await request(options, `https://uploads.github.com/repos/${repository}/releases/${id}/assets?name=${wanted.path}`, {
          method: "POST", headers: { ...headers(options), "Content-Type": "application/octet-stream", "Content-Length": String(wanted.bytes) },
          body: Readable.toWeb(stream) as ReadableStream<Uint8Array>, duplex: "half",
        });
        const bytes = await bounded(response); observations.push(await save(options.readbackDirectory, `api-${++sequence}.json`, bytes));
        assert.equal(response.status, 201, "custody.github-upload-status");
        assets([JSON.parse(bytes.toString("utf8")) as unknown], [wanted], false);
        assert.deepEqual(await fileRef(options.directory, wanted.path), wanted, "custody.github-local-asset-changed");
      } finally { stream.destroy(); }
    }
    remote = await roster(true); await readBack(remote, "draft", true);
    await assertTag(options, tag, options.sourceCommit, false); await assertMain(options, options.sourceCommit);
    const response = await observed(`releases/${id}`, "PATCH", { draft: false, prerelease: true, make_latest: "false" });
    assert.equal(response.status, 200); assert.equal(release(response.value, tag, options.sourceCommit)["draft"], false);
  }
  const published = await observed(`releases/${id}`); assert.equal(published.status, 200);
  assert.equal(release(published.value, tag, options.sourceCommit)["draft"], false);
  await assertTag(options, tag, options.sourceCommit, true);
  remote = await roster(true); await readBack(remote, "published", true);
  const url = `https://github.com/${repository}/releases/tag/${tag}`;
  const receipt = await writeJson(options.readbackDirectory, "retention-receipt.json", {
    repository, sourceCommit: options.sourceCommit, evidenceKey: options.evidenceKey, releaseId: String(id), tag, url,
    assets: expected.map(item => ({ ...item, assetId: String(identity(remote.find(row => row["name"] === item.path)!["id"])) })),
    observations, readback: "published-six-asset-bytes-verified",
  });
  return { releaseId: String(id), tag, url, assets: expected, receipt };
}

/** Read-only publication handoff: a caller-supplied attestation digest anchors every downloaded byte. */
export async function downloadEvidence(options: Access & {
  readonly evidenceKey: string; readonly sourceCommit: string; readonly attestationSha256: string; readonly outputDirectory: string;
}): Promise<{ directory: string; receipt: Ref }> {
  hash(options.evidenceKey); hash(options.sourceCommit, 40); hash(options.attestationSha256);
  await directory(options.outputDirectory);
  const observations: Ref[] = []; let sequence = 0;
  const observed = async (endpoint: string) => {
    const result = await json(options, endpoint); assert.equal(result.status, 200);
    observations.push(await save(options.outputDirectory, `api-${++sequence}.json`, result.bytes)); return result.value;
  };
  const tag = `gm-custody-${options.evidenceKey}`;
  const selected = release(await observed(`releases/tags/${tag}`), tag, options.sourceCommit);
  assert.equal(selected["draft"], false, "custody.github-published-evidence-required");
  const target = record(record(await observed(`git/ref/tags/${tag}`))["object"]);
  assert.equal(target["type"], "commit"); assert.equal(target["sha"], options.sourceCommit, "custody.github-tag-source");
  const releaseId = identity(selected["id"]);
  const raw = list(await observed(`releases/${releaseId}/assets?per_page=100&page=1`)).map(record);
  const expected = raw.map(row => {
    const digest = text(row["digest"]); assert.match(digest, /^sha256:[a-f0-9]{64}$/u);
    return { path: text(row["name"]), sha256: digest.slice(7), bytes: identity(row["size"]) };
  });
  const remote = assets(raw, expected, true), destination = join(options.outputDirectory, "assets"); await directory(destination);
  assert.equal(expected.find(item => item.path === "attestation.json")?.sha256, options.attestationSha256,
    "custody.github-external-attestation-digest");
  for (const row of remote) {
    const wanted = expected.find(item => item.path === row["name"]); assert.ok(wanted);
    await download(options, `releases/assets/${identity(row["id"])}`, "application/octet-stream", destination, wanted.path, wanted);
  }
  const bytes = await readFile(join(destination, "attestation.json"));
  assert.equal(sha256(bytes), options.attestationSha256, "custody.github-external-attestation-digest");
  assert.equal(attestation(bytes).evidenceKey, options.evidenceKey);
  assert.equal((await verifyAssets(destination, bytes)).source.commit, options.sourceCommit);
  const receipt = await writeJson(options.outputDirectory, "download-receipt.json", {
    repository, sourceCommit: options.sourceCommit, evidenceKey: options.evidenceKey, releaseId: String(releaseId), tag,
    attestationSha256: options.attestationSha256, assets: expected.sort((a, b) => a.path < b.path ? -1 : 1), observations,
  });
  return { directory: destination, receipt };
}
