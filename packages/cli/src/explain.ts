import { resolve } from "node:path";
import type { CompositionPlan, ModuleDeclaration } from "@get-modular/core";
import type { Observation } from "./contracts.js";
import type { ExplainRequest, SnapshotRequest } from "./explain-request.js";
import { readVerifiedSnapshot } from "./read-snapshot.js";
import { explainFailure } from "./explain-failure.js";

type Row = CompositionPlan["bindings"][number];
type Backlink = { readonly consumerImplementationId: string; readonly slotId: string };
type Common = {
  readonly profileId: string;
  readonly implementationId: string;
  readonly assurance: "self-consistency";
  readonly origin: "unknown";
};
type Explanation = Common & (
  | {
    readonly kind: "slot"; readonly slotId: string; readonly capabilityId: string; readonly token: string;
    readonly cardinality: ModuleDeclaration["slots"][number]["cardinality"];
    readonly providerImplementationIds: readonly string[]; readonly pathFromRoot: readonly string[];
  }
  | { readonly kind: "reverse"; readonly directClients: readonly Backlink[]; readonly roots: readonly string[] }
);
type ExplanationObservation = Omit<Observation, "data"> & { readonly data?: Explanation };

function add<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const existing = map.get(key);
  if (existing === undefined) {map.set(key, [value]);}
  else {existing.push(value);}
}

function reachable(seeds: readonly string[], successors: (id: string) => Iterable<string>): Map<string, string | undefined> {
  const predecessor = new Map<string, string | undefined>();
  for (const seed of seeds) {predecessor.set(seed, undefined);}
  const queue = [...seeds];
  for (const current of queue) {
    for (const next of successors(current)) {
      if (predecessor.has(next)) {continue;}
      predecessor.set(next, current);
      queue.push(next);
    }
  }
  return predecessor;
}

function pathTo(target: string, predecessor: ReadonlyMap<string, string | undefined>): readonly string[] {
  const path = [];
  for (let current: string | undefined = target; current !== undefined; current = predecessor.get(current)) {path.push(current);}
  return path.toReversed();
}

async function explainSnapshot(request: SnapshotRequest, cwd: string): Promise<ExplanationObservation> {
  const snapshot = await readVerifiedSnapshot(resolve(cwd, request.snapshot));
  if (snapshot.kind === "refused") {return { checks: snapshot.checks, findings: [snapshot.finding] };}

  const { plan, declarations, checks } = snapshot;
  const { implementation, target } = request;
  const declaration = declarations.find(row => row.implementationId === implementation);
  if (declaration === undefined) {
    return { checks, findings: [{ status: "failed", issue: { code: "explain.implementation-not-selected" } }] };
  }

  const selected = new Map(plan.selections.map(({ moduleId, implementationId }) => [moduleId, implementationId]));
  const roots = plan.roots.map(id => selected.get(id)).filter(id => id !== undefined);
  const direct = new Map<string, Row[]>();
  const reverse = new Map<string, Backlink[]>();
  for (const row of plan.bindings) {
    const { consumerImplementationId, slotId, providerImplementationIds } = row;
    add(direct, consumerImplementationId, row);
    for (const provider of providerImplementationIds) {add(reverse, provider, { consumerImplementationId, slotId });}
  }
  const common = { profileId: plan.profileId, implementationId: implementation, assurance: "self-consistency", origin: "unknown" } as const;

  if (target.kind === "reverse") {
    const clients = reverse.get(implementation) ?? [];
    const upstream = reachable([implementation], id => (reverse.get(id) ?? []).map(row => row.consumerImplementationId));
    return { checks, findings: [], data: {
      ...common, kind: "reverse", directClients: clients, roots: roots.filter(root => upstream.has(root)),
    } };
  }
  const row = direct.get(implementation)?.find(item => item.slotId === target.slot);
  const slot = declaration.slots.find(item => item.slotId === target.slot);
  if (row === undefined || slot === undefined) {
    return { checks, findings: [{ status: "failed", issue: { code: "explain.slot-not-declared" } }] };
  }
  const downstream = reachable(roots, id => (direct.get(id) ?? []).flatMap(item => item.providerImplementationIds));
  return { checks, findings: [], data: {
    ...common, kind: "slot", slotId: row.slotId, capabilityId: row.capabilityId, token: row.compatibility.token,
    cardinality: slot.cardinality, providerImplementationIds: row.providerImplementationIds, pathFromRoot: pathTo(implementation, downstream),
  } };
}

function explainText(data: Explanation): string {
  const prefix = [`Profile: ${data.profileId}`, "Verified: snapshot self-consistency.",
    "Build and origin: unverified. Runtime: unobserved."];
  const lines = data.kind === "slot"
    ? [
      `Consumer: ${data.implementationId}`,
      `Slot: ${data.slotId} (${data.cardinality.kind})`,
      `Contract: ${data.capabilityId} (${data.token})`,
      `Providers: ${data.providerImplementationIds.length === 0 ? "none" : data.providerImplementationIds.join(", ")}`,
      `Shortest path from a root: ${data.pathFromRoot.join(" -> ")}`,
    ]
    : [
      `Provider: ${data.implementationId}`,
      `Direct clients: ${data.directClients.length === 0 ? "none" : data.directClients.map(row => `${row.consumerImplementationId} via ${row.slotId}`).join(", ")}`,
      `Reachable roots: ${data.roots.length === 0 ? "none" : data.roots.join(", ")}`,
    ];
  return [...prefix, ...lines].join("\n") + "\n";
}

export async function executeExplain(
  request: ExplainRequest, cwd: string,
): Promise<{ readonly observation: Observation; readonly text?: string }> {
  if ("failure" in request) {return explainFailure(resolve(cwd, request.failure));}
  const observation = await explainSnapshot(request, cwd);
  return { observation, ...(observation.data === undefined ? {} : { text: explainText(observation.data) }) };
}
