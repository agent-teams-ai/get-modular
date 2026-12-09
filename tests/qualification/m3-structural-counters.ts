import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { findRepoRoot } from "./support/load-repo-json.mjs";

// Private component observations from original retained package bytes. These
// are not public-entry telemetry, runtime promotion, or hostile-code custody.
type RecordValue = Record<string, unknown>;
type Counts = Readonly<Record<string, number | boolean>>;
type Path = readonly (string | number)[];
type Edge = readonly [string, string];
type Assembly = "direct" | "generated";
export type ArchiveMember = { readonly path: string; readonly size: number; readonly mode: number; readonly sha256: string };
export type CounterRuntime = { readonly nodeVersion: string; readonly platform: string; readonly arch: string };
export type CounterBinding = {
  readonly assembly: Assembly;
  readonly sourceCommit: string;
  readonly runnerCommit: string;
  readonly archiveIdentity: { readonly sha256: string; readonly integrity: string };
  readonly archiveInventory: readonly ArchiveMember[];
};
export type CounterVerificationBinding = CounterBinding & { readonly runtime: CounterRuntime };
type CounterRow = { readonly id: string; readonly component: string; readonly owningLimits: Readonly<Record<string, number>>; readonly actual: unknown };
export type M3StructuralCounterEvidence = {
  readonly status: "observed";
  readonly purpose: "diagnostic";
  readonly claim: "not-claimed";
  readonly scope: "private-component-structural-counters";
  readonly assembly: Assembly;
  readonly sourceCommit: string;
  readonly runnerCommit: string;
  readonly archiveIdentity: CounterBinding["archiveIdentity"];
  readonly runtime: CounterRuntime;
  readonly authorityFiles: readonly { path: string; sha256: string }[];
  readonly closureBefore: readonly ArchiveMember[];
  readonly closureAfter: readonly ArchiveMember[];
  readonly rows: readonly CounterRow[];
};
type Token = { readonly kind: string; readonly start: number; readonly end: number };
type Cursor = { next(): Token; decodeString(token: Token): string };
type Scanner = { open(bytes: Uint8Array): Cursor };
type Subject = {
  graph(nodes: readonly string[], edges: readonly Edge[], roots: readonly string[]): RecordValue;
  collector(canonicalize: (value: unknown) => Uint8Array): { addUnique(value: RecordValue): void; finish(): readonly RecordValue[]; statistics(): Counts };
  canonicalize(value: unknown): Uint8Array;
  meter(): { scanDocument(value: unknown): RecordValue; statistics(): Counts };
  scan(bytes: Uint8Array, scanner: Scanner, budget: Readonly<Record<string, number>>, emit: (path: Path) => void,
    observer: { replayBoundary(end: number): void }): RecordValue;
  replay(bytes: Uint8Array, scanner: Scanner, end: number, kind: string, emit: (path: Path) => void): Counts;
  open(bytes: Uint8Array): Cursor;
  limits: Readonly<Record<string, number>>;
};
type World = Omit<CounterRow, "actual"> & { observe(subject: Subject): unknown; verify(actual: unknown): void };
type GraphVector = { name: string; declarations: readonly Edge[]; selected: readonly string[]; roots: readonly string[];
  expected: { Evalid: readonly (readonly [string, string, string])[]; Eadj: readonly Edge[];
    rootClosure: readonly string[]; cycles: readonly (readonly string[])[]; dependencyOrder: readonly string[] | null } };
type DiagnosticVector = { name: string; failureCount: number; permutationNames: readonly string[]; expectedRetainedIdSet: string;
  expectedTruncation: null | { omitted: number }; expectedSaturatedFailureCount: number; expectedFailureCountSaturated: boolean; expectedPeakRetained: number };
type Authorities = { limits: Record<string, number>; graph: readonly GraphVector[];
  diagnostics: { limit: number; maximumOmitted: number; candidateTemplate: { idPrefix: string; decimalWidth: number };
    permutations: readonly { name: string; kind: string; start?: number; stride?: number }[];
    cases: readonly DiagnosticVector[]; expectedRetainedIdSets: Record<string, readonly string[]> };
  files: readonly { path: string; sha256: string }[] };

const sha256 = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");
const authorityPaths = ["architecture/qualification/v1/resource-profile-v2.json",
  "architecture/qualification/v1/resource-boundary-vectors.json", "architecture/qualification/v1/normalization-vectors.json"] as const;
function record(value: unknown): RecordValue {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value), "counter record");
  return value as RecordValue;
}
function number(value: RecordValue, key: string): number {
  const observed = value[key];
  assert.ok(typeof observed === "number" && Number.isSafeInteger(observed) && observed >= 0, `counter ${key}`);
  return observed;
}
function defined<T>(value: T | undefined): T { assert.notEqual(value, undefined); return value as T; }
function keys(value: RecordValue, expected: readonly string[]): void { assert.deepEqual(Object.keys(value).sort(), [...expected].sort()); }
function stats(actual: unknown, names: readonly string[]): RecordValue {
  const result = record(actual); keys(result, names);
  for (const name of names) if (name !== "failureCountSaturated") number(result, name);
  return result;
}
async function authorities(): Promise<Authorities> {
  const root = findRepoRoot(import.meta.url);
  const bytes = await Promise.all(authorityPaths.map(path => readFile(join(root, path))));
  const profile = JSON.parse(defined(bytes[0]).toString()) as { limits: Record<string, number> };
  const boundary = JSON.parse(defined(bytes[1]).toString()) as { diagnosticCollector: Authorities["diagnostics"] };
  const normalization = JSON.parse(defined(bytes[2]).toString()) as { graphSemantics: { cases: readonly GraphVector[] } };
  return { limits: profile.limits, diagnostics: boundary.diagnosticCollector, graph: normalization.graphSemantics.cases,
    files: authorityPaths.map((path, index) => ({ path, sha256: sha256(defined(bytes[index])) })) };
}
const graphStatNames = ["selectedNodes", "validEdgeOccurrences", "adjacencyEdges", "sccEdgeVisits", "depthEdgeVisits",
  "closureEdgeVisits", "peakTraversalFrames", "peakReady", "readyComparisons"];
function graphWorld(id: string, nodes: readonly string[], edges: () => readonly Edge[], edgeCount: number, adjacencyCount: number,
  roots: readonly string[], expected: RecordValue, limits: Record<string, number>): World {
  return { id: `graph/${id}`, component: "graph", owningLimits: { selections: defined(limits.selections), graphEdges: defined(limits.graphEdges), graphDepth: defined(limits.graphDepth) },
    observe: subject => subject.graph(nodes, edges(), roots),
    verify: value => {
      const actual = record(value); keys(actual, ["cycles", "dependencyOrder", "residualDepth", "rootClosure", "statistics"]);
      for (const [key, expectedValue] of Object.entries(expected)) assert.deepEqual(actual[key], expectedValue, `${id}/${key}`);
      const s = stats(actual.statistics, graphStatNames);
      assert.equal(number(s, "selectedNodes"), nodes.length); assert.equal(number(s, "validEdgeOccurrences"), edgeCount);
      assert.equal(number(s, "adjacencyEdges"), adjacencyCount);
      assert.equal(number(s, "sccEdgeVisits"), 2 * adjacencyCount);
      assert.ok(number(s, "depthEdgeVisits") <= 2 * adjacencyCount);
      assert.ok(number(s, "closureEdgeVisits") <= adjacencyCount);
      assert.ok(number(s, "peakTraversalFrames") <= nodes.length); assert.ok(number(s, "peakReady") <= nodes.length);
      assert.ok(number(s, "readyComparisons") <= 4 * nodes.length * Math.ceil(Math.log2(nodes.length + 1)));
      assert.ok(number(actual, "residualDepth") <= defined(limits.graphDepth) + 1);
    } };
}
function candidate(index: number, authority: Authorities["diagnostics"]): RecordValue {
  const id = `${authority.candidateTemplate.idPrefix}${String(index).padStart(authority.candidateTemplate.decimalWidth, "0")}`;
  return { code: "profile.unknown-root", phase: "profile", path: [], coordinate: { moduleId: `example/${id}` }, details: { reason: "unknown" } };
}
function pathSet(paths: unknown): string[] { assert.ok(Array.isArray(paths)); return paths.map(path => JSON.stringify(path)).sort(); }
function rawObservation(subject: Subject, source: string, kind: string, limits: Record<string, number>): RecordValue {
  const bytes = new TextEncoder().encode(source), originalHash = sha256(bytes);
  const physical: Path[] = [], paths: Path[] = [];
  let observedEnd = -1, boundaryCalls = 0, preflightReads = 0, replayReads = 0, replayByteWork = 0;
  const scan = subject.scan(bytes, { open: view => {
    const cursor = subject.open(view);
    return { next: () => { preflightReads++; return cursor.next(); }, decodeString: token => cursor.decodeString(token) };
  } }, { valuesRemaining: defined(limits.jsonValueOccurrences), stringBytesRemaining: defined(limits.aggregateStringBytes) },
  path => physical.push([...path]), { replayBoundary: end => { boundaryCalls++; observedEnd = end; } });
  assert.equal(boundaryCalls, 1); assert.ok(observedEnd >= 0 && observedEnd <= bytes.length);
  const statistics = subject.replay(bytes, { open: view => {
    assert.equal(view.buffer, bytes.buffer); assert.ok(view.byteOffset >= bytes.byteOffset);
    assert.ok(view.byteOffset + view.byteLength <= bytes.byteOffset + observedEnd);
    const cursor = subject.open(view); let previousEnd = 0;
    return { next: () => { replayReads++; const token = cursor.next(); replayByteWork += token.end - previousEnd; previousEnd = token.end; return token; },
      decodeString: token => { replayByteWork += token.end - token.start; return cursor.decodeString(token); } };
  } }, observedEnd, kind, path => paths.push([...path]));
  assert.equal(sha256(bytes), originalHash);
  return { scan, observedEnd, boundaryCalls, preflightReads, replayReads, replayByteWork, inputBytes: bytes.length,
    inputSha256: originalHash, physical, paths, statistics };
}
function rawWorld(id: string, source: string, kind: string, expectedPaths: readonly Path[], maximumDepth: number,
  census: { values: number; strings: number; tokens: number; physical: readonly Path[] },
  specific: Readonly<Record<string, number>>, limits: Record<string, number>): World {
  const capacity = kind === "declaration" ? 30 : 31;
  return { id: `raw/${kind}/${id}`, component: "raw-replay", owningLimits: { jsonDepth: defined(limits.jsonDepth),
    jsonValueOccurrences: defined(limits.jsonValueOccurrences), aggregateStringBytes: defined(limits.aggregateStringBytes), localPathCapacity: capacity },
    observe: subject => rawObservation(subject, source, kind, limits),
    verify: value => {
      const actual = record(value), scan = record(actual.scan);
      keys(actual, ["scan", "observedEnd", "boundaryCalls", "preflightReads", "replayReads", "replayByteWork", "inputBytes", "inputSha256", "physical", "paths", "statistics"]);
      assert.equal(actual.inputSha256, sha256(source)); assert.equal(number(actual, "inputBytes"), Buffer.byteLength(source));
      assert.equal(number(actual, "boundaryCalls"), 1); assert.equal(number(actual, "observedEnd"), Buffer.byteLength(source));
      // Input occurrence/string/token counts come from each closed recipe,
      // never from the subject's own census or a second JSON parser.
      assert.deepEqual(scan, { decoded: false, invalidJson: false, duplicateKey: true, stoppedBy: null,
        valueOccurrences: census.values, stringBytes: census.strings, maximumDepth });
      assert.deepEqual(pathSet(actual.paths), pathSet(expectedPaths)); assert.deepEqual(pathSet(actual.physical), pathSet(census.physical));
      const s = stats(actual.statistics, ["tokenVisits", "arrayCursorSteps", "peakGroupDepth", "peakLiveSpans", "peakLiveCursors"]);
      const factor = 2 * (Math.min(maximumDepth, capacity) + 1);
      assert.equal(number(actual, "preflightReads"), census.tokens); assert.ok(number(actual, "replayReads") > 0);
      assert.equal(number(s, "tokenVisits"), number(actual, "replayReads"));
      assert.ok(number(s, "tokenVisits") <= factor * number(actual, "preflightReads") + 32);
      assert.ok(number(actual, "replayByteWork") <= factor * Math.max(1, number(actual, "observedEnd")));
      assert.ok(number(s, "arrayCursorSteps") <= census.values);
      assert.ok(number(s, "peakGroupDepth") <= Math.min(maximumDepth + 1, capacity + 1));
      assert.ok(number(s, "peakLiveSpans") <= census.values + 1);
      assert.ok(number(s, "peakLiveCursors") <= census.values + 1);
      for (const [key, limit] of Object.entries(specific)) {
        if (key === "arrayCursorSteps" || key === "peakGroupDepth") assert.equal(number(s, key), limit);
        else assert.ok(number(s, key) <= limit, `${id}/${key}`);
      }
    } };
}
function worlds(authority: Authorities): World[] {
  const { limits, diagnostics } = authority, result: World[] = [];
  // These are the independently supplied Evalid/Eadj projections used by the
  // existing graph counter tests, not a declaration/binding validator.
  for (const fixture of authority.graph) {
    const edges: Edge[] = fixture.expected.Evalid.map(([consumer, , provider]) => [provider, consumer]);
    assert.deepEqual([...new Set(edges.map(edge => JSON.stringify(edge)))].sort(), fixture.expected.Eadj.map(edge => JSON.stringify(edge)).sort());
    assert.ok(edges.every(edge => edge.every(id => fixture.selected.includes(id))));
    const roots = fixture.roots.map(module => defined(fixture.declarations.find(([id, implementation]) => id === module && fixture.selected.includes(implementation)))[1]);
    const expected: RecordValue = { cycles: fixture.expected.cycles, rootClosure: fixture.expected.rootClosure };
    if (fixture.expected.dependencyOrder !== null) expected.dependencyOrder = fixture.expected.dependencyOrder;
    for (const [name, reorder] of [["identity", (values: readonly string[]) => [...values]], ["reverse", (values: readonly string[]) => [...values].reverse()],
      ["rotate", (values: readonly string[]) => values.length ? [...values.slice(1), defined(values[0])] : []]] as const) {
      result.push(graphWorld(`${fixture.name}/${name}`, reorder(fixture.selected), () => name === "reverse" ? [...edges].reverse()
        : name === "rotate" && edges.length ? [...edges.slice(1), defined(edges[0])] : edges,
        edges.length, fixture.expected.Eadj.length, reorder(roots), expected, limits));
    }
  }
  const providers = Array.from({ length: 512 }, (_, i) => `x/p${String(i).padStart(4, "0")}`);
  const consumers = Array.from({ length: 512 }, (_, i) => `x/c${String(i).padStart(4, "0")}`);
  assert.equal(providers.length * consumers.length, limits.graphEdges);
  result.push(graphWorld("full-edge-boundary", [...consumers, ...providers], () => providers.flatMap(provider => consumers.map(consumer => [provider, consumer] as const)),
    defined(limits.graphEdges), defined(limits.graphEdges), consumers,
    { cycles: [], dependencyOrder: [...providers, ...consumers], residualDepth: 2, rootClosure: [...consumers, ...providers] }, limits));
  const nodes = Array.from({ length: defined(limits.selections) }, (_, i) => `x/n${String(i).padStart(4, "0")}`);
  const chain: Edge[] = nodes.slice(1).map((consumer, index) => [defined(nodes[index]), consumer]);
  result.push(graphWorld("full-chain", nodes, () => chain, chain.length, chain.length, [defined(nodes.at(-1))],
    { cycles: [], dependencyOrder: nodes, residualDepth: defined(limits.graphDepth) + 1, rootClosure: nodes }, limits));
  result.push(graphWorld("full-cycle", nodes, () => [...chain, [defined(nodes.at(-1)), defined(nodes[0])]], nodes.length, nodes.length, [defined(nodes[0])],
    { cycles: [nodes], dependencyOrder: null, residualDepth: 0, rootClosure: nodes }, limits));

  assert.equal(diagnostics.limit, limits.diagnostics);
  for (const vector of diagnostics.cases) for (const permutationName of vector.permutationNames) {
    const permutation = defined(diagnostics.permutations.find(item => item.name === permutationName));
    const expected = defined(diagnostics.expectedRetainedIdSets[vector.expectedRetainedIdSet]).map(id => ({ code: "profile.unknown-root", phase: "profile", path: [],
      coordinate: { moduleId: `example/${id}` }, details: { reason: "unknown" } }));
    const expectedDiagnostics: RecordValue[] = [...expected];
    if (vector.expectedTruncation !== null) expectedDiagnostics.push({ code: "diagnostics.truncated", phase: "output", path: [], coordinate: {}, details: vector.expectedTruncation });
    result.push({ id: `diagnostics/${vector.name}/${permutationName}`, component: "diagnostics", owningLimits: { diagnostics: diagnostics.limit, maximumOmitted: diagnostics.maximumOmitted },
      observe: subject => {
        const collector = subject.collector(subject.canonicalize);
        for (let offset = 0; offset < vector.failureCount; offset++) {
          const index = permutation.kind === "ascending" ? offset : permutation.kind === "reverse" ? vector.failureCount - 1 - offset
            : (defined(permutation.start) + offset * defined(permutation.stride)) % vector.failureCount;
          collector.addUnique(candidate(index, diagnostics));
        }
        return { diagnostics: collector.finish(), statistics: collector.statistics() };
      }, verify: value => {
        const actual = record(value); keys(actual, ["diagnostics", "statistics"]); assert.deepEqual(actual.diagnostics, expectedDiagnostics);
        const s = stats(actual.statistics, ["retainedCount", "peakRetained", "comparisons", "saturatedFailureCount", "failureCountSaturated"]);
        assert.equal(number(s, "peakRetained"), vector.expectedPeakRetained); assert.equal(number(s, "saturatedFailureCount"), vector.expectedSaturatedFailureCount);
        assert.equal(s.failureCountSaturated, vector.expectedFailureCountSaturated); assert.ok(number(s, "retainedCount") <= diagnostics.limit);
        assert.ok(number(s, "comparisons") <= vector.failureCount * 20 + diagnostics.limit * 16);
      } });
  }
  const objectStats = ["jsonValueOccurrences", "aggregateStringBytes", "peakOpenContainers", "ownKeyVisits", "arrayIndexCodeUnits"];
  const objectWorld = (id: string, build: () => readonly unknown[], check: (samples: readonly RecordValue[]) => void): void => {
    result.push({ id: `object/${id}`, component: "object-resource", owningLimits: { jsonValueOccurrences: defined(limits.jsonValueOccurrences),
      aggregateStringBytes: defined(limits.aggregateStringBytes), jsonDepth: defined(limits.jsonDepth) },
      observe: subject => { const meter = subject.meter(); return build().map(value => ({ scan: meter.scanDocument(value), statistics: meter.statistics() })); },
      verify: value => { assert.ok(Array.isArray(value)); const samples = value.map(record);
        for (const sample of samples) { keys(sample, ["scan", "statistics"]); const scan = record(sample.scan); keys(scan, ["jsonDepth", "nonPlainValue", "stoppedBy"]);
          assert.ok(number(scan, "jsonDepth") <= defined(limits.jsonDepth) + 1); assert.equal(typeof scan.nonPlainValue, "boolean");
          const s = stats(sample.statistics, objectStats);
          assert.ok(number(s, "jsonValueOccurrences") <= defined(limits.jsonValueOccurrences) + 1);
          assert.ok(number(s, "aggregateStringBytes") <= defined(limits.aggregateStringBytes) + 1);
          assert.ok(number(s, "peakOpenContainers") <= defined(limits.jsonDepth)); }
        check(samples);
      } });
  };
  for (const [id, dimension, build, peak] of [["values-boundary", "jsonValueOccurrences", () => {
    const shared = new Array(1024).fill(null); return [...new Array(2046).fill(shared), null]; }, 2],
  ["strings-boundary", "aggregateStringBytes", () => ({ "é": "x".repeat(defined(limits.aggregateStringBytes) - 2) }), 1]] as const) {
    objectWorld(id, () => [build(), dimension === "jsonValueOccurrences" ? null : "a", { hidden: "not visited" }], samples => {
      assert.equal(samples.length, 3); const first = defined(samples[0]), overflow = defined(samples[1]), tail = defined(samples[2]);
      assert.deepEqual(first.scan, { jsonDepth: peak, nonPlainValue: false, stoppedBy: null }); assert.equal(number(record(first.statistics), dimension), limits[dimension]);
      assert.equal(number(record(first.statistics), "peakOpenContainers"), peak);
      assert.deepEqual(overflow.scan, { jsonDepth: 0, nonPlainValue: false, stoppedBy: dimension }); assert.equal(number(record(overflow.statistics), dimension), defined(limits[dimension]) + 1);
      assert.deepEqual(tail, overflow);
    });
  }
  objectWorld("oversized-sparse", () => [new Array(0xffffffff)], samples => {
    assert.equal(samples.length, 1); const actual = defined(samples[0]);
    assert.deepEqual(actual.scan, { jsonDepth: 1, nonPlainValue: false, stoppedBy: "jsonValueOccurrences" });
    assert.deepEqual(actual.statistics, { jsonValueOccurrences: defined(limits.jsonValueOccurrences) + 1, aggregateStringBytes: 0,
      peakOpenContainers: 0, ownKeyVisits: 0, arrayIndexCodeUnits: 0 });
  });
  const nested = (depth: number): unknown => { let value: unknown = null; for (let i = 0; i < depth; i++) value = [value]; return value; };
  objectWorld("depth-boundary", () => [nested(defined(limits.jsonDepth)), nested(12_000), { next: "document" }], samples => {
    assert.equal(samples.length, 3);
    assert.deepEqual(samples.map(sample => sample.scan), [{ jsonDepth: 32, nonPlainValue: false, stoppedBy: null },
      { jsonDepth: 33, nonPlainValue: false, stoppedBy: "jsonDepth" }, { jsonDepth: 1, nonPlainValue: false, stoppedBy: null }]);
    const last = record(defined(samples[2]).statistics); assert.equal(number(last, "peakOpenContainers"), 32); assert.equal(number(last, "jsonValueOccurrences"), 68);
  });
  for (const array of [false, true]) for (const count of [1, 10_000]) objectWorld(`symbol-tail/${array ? "array" : "record"}/${count}`, () => {
    const value = array ? [] : {};
    for (let i = 0; i < count; i++) Object.defineProperty(value, Symbol(), { enumerable: true, get: () => { throw Error("forbidden getter"); } });
    return [value];
  }, samples => {
    assert.equal(samples.length, 1); const actual = defined(samples[0]);
    assert.deepEqual(actual.scan, { jsonDepth: 1, nonPlainValue: true, stoppedBy: null });
    assert.deepEqual(actual.statistics, { jsonValueOccurrences: 1, aggregateStringBytes: 0, peakOpenContainers: 1, ownKeyVisits: array ? 2 : 1, arrayIndexCodeUnits: 0 });
  });
  const nestedArrays = (depth: number, source: string): string => "[".repeat(depth) + source + "]".repeat(depth);
  for (const kind of ["declaration", "profile"]) {
    const capacity = kind === "declaration" ? 30 : 31;
    result.push(rawWorld("depth-32", nestedArrays(31, '{"kind":0,"kind":1}'), kind, [Array(capacity).fill(0)], 32,
      { values: 34, strings: 8, tokens: 72, physical: [[...Array(31).fill(0), "kind"]] },
      { peakGroupDepth: capacity + 1 }, limits));
    result.push(rawWorld("unknown-depth-32", nestedArrays(2, '{"privateA":' + nestedArrays(28, '{"kind":0,"kind":1}') + '}'), kind, [[0, 0]], 32,
      { values: 34, strings: 16, tokens: 74, physical: [[0, 0, "privateA", ...Array(28).fill(0), "kind"]] },
      { peakGroupDepth: 3, arrayCursorSteps: 2 }, limits));
    const depth = capacity - 4, longLength = 512, shortCount = 256, row = '[{"privateKey":0,"privateKey":1}]';
    const fields = [`"kind":[${Array(longLength).fill(row).join(",")}]`, ...Array(shortCount).fill(`"kind":[${row}]`)];
    const owner: Path = [...Array(depth).fill(0), "kind"];
    result.push(rawWorld("ragged-arrays", nestedArrays(depth, `{${fields.join(",")}}`), kind,
      [owner, ...Array.from({ length: longLength }, (_, index) => [...owner, index, 0])], capacity,
      { values: depth + 2 + 4 * longLength + 5 * shortCount, strings: 4 * (shortCount + 1) + 20 * (longLength + shortCount),
        tokens: 2 * depth + 12 * longLength + 16 * shortCount + 6,
        physical: [...Array.from({ length: longLength }, (_, index) => [...owner, index, 0, "privateKey"]),
          ...Array.from({ length: shortCount }, () => [...owner, 0, 0, "privateKey"]), ...Array.from({ length: shortCount }, () => owner)] },
      { peakGroupDepth: capacity, arrayCursorSteps: depth + 2 * (longLength + shortCount), peakLiveSpans: 3 * (shortCount + 1) + 8,
        peakLiveCursors: 2 * (shortCount + 1) + 8 }, limits));
  }
  const longLength = 4096, shortCount = 2048, row = '{"moduleId":0,"moduleId":1,"moduleId":2}';
  const fields = [`"selections":[${Array(longLength).fill(row).join(",")}]`, ...Array(shortCount).fill(`"selections":[${row}]`)];
  result.push(rawWorld("unequal-selections", `{${fields.join(",")}}`, "profile",
    [["selections"], ...Array.from({ length: longLength }, (_, index) => ["selections", index, "moduleId"])], 3,
    { values: 2 + 4 * longLength + 5 * shortCount, strings: 10 * (shortCount + 1) + 24 * (longLength + shortCount),
      tokens: 14 * longLength + 18 * shortCount + 6,
      physical: [...Array.from({ length: longLength }, (_, index) => [["selections", index, "moduleId"], ["selections", index, "moduleId"]]).flat(),
        ...Array.from({ length: shortCount }, () => [["selections", 0, "moduleId"], ["selections", 0, "moduleId"], ["selections"]]).flat()] },
    { arrayCursorSteps: longLength + shortCount, peakLiveSpans: 3 * (shortCount + 1) + 8, peakLiveCursors: shortCount + 4 }, limits));
  return result;
}

const privateModules = ["composition-semantics/selected-graph.js", "diagnostics/internal.js", "canonicalization/owned-jcs/factory.js",
  "input-admission/object-resource-meter.js", "input-admission/raw-document.js", "input-admission/raw-duplicate-replay.js",
  "raw-scanner/owned-iterative/scanner.js", "input-admission/resource-limits.js"];
function closure(binding: CounterBinding): readonly ArchiveMember[] {
  const prefix = binding.assembly === "direct" ? "dist-stage0/src/" : "dist/";
  const members = binding.archiveInventory.filter(item => item.path === "package.json" || item.path.startsWith(prefix) && item.path.endsWith(".js"));
  assert.ok(members.length > 0); assert.equal(new Set(members.map(item => item.path)).size, members.length);
  assert.ok(members.some(item => item.path === "package.json"));
  for (const path of privateModules) assert.ok(members.some(item => item.path === prefix + "features/" + path), `archived counter module ${path}`);
  return [...members].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}
function bindings(binding: CounterBinding): void {
  assert.ok(binding.assembly === "direct" || binding.assembly === "generated");
  assert.match(binding.sourceCommit, /^[a-f0-9]{40}$/u); assert.match(binding.runnerCommit, /^[a-f0-9]{40}$/u);
  assert.match(binding.archiveIdentity.sha256, /^[a-f0-9]{64}$/u); assert.match(binding.archiveIdentity.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/u);
}
async function verifyRow(row: CounterRow, world: World): Promise<void> {
  keys(record(row), ["id", "component", "owningLimits", "actual"]);
  assert.equal(row.id, world.id); assert.equal(row.component, world.component); assert.deepEqual(row.owningLimits, world.owningLimits);
  world.verify(row.actual);
}
/** The same fixed-case verifier supports bounded negative controls without a subject callback. */
export async function verifyM3StructuralCounterRow(value: unknown): Promise<void> {
  const row = record(value) as CounterRow;
  const world = defined(worlds(await authorities()).find(item => item.id === row.id));
  await verifyRow(row, world);
}
/** Recheck complete captured observations; never import or execute the subject here. */
export async function verifyM3StructuralCounters(value: unknown, binding: CounterVerificationBinding): Promise<void> {
  bindings(binding); const evidence = record(value), authority = await authorities(), cases = worlds(authority);
  keys(evidence, ["status", "purpose", "claim", "scope", "assembly", "sourceCommit", "runnerCommit", "archiveIdentity", "runtime", "authorityFiles", "closureBefore", "closureAfter", "rows"]);
  for (const [key, expected] of Object.entries({ status: "observed", purpose: "diagnostic", claim: "not-claimed", scope: "private-component-structural-counters",
    assembly: binding.assembly, sourceCommit: binding.sourceCommit, runnerCommit: binding.runnerCommit, archiveIdentity: binding.archiveIdentity,
    runtime: binding.runtime, authorityFiles: authority.files, closureBefore: closure(binding), closureAfter: closure(binding) })) assert.deepEqual(evidence[key], expected, key);
  assert.ok(Array.isArray(evidence.rows)); assert.deepEqual(evidence.rows.map(row => record(row).id), cases.map(item => item.id));
  for (let index = 0; index < cases.length; index++) await verifyRow(defined(evidence.rows[index]) as CounterRow, defined(cases[index]));
}
/** Observe original archived private modules; the caller writes these bytes before verification. */
export async function observeM3StructuralCounters(input: CounterBinding & { readonly archivePath: string; readonly packageRoot: string }): Promise<M3StructuralCounterEvidence> {
  bindings(input);
  const { readPackageArchive } = await import("./support/package-archive.mjs");
  const archiveBytes = await readFile(input.archivePath), archive = readPackageArchive(archiveBytes, input.archiveIdentity);
  assert.ok(archive);
  assert.deepEqual(archive.inventory, input.archiveInventory, "exact counter subject inventory");
  const packageRoot = await realpath(input.packageRoot), expectedClosure = closure(input);
  const readClosure = async (): Promise<readonly ArchiveMember[]> => {
    for (const member of input.archiveInventory) {
      const path = join(packageRoot, member.path), info = await lstat(path);
      assert.ok(info.isFile() && !info.isSymbolicLink()); assert.equal(await realpath(path), path);
      const bytes = await readFile(path); assert.equal(bytes.length, member.size); assert.equal(sha256(bytes), member.sha256, member.path);
    }
    assert.deepEqual(await readFile(input.archivePath), archiveBytes, "unchanged retained archive bytes");
    return expectedClosure;
  };
  const closureBefore = await readClosure(), prefix = input.assembly === "direct" ? "dist-stage0/src/features/" : "dist/features/";
  const load = async (suffix: string): Promise<RecordValue> => {
    const path = prefix + suffix; assert.ok(expectedClosure.some(member => member.path === path), `archived counter module ${path}`);
    return await import(pathToFileURL(join(packageRoot, path)).href) as RecordValue;
  };
  const graph = await load("composition-semantics/selected-graph.js"), diagnostics = await load("diagnostics/internal.js"), jcs = await load("canonicalization/owned-jcs/factory.js");
  const object = await load("input-admission/object-resource-meter.js"), raw = await load("input-admission/raw-document.js"), replay = await load("input-admission/raw-duplicate-replay.js");
  const scanner = await load("raw-scanner/owned-iterative/scanner.js"), resources = await load("input-admission/resource-limits.js");
  const subject: Subject = { graph: graph.analyzeSelectedGraph as Subject["graph"], collector: diagnostics.createDiagnosticCollector as Subject["collector"],
    canonicalize: (jcs.createOwnedJcs as () => { canonicalize: Subject["canonicalize"] })().canonicalize,
    meter: object.createObjectResourceMeter as Subject["meter"], scan: raw.scanRawDocument as Subject["scan"], replay: replay.visitRawDuplicatePaths as Subject["replay"],
    open: scanner.openOwnedRawTokenCursor as Subject["open"], limits: resources.admissionLimits as Subject["limits"] };
  const authority = await authorities();
  for (const name of ["jsonDepth", "jsonValueOccurrences", "aggregateStringBytes"]) assert.equal(subject.limits[name], authority.limits[name]);
  const rows = worlds(authority).map(world => ({ id: world.id, component: world.component, owningLimits: world.owningLimits, actual: world.observe(subject) }));
  return { status: "observed", purpose: "diagnostic", claim: "not-claimed", scope: "private-component-structural-counters", assembly: input.assembly,
    sourceCommit: input.sourceCommit, runnerCommit: input.runnerCommit, archiveIdentity: input.archiveIdentity,
    runtime: { nodeVersion: process.version, platform: process.platform, arch: process.arch }, authorityFiles: authority.files,
    closureBefore, closureAfter: await readClosure(), rows };
}
