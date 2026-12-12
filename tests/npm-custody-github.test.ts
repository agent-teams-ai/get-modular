import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { Header, Pax } from "tar";
import {
  downloadEvidence, downloadM3, evidenceAssetNames, fetchAttempt, m3ArtifactNames, replayM3, retainEvidence, validateAttempt,
  type AttemptEvidence, type GitHubRequest,
} from "../architecture/tooling/npm-release/custody-github.ts";
import { assetNames, capsule, cellIds, evidenceKey, publisher, supportLimits, verifyAssets } from "../architecture/tooling/npm-release/custody.ts";
import { containerInventory, encode, fileRef, limits, packContainer, sha256, type Member, type Ref } from "../architecture/tooling/npm-release/custody-transport.ts";
import { archiveHashes, packageIds, record, repository } from "../architecture/tooling/npm-release/policy.ts";
import { m3Jobs, type Role } from "./qualification/m3-custody-context.ts";

// Synthetic API/transport fixtures only: no HTTP call, runtime claim or actual Release is issued here.
const source = "a".repeat(40), token = "fixture-token", api = `https://api.github.com/repos/${repository}`;
async function temporary(run: (root: string) => Promise<void>): Promise<void> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "custody-github-TEST-")));
  try { await run(root); } finally { await rm(root, { recursive: true, force: true }); }
}
function raw(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value, null, 2) + "\n", { status, headers: { "Content-Type": "application/json" } });
}
function attempt(): AttemptEvidence {
  const run: AttemptEvidence["run"] = { repository, workflow: ".github/workflows/m3-runtime-matrix.yml", sourceCommit: source, runId: "123", attempt: 2 };
  const observed = { id: 123, run_attempt: 2, repository: { id: 42, full_name: repository }, head_repository: { id: 42, full_name: repository },
    path: run.workflow, head_sha: source, head_branch: "main", status: "completed", conclusion: "success", event: "workflow_dispatch" };
  const jobs = Object.values(m3Jobs).map((name, index) => ({ id: 1000 + index, name, run_id: 123, run_attempt: 2,
    head_sha: source, status: "completed", conclusion: "success", started_at: "2026-12-11T10:00:00Z", completed_at: "2026-12-11T10:10:00Z" }));
  const artifacts = m3ArtifactNames.map((name, index) => {
    const bytes = Buffer.from(`synthetic ZIP ${name}`), id = 2000 + index;
    return { id, name, size_in_bytes: bytes.length, digest: `sha256:${sha256(bytes)}`, expired: false,
      url: `${api}/actions/artifacts/${id}`, archive_download_url: `${api}/actions/artifacts/${id}/zip`,
      created_at: "2026-12-11T10:03:00Z", updated_at: "2026-12-11T10:04:00Z",
      workflow_run: { id: 123, repository_id: 42, head_repository_id: 42, head_sha: source, head_branch: "main" } };
  });
  return { run, observed, jobs, artifacts, references: [] };
}
function artifactAccess(input: AttemptEvidence, calls: string[], redirectHost = "example.blob.core.windows.net"): GitHubRequest {
  return async (url, options) => {
    assert.equal(options.method ?? "GET", "GET"); calls.push(url);
    const target = new URL(url);
    if (target.hostname !== "api.github.com") {
      assert.equal(new Headers(options.headers).get("authorization"), null, "signed downloads never receive GitHub credentials");
      assert.equal(new Headers(options.headers).get("accept"), "application/octet-stream");
      assert.equal(options.redirect, "error", "signed downloads cannot follow another redirect");
      const name = decodeURIComponent(target.pathname.slice(1)); return new Response(Buffer.from(`synthetic ZIP ${name}`));
    }
    assert.equal(new Headers(options.headers).get("authorization"), `Bearer ${token}`);
    assert.equal(new Headers(options.headers).get("accept"), "application/vnd.github+json", "Actions API returns the ZIP redirect");
    if (url.endsWith("/actions/runs/123") || url.endsWith("/actions/runs/123/attempts/2")) return raw(input.observed);
    if (url.includes("/jobs?")) return raw({ total_count: input.jobs.length, jobs: input.jobs });
    if (url.includes("/artifacts?")) return raw({ total_count: input.artifacts.length, artifacts: input.artifacts });
    const selected = input.artifacts.find(row => row["archive_download_url"] === url); assert.ok(selected);
    return new Response("", { status: 302, headers: { Location: `https://${redirectHost}/${String(selected["name"])}?signature=fixture` } });
  };
}
function extractor(input: AttemptEvidence, wrongJob = false) {
  return async (archive: string, destination: string): Promise<void> => {
    await mkdir(destination); const name = basename(archive, ".zip");
    const role = (name === "m3-diagnostics-collector" ? "collect" : name.slice("m3-diagnostics-".length)) as Role;
    if (!name.startsWith("m3-diagnostics-")) return;
    const job = input.jobs.find(row => row["name"] === m3Jobs[role]); assert.ok(job);
    await writeFile(join(destination, "producing-context.json"), encode({ run: input.run, jobId: wrongJob ? "1" : String(job["id"]), role }));
  };
}

test("exact attempt capture preserves original API bytes and fixed12 downloads strip redirected credentials", async () => {
  await temporary(async root => {
    const fixture = attempt(), calls: string[] = [], request = artifactAccess(fixture, calls);
    const observed = await fetchAttempt({ kind: "m3", sourceCommit: source, runId: "123", attempt: 2,
      outputDirectory: join(root, "api"), token, request });
    assert.deepEqual(await readFile(join(root, "api/run.json")), Buffer.from(JSON.stringify(fixture.observed, null, 2) + "\n"));
    assert.equal(observed.references.length, 4); validateAttempt(observed);
    const captured = await downloadM3({ attempt: observed, outputDirectory: join(root, "download"), token, request, extract: extractor(observed) });
    assert.deepEqual(Object.keys(captured.directories).sort(), m3ArtifactNames); assert.equal(captured.archives.length, 12);
    const before = calls.length;
    const replayed = await replayM3({ attempt: observed, archiveDirectory: join(root, "download/zips"),
      outputDirectory: join(root, "offline-replay"), extract: extractor(observed) });
    assert.equal(calls.length, before, "retained replay does not consult expired Actions artifacts");
    assert.deepEqual(Object.keys(replayed).sort(), m3ArtifactNames);
    await writeFile(join(root, "download/zips", `${m3ArtifactNames[0]}.zip`), "changed ZIP");
    await assert.rejects(replayM3({ attempt: observed, archiveDirectory: join(root, "download/zips"),
      outputDirectory: join(root, "changed-replay"), extract: extractor(observed) }), /retained-zip-digest/u);
  });
});

test("wrong source, attempt, jobs and artifact provenance cannot become retained observations", async () => {
  const changes: ((value: AttemptEvidence) => AttemptEvidence)[] = [
    value => ({ ...value, observed: { ...value.observed, head_sha: "b".repeat(40) } }),
    value => ({ ...value, observed: { ...value.observed, run_attempt: 1 } }),
    value => ({ ...value, observed: { ...value.observed, head_repository: { id: 43, full_name: "foreign/fork" } } }),
    value => ({ ...value, jobs: value.jobs.slice(1) }),
    value => ({ ...value, jobs: value.jobs.map((job, index) => index === 0 ? { ...job, conclusion: "skipped" } : job) }),
    value => ({ ...value, artifacts: value.artifacts.slice(1) }),
    value => ({ ...value, artifacts: [...value.artifacts, value.artifacts[0]!] }),
    value => ({ ...value, artifacts: value.artifacts.map((row, index) => index === 0 ? { ...row, expired: true } : row) }),
    value => ({ ...value, artifacts: value.artifacts.map((row, index) => index === 0 ? { ...row, created_at: "2026-12-10T00:00:00Z" } : row) }),
    value => ({ ...value, artifacts: value.artifacts.map((row, index) => index === 0 ? { ...row, workflow_run: { ...record(row["workflow_run"]), head_sha: "b".repeat(40) } } : row) }),
  ];
  for (const change of changes) assert.throws(() => validateAttempt(change(attempt())));
  await temporary(async root => {
    const fixture = attempt(), calls: string[] = [];
    await assert.rejects(downloadM3({ attempt: fixture, outputDirectory: join(root, "wrong-job"), token,
      request: artifactAccess(fixture, calls), extract: extractor(fixture, true) }), /producing-job-binding/u);
    await assert.rejects(downloadM3({ attempt: fixture, outputDirectory: join(root, "foreign-host"), token,
      request: artifactAccess(fixture, calls, "foreign.example"), extract: extractor(fixture) }), /download-host/u);
    assert.ok(!calls.some(url => url.startsWith("https://foreign.example/")));
  });
});

test("an unsuccessful M3 download stops without retry or extraction", async () => {
  await temporary(async root => {
    let requests = 0, extractions = 0;
    await assert.rejects(downloadM3({ attempt: attempt(), outputDirectory: join(root, "refused"), token,
      request: async () => { requests++; return raw({ message: "Unsupported media type" }, 415); },
      extract: async () => { extractions++; },
    }), /custody\.github-download-status/u);
    assert.equal(requests, 1); assert.equal(extractions, 0);
  });
});

const reference = (path: string, bytes = Buffer.from(path)): Ref => ({ path, sha256: sha256(bytes), bytes: bytes.length });
const refs = (root: string, names: string[]) => Object.fromEntries(names.map(name => [name, reference(`${root}/${name}.json`)]));
async function evidence(root: string, recovery?: Buffer): Promise<{ directory: string; key: string; files: Map<string, Buffer> }> {
  const directory = join(root, "assets"), staging = join(root, "payload"); await mkdir(directory); await mkdir(staging);
  const manifest = { schemaVersion: 1, repository, source, packages: packageIds.map(id => ({ name: `@get-modular/${id}`,
    version: "0.8.0", file: `get-modular-${id}-0.8.0.tgz`, ...archiveHashes(Buffer.from(id)) })) };
  const releaseBytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
  const ci = { repository, workflow: ".github/workflows/ci.yml", sourceCommit: source, runId: "123", attempt: 1 };
  const report = { kind: "gm-core-custody-qualification", schemaVersion: 1, repository, scope: "generated-core-0x-custody", claim: "not-claimed",
    source: { commit: source, tree: "b".repeat(40), manifest: reference("source/manifest.json") },
    archive: { name: "@get-modular/core", version: "0.8.0", bytes: 4, ...archiveHashes(Buffer.from("core")), inventory: reference("archive/inventory.json") },
    authority: refs("authority", ["decision", "acceptedIndex", "contractLedger", "qualificationLedger", "applicability", "releasePolicy"]),
    verifier: { commit: source, sourceInventory: reference("source/verifier.json") },
    build: refs("build", ["subject", "host", "toolsBefore", "toolsAfter", "sourceInputs"]),
    runs: { ci, m3: { ...ci, workflow: ".github/workflows/m3-runtime-matrix.yml" }, observations: reference("runs/observations.json") },
    evidence: refs("evidence", ["construction", "parity", "collection", "packageAudit", "structuralCounters", "restoration", "budgets"]),
    supportEnvelope: { entrypoints: ["compileComposition", "compileCompositionJson"], contract: reference("support/contract.json"),
      resources: reference("support/resources.json"), caseInputs: reference("support/cases.json"), cells: cellIds.map((id, index) => ({ id, runtime: {
        engine: index < 3 ? "node" : index < 5 ? "chromium" : "electron", version: index < 3 ? "v24.21.0" : "44.2.0",
        executableSha256: "c".repeat(64), osType: index === 1 ? "Darwin" : index === 2 ? "Windows_NT" : "Linux", osRelease: "fixture",
        osVersion: "fixture", architecture: "x64", realm: id.split("/")[1], browserBuild: index >= 3 && index < 5 ? "fixture-chromium" : null,
        electronVersion: index >= 5 ? "44.2.0" : null, embeddedNode: index >= 5 ? "24.21.0" : null, embeddedChromium: index >= 5 ? "150" : null,
      }, expected: reference(`cells/${index}/expected.json`), observations: reference(`cells/${index}/observations.json`), applicability: reference(`cells/${index}/applicability.json`) })),
      typeConsumers: reference("support/types.json"), limits: [...supportLimits] },
    releaseManifest: reference("release/release.json", releaseBytes), outcome: "verified" };
  const qualification = encode(report), key = evidenceKey(qualification, releaseBytes), members: Member[] = [];
  await writeFile(join(directory, "qualification.json"), qualification);
  for (const name of ["evidence.tar.gz", "recovery.tar.gz", "release.tar.gz"]) {
    const payload = join(staging, name); await mkdir(payload);
    const contents = name === "release.tar.gz" ? [{ path: "release.json", bytes: releaseBytes },
      ...manifest.packages.map(item => ({ path: item.file, bytes: Buffer.from(item.name.slice("@get-modular/".length)) }))]
      : [{ path: "fixture.txt", bytes: Buffer.from("synthetic transport\n") }];
    for (const file of contents) await writeFile(join(payload, file.path), file.bytes);
    const archive = join(directory, name);
    if (name === "recovery.tar.gz" && recovery) await writeFile(archive, recovery);
    const inventory = name === "recovery.tar.gz" && recovery ? await containerInventory(archive, true)
      : await packContainer(payload, contents.map(file => file.path).sort(), archive);
    members.push(...inventory.map(row => ({ ...row, path: `${name}/${row.path}` })));
  }
  await writeFile(join(directory, "capsule.json"), encode({ kind: "gm-core-custody-capsule", schemaVersion: 1, evidenceKey: key,
    assets: await Promise.all(assetNames.map(name => fileRef(directory, name))), members }));
  await writeFile(join(directory, "attestation.json"), encode({ kind: "gm-core-release-attestation", schemaVersion: 1, repository,
    qualification: await fileRef(directory, "qualification.json"), evidenceKey: key, capsule: await fileRef(directory, "capsule.json"),
    publisher: { ...publisher }, claim: "not-claimed", custody: "established", promotion: "none", outcome: "verified" }));
  return { directory, key, files: new Map(await Promise.all(evidenceAssetNames.map(async name => [name, await readFile(join(directory, name))] as const))) };
}
function releaseServer(key: string, redirectDownloads = false) {
  const tag = `gm-custody-${key}`, stored = new Map<string, { id: number; bytes: Buffer }>(), calls: string[] = [];
  const state = { exists: false, draft: true, source, tagSource: source, stale: false, failUpload: false, corruptDownload: false };
  const release = () => ({ id: 77, tag_name: tag, target_commitish: state.source, draft: state.draft, prerelease: true });
  const metadata = () => [...stored].map(([name, value]) => ({ id: value.id, name, state: "uploaded", size: value.bytes.length,
    digest: `sha256:${sha256(value.bytes)}`, url: `${api}/releases/assets/${value.id}` }));
  const content = (id: number): Response => {
    const value = [...stored.values()].find(row => row.id === id); assert.ok(value);
    return new Response(Uint8Array.from(state.corruptDownload ? Buffer.from("corrupted") : value.bytes));
  };
  const request: GitHubRequest = async (url, options) => {
    const method = options.method ?? "GET", target = new URL(url), path = target.pathname; calls.push(`${method} ${path}`);
    if (target.hostname === "release-assets.githubusercontent.com") {
      assert.equal(method, "GET"); assert.equal(options.redirect, "error");
      assert.equal(new Headers(options.headers).get("authorization"), null);
      assert.equal(new Headers(options.headers).get("accept"), "application/octet-stream");
      return content(Number(path.slice(1)));
    }
    assert.equal(new Headers(options.headers).get("authorization"), `Bearer ${token}`);
    if (path.endsWith("/git/ref/heads/main")) return raw({ object: { type: "commit", sha: state.stale ? "f".repeat(40) : source } });
    if (path.endsWith(`/git/ref/tags/${tag}`)) return state.exists && !state.draft ? raw({ object: { type: "commit", sha: state.tagSource } }) : raw({ message: "absent" }, 404);
    if (path.endsWith(`/releases/tags/${tag}`)) return state.exists && !state.draft ? raw(release()) : raw({ message: "absent" }, 404);
    if (method === "GET" && path.endsWith("/releases")) return raw(state.exists ? [release()] : []);
    if (method === "POST" && path.endsWith("/releases")) {
      assert.equal(JSON.parse(String(options.body))["make_latest"], "false"); state.exists = true; return raw(release(), 201);
    }
    if (method === "PATCH") {
      assert.equal(stored.size, 6); assert.equal(JSON.parse(String(options.body))["make_latest"], "false");
      state.draft = false; return raw(release());
    }
    if (path.endsWith("/releases/77/assets") && method === "GET") return raw(metadata());
    if (path.endsWith("/releases/77/assets") && method === "POST") {
      const name = new URL(url).searchParams.get("name"); assert.ok(name && !stored.has(name));
      const bytes = Buffer.from(await new Response(options.body).arrayBuffer()); stored.set(name, { id: stored.size + 200, bytes });
      if (state.failUpload) throw new Error("unknown upload outcome");
      return raw(metadata().find(row => row.name === name), 201);
    }
    const download = /\/releases\/assets\/([0-9]+)$/u.exec(path);
    if (download) {
      assert.equal(new Headers(options.headers).get("accept"), "application/octet-stream", "Release API must return asset bytes");
      if (redirectDownloads) return new Response("", { status: 302,
        headers: { Location: `https://release-assets.githubusercontent.com/${download[1]}` } });
      return content(Number(download[1]));
    }
    if (path.endsWith("/releases/77")) return raw(release());
    assert.fail(`unexpected fixture route: ${method} ${path}`);
  };
  return { state, stored, calls, request };
}

for (const redirectDownloads of [false, true]) {
  test(`six evidence assets use ${redirectDownloads ? "redirected" : "direct"} bytes at each readback and are reused without writes`, async () => {
    await temporary(async root => {
      const fixture = await evidence(root), server = releaseServer(fixture.key, redirectDownloads), barriers: string[] = [];
      const verifyReadback = async (directory: string) => {
        barriers.push(basename(directory));
        for (const [name, bytes] of fixture.files) assert.deepEqual(await readFile(join(directory, name)), bytes);
        if (basename(directory) === "draft") assert.equal(server.state.draft, true);
        if (basename(directory) === "published") assert.equal(server.state.draft, false);
      };
      const result = await retainEvidence({ directory: fixture.directory, evidenceKey: fixture.key, sourceCommit: source,
        readbackDirectory: join(root, "readback"), token, request: server.request, verifyReadback });
      assert.equal(result.releaseId, "77"); assert.deepEqual(barriers, ["draft", "published"]); assert.equal(result.assets.length, 6);
      const writes = server.calls.filter(call => !call.startsWith("GET")); assert.equal(writes.length, 8);
      const before = server.calls.length;
      await retainEvidence({ directory: fixture.directory, evidenceKey: fixture.key, sourceCommit: source,
        readbackDirectory: join(root, "again"), token, request: server.request, verifyReadback });
      assert.ok(server.calls.slice(before).every(call => call.startsWith("GET")));
      const published = await downloadEvidence({ evidenceKey: fixture.key, sourceCommit: source,
        attestationSha256: sha256(fixture.files.get("attestation.json")!), outputDirectory: join(root, "publish-read"), token, request: server.request });
      assert.deepEqual(await readFile(join(published.directory, "attestation.json")), fixture.files.get("attestation.json"));
      assert.ok(server.calls.slice(before).every(call => call.startsWith("GET")), "publication preparation has no mutation route");
    });
  });
}

test("complete capsule above16MiB survives retention and publication readback within its own bound", async () => {
  await temporary(async root => {
    // Keep the real tar/inventory boundary without creating thousands of filesystem entries.
    // Synthetic transport only: these empty members do not qualify source restoration.
    const chunks: Buffer[] = [];
    const add = (path: string, type: "File" | "Directory") => {
      const header = new Header({ path, type, mode: type === "File" ? 0o644 : 0o755,
        uid: 0, gid: 0, size: 0, mtime: new Date(0) });
      header.encode(); assert.ok(header.block);
      if (header.needPax) chunks.push(new Pax({ path }).encode());
      chunks.push(header.block);
    };
    add("tools", "Directory");
    const prefix = `tools/${"x".repeat(140)}`; add(prefix, "Directory");
    for (let index = 0; index < 44_000; index += 1) {
      add(`${prefix}/row-${"y".repeat(80)}-${index.toString().padStart(5, "0")}.json`, "File");
    }
    const fixture = await evidence(root, gzipSync(Buffer.concat([...chunks, Buffer.alloc(1024)])));
    const original = fixture.files.get("capsule.json")!, statement = fixture.files.get("attestation.json")!;
    assert.ok(original.length > 16 * 1024 * 1024);
    assert.ok(original.length <= 32 * 1024 * 1024);
    const server = releaseServer(fixture.key, true), barriers: string[] = [];
    await retainEvidence({ directory: fixture.directory, evidenceKey: fixture.key, sourceCommit: source,
      readbackDirectory: join(root, "retained"), token, request: server.request, verifyReadback: async directory => {
        barriers.push(basename(directory));
        assert.ok((await readFile(join(directory, "capsule.json"))).equals(original));
      } });
    assert.deepEqual(barriers, ["draft", "published"]);
    const before = server.calls.length;
    const downloaded = await downloadEvidence({ evidenceKey: fixture.key, sourceCommit: source,
      attestationSha256: sha256(statement), outputDirectory: join(root, "download"), token, request: server.request });
    assert.ok(server.calls.slice(before).every(call => call.startsWith("GET")));
    assert.ok((await readFile(join(downloaded.directory, "capsule.json"))).equals(original));

    const parsed = record(JSON.parse(statement.toString("utf8")));
    await assert.rejects(verifyAssets(fixture.directory, encode({ ...parsed,
      capsule: { ...record(parsed["capsule"]), bytes: 32 * 1024 * 1024 + 1 } })), /custody.reference-bound/u);
    const requestedBefore = server.calls.length;
    const oversizedMetadata: GitHubRequest = async (url, options) => {
      const response = await server.request(url, options);
      if (!url.includes("/releases/77/assets?")) return response;
      const rows = await response.json() as Record<string, unknown>[];
      return raw(rows.map(row => row["name"] === "capsule.json" ? { ...row, size: 32 * 1024 * 1024 + 1 } : row));
    };
    await assert.rejects(downloadEvidence({ evidenceKey: fixture.key, sourceCommit: source,
      attestationSha256: sha256(statement), outputDirectory: join(root, "oversized-remote"), token, request: oversizedMetadata }),
    /custody.github-asset-size/u);
    assert.ok(server.calls.slice(requestedBefore).every(call => !call.includes("/releases/assets/")),
      "oversized remote capsule is refused before any asset download");

    const changed = Buffer.from(original); changed[changed.length - 2] = 0x20;
    await writeFile(join(downloaded.directory, "capsule.json"), changed);
    await assert.rejects(verifyAssets(downloaded.directory, statement), /custody.reference-identity/u);
    const oversized = Buffer.alloc(32 * 1024 * 1024 + 1, 0x20);
    assert.throws(() => capsule(oversized), /custody.json-bound/u);
    await writeFile(join(fixture.directory, "capsule.json"), oversized);
    const refused = releaseServer(fixture.key);
    await assert.rejects(retainEvidence({ directory: fixture.directory, evidenceKey: fixture.key, sourceCommit: source,
      readbackDirectory: join(root, "oversized"), token, request: refused.request, verifyReadback: async () => {} }), /custody.github-asset-size/u);
    assert.deepEqual(refused.calls, [], "oversized local capsule cannot cause remote effects");
    assert.equal(limits.index, 16 * 1024 * 1024, "API JSON and ZIP roster bounds stay separate");
  });
});

test("failed semantic readback, stale source, mismatching assets and uncertain upload cannot publish", async () => {
  await temporary(async root => {
    const fixture = await evidence(root);
    for (const failure of ["semantic", "stale", "mismatch", "unknown"] as const) {
      const server = releaseServer(fixture.key);
      if (failure === "stale") server.state.stale = true;
      if (failure === "unknown") server.state.failUpload = true;
      if (failure === "mismatch") { server.state.exists = true; server.stored.set("attestation.json", { id: 200, bytes: Buffer.from("substitution") }); }
      await assert.rejects(retainEvidence({ directory: fixture.directory, evidenceKey: fixture.key, sourceCommit: source,
        readbackDirectory: join(root, failure), token, request: server.request,
        verifyReadback: async () => { if (failure === "semantic") throw new Error("semantic owner refused"); },
      }));
      assert.equal(server.state.draft, true); assert.ok(!server.calls.some(call => call.startsWith("PATCH")));
      if (failure === "stale" || failure === "mismatch") assert.ok(server.calls.every(call => call.startsWith("GET")));
      if (failure === "unknown") assert.equal(server.stored.size, 1, "ambiguous upload is not retried automatically");
    }
  });
});

test("read-only publication refuses changed external attestation, tag target and downloaded bytes", async () => {
  await temporary(async root => {
    const fixture = await evidence(root);
    for (const failure of ["attestation", "tag", "bytes", "draft"] as const) {
      const server = releaseServer(fixture.key); server.state.exists = true; server.state.draft = failure === "draft";
      for (const [name, bytes] of fixture.files) server.stored.set(name, { id: 200 + server.stored.size, bytes });
      if (failure === "tag") server.state.tagSource = "f".repeat(40);
      if (failure === "bytes") server.state.corruptDownload = true;
      await assert.rejects(downloadEvidence({ evidenceKey: fixture.key, sourceCommit: source,
        attestationSha256: failure === "attestation" ? "f".repeat(64) : sha256(fixture.files.get("attestation.json")!),
        outputDirectory: join(root, failure), token, request: server.request }));
      assert.ok(server.calls.every(call => call.startsWith("GET")));
    }
  });
});
