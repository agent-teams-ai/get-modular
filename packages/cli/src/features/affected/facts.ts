import type { JsonValue, Observation } from "../../contracts.js";

export type RevisionSide = "base" | "head";
export type FileRole = "private" | "public" | "lifetime" | "global";

export type Change =
  | { readonly kind: "added"; readonly path: string }
  | { readonly kind: "deleted"; readonly path: string }
  | { readonly kind: "modified"; readonly path: string }
  | { readonly kind: "renamed"; readonly from: string; readonly to: string };

export interface SourceEdge {
  readonly from: string;
  readonly to: string;
  readonly mode: "type" | "value";
}

/** Structural projection of F2's mapModuleLayout result. F2 owns source coverage and resolution. */
export interface FoundationFacts {
  readonly revision: string;
  readonly records: { readonly files: readonly string[]; readonly imports: readonly SourceEdge[] };
  readonly coverage: { readonly source: boolean; readonly exports: boolean; readonly layout: boolean };
  readonly observation: Observation;
}

/** Data projection of the D4 replay; the selector reads no project code. */
export interface SelectedPlan {
  readonly profileId: string;
  readonly roots: readonly string[];
  readonly selections: readonly { readonly moduleId: string; readonly implementationId: string }[];
  readonly bindings: readonly {
    readonly consumerImplementationId: string;
    readonly providerImplementationIds: readonly string[];
    readonly slotId: string;
    readonly capabilityId: string;
    readonly compatibility: { readonly family: string; readonly familyVersion: number; readonly token: string };
  }[];
}

export interface RootSnapshot {
  readonly root: string;
  readonly verified?: { readonly kind: "verified"; readonly plan: SelectedPlan; readonly checks: readonly string[] };
  /** Independent capture by the trusted D4 exporter in the exact source checkout. */
  readonly fresh?: { readonly revision: string; readonly plan: SelectedPlan };
}

export interface ModuleCoverage {
  readonly id: string;
  readonly tests: readonly string[];
  readonly behavior: readonly string[];
  readonly suites: readonly string[];
  readonly typeProbes: readonly string[];
  readonly lifetime: readonly string[];
  readonly scopesDependingOn: readonly string[];
  /** Declared root reachability for source owners outside a selected GM graph. */
  readonly roots: readonly string[];
}

export interface SideFacts {
  readonly revision: string;
  readonly source?: FoundationFacts;
  readonly expectedRoots: readonly string[];
  readonly snapshots: readonly RootSnapshot[];
  readonly mapping: {
    readonly complete: boolean;
    readonly files: readonly { readonly path: string; readonly owner: string; readonly role?: FileRole }[];
    readonly modules: readonly ModuleCoverage[];
    readonly roots: readonly { readonly id: string; readonly smoke: string; readonly wiring: string }[];
    readonly sourceChecks: readonly string[];
  };
}

interface CheckBinding {
  readonly id: string;
  readonly script: string;
}

/** The approval roster is independent of the scripts observed in the checkout under selection. */
export interface CheckCatalog {
  readonly pin: string;
  readonly observedPin: string;
  readonly approved: readonly (CheckBinding & { readonly command: string })[];
  readonly required: readonly CheckBinding[];
  readonly observedScripts: Readonly<Record<string, string>>;
  readonly fullScopePaths: readonly string[];
}

export interface SelectionInput {
  readonly diff: { readonly base: string; readonly head: string; readonly complete: boolean; readonly changes: readonly Change[] };
  readonly base: SideFacts;
  readonly head: SideFacts;
  readonly checks: CheckCatalog;
}

export type Evidence =
  | { readonly kind: "file"; readonly side: RevisionSide; readonly path: string; readonly module: string }
  | { readonly kind: "source"; readonly side: RevisionSide; readonly edge: SourceEdge }
  | { readonly kind: "binding"; readonly side: RevisionSide; readonly root: string; readonly provider: string;
      readonly consumer: string; readonly capability: string; readonly slot: string }
  | { readonly kind: "scope"; readonly side: RevisionSide; readonly from: string; readonly to: string }
  | { readonly kind: "root"; readonly root: string }
  | { readonly kind: "selection-change"; readonly root: string }
  | { readonly kind: "full"; readonly reason: string };

export interface Gap {
  readonly code: string;
  readonly side?: RevisionSide;
  readonly path?: string;
  readonly subject?: string;
  readonly details?: Readonly<Record<string, JsonValue>>;
}

export interface Selection {
  readonly status: "complete" | "incomplete";
  readonly mandatoryExitCode: 0 | 2;
  readonly scope: "affected" | "full";
  readonly base: string;
  readonly head: string;
  readonly selected: readonly {
    readonly id: string;
    readonly script: string | null;
    readonly command: string | null;
    readonly witness: readonly Evidence[];
  }[];
  readonly excluded: readonly { readonly id: string; readonly reason: "unaffected" }[];
  readonly gaps: readonly Gap[];
}
