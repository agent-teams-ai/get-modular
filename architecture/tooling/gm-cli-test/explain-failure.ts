import type { Observation } from "./contracts.ts";
import { snapshotByteLimit } from "./explain-request.ts";
import { decodePrepareFailure, type CoreIssue, type PrepareFailureReport, type UnresolvedIssue } from "./prepare-failure-report.ts";
import { readExplainJson } from "./read-explain-json.ts";

function formatUnresolved(issue: UnresolvedIssue): string {
  const group = issue.groupPath === undefined ? "unavailable" : JSON.stringify(issue.groupPath);
  const candidates = issue.candidates === undefined ? "unavailable" : JSON.stringify(issue.candidates);
  const next = issue.cardinality !== "required" ? "Declare an explicit provider row matching the slot cardinality."
    : issue.candidates === undefined ? "Review the selected provider groups."
    : issue.candidates.length === 0 ? "Include a group that supplies the required contract."
    : "Remove the unnecessary provider group or select a provider explicitly.";
  return [
    `Consumer ${issue.consumerImplementationId} via ${issue.slotId} (${issue.cardinality})`,
    `Contract: ${issue.capabilityId}`,
    `Group path: ${group}`,
    `Candidates: ${candidates}`,
    next,
  ].join("\n");
}

function formatCore(issue: CoreIssue): string {
  const coordinate = issue.path.length > 0 ? issue.path.map(segment => String(segment.value)).join("/") : "unavailable";
  const header = [`${issue.code} [${issue.phase}]`, `Structural path: ${coordinate}`];
  if (issue.code === "profile.unreachable-selection") {
    return [...header, `Unreachable module ${issue.coordinate.moduleId}, implementation ${issue.coordinate.implementationId}`,
      "Remove the unused provider group or declare its intended dependency."].join("\n");
  }
  return [
    ...header, `Consumer ${issue.coordinate.implementationId} via ${issue.coordinate.slotId}`,
    `Provider: ${issue.coordinate.providerImplementationId}`, `Expected compatibility token: ${issue.expectedToken}`,
    `Actual compatibility token: ${issue.actualToken}`, "Align the provider and consumer contract revisions.",
  ].join("\n");
}

function text(report: PrepareFailureReport): string {
  const issues = report.code === "assembly.prepare.unresolved-binding"
    ? report.issues.map(formatUnresolved)
    : report.issues.map(formatCore);
  return [`Prepare failed: ${report.code}`, ...issues].join("\n") + "\n";
}

export async function explainFailure(path: string): Promise<{ readonly observation: Observation; readonly text?: string }> {
  const input = await readExplainJson(path);
  if (input.kind === "refused") {
    const { reason } = input;
    return { observation: {
      checks: reason === "byte-limit" || reason === "invalid-json" ? ["failure-byte-budget"] : [],
      findings: [{ status: "incomplete", issue: {
        code: `failure.${reason}`, ...(reason === "byte-limit" ? { details: { limit: snapshotByteLimit } } : {}),
      } }],
    } };
  }
  const report = decodePrepareFailure(input.value);
  if (report === undefined) {
    return { observation: {
      checks: ["failure-byte-budget"], findings: [{ status: "incomplete", issue: { code: "failure.unsupported-schema" } }],
    } };
  }
  return {
    observation: { checks: ["failure-byte-budget", "prepare-failure-v1-shape"], findings: [],
      data: { prepareStatus: "failed", assurance: "reported", ...report } },
    text: text(report),
  };
}
