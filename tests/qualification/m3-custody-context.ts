import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { arch, release, type, version } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

const repository = "agent-teams-ai/get-modular";
export const m3Jobs = {
  pack: "pack",
  "node-24-linux": "node (ubuntu-24.04, node-24-linux)",
  "node-24-macos": "node (macos-15, node-24-macos)",
  "node-24-windows": "node (windows-2025, node-24-windows)",
  native: "native",
  collect: "collect",
} as const;
export type Role = keyof typeof m3Jobs;
type Value = Record<string, unknown>;
function object(value: unknown): Value {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value)); return value as Value;
}
export function nativeIdentity(kind: "chromium" | "electron", value: unknown) {
  const observations = object(object(value).observations);
  if (kind === "chromium") {
    const version = object(observations.version);
    assert.equal(typeof version.product, "string"); assert.equal(typeof version.revision, "string");
    return { product: version.product, revision: version.revision };
  }
  const main = object(observations.main), renderer = object(object(observations.renderer).identity);
  const identity = (row: Value) => {
    const versions = object(row.versions);
    for (const field of ["electron", "node", "chrome"]) assert.equal(typeof versions[field], "string");
    return { os: row.os, arch: row.arch, electron: versions.electron, node: versions.node, chrome: versions.chrome };
  };
  return { main: identity(main), renderer: identity(renderer) };
}
export function producingContext(environment: NodeJS.ProcessEnv, role: Role, jobs: readonly unknown[]) {
  assert.equal(environment.GITHUB_ACTIONS, "true");
  assert.equal(environment.GITHUB_REPOSITORY, repository);
  assert.equal(environment.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.match(environment.GITHUB_SHA ?? "", /^[a-f0-9]{40}$/u);
  assert.match(environment.GITHUB_RUN_ID ?? "", /^[1-9][0-9]*$/u);
  assert.match(environment.GITHUB_RUN_ATTEMPT ?? "", /^[1-9][0-9]*$/u);
  assert.ok(Number.isSafeInteger(Number(environment.GITHUB_RUN_ID)), "custody.safe-run-id");
  assert.ok(typeof environment.RUNNER_NAME === "string" && environment.RUNNER_NAME.length > 0, "custody.runner-name-required");
  assert.ok(Object.hasOwn(m3Jobs, role));
  assert.equal(environment.GITHUB_JOB, role.startsWith("node-") ? "node" : role);
  const attempt = Number(environment.GITHUB_RUN_ATTEMPT);
  assert.ok(Number.isSafeInteger(attempt));
  const selected = jobs.map(object).filter(job => job.name === m3Jobs[role]);
  assert.equal(selected.length, 1, "custody.exact-producing-job");
  const job = selected[0]!;
  assert.equal(job.run_id, Number(environment.GITHUB_RUN_ID));
  assert.equal(job.run_attempt, attempt);
  assert.equal(job.head_sha, environment.GITHUB_SHA);
  assert.equal(job.status, "in_progress");
  assert.equal(job.runner_name, environment.RUNNER_NAME);
  assert.ok(Number.isSafeInteger(job.id) && Number(job.id) > 0);
  return {
    run: { repository, workflow: ".github/workflows/m3-runtime-matrix.yml",
      sourceCommit: environment.GITHUB_SHA, runId: environment.GITHUB_RUN_ID, attempt },
    jobId: String(job.id), role,
  };
}

/** The current job observes its API identity; later custody checks the completed attempt independently. */
export async function captureProducingContext(directory: string, role: Role): Promise<void> {
  const token = process.env.GH_TOKEN;
  assert.ok(token, "custody.producing-context-token");
  const id = process.env.GITHUB_RUN_ID ?? "", attempt = process.env.GITHUB_RUN_ATTEMPT ?? "";
  assert.match(id, /^[1-9][0-9]*$/u); assert.match(attempt, /^[1-9][0-9]*$/u);
  const response = await fetch(`https://api.github.com/repos/${repository}/actions/runs/${id}/attempts/${attempt}/jobs?per_page=100`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    signal: AbortSignal.timeout(30_000),
  });
  assert.equal(response.status, 200, "custody.producing-job-api");
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.ok(bytes.length <= 2 * 1024 * 1024);
  const body = object(JSON.parse(bytes.toString("utf8")));
  assert.ok(Array.isArray(body.jobs) && body.jobs.length === body.total_count, "custody.complete-producing-job-roster");
  const context = producingContext(process.env, role, body.jobs);
  await writeFile(join(directory, "producing-jobs.json"), bytes, { flag: "wx", mode: 0o600 });
  await writeFile(join(directory, "producing-context.json"), JSON.stringify(context) + "\n", { flag: "wx", mode: 0o600 });
  await writeFile(join(directory, "host-identity.json"), JSON.stringify({
    osType: type(), osRelease: release(), osVersion: version(), architecture: arch(),
    nodeVersion: process.version,
    nodeExecutableSha256: createHash("sha256").update(await readFile(process.execPath)).digest("hex"),
    imageOS: process.env.ImageOS ?? null, imageVersion: process.env.ImageVersion ?? null,
  }) + "\n", { flag: "wx", mode: 0o600 });
}
