import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Finding, Observation } from "./contracts.ts";

const manifest = "package.json";
const check = "project-manifest";

function finding(status: Finding["status"], code: string): Finding {
  return { status, issue: { code, path: manifest } };
}

export async function inspectManifest(absoluteProject: string): Promise<Observation> {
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
  if (typeof contents !== "object" || contents === null || Array.isArray(contents)) {
    return { checks: [check], findings: [finding("failed", "manifest.not-object")] };
  }
  return { checks: [check], findings: [], data: { scope: [check] } };
}
