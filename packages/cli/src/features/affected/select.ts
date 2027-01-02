import type { Change, Evidence, Gap, RevisionSide, Selection, SelectionInput, SourceEdge } from "./facts.js";
import { checkCommands, indexSide, planKey, portablePath } from "./index-facts.js";

type Side = ReturnType<typeof indexSide>;
type Trail = { readonly last: Evidence; readonly prior?: Trail };
type ModuleTrail = { readonly module: string; readonly trail: Trail };
type EdgeIndex = Side["reverse"];

const exactSha = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u;
const policyPaths = [
  "packages/core", "packages/assembly", "architecture/tooling/gm-cli-test/features/affected",
  "architecture/foundation/repository-agent-workflow.yaml", "architecture/feature-module-standard.json",
];

function coordinates(change: Change): readonly (readonly [RevisionSide, string])[] {
  switch (change.kind) {
    case "added": return [["head", change.path]];
    case "deleted": return [["base", change.path]];
    case "renamed": return [["base", change.from], ["head", change.to]];
    case "modified": return [["base", change.path], ["head", change.path]];
  }
}

function walk(start: readonly ModuleTrail[], indexes: readonly EdgeIndex[]): Map<string, Trail> {
  const paths = new Map<string, Trail>();
  const queue: ModuleTrail[] = [];
  const add = (module: string, trail: Trail) => {
    if (!paths.has(module)) {
      paths.set(module, trail);
      queue.push({ module, trail });
    }
  };
  for (const { module, trail } of start) add(module, trail);
  for (const { module, trail } of queue) {
    for (const index of indexes) {
      for (const { module: dependent, evidence } of index.get(module) ?? []) {
        add(dependent, { last: evidence, prior: trail });
      }
    }
  }
  return paths;
}

function steps(trail: Trail): readonly Evidence[] {
  const path: Evidence[] = [];
  let current: Trail | undefined = trail;
  while (current !== undefined) {
    path.push(current.last);
    current = current.prior;
  }
  return path.reverse();
}

function gapKey(gap: Gap): string {
  return JSON.stringify([gap.code, gap.side, gap.path, gap.subject, gap.details]);
}

function orderedGaps(gaps: readonly Gap[]): readonly Gap[] {
  const unique = new Map(gaps.map(gap => [gapKey(gap), gap]));
  return [...unique.keys()].sort().map(key => unique.get(key)!);
}

/** Returns advisory scope only. The existing Foundation and release gates still own execution. */
export function selectAffected(input: SelectionInput): Selection {
  const gaps: Gap[] = [];
  const commands = checkCommands(input.checks, gaps);
  const known = new Set(commands.keys());
  const { diff } = input;
  if (!exactSha.test(diff.base) || !exactSha.test(diff.head) || diff.base !== input.base.revision || diff.head !== input.head.revision) {
    gaps.push({ code: "affected.revision-mismatch" });
  }
  if (!diff.complete) gaps.push({ code: "affected.diff-incomplete" });
  if (diff.base === diff.head && diff.changes.length !== 0) {
    gaps.push({ code: "affected.diff-revision-conflict" });
  }
  const states = { base: indexSide("base", input.base, known, gaps), head: indexSide("head", input.head, known, gaps) };
  const sides = [states.base, states.head];
  const globalPaths = [...policyPaths, ...input.checks.fullScopePaths];
  if (globalPaths.some(path => !portablePath(path))) {
    gaps.push({ code: "affected.full-scope-path-invalid" });
  }
  const privateChanges: ModuleTrail[] = [];
  const publicChanges: ModuleTrail[] = [];
  const lifetimeChanges: ModuleTrail[] = [];
  const rootChanges = new Map<string, Trail>();
  let global: string | undefined;
  const seenCoordinates = new Set<string>();
  for (const change of diff.changes) {
    const contradiction = (path: string) => gaps.push({ code: "affected.diff-contradiction", path });
    if (change.kind === "renamed") {
      if (change.from === change.to || !states.base.files.has(change.from) || !states.head.files.has(change.to)) {
        contradiction(change.from);
      }
    } else {
      const before = states.base.files.has(change.path);
      const after = states.head.files.has(change.path);
      const fullScope = globalPaths.some(root => change.path === root || change.path.startsWith(root + "/"));
      // Full-scope inputs may not be source-mapped; they already select the full roster.
      if ((before || after || !fullScope) &&
          ((change.kind === "added" && (before || !after)) ||
           (change.kind === "deleted" && (!before || after)) ||
           (change.kind === "modified" && (!before || !after)))) contradiction(change.path);
    }
    for (const [side, path] of coordinates(change)) {
      const coordinate = `${side}\u0000${path}`;
      if (seenCoordinates.has(coordinate)) contradiction(path);
      seenCoordinates.add(coordinate);
      if (!portablePath(path)) {
        gaps.push({ code: "affected.diff-path-invalid", side, path });
        continue;
      }
      if (globalPaths.some(root => path === root || path.startsWith(root + "/"))) {
        global ??= path;
        continue;
      }
      const file = states[side].files.get(path);
      if (file === undefined) {
        gaps.push({ code: "affected.diff-owner-unknown", side, path });
        continue;
      }
      const start = { module: file.owner, trail: { last: { kind: "file", side, path, module: file.owner } } } as const;
      switch (file.role) {
        case "global": global ??= path; break;
        case "private": privateChanges.push(start); break;
        case "lifetime": lifetimeChanges.push(start); publicChanges.push(start); break;
        default: publicChanges.push(start);
      }
    }
  }
  // Source changes without matching diff coordinates can also reflect a
  // changed collection policy. Either way, their provenance is not proven.
  const beforeSource = input.base.source;
  const afterSource = input.head.source;
  if (beforeSource?.revision === input.base.revision && afterSource?.revision === input.head.revision
      && beforeSource.coverage.source && afterSource.coverage.source) {
    const before = new Set(beforeSource.records.files);
    const after = new Set(afterSource.records.files);
    for (const path of before) {
      if (!after.has(path) && !seenCoordinates.has(`base\u0000${path}`)) {
        gaps.push({ code: "affected.source-change-unexplained", side: "base", path });
      }
    }
    for (const path of after) {
      if (!before.has(path) && !seenCoordinates.has(`head\u0000${path}`)) {
        gaps.push({ code: "affected.source-change-unexplained", side: "head", path });
      }
    }
    const edgeKey = (edge: SourceEdge) => JSON.stringify([edge.from, edge.to, edge.mode]);
    const beforeEdges = new Map(beforeSource.records.imports.map(edge => [edgeKey(edge), edge]));
    const afterEdges = new Map(afterSource.records.imports.map(edge => [edgeKey(edge), edge]));
    const touched = (path: string) => seenCoordinates.has(`base\u0000${path}`) || seenCoordinates.has(`head\u0000${path}`);
    const privateFile = (path: string) => states.base.files.get(path)?.role === "private"
      || states.head.files.get(path)?.role === "private";
    for (const [side, current, other] of [["base", beforeEdges, afterEdges], ["head", afterEdges, beforeEdges]] as const) {
      for (const [key, edge] of current) {
        if (!other.has(key) && !touched(edge.from) && (!touched(edge.to) || privateFile(edge.to))) {
          gaps.push({ code: "affected.source-edge-change-unexplained", side, path: edge.from, subject: edge.to });
        }
      }
    }
  }
  const touched = (path: string) => seenCoordinates.has(`base\u0000${path}`) || seenCoordinates.has(`head\u0000${path}`);
  for (const path of new Set([...states.base.files.keys(), ...states.head.files.keys()])) {
    const before = states.base.files.get(path);
    const after = states.head.files.get(path);
    if (!touched(path) && (before === undefined || after === undefined || before.owner !== after.owner
        || (before.role ?? "public") !== (after.role ?? "public"))) {
      gaps.push({ code: "affected.mapping-change-unexplained", path });
    }
  }
  const sorted = (values: readonly string[]) => [...values].sort();
  const coverageKey = (owner: typeof input.base.mapping.modules[number]) => JSON.stringify([
    sorted(owner.tests), sorted(owner.behavior), sorted(owner.suites), sorted(owner.typeProbes),
    sorted(owner.lifetime), sorted(owner.scopesDependingOn), sorted(owner.roots),
  ]);
  for (const id of new Set([...states.base.modules.keys(), ...states.head.modules.keys()])) {
    const before = states.base.modules.get(id);
    const after = states.head.modules.get(id);
    if (before === undefined || after === undefined || coverageKey(before) !== coverageKey(after)) {
      gaps.push({ code: "affected.coverage-change-unexplained", subject: id });
    }
  }
  for (const id of new Set([...states.base.roots.coverage.keys(), ...states.head.roots.coverage.keys()])) {
    const before = states.base.roots.coverage.get(id);
    const after = states.head.roots.coverage.get(id);
    if (before?.smoke !== after?.smoke || before?.wiring !== after?.wiring) {
      gaps.push({ code: "affected.root-coverage-change-unexplained", subject: id });
    }
  }
  if (JSON.stringify(sorted(input.base.mapping.sourceChecks)) !== JSON.stringify(sorted(input.head.mapping.sourceChecks))) {
    gaps.push({ code: "affected.source-checks-change-unexplained" });
  }
  for (const root of new Set(sides.flatMap(side => [...side.roots.expected.keys()]))) {
    const before = states.base.roots.index.get(root);
    const after = states.head.roots.index.get(root);
    if (planKey(before?.plan) === planKey(after?.plan)) continue;
    const trail = { last: { kind: "selection-change", root } } as const;
    rootChanges.set(root, trail);
    for (const module of new Set([...before?.modules ?? [], ...after?.modules ?? []])) {
      publicChanges.push({ module, trail });
    }
  }

  const chosen = new Map<string, Trail>();
  const add = (id: string, trail: Trail) => {
    if (!chosen.has(id)) chosen.set(id, trail);
  };
  const addAll = (ids: readonly string[], trail: Trail) => { for (const id of ids) add(id, trail); };
  const addRoot = (root: string, prior: Trail) => {
    const trail = { last: { kind: "root", root }, prior } as const;
    for (const side of sides) {
      const coverage = side.roots.coverage.get(root);
      if (coverage !== undefined) addAll([coverage.smoke, coverage.wiring], trail);
    }
  };
  const addModule = (id: string, trail: Trail) => {
    for (const side of sides) {
      const owner = side.modules.get(id);
      if (owner !== undefined) addAll([...owner.tests, ...owner.behavior], trail);
      for (const root of side.reachable.get(id) ?? []) addRoot(root, trail);
      addAll(side.sourceChecks, trail);
    }
  };

  const publicModules = walk(publicChanges, sides.map(side => side.reverse));
  const scopedModules = walk(lifetimeChanges, sides.map(side => side.scopes));
  for (const module of publicModules.keys()) {
    if (!sides.some(side => (side.modules.get(module)?.typeProbes.length ?? 0) > 0)) {
      gaps.push({ code: "affected.type-probes-missing", subject: module });
    }
  }
  for (const module of scopedModules.keys()) {
    if (!sides.some(side => (side.modules.get(module)?.lifetime.length ?? 0) > 0)) {
      gaps.push({ code: "affected.lifetime-checks-missing", subject: module });
    }
  }

  const incomplete = orderedGaps(gaps);
  const full = incomplete.length !== 0 || global !== undefined;
  if (full) {
    const reason = incomplete[0]?.code ?? global!;
    for (const id of known) add(id, { last: { kind: "full", reason } });
  } else {
    for (const [root, trail] of rootChanges) addRoot(root, trail);
    for (const { module, trail } of privateChanges) addModule(module, trail);
    for (const [module, trail] of publicModules) {
      addModule(module, trail);
      for (const side of sides) {
        const owner = side.modules.get(module);
        if (owner !== undefined) addAll([...owner.suites, ...owner.typeProbes], trail);
        for (const provider of side.providers.get(module) ?? []) {
          const step = { last: provider.evidence, prior: trail };
          for (const state of sides) {
            const upstream = state.modules.get(provider.module);
            if (upstream !== undefined) addAll(upstream.suites, step);
          }
        }
      }
    }
    for (const [module, trail] of scopedModules) {
      addModule(module, trail);
      for (const side of sides) {
        const owner = side.modules.get(module);
        if (owner !== undefined) addAll(owner.lifetime, trail);
      }
    }
  }

  const ids = [...known].sort();
  const selected = ids.filter(id => chosen.has(id)).map(id => ({
    id, ...commands.get(id)!, witness: steps(chosen.get(id)!),
  }));
  const excluded = ids.filter(id => !chosen.has(id)).map(id => ({ id, reason: "unaffected" as const }));
  return {
    status: incomplete.length === 0 ? "complete" : "incomplete",
    mandatoryExitCode: incomplete.length === 0 ? 0 : 2,
    scope: full ? "full" : "affected", base: diff.base, head: diff.head, selected, excluded, gaps: incomplete,
  };
}
