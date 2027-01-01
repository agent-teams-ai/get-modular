import { opendir, realpath } from "node:fs/promises";
import { join } from "node:path";
import type { Finding, Observation } from "../../contracts.ts";
import { checkFoundation } from "./check-foundation.ts";
import { loadTrustedFoundation } from "./load-trusted-foundation.ts";
import { mapModuleLayout } from "./map-module-layout.ts";
import { observeFoundationProject } from "./read-source-graph.ts";

const sourceFile = /\.(?:[cm]?[jt]s|[jt]sx)$/u;

async function productionFileNames(root: string, roots: readonly string[]): Promise<readonly string[]> {
  const entries: string[] = [];
  const pending = [...roots];
  const visited = new Set<string>();
  while (pending.length > 0) {
    const path = pending.pop();
    if (path === undefined) break;
    if (visited.has(path)) continue;
    visited.add(path);
    const directory = join(root, path);
    if (await realpath(directory) !== directory) throw new Error("Source census path changed");
    for await (const entry of await opendir(directory)) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const relative = path + "/" + entry.name;
      if (entry.isSymbolicLink()) throw new Error("Source census path became a link");
      if (entry.isDirectory()) pending.push(relative);
      else if (entry.isFile() && sourceFile.test(entry.name)) entries.push(relative);
    }
  }
  return entries.sort();
}

function unavailable(finding: Finding): Observation {
  return {
    checks: [],
    findings: [finding],
    data: { foundation: {
      fms: [], cms: "skipped", skipped: ["source-coverage", "export-coverage", "fms.on-disk", "conformance.module-layout"],
    } },
  };
}

export async function inspectFoundation(project: string): Promise<Observation> {
  const trusted = await loadTrustedFoundation();
  if (!trusted.ok) return unavailable(trusted.finding);
  const observed = await observeFoundationProject({ projectRoot: project }, trusted.value);
  if (!observed.ok) return unavailable(observed.finding);
  const { projectRoot, profile, graph, productionRoots } = observed.value;

  // Compare names from the selected directories with the independently observed import graph.
  // If a census became unreadable, retain the observations already collected and withhold full coverage.
  const census = await productionFileNames(projectRoot, productionRoots).catch(() => undefined);
  const mapped = mapModuleLayout({ graph, profile, productionFiles: census ?? graph.files });
  const mapping = census === undefined ? {
    ...mapped,
    coverage: { ...mapped.coverage, source: false },
    observation: { ...mapped.observation, findings: [
      ...mapped.observation.findings,
      { status: "incomplete" as const, issue: { code: "foundation.source-census-unavailable" } },
    ] },
  } : mapped;
  return checkFoundation({ projectRoot, profile, mapping }, trusted.value);
}
