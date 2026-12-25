import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { parseCiWorkflowPolicy, validateCiWorkflow } from "@agent-teams/engineering-foundation/ci-workflow";

const source: unknown = parse(readFileSync(new URL("../foundation/ci-workflows.yaml", import.meta.url), "utf8"));
const policy = parseCiWorkflowPolicy(source);
assert.equal(policy.workflows.length, 1, "ci-workflow.single-owner");
const declaration = policy.workflows[0];
assert(declaration, "ci-workflow.declaration");
assert.equal(declaration.id, "ci");
assert.equal(declaration.path, ".github/workflows/ci.yml");
export const ciWorkflowDeclaration = declaration;

/** Installed-only consumer adapter; cheap trusted selection stays dependency-free. */
export function assertCiWorkflow(value: unknown, message = "ci-workflow.contract"): void {
  assert.deepEqual(validateCiWorkflow(ciWorkflowDeclaration, value), [], message);
}
