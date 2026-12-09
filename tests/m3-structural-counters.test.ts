import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { verifyM3StructuralCounterRow, verifyM3StructuralCounters, type CounterVerificationBinding } from "./qualification/m3-structural-counters.ts";

// Small transport controls, not replacement executions of the archived Core.
// The producer's actual direct/generated package executions are the M3 gate.
const graph = { id: "graph/branching-transitive-multi-root/identity", component: "graph",
  owningLimits: { selections: 4096, graphEdges: 262144, graphDepth: 2048 }, actual: {
    cycles: [], dependencyOrder: ["x/db-i", "x/api-i", "x/log-i", "x/app-i", "x/solo-i"], residualDepth: 3,
    rootClosure: ["x/api-i", "x/app-i", "x/db-i", "x/log-i", "x/solo-i"], statistics: {
      selectedNodes: 5, validEdgeOccurrences: 3, adjacencyEdges: 3, sccEdgeVisits: 6, depthEdgeVisits: 6,
      closureEdgeVisits: 3, peakTraversalFrames: 3, peakReady: 3, readyComparisons: 6 } } };
const diagnostic = { id: "diagnostics/diagnostic-cap-is-not-truncated/ascending", component: "diagnostics",
  owningLimits: { diagnostics: 256, maximumOmitted: 262144 }, actual: {
    diagnostics: Array.from({ length: 256 }, (_, index) => ({ code: "profile.unknown-root", phase: "profile", path: [],
      coordinate: { moduleId: `example/candidate-${String(index).padStart(6, "0")}` }, details: { reason: "unknown" } })),
    statistics: { retainedCount: 256, peakRetained: 256, comparisons: 3032, saturatedFailureCount: 256, failureCountSaturated: false } } };
const object = { id: "object/oversized-sparse", component: "object-resource",
  owningLimits: { jsonValueOccurrences: 2097152, aggregateStringBytes: 8388608, jsonDepth: 32 }, actual: [{
    scan: { jsonDepth: 1, nonPlainValue: false, stoppedBy: "jsonValueOccurrences" },
    statistics: { jsonValueOccurrences: 2097153, aggregateStringBytes: 0, peakOpenContainers: 0, ownKeyVisits: 0, arrayIndexCodeUnits: 0 } }] };
const source = "[".repeat(31) + '{"kind":0,"kind":1}' + "]".repeat(31);
const raw = { id: "raw/profile/depth-32", component: "raw-replay",
  owningLimits: { jsonDepth: 32, jsonValueOccurrences: 2097152, aggregateStringBytes: 8388608, localPathCapacity: 31 }, actual: {
    scan: { decoded: false, invalidJson: false, duplicateKey: true, stoppedBy: null, valueOccurrences: 34, stringBytes: 8, maximumDepth: 32 },
    observedEnd: 81, boundaryCalls: 1, preflightReads: 72, replayReads: 1280, replayByteWork: 1612, inputBytes: 81,
    inputSha256: createHash("sha256").update(source).digest("hex"), physical: [[...Array(31).fill(0), "kind"]], paths: [Array(31).fill(0)],
    statistics: { tokenVisits: 1280, arrayCursorSteps: 31, peakGroupDepth: 32, peakLiveSpans: 1, peakLiveCursors: 1 } } };

test("closed counter rows accept complete finite transport controls", async () => {
  for (const row of [graph, diagnostic, object, raw]) await verifyM3StructuralCounterRow(row);
});
const controls: readonly (readonly [string, () => unknown])[] = [
  ["zero graph census", () => { const row = structuredClone(graph); for (const key of Object.keys(row.actual.statistics) as (keyof typeof row.actual.statistics)[]) row.actual.statistics[key] = 0; return row; }],
  ["wrong exact graph edge visits", () => { const row = structuredClone(graph); row.actual.statistics.sccEdgeVisits = 5; return row; }],
  ["superlinear ready work", () => { const row = structuredClone(graph); row.actual.statistics.readyComparisons = 100000; return row; }],
  ["collector allocation overflow", () => { const row = structuredClone(diagnostic); row.actual.statistics.peakRetained = 257; return row; }],
  ["collector operation overflow", () => { const row = structuredClone(diagnostic); row.actual.statistics.comparisons = 100000; return row; }],
  ["reflection after rejected sparse length", () => { const row = structuredClone(object); row.actual[0]!.statistics.ownKeyVisits = 1; return row; }],
  ["missing complete object scan", () => { const row = structuredClone(object); delete (row.actual[0]!.scan as Partial<typeof object.actual[number]["scan"]>).nonPlainValue; return row; }],
  ["subject-invented raw census", () => { const row = structuredClone(raw); row.actual.scan.valueOccurrences = 0; return row; }],
  ["invented preflight work allowance", () => { const row = structuredClone(raw); row.actual.preflightReads = 100000; return row; }],
  ["raw retained allocation overflow", () => { const row = structuredClone(raw); row.actual.statistics.peakLiveSpans = 36; return row; }],
  ["missing raw callback result", () => { const row = structuredClone(raw); row.actual.physical = []; return row; }],
  ["changed path capacity", () => { const row = structuredClone(raw); row.owningLimits.localPathCapacity = 32; return row; }],
  ["unknown world", () => ({ ...raw, id: "raw/profile/not-an-accepted-world" })],
];
for (const [name, mutate] of controls) test(`counter verifier rejects ${name}`, async () => {
  await assert.rejects(verifyM3StructuralCounterRow(mutate()));
});

test("complete counter envelope binds source, runtime, archive and the whole ordered inventory", async () => {
  const modulePaths = ["composition-semantics/selected-graph.js", "diagnostics/internal.js", "canonicalization/owned-jcs/factory.js",
    "input-admission/object-resource-meter.js", "input-admission/raw-document.js", "input-admission/raw-duplicate-replay.js",
    "raw-scanner/owned-iterative/scanner.js", "input-admission/resource-limits.js"];
  const inventory = ["package.json", ...modulePaths.map(path => "dist/features/" + path)].sort()
    .map(path => ({ path, size: 1, mode: 0o644, sha256: "a".repeat(64) }));
  const binding: CounterVerificationBinding = { assembly: "generated", sourceCommit: "1".repeat(40), runnerCommit: "2".repeat(40),
    archiveIdentity: { sha256: "3".repeat(64), integrity: `sha512-${Buffer.alloc(64).toString("base64")}` }, archiveInventory: inventory,
    runtime: { nodeVersion: process.version, platform: process.platform, arch: process.arch } };
  const authorityFiles = await Promise.all(["architecture/qualification/v1/resource-profile-v2.json",
    "architecture/qualification/v1/resource-boundary-vectors.json", "architecture/qualification/v1/normalization-vectors.json"].map(async path => ({
    path, sha256: createHash("sha256").update(await readFile(new URL("../" + path, import.meta.url))).digest("hex") })));
  const envelope = { status: "observed", purpose: "diagnostic", claim: "not-claimed", scope: "private-component-structural-counters",
    assembly: binding.assembly, sourceCommit: binding.sourceCommit, runnerCommit: binding.runnerCommit, archiveIdentity: binding.archiveIdentity,
    runtime: binding.runtime, authorityFiles, closureBefore: inventory, closureAfter: inventory, rows: [] };
  await assert.rejects(verifyM3StructuralCounters({ ...envelope, sourceCommit: "4".repeat(40) }, binding), /sourceCommit/u);
  await assert.rejects(verifyM3StructuralCounters({ ...envelope, runtime: { ...binding.runtime, nodeVersion: "v0.0.0" } }, binding), /runtime/u);
  await assert.rejects(verifyM3StructuralCounters({ ...envelope, archiveIdentity: { ...binding.archiveIdentity, sha256: "5".repeat(64) } }, binding), /archiveIdentity/u);
  await assert.rejects(verifyM3StructuralCounters({ ...envelope, authorityFiles: authorityFiles.map((entry, index) =>
    index === 0 ? { ...entry, sha256: "b".repeat(64) } : entry) }, binding), /authorityFiles/u);
  await assert.rejects(verifyM3StructuralCounters({ ...envelope, closureBefore: inventory.map((entry, index) =>
    index === 0 ? { ...entry, sha256: "b".repeat(64) } : entry) }, binding), /closureBefore/u);
  await assert.rejects(verifyM3StructuralCounters({ ...envelope, closureAfter: inventory.map((entry, index) =>
    index === 0 ? { ...entry, sha256: "b".repeat(64) } : entry) }, binding), /closureAfter/u);
  await assert.rejects(verifyM3StructuralCounters(envelope, binding), /graph\/branching-transitive-multi-root/u);
});
