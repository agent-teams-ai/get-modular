import type { CheckCatalog, Evidence, Gap, ModuleCoverage, RevisionSide, SelectedPlan, SideFacts } from "./facts.js";

type Edge = { readonly module: string; readonly evidence: Evidence };

export function portablePath(path: string): boolean {
  return !/[:\\\u0000-\u001f]/u.test(path)
    && path.split("/").every(part => part !== "" && part !== "." && part !== "..");
}

export function append<T>(index: Map<string, T[]>, key: string, item: T): void {
  const items = index.get(key);
  if (items === undefined) {
    index.set(key, [item]);
  } else {
    items.push(item);
  }
}

export function distinct<T>(rows: readonly T[], key: (row: T) => string, duplicate: (key: string) => void): Map<string, T> {
  const index = new Map<string, T>();
  for (const row of rows) {
    const id = key(row);
    if (index.has(id) || id === "") {
      duplicate(id);
    } else {
      index.set(id, row);
    }
  }
  return index;
}

export function checkCommands(catalog: CheckCatalog, gaps: Gap[]) {
  const duplicate = (subject: string) => gaps.push({ code: "affected.check-duplicate", subject });
  const approved = distinct(catalog.approved, check => check.id, duplicate);
  const required = distinct(catalog.required, check => check.id, duplicate);
  const keys = new Set([...approved.keys(), ...required.keys()]);
  const commands = new Map<string, { readonly script: string | null; readonly command: string | null }>();
  if (catalog.pin === "" || catalog.pin !== catalog.observedPin) {
    gaps.push({ code: "affected.check-profile-drift" });
  }
  for (const id of keys) {
    const contract = approved.get(id);
    const actual = required.get(id);
    const script = actual?.script ?? contract?.script ?? null;
    const command = script === null || !Object.hasOwn(catalog.observedScripts, script) ? undefined : catalog.observedScripts[script];
    if (contract === undefined || actual === undefined || actual.script !== contract.script
      || !/^[a-z][a-z0-9:-]*$/u.test(actual.script)
      || command === undefined || command !== contract.command || /^(?:\s*true\s*|\s*:\s*|\s*)$/u.test(command)) {
      gaps.push({ code: "affected.check-unverified", subject: id });
      commands.set(id, { script, command: null });
    } else {
      commands.set(id, { script, command });
    }
  }
  if (commands.size === 0) {
    gaps.push({ code: "affected.check-scope-empty" });
  }
  return commands;
}

function fingerprint(plan: SelectedPlan): string {
  return JSON.stringify([
    plan.profileId, plan.roots,
    plan.selections.map(({ moduleId, implementationId }) => [moduleId, implementationId]),
    plan.bindings.map(({ consumerImplementationId, slotId, capabilityId, compatibility, providerImplementationIds }) =>
      [consumerImplementationId, slotId, capabilityId, compatibility.family, compatibility.familyVersion, compatibility.token, providerImplementationIds]),
  ]);
}

export function planKey(plan: SelectedPlan | undefined): string | undefined {
  return plan === undefined ? undefined : fingerprint(plan);
}

function indexRoots(
  side: RevisionSide, facts: SideFacts, modules: ReadonlyMap<string, ModuleCoverage>, gaps: Gap[],
) {
  const index = new Map<string, { readonly plan: SelectedPlan; readonly modules: readonly string[] }>();
  const coverage = distinct(facts.mapping.roots, root => root.id, subject => gaps.push({ code: "affected.root-duplicate", side, subject }));
  const expected = distinct(facts.expectedRoots, id => id, subject => gaps.push({ code: "affected.root-duplicate", side, subject }));
  if (expected.size === 0) {
    gaps.push({ code: "affected.root-scope-empty", side });
  }
  for (const root of new Set([...expected.keys(), ...coverage.keys()])) {
    if (!coverage.has(root) || !expected.has(root)) {
      gaps.push({ code: "affected.root-coverage-missing", side, subject: root });
    }
  }
  const snapshots = distinct(facts.snapshots, snapshot => snapshot.root,
    subject => gaps.push({ code: "affected.snapshot-duplicate", side, subject }));
  for (const root of new Set([...expected.keys(), ...snapshots.keys()])) {
    const snapshot = snapshots.get(root);
    const verified = snapshot?.verified;
    const fresh = snapshot?.fresh;
    if (!expected.has(root) || verified?.kind !== "verified" || !verified.checks.includes("composition-replay")) {
      gaps.push({ code: "affected.snapshot-unverified", side, subject: root });
      continue;
    }
    if (fresh?.revision !== facts.revision || fresh.plan.profileId !== root || fingerprint(fresh.plan) !== fingerprint(verified.plan)) {
      gaps.push({ code: "affected.snapshot-not-fresh", side, subject: root });
      continue;
    }
    const plan = verified.plan;
    const owners = new Set(plan.selections.map(({ moduleId }) => moduleId));
    if (plan.roots.length === 0 || plan.roots.some(module => !owners.has(module))) {
      gaps.push({ code: "affected.snapshot-root-unknown", side, subject: root });
    }
    for (const module of owners) {
      if (!modules.has(module)) {
        gaps.push({ code: "affected.binding-owner-unknown", side, subject: module });
      }
    }
    index.set(root, { plan, modules: [...owners] });
  }
  return { index, coverage, expected };
}

export function indexSide(side: RevisionSide, facts: SideFacts, knownChecks: ReadonlySet<string>, gaps: Gap[]) {
  const gap = (code: string, subject?: string, path?: string) =>
    gaps.push({ code, side, ...(subject === undefined ? {} : { subject }), ...(path === undefined ? {} : { path }) });
  if (!facts.mapping.complete) {
    gap("affected.mapping-incomplete");
  }
  const files = distinct(facts.mapping.files, row => row.path, path => gap("affected.file-owner-conflict", undefined, path));
  const modules = distinct(facts.mapping.modules, owner => owner.id, owner => gap("affected.module-duplicate", owner));
  const reverse = new Map<string, Edge[]>();
  const providers = new Map<string, Edge[]>();
  const scopes = new Map<string, Edge[]>();
  const reachable = new Map<string, string[]>();
  const roots = indexRoots(side, facts, modules, gaps);

  const checkId = (id: string) => {
    if (!knownChecks.has(id)) gap("affected.check-unknown", id);
  };
  if (facts.mapping.sourceChecks.length === 0) gap("affected.source-checks-missing");
  for (const id of facts.mapping.sourceChecks) checkId(id);
  for (const { wiring, smoke } of roots.coverage.values()) {
    checkId(wiring);
    checkId(smoke);
  }
  for (const owner of modules.values()) {
    if (owner.tests.length === 0) gap("affected.module-tests-missing", owner.id);
    for (const id of [...owner.tests, ...owner.behavior, ...owner.suites, ...owner.typeProbes, ...owner.lifetime]) checkId(id);
    for (const root of owner.roots) {
      if (!roots.expected.has(root)) gap("affected.module-root-unknown", root);
      append(reachable, owner.id, root);
    }
    for (const target of owner.scopesDependingOn) {
      if (!modules.has(target)) gap("affected.scope-owner-unknown", target);
      append(scopes, owner.id, { module: target, evidence: { kind: "scope", side, from: owner.id, to: target } });
    }
  }
  for (const { path, owner } of files.values()) {
    if (!portablePath(path) || !modules.has(owner)) gap("affected.file-owner-unknown", owner, path);
  }
  const source = facts.source;
  if (source === undefined || source.revision !== facts.revision) {
    gap("affected.source-not-current");
  } else {
    if (!source.coverage.source || !source.coverage.exports || !source.coverage.layout) gap("affected.source-incomplete");
    for (const { issue } of source.observation.findings) gaps.push({ ...issue, side });
    const observed = distinct(source.records.files, file => file, path => gap("affected.source-file-duplicate", undefined, path));
    for (const file of observed.keys()) {
      if (!files.has(file)) gap("affected.source-owner-unknown", undefined, file);
    }
    for (const file of files.values()) {
      if (file.role !== "global" && !observed.has(file.path)) {
        gap("affected.mapped-file-unobserved", file.owner, file.path);
      }
    }
    for (const edge of source.records.imports) {
      const from = files.get(edge.from);
      const to = files.get(edge.to);
      if (from === undefined || to === undefined || !observed.has(edge.from) || !observed.has(edge.to)) {
        gap("affected.source-edge-unmapped", edge.to, edge.from);
      } else {
        const evidence = { kind: "source", side, edge } as const;
        append(reverse, to.owner, { module: from.owner, evidence });
        append(providers, from.owner, { module: to.owner, evidence });
      }
    }
  }
  for (const [root, { plan, modules: selected }] of roots.index) {
    for (const module of selected) append(reachable, module, root);
    const implementation = distinct(plan.selections, row => row.implementationId,
      key => gap("affected.binding-implementation-conflict", key));
    for (const row of plan.bindings) {
      const consumer = implementation.get(row.consumerImplementationId)?.moduleId;
      if (consumer === undefined) {
        gap("affected.binding-implementation-unknown", row.slotId);
        continue;
      }
      for (const providerId of row.providerImplementationIds) {
        const provider = implementation.get(providerId)?.moduleId;
        if (provider === undefined) {
          gap("affected.binding-implementation-unknown", row.slotId);
        } else {
          const evidence = { kind: "binding", side, root, provider, consumer, capability: row.capabilityId, slot: row.slotId } as const;
          append(reverse, provider, { module: consumer, evidence });
          append(providers, consumer, { module: provider, evidence });
        }
      }
    }
  }
  return { files, modules, reverse, providers, scopes, reachable, roots, sourceChecks: facts.mapping.sourceChecks };
}
