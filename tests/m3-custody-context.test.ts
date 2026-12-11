import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, realpath, rm } from "node:fs/promises";
import { arch, release, tmpdir, type, version } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { captureProducingContext, m3Jobs, producingContext, type Role } from "./qualification/m3-custody-context.ts";

// API/environment fixtures exercise identity binding only; they are not real Actions execution evidence.
const source = "a".repeat(40), repository = "agent-teams-ai/get-modular";
function environment(role: Role = "pack"): NodeJS.ProcessEnv {
  return { GITHUB_ACTIONS: "true", GITHUB_REPOSITORY: repository, GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_SHA: source, GITHUB_RUN_ID: "123456", GITHUB_RUN_ATTEMPT: "2",
    GITHUB_JOB: role.startsWith("node-") ? "node" : role, RUNNER_NAME: "fixture-runner",
    GH_TOKEN: "synthetic-test-token", ImageOS: "fixture-image", ImageVersion: "fixture-image-version" };
}
function job(role: Role = "pack") {
  return { id: 789, name: m3Jobs[role] as string, run_id: 123456, run_attempt: 2, head_sha: source,
    status: "in_progress", runner_name: "fixture-runner" };
}
async function temporary(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "gm-producing-context-")));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true }); }
}
async function withEnvironment(values: NodeJS.ProcessEnv, run: () => Promise<void>): Promise<void> {
  const original = new Map(Object.keys(values).map(key => [key, process.env[key]]));
  try {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await run();
  } finally {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

test("each fixed M3 role selects its own exact producing job in the chosen attempt", () => {
  for (const role of Object.keys(m3Jobs) as Role[]) {
    const selected = job(role);
    const other = { ...selected, id: 790, name: "unrelated job", runner_name: "another runner" };
    assert.deepEqual(producingContext(environment(role), role, [other, selected]), {
      run: { repository, workflow: ".github/workflows/m3-runtime-matrix.yml", sourceCommit: source, runId: "123456", attempt: 2 },
      jobId: "789", role,
    });
    assert.throws(() => producingContext(environment(role), role, [other]), /custody\.exact-producing-job/u);
    assert.throws(() => producingContext(environment(role), role, [selected, { ...selected, id: 790 }]),
      /custody\.exact-producing-job/u);
  }
  assert.equal(m3Jobs["node-24-windows"], "node (windows-2025, node-24-windows)");
  assert.throws(() => producingContext(environment("node-24-macos"), "node-24-macos", [job("node-24-linux")]),
    /custody\.exact-producing-job/u);
});

test("producing context refuses mismatched source, run, attempt, role, status and runner", () => {
  const mutations: ((env: NodeJS.ProcessEnv, record: ReturnType<typeof job>) => void)[] = [
    env => { env.GITHUB_ACTIONS = "false"; }, env => { env.GITHUB_REPOSITORY = "other/get-modular"; },
    env => { env.GITHUB_EVENT_NAME = "push"; }, env => { env.GITHUB_JOB = "native"; },
    env => { env.GITHUB_SHA = "A".repeat(40); }, env => { env.GITHUB_SHA = "a".repeat(39); },
    (_env, row) => { row.head_sha = "b".repeat(40); }, (_env, row) => { row.run_id += 1; },
    (_env, row) => { row.run_attempt += 1; }, (_env, row) => { row.runner_name = "another-runner"; },
    (_env, row) => { row.status = "completed"; }, (_env, row) => { row.status = "queued"; },
    (_env, row) => { row.id = 0; }, (_env, row) => { row.id = Number.MAX_SAFE_INTEGER + 1; },
  ];
  for (const mutate of mutations) {
    const env = environment(), record = job(); mutate(env, record);
    assert.throws(() => producingContext(env, "pack", [record]));
  }
  for (const field of ["GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"]) {
    for (const value of ["0", "01", "-1", "1.0", "1e5", "9007199254740993"]) {
      const env = { ...environment(), [field]: value };
      const record = { ...job(), [field === "GITHUB_RUN_ID" ? "run_id" : "run_attempt"]: Number(value) };
      assert.throws(() => producingContext(env, "pack", [record]));
    }
  }
  for (const runner of [undefined, ""]) {
    assert.throws(() => producingContext({ ...environment(), RUNNER_NAME: runner }, "pack",
      [{ ...job(), runner_name: runner }]), /custody\.runner-name-required/u);
  }
});

test("capture retains the actual API response, selected identity and observed host bytes without overwriting", async t => {
  const body = Buffer.from(JSON.stringify({ total_count: 1, jobs: [job()] }, null, 2) + "\n");
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    requests += 1;
    assert.equal(String(input), `https://api.github.com/repos/${repository}/actions/runs/123456/attempts/2/jobs?per_page=100`);
    assert.deepEqual(init?.headers, { Authorization: "Bearer synthetic-test-token", Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28" });
    assert.ok(init.signal instanceof AbortSignal);
    return new Response(body.toString("utf8"), { status: 200 });
  });
  await withEnvironment(environment(), () => temporary(async directory => {
    await captureProducingContext(directory, "pack");
    assert.equal(requests, 1);
    assert.deepEqual((await readdir(directory)).sort(), ["host-identity.json", "producing-context.json", "producing-jobs.json"]);
    assert.deepEqual(await readFile(join(directory, "producing-jobs.json")), body);
    const contextBytes = await readFile(join(directory, "producing-context.json"));
    assert.deepEqual(contextBytes, Buffer.from(JSON.stringify({
      run: { repository, workflow: ".github/workflows/m3-runtime-matrix.yml", sourceCommit: source, runId: "123456", attempt: 2 },
      jobId: "789", role: "pack",
    }) + "\n"));
    const hostBytes = await readFile(join(directory, "host-identity.json"));
    assert.deepEqual(hostBytes, Buffer.from(JSON.stringify({
      osType: type(), osRelease: release(), osVersion: version(), architecture: arch(), nodeVersion: process.version,
      nodeExecutableSha256: createHash("sha256").update(await readFile(process.execPath)).digest("hex"),
      imageOS: "fixture-image", imageVersion: "fixture-image-version",
    }) + "\n"));
    await assert.rejects(captureProducingContext(directory, "pack"), { code: "EEXIST" });
    assert.deepEqual(await readFile(join(directory, "producing-jobs.json")), body);
    assert.deepEqual(await readFile(join(directory, "producing-context.json")), contextBytes);
    assert.deepEqual(await readFile(join(directory, "host-identity.json")), hostBytes);
  }));
});

test("failed or incomplete producing-job responses leave no context or host claim", async t => {
  let response = new Response("refused", { status: 403 }), requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests += 1; return response; });
  await withEnvironment(environment(), () => temporary(async directory => {
    for (const next of [new Response("refused", { status: 403 }),
      new Response(JSON.stringify({ total_count: 2, jobs: [job()] })),
      new Response(JSON.stringify({ total_count: 1, jobs: [] })),
      new Response(JSON.stringify({ total_count: 1, jobs: [{ ...job(), head_sha: "b".repeat(40) }] })),
      new Response("not-json")]) {
      response = next;
      await assert.rejects(captureProducingContext(directory, "pack"));
      assert.deepEqual(await readdir(directory), []);
    }
    assert.equal(requests, 5);
    await withEnvironment({ GH_TOKEN: undefined }, async () => {
      await assert.rejects(captureProducingContext(directory, "pack"), /custody\.producing-context-token/u);
    });
    assert.equal(requests, 5);
  }));
});
