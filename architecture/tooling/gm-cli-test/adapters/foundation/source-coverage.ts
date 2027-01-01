import type {
  SourceGraph,
  SourceGraphExternal,
  SourceGraphUnresolved,
} from "@agent-teams/engineering-foundation/source-graph";
import type { FeatureProfile } from "@agent-teams/feature-module-standard/node";
import type { Finding, Issue } from "../../contracts.ts";

export interface SourceCoverageInput {
  readonly graph: SourceGraph;
  readonly productionFiles: readonly string[];
  readonly profile: FeatureProfile;
  /** Exact observations independently established as external by the resolution owner. */
  readonly verifiedExternalImports?: ReadonlySet<SourceGraphExternal>;
}

export function incomplete(issue: Issue): Finding {
  return { status: "incomplete", issue };
}

function within(path: string, root: string): boolean {
  return path === root || path.startsWith(root + "/");
}

function unresolved(code: string, reference: SourceGraphUnresolved): Finding {
  const { from, specifier, mode, kind, line } = reference;
  return incomplete({ code, path: from, subject: specifier, details: { mode, kind, line } });
}

export function checkSourceCoverage(input: SourceCoverageInput): { readonly files: readonly string[]; readonly findings: readonly Finding[] } {
  const { graph, profile, productionFiles } = input;
  const roots = profile.modules.map(({ sourceRoot }) => sourceRoot);
  const testRoots = profile.modules.flatMap(({ testRoots }) => testRoots);
  const underTestRoot = (path: string) => testRoots.some(root => within(path, root));
  const underProductionRoot = (path: string) => roots.some(root => within(path, root));
  const expected = new Set<string>();
  const observed = new Set<string>();
  const outsideScope = new Set<string>();
  const findings: Finding[] = [];

  for (const file of productionFiles) {
    if (underTestRoot(file)) continue;
    if (!underProductionRoot(file)) {
      outsideScope.add(file);
      continue;
    }
    if (expected.has(file)) findings.push(incomplete({ code: "foundation.source-file-duplicate", path: file }));
    expected.add(file);
  }
  for (const file of graph.files) {
    if (underTestRoot(file)) continue;
    if (!underProductionRoot(file)) {
      outsideScope.add(file);
      continue;
    }
    if (observed.has(file)) findings.push(incomplete({ code: "foundation.source-file-duplicate", path: file }));
    observed.add(file);
  }

  for (const file of outsideScope) {
    findings.push(incomplete({ code: "foundation.source-file-outside-scope", path: file }));
  }

  const files = [...observed].filter(file => expected.has(file));
  for (const file of expected) {
    if (!observed.has(file)) findings.push(incomplete({ code: "foundation.source-file-unobserved", path: file }));
  }
  for (const file of observed) {
    if (!expected.has(file)) findings.push(incomplete({ code: "foundation.source-file-unselected", path: file }));
  }
  if (roots.length === 0) findings.push(incomplete({ code: "foundation.source-scope-empty" }));
  for (const root of roots) {
    if (!files.some(file => within(file, root))) {
      findings.push(incomplete({ code: "foundation.source-census-empty", path: root }));
    }
  }

  for (const path of graph.parseFailures) {
    if (observed.has(path)) findings.push(incomplete({ code: "foundation.source-parse-failure", path }));
  }
  for (const reference of graph.unresolved) {
    if (observed.has(reference.from)) findings.push(unresolved("foundation.source-unresolved-import", reference));
  }
  for (const reference of graph.unresolvedRuntimeReferences) {
    if (observed.has(reference.from)) {
      findings.push(incomplete({
        code: "foundation.source-unresolved-runtime-reference",
        path: reference.from,
        details: { kind: reference.kind, line: reference.line },
      }));
    }
  }
  for (const reference of graph.external) {
    if (observed.has(reference.from) && input.verifiedExternalImports?.has(reference) !== true) {
      findings.push(unresolved("foundation.source-external-unverified", reference));
    }
  }
  return { files, findings };
}
