import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { parse } from "yaml";
import { renderCiWorkflow } from "@agent-teams/engineering-foundation/ci-workflow";
import { assertCiWorkflow, ciWorkflowDeclaration } from "../architecture/tooling/ci-workflow.ts";
import { expectedCiJobNames, record, text } from "../architecture/tooling/npm-release/policy.ts";

const source = await readFile(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
const workflow: unknown = parse(source);
const declaredJob = (id: string) => {
  const found = ciWorkflowDeclaration.jobs.find(job => job.id === id);
  assert(found, id);
  return found;
};
const job = (value: unknown, id: string) => record(record(record(value).jobs)[id]);
const hosts = ["ubuntu", "macos", "windows"] as const;
const platforms = ["ubuntu-24.04", "macos-15", "windows-2025"] as const;

await test("the shared declaration preserves GM lane, release and protected-name obligations", () => {
  assert.equal(ciWorkflowDeclaration.mode, "deferred");
  assert.deepEqual(ciWorkflowDeclaration.request, { job: "impact" });
  assert.deepEqual(ciWorkflowDeclaration.feedbackJobs, ["ci-impact-tests"]);
  assert.deepEqual(ciWorkflowDeclaration.releaseBranches, [{ head: "changeset-release/main" }]);
  assert.equal(ciWorkflowDeclaration.jobs.length, 20);
  const aggregateNames: string[] = [];
  for (const prefix of ["", "node24-", "node26-"]) {
    for (const [index, host] of hosts.entries()) {
      const lane = declaredJob(`lanes-${prefix}${host}`);
      assert.equal(lane.role, "selective");
      assert.deepEqual(lane.needs, ["impact"]);
      assert.deepEqual(lane.selection, { job: "impact", output: "tier", values: ["full", "observation"] });
      const gate = declaredJob(`check-${prefix}${host}`);
      const suffix = prefix === "node24-" ? ", Node 24" : prefix === "node26-" ? ", Node 26 rollback" : "";
      const name = `check (${platforms[index]}${suffix})`;
      assert.equal(gate.role, "aggregate");
      assert.equal(gate.name, name);
      assert.deepEqual(gate.guard, { results: ["ci-impact-tests"] });
      assert.deepEqual(gate.needs, ["impact", "ci-impact-tests", "docs-protocol", `lanes-${prefix}${host}`,
        ...(prefix === "node24-" && host === "ubuntu" ? ["node-24-compatibility"] : [])]);
      aggregateNames.push(name);
    }
  }
  assert.deepEqual(declaredJob("docs-protocol").selection,
    { job: "impact", output: "tier", values: ["docs"], includeNonPullRequest: true });
  assert.deepEqual(declaredJob("node-24-compatibility").selection,
    { job: "impact", output: "tier", values: ["full"] });
  const names = expectedCiJobNames(source);
  assert.equal(names.length, 67);
  assert.equal(names.filter(name => name.startsWith("check lane (")).length, 54);
  assert.deepEqual(names.filter(name => name.startsWith("check (")).sort(), aggregateNames.sort());
});

await test("the installed shared renderer and required capability reject consumer policy drift", async () => {
  assertCiWorkflow(workflow);
  const rendered = renderCiWorkflow(ciWorkflowDeclaration, source);
  assert.equal(renderCiWorkflow(ciWorkflowDeclaration, rendered), rendered, "generation is idempotent");
  const renderedValue: unknown = parse(rendered);
  assert.deepEqual(renderedValue, workflow, "managed generation cannot change the already-qualified native payloads");
  const mutate = (change: (value: unknown) => void) => {
    const changed: unknown = structuredClone(workflow);
    change(changed);
    assert.throws(() => assertCiWorkflow(changed), /ci-workflow\.contract/u);
  };
  for (const change of [
    (value: unknown) => { delete record(record(value).on).pull_request; },
    (value: unknown) => { record(record(value).concurrency)["cancel-in-progress"] = false; },
    (value: unknown) => { job(value, "lanes-ubuntu").if = "false"; },
    (value: unknown) => { job(value, "check-ubuntu").name = "check (ubuntu-24.04)"; },
    (value: unknown) => { job(value, "check-ubuntu").if = "success()"; },
    (value: unknown) => { job(value, "check-ubuntu").needs = ["lanes-ubuntu"]; },
    (value: unknown) => { job(value, "check-ubuntu").name = text(job(value, "check-ubuntu").name).replace("deferred check", "check"); },
    (value: unknown) => { record(job(value, "impact").outputs).requested = "$" + "{{ false }}"; },
    (value: unknown) => { job(value, "ci-impact-tests").if = "false"; },
  ]) mutate(change);
  const config: unknown = parse(await readFile(new URL("../foundation.config.yaml", import.meta.url), "utf8"));
  assert.equal(record(config).schemaVersion, 4);
  assert.deepEqual(record(record(config).capabilities)["repository.ci-workflow"],
    { configPath: "architecture/foundation/ci-workflows.yaml" });
});
