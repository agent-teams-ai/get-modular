import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

type Row = Record<string, unknown>;
type Read = (route: string) => Promise<unknown>;
type Context = { event: string; ref: string; repository: string; sha: string };
type Observation = { decision: "full"; evidence: "unavailable"; reason: string }
  | { decision: "full"; evidence: "bound-full-pr-ci"; pr: number; head: string; base: string;
      candidate: string; tree: string; run: number; attempt: number };

const repository = "agent-teams-ai/get-modular";
const workflow = ".github/workflows/ci.yml";
const policyPaths = [workflow, ".github/workflows/commit-author-identity.yml",
  "architecture/tooling/ci-impact.mjs", "architecture/tooling/run-ci-check-lane.mjs",
  "architecture/tooling/ci-post-merge-proof.ts", "architecture/tooling/npm-release/policy.ts",
  "architecture/tooling/ci-workflow.ts", "architecture/foundation/ci-workflows.yaml",
  "architecture/tooling/runtime/ci.ts", "architecture/tooling/runtime/dev.ts",
  "architecture/tooling/runtime/command.ts", "architecture/tooling/runtime/policy.ts",
  "architecture/tooling/runtime/admission.ts", "architecture/tooling/runtime/projection-custody.ts",
  "architecture/tooling/runtime/retained-history.ts", "architecture/checks/node-version.mjs",
  "package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", "bun.lock", ".npmrc", "bunfig.toml",
  ".node-version", ".node-compat-version", ".bun-version", "foundation.config.yaml",
  "architecture/foundation/source-dependencies.yaml"];
const required = ["check (ubuntu-24.04)", "check (macos-15)", "check (windows-2025)"];
const sha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{40}$/u.test(value);
const id = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const row = (value: unknown): Row => {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Row;
};
const array = (value: unknown): Row[] => { assert(Array.isArray(value)); return value.map(row); };
const oid = (value: unknown): string => { assert(sha(value)); return value; };
const number = (value: unknown): number => { assert(id(value)); return value; };
const repo = (value: unknown): unknown => row(value).full_name;
const date = (value: unknown): number => { assert(typeof value === "string"); const time = Date.parse(value); assert(Number.isFinite(time)); return time; };
const complete = (value: unknown, key: string): Row[] => {
  const envelope = row(value), rows = array(envelope[key]);
  assert.equal(envelope.total_count, rows.length); assert(rows.length <= 100); return rows;
};
const parents = (commit: Row): string[] => array(commit.parents).map(parent => oid(parent.sha));
const treeOf = (commit: Row): string => oid(row(commit.tree).sha);

/** Observe exact, complete PR CI provenance. Never grants review, merge, release or omission authority. */
export async function observePostMergeCi(context: Context, read: Read, expected: readonly string[]): Promise<Observation> {
  let reason = "event";
  try {
    assert(context.event === "push" && context.ref === "refs/heads/main" && context.repository === repository && sha(context.sha));
    const root = `repos/${repository}`;
    const api = (route: string) => read(`${root}/${route}`);
    reason = "association";
    const associated = array(await api(`commits/${context.sha}/pulls?per_page=2`));
    assert.equal(associated.length, 1);
    const prNumber = number(associated[0]!.number);
    const pr = row(await api(`pulls/${prNumber}`));
    const base = row(pr.base), head = row(pr.head), baseSha = oid(base.sha), headSha = oid(head.sha);
    assert.equal(pr.number, prNumber); assert.equal(pr.merged, true); assert.equal(pr.merge_commit_sha, context.sha);
    assert.equal(base.ref, "main"); assert.equal(repo(base.repo), repository); assert.equal(repo(head.repo), repository);
    assert(typeof head.ref === "string" && head.ref.length > 0);
    const mergedAt = date(pr.merged_at);
    const headAssociated = array(await api(`commits/${headSha}/pulls?per_page=2`));
    assert.equal(headAssociated.length, 1);
    assert.equal(headAssociated[0]!.number, prNumber); assert.equal(headAssociated[0]!.merge_commit_sha, context.sha);
    assert.equal(row(headAssociated[0]!.head).sha, headSha); assert.equal(row(headAssociated[0]!.base).sha, baseSha);
    reason = "latest-run";
    const workflowRecord = row(await api("actions/workflows/ci.yml"));
    const workflowId = number(workflowRecord.id); assert.equal(workflowRecord.path, workflow);
    const runs = complete(await api(`actions/workflows/ci.yml/runs?head_sha=${headSha}&event=pull_request&per_page=100`), "workflow_runs");
    assert(runs.length > 0); assert.equal(new Set(runs.map(run => number(run.id))).size, runs.length);
    const latest = [...runs].sort((a, b) => number(b.id) - number(a.id))[0]!;
    const runId = number(latest.id), attempt = number(latest.run_attempt), suite = number(latest.check_suite_id);
    const title = String(latest.display_title);
    const match = /^CI PR=([1-9]\d*) HEAD=([a-f0-9]{40}) BASE=([a-f0-9]{40}) CANDIDATE=([a-f0-9]{40}) TARGET=main$/u.exec(title);
    assert(match); const candidate = oid(match[4]);
    assert.equal(title, `CI PR=${prNumber} HEAD=${headSha} BASE=${baseSha} CANDIDATE=${candidate} TARGET=main`);
    const validateRun = (run: Row) => {
      assert.equal(run.id, runId); assert.equal(run.run_attempt, attempt); assert.equal(run.check_suite_id, suite);
      assert.equal(run.workflow_id, workflowId); assert.equal(run.path, workflow); assert.equal(run.event, "pull_request");
      assert.equal(run.head_sha, headSha); assert.equal(run.head_branch, head.ref);
      assert.equal(repo(run.repository), repository); assert.equal(repo(run.head_repository), repository);
      assert.equal(run.name, title); assert.equal(run.display_title, title);
      assert.equal(run.status, "completed"); assert.equal(run.conclusion, "success"); assert(date(run.updated_at) <= mergedAt);
      const pulls = array(run.pull_requests);
      if (pulls.length !== 0) {
        assert.equal(pulls.length, 1); assert.equal(pulls[0]!.number, prNumber);
        assert.equal(row(pulls[0]!.head).sha, headSha); assert.equal(row(pulls[0]!.base).sha, baseSha);
      }
    };
    validateRun(latest);
    reason = "attempt";
    validateRun(row(await api(`actions/runs/${runId}/attempts/${attempt}`)));
    reason = "tree";
    const commit = async (value: string) => { const result = row(await api(`git/commits/${value}`)); assert.equal(result.sha, value); return result; };
    const [mainCommit, tested, baseCommit] = await Promise.all([commit(context.sha), commit(candidate), commit(baseSha)]);
    const tree = treeOf(mainCommit);
    assert.deepEqual(parents(mainCommit), [baseSha]); assert.deepEqual(parents(tested), [baseSha, headSha]);
    assert.equal(treeOf(tested), tree);
    reason = "trusted-policy";
    const inventory = async (treeSha: string) => {
      const result = row(await api(`git/trees/${treeSha}?recursive=1`));
      assert.equal(result.sha, treeSha); assert.equal(result.truncated, false);
      const entries = array(result.tree);
      return policyPaths.map(path => {
        const matches = entries.filter(entry => entry.path === path); assert.equal(matches.length, 1);
        const entry = matches[0]!; assert.equal(entry.type, "blob"); assert.equal(entry.mode, "100644"); return oid(entry.sha);
      });
    };
    assert.deepEqual(await inventory(treeOf(baseCommit)), await inventory(tree));
    reason = "roster";
    assert(expected.length > 0 && expected.length <= 100 && new Set(expected).size === expected.length);
    assert(expected.includes("Scoped docs protocol") && required.every(name => expected.includes(name)));
    const jobs = complete(await api(`actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`), "jobs");
    assert.deepEqual(jobs.map(job => job.name).sort(), [...expected].sort());
    assert.equal(new Set(jobs.map(job => number(job.id))).size, jobs.length);
    for (const job of jobs) {
      assert.equal(job.head_sha, headSha); assert.equal(job.run_id, runId); assert.equal(job.run_attempt, attempt);
      assert.equal(job.status, "completed"); assert.equal(job.conclusion, job.name === "Scoped docs protocol" ? "skipped" : "success");
      if (job.name !== "Scoped docs protocol") assert(date(job.completed_at) <= mergedAt);
    }
    reason = "required-contexts";
    const checks = complete(await api(`commits/${headSha}/check-runs?per_page=100`), "check_runs");
    for (const name of expected.filter(name => name.startsWith("check ("))) {
      const matching = checks.filter(check => check.name === name);
      assert.equal(matching.length, 1); const check = matching[0]!, job = jobs.find(job => job.name === name)!;
      assert.equal(check.id, job.id); assert.equal(check.head_sha, headSha); assert.equal(row(check.check_suite).id, suite);
      assert.equal(row(check.app).slug, "github-actions"); assert.equal(row(check.app).id, 15368);
      assert.equal(check.details_url, `https://github.com/${repository}/actions/runs/${runId}/job/${number(job.id)}`);
      assert.equal(check.status, "completed"); assert.equal(check.conclusion, "success"); assert(date(check.completed_at) <= mergedAt);
    }
    reason = "attempt-changed";
    validateRun(row(await api(`actions/runs/${runId}`)));
    // Merge/review-route authority, main identity and fresh native smoke are
    // deliberately not inferred here. The only scheduling decision is FULL.
    return { decision: "full", evidence: "bound-full-pr-ci", pr: prNumber, head: headSha, base: baseSha,
      candidate, tree, run: runId, attempt };
  } catch { return { decision: "full", evidence: "unavailable", reason }; }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  // Existing release-owned roster expansion is shared read-only; release admission stays separate.
  const { expectedCiJobNames } = await import("./npm-release/policy.ts");
  const expected = expectedCiJobNames(await readFile(workflow, "utf8"));
  const context = { event: process.env.GITHUB_EVENT_NAME ?? "", ref: process.env.GITHUB_REF ?? "",
    repository: process.env.GITHUB_REPOSITORY ?? "", sha: process.env.GITHUB_SHA ?? "" };
  const read: Read = async route => JSON.parse(execFileSync("gh", ["api", "--method", "GET", route],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 16 * 1024 * 1024 }));
  console.log(JSON.stringify(await observePostMergeCi(context, read, expected)));
}
