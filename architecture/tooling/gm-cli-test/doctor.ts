import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Finding, Observation, SharedIdentity } from "./contracts.ts";
import { inspectGraph, object } from "./dependency-graph.ts";

const manifest = "package.json";
const check = "project-manifest";

function finding(status: Finding["status"], code: string): Finding {
  return { status, issue: { code, path: manifest } };
}

export async function inspectManifest(absoluteProject: string, identities: readonly SharedIdentity[]): Promise<Observation> {
  let source: string;
  try {
    source = await readFile(join(absoluteProject, manifest), "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return { checks: [check], findings: [finding("failed", "manifest.missing")] };
    }
    return { checks: [], findings: [finding("incomplete", "manifest.unreadable")] };
  }

  let contents: unknown;
  try {
    contents = JSON.parse(source);
  } catch {
    return { checks: [check], findings: [finding("failed", "manifest.invalid-json")] };
  }
  if (!object(contents)) {
    return { checks: [check], findings: [finding("failed", "manifest.not-object")] };
  }
  if (identities.length > 0 || ["dependencies", "optionalDependencies", "peerDependencies"].some(field => Object.hasOwn(contents, field))) {
    return inspectGraph(absoluteProject, contents, identities);
  }
  return { checks: [check], findings: [], data: { scope: [check] } };
}
