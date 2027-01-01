import type { Observation } from "./contracts.ts";
import { readVerifiedSnapshot } from "./read-snapshot.ts";

/** Checks one snapshot's internal consistency, not its provenance or runtime. */
export async function checkSnapshot(path: string): Promise<Observation> {
  const checked = await readVerifiedSnapshot(path);
  if (checked.kind === "refused") return { checks: checked.checks, findings: [checked.finding] };
  return {
    checks: checked.checks,
    findings: [],
    data: { assurance: "self-consistency", origin: "unknown", runtime: "unobserved" },
  };
}
