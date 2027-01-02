import semver from "semver";
import type { Finding, SharedIdentity } from "./contracts.js";

export type RangeCheck = "satisfied" | "mismatch" | "locator" | "unknown";

export function checkRange(version: string, range: string): RangeCheck {
  if (semver.valid(version) === null) {return "unknown";}
  if (/^(?:file|link):/u.test(range)) {return "locator";}
  const parsed = semver.validRange(range);
  if (parsed === null) {return "unknown";}
  return semver.satisfies(version, parsed) ? "satisfied" : "mismatch";
}

export interface IdentityEdge {
  readonly importer: string;
  readonly from: string;
  readonly name: string;
  readonly version: string;
  readonly physical: string;
  readonly entry: string;
  readonly instance: number;
  readonly kind: "peer" | "dependency";
  readonly range: string;
  readonly chain: readonly string[];
}

export function checkIdentities(requirements: readonly SharedIdentity[], edges: readonly IdentityEdge[]): Finding[] {
  const findings: Finding[] = [];
  for (const requirement of requirements) {
    const parties = requirement.importers.map(importer => {
      const candidates = new Map<string, IdentityEdge>();
      for (const edge of edges) {
        if (edge.importer === importer && edge.name === requirement.package) {
          candidates.set(edge.from + "\0" + edge.instance, edge);
        }
      }
      return candidates.size === 1 ? candidates.values().next().value : undefined;
    });
    const [first, second] = parties;
    if (first === undefined || second === undefined) {
      findings.push({
        status: "incomplete",
        issue: {
          code: "graph.shared-identity-participant-unknown", subject: requirement.package,
          details: { importers: requirement.importers, observed: parties.flatMap(edge => edge ? [{ ...edge }] : []) },
        },
      });
    } else if (first.instance !== second.instance) {
      findings.push({
        status: "failed",
        issue: {
          code: "graph.shared-identity-diverged", subject: requirement.package,
          details: { importers: requirement.importers, instances: [{ ...first }, { ...second }] },
        },
      });
    }
  }
  return findings;
}
