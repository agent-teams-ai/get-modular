// This entry defers the optional Foundation cohort until the user selects it.
export async function inspectFoundation(project) {
  return (await import("./adapters/foundation/inspect-foundation.ts")).inspectFoundation(project);
}
