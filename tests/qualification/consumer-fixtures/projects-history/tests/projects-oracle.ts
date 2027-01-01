import assert from "node:assert/strict";
import type { projectsClient } from "./projects-client.ts";

/** Shared TEST oracle for a fresh p1/Seed/r0 in every Host mode. */
export async function assertProjectsParity(client: ReturnType<typeof projectsClient>, signal: AbortSignal) {
  const options = { signal };
  const expected = { kind: "found", projectId: "p1", revision: 1,
    entries: [{ projectId: "p1", previousName: "Seed", name: "First", revision: 1 }] };
  assert.deepEqual(await client.rename({ projectId: "p1", name: "First", expectedRevision: 0 }, options),
    { kind: "applied", revision: 1 });
  assert.deepEqual(await client.history({ projectId: "p1" }, options), expected);
  assert.deepEqual(await client.rename({ projectId: "p1", name: "Stale", expectedRevision: 0 }, options),
    { kind: "rejected", reason: "revision-conflict" });
  assert.deepEqual(await client.rename({ projectId: "p1", name: "First", expectedRevision: 1 }, options),
    { kind: "unchanged", revision: 1 });
  assert.deepEqual(await client.rename({ projectId: "p1", name: " ", expectedRevision: 1 }, options),
    { kind: "rejected", reason: "invalid-name" });
  assert.deepEqual(await client.history({ projectId: "p1" }, options), expected);
  return expected;
}
