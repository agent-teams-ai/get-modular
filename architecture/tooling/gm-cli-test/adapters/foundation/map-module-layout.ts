import type { SourceGraph, SourceGraphFileExports } from "@agent-teams/engineering-foundation/source-graph";
import type { FeatureProfile } from "@agent-teams/feature-module-standard/node";
import type { ModuleLayoutRecords } from "@get-modular/conformance";
import type { Finding, Observation } from "../../contracts.ts";
import { checkSourceCoverage, incomplete, type SourceCoverageInput } from "./source-coverage.ts";

export interface ModuleLayoutMapping {
  readonly graph: SourceGraph;
  /** Observed facts only. A caller must check every coverage value before running CMS layout. */
  readonly records: ModuleLayoutRecords;
  readonly coverage: { readonly source: boolean; readonly exports: boolean; readonly layout: boolean };
  readonly observation: Observation;
}

function parentDirectory(path: string): string {
  return path.slice(0, path.lastIndexOf("/"));
}

function isFeaturesDirectory(path: string): boolean {
  return path === "features" || path.endsWith("/features");
}

function layoutFindings(profile: FeatureProfile): readonly Finding[] {
  const incompatible = new Set<string>();
  for (const { config } of profile.modules) {
    const { structure } = config;
    if ("featureRoots" in structure) {
      for (const root of structure.featuresRoots ?? []) {
        if (!isFeaturesDirectory(root)) incompatible.add(root);
      }
      for (const root of structure.featureRoots) {
        if (!isFeaturesDirectory(parentDirectory(root))) incompatible.add(root);
      }
      for (const { root, role } of structure.roleRoots) {
        if (role !== "application" && role !== "composition") continue;
        if (!structure.featureRoots.some(feature => {
          const canonical = feature + "/" + role;
          return root === canonical || root.startsWith(canonical + "/");
        })) incompatible.add(root);
      }
    } else {
      if (!isFeaturesDirectory(structure.featuresRoot)) incompatible.add(structure.featuresRoot);
      for (const [directory, role] of Object.entries(structure.roleDirectories)) {
        if ((role === "application" || role === "composition") && directory !== role) {
          incompatible.add(structure.featuresRoot + "/" + directory);
        }
      }
    }
  }
  return [...incompatible].map(path => incomplete({ code: "foundation.cms-layout-unmapped", path }));
}

function mapUseCaseExports(graph: SourceGraph, files: readonly string[]): {
  readonly records: ModuleLayoutRecords["useCaseExports"];
  readonly findings: readonly Finding[];
} {
  const exportsByFile = new Map<string, SourceGraphFileExports>();
  const duplicateFacts = new Set<string>();
  for (const fact of graph.runtimeExports) {
    if (exportsByFile.has(fact.path)) duplicateFacts.add(fact.path);
    exportsByFile.set(fact.path, fact);
  }

  const observed: [string, ModuleLayoutRecords["useCaseExports"][string]][] = [];
  const findings: Finding[] = [];
  for (const path of files) {
    if (!path.includes("/application/use-cases/") || !/\.[cm]?tsx?$/u.test(path)) continue;
    const fact = exportsByFile.get(path);
    if (fact === undefined || duplicateFacts.has(path)) {
      findings.push(incomplete({
        code: duplicateFacts.has(path) ? "foundation.source-export-duplicate" : "foundation.source-export-unobserved",
        path,
      }));
    } else if (fact.status !== "complete") {
      findings.push(incomplete({
        code: "foundation.source-export-incomplete",
        path,
        details: { status: fact.status, unsupported: fact.unsupported.map(({ kind, line }) => ({ kind, line })) },
      }));
    } else {
      observed.push([path, fact.exports.map(({ name, kind }) => ({ name, kind }))]);
    }
  }
  return { records: Object.fromEntries(observed), findings };
}

/** Project already observed public facts without resolving, reading, or running consumer code. */
export function mapModuleLayout(input: SourceCoverageInput): ModuleLayoutMapping {
  const { graph, profile } = input;
  const source = checkSourceCoverage(input);
  const exported = mapUseCaseExports(graph, source.files);
  const layout = layoutFindings(profile);
  const files = new Set(source.files);
  return {
    graph,
    records: {
      files: source.files,
      imports: graph.edges.filter(({ from }) => files.has(from)).map(({ from, to, mode }) => ({
        from, to, mode: mode === "type-only" ? "type" : "value",
      })),
      useCaseExports: exported.records,
    },
    coverage: { source: source.findings.length === 0, exports: exported.findings.length === 0, layout: layout.length === 0 },
    observation: {
      checks: ["foundation.source-coverage", "foundation.export-coverage", "foundation.cms-layout-coverage"],
      findings: [...source.findings, ...exported.findings, ...layout],
    },
  };
}
