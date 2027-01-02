import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { inspectCms, type CmsRequest, type ReviewedCms } from "./cms-check.js";
import { statusFor, type Finding, type InspectionObservation, type Observation, type SharedIdentity } from "./contracts.js";
import { inspectGraph, object } from "./dependency-graph.js";

const manifest = "package.json";
const check = "project-manifest";
interface Inspection {
  readonly manifest?: Record<string, unknown>;
  readonly observation: Observation;
}

function finding(status: Finding["status"], code: string): Finding {
  return { status, issue: { code, path: manifest } };
}

async function inspectProject(absoluteProject: string, identities: readonly SharedIdentity[]): Promise<Inspection> {
  let source: string;
  try {
    source = await readFile(join(absoluteProject, manifest), "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return { observation: { checks: [check], findings: [finding("failed", "manifest.missing")] } };
    }
    return { observation: { checks: [], findings: [finding("incomplete", "manifest.unreadable")] } };
  }

  let contents: unknown;
  try {
    contents = JSON.parse(source);
  } catch {
    return { observation: { checks: [check], findings: [finding("failed", "manifest.invalid-json")] } };
  }
  if (!object(contents)) {
    return { observation: { checks: [check], findings: [finding("failed", "manifest.not-object")] } };
  }
  if (identities.length > 0 || ["dependencies", "optionalDependencies", "peerDependencies"].some(field => Object.hasOwn(contents, field))) {
    return { manifest: contents, observation: await inspectGraph(absoluteProject, contents, identities) };
  }
  return { manifest: contents, observation: { checks: [check], findings: [], data: { scope: [check] } } };
}

export async function inspectManifest(absoluteProject: string, identities: readonly SharedIdentity[]): Promise<Observation> {
  return (await inspectProject(absoluteProject, identities)).observation;
}

export async function inspectCheck(
  absoluteProject: string, identities: readonly SharedIdentity[], request?: CmsRequest, review?: ReviewedCms,
): Promise<InspectionObservation> {
  const { manifest: projectManifest, observation: installation } = await inspectProject(absoluteProject, identities);
  if (request === undefined) {
    return {
      ...installation,
      data: { installation: installation.data ?? null, cms: { review: "not-requested", enforcementExecuted: false } },
      inspection: { installation: statusFor(installation), cms: "not-requested" },
    };
  }
  const cms = await inspectCms(absoluteProject, request, projectManifest, review);
  return {
    checks: [...installation.checks, ...cms.checks],
    findings: [...installation.findings, ...cms.findings],
    data: { installation: installation.data ?? null, cms: cms.data ?? null },
    inspection: { installation: statusFor(installation), cms: statusFor(cms) },
  };
}
