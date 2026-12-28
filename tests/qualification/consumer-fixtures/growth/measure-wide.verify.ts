import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

// Independent scalar oracle: never imports the generator or its factories.
function expected(size: number, width: number, seed: number): number[] {
  const values: number[] = [];
  for (let i = 0; i < size; i += 1) {
    let sum = i === 0 ? 31 * seed + 1 : 17 * (i + 1);
    for (let j = 0; j < i; j += 1) {
      if ((i % width !== 0 && j === i - 1) || (i % 10 === 0 && j === 0) ||
          (i === size - 1 && j % width === width - 1 && j < size - width)) {
        const previous = values[j];
        if (previous === undefined) throw new Error("missing oracle predecessor");
        sum += (j + 1) * previous;
      }
    }
    values.push(sum % 1000003);
  }
  return values;
}

function independentOrderAndReads(size: number, width: number): { order: number[]; reads: number[] } {
  const previous: number[][] = Array.from({ length: size }, () => []);
  const reads: number[] = Array(size).fill(0);
  for (let i = 1; i < size; i += 1) for (let j = 0; j < i; j += 1) {
    if ((i % width !== 0 && j === i - 1) || (i % 10 === 0 && j === 0) ||
        (i === size - 1 && j % width === width - 1 && j < size - width)) {
      previous[i]?.push(j);
      reads[j] = (reads[j] ?? 0) + 1;
    }
  }
  const pending = Array.from({ length: size }, (_, i) => i)
    .sort((a, b) => `fixture/wide/f${a}/default` < `fixture/wide/f${b}/default` ? -1 : 1);
  const completed = new Set<number>();
  const order: number[] = [];
  while (pending.length) {
    const index = pending.findIndex(i => previous[i]?.every(j => completed.has(j)));
    assert.ok(index >= 0, "independent construction order must be acyclic");
    const next = pending.splice(index, 1)[0];
    assert.notEqual(next, undefined);
    if (next === undefined) throw new Error("missing construction node");
    completed.add(next); order.push(next);
  }
  return { order, reads };
}

const [directory, rawSize, rawWidth, variant] = process.argv.slice(2);
assert.ok(directory && rawSize && rawWidth && variant);
const size = Number(rawSize);
const width = Number(rawWidth);
const assembly = await import(pathToFileURL(join(directory, "node_modules/@get-modular/assembly/dist/index.js")).href);
const conformance = await import(pathToFileURL(join(directory, "node_modules/@get-modular/conformance/dist/index.js")).href);
const resources = await import(pathToFileURL(join(directory, "node_modules/@get-modular/resources/dist/index.js")).href);
const root = await import(pathToFileURL(join(directory, "out/src/root.js")).href);
const metrics = await import(pathToFileURL(join(directory, "out/src/metrics.js")).href);
const entries = assembly.entriesOf(root.modules);
const declarations = [...entries.map((entry: { declaration: unknown }) => entry.declaration), root.seedInput.declaration];
const start = performance.now();
const prep = await root.compose(assembly.assemblyFor());
if (variant === "missing") {
  assert.equal(prep.status, "failed");
  assert.equal(prep.error.code, "assembly.prepare.core-rejected");
  const unreachable = prep.diagnostics.filter((d: {code: string}) => d.code === "profile.unreachable-selection");
  assert.deepEqual(unreachable.map((d: {coordinate: {moduleId: string}}) => d.coordinate.moduleId).toSorted(),
    Array.from({length: 9}, (_, i) => `fixture/wide/f${i + 1}`).toSorted());
  assert.equal(metrics.counts.factories, 0);
  console.log(JSON.stringify({variant, status: prep.status, error: prep.error.code, unreachable: 9, factories: 0}));
  process.exit(0);
}
assert.equal(prep.status, "prepared", JSON.stringify(prep));
const prepareMs = performance.now() - start;
const pins: { providers: Record<string, string>; roots?: string[] }[] = Array.from({ length: size }, (_, i) => ({
  providers: { [`fixture/wide/f${i}/value`]: `fixture/wide/f${i}/default` },
}));
pins.push({ providers: { "fixture/wide/seed": "fixture/wide/seed-input/default" } });
pins.push({ providers: {}, roots: [`fixture/wide/f${size - 1}/default`] });
if (variant === "wrong") {
  assert.throws(() => conformance.checkWiring(prep.composition, pins, { declarations }),
    (error: { code?: string }) => error.code === "conformance.wiring.mismatch");
} else if (variant !== "missing") conformance.checkWiring(prep.composition, pins, { declarations });
const rows = prep.composition.plan.bindings as { consumerImplementationId: string; providerImplementationIds: string[] }[];
assert.ok(rows.every(row => row.providerImplementationIds.length === 1));
const distinct = new Set(rows.map(row => `${row.consumerImplementationId}|${row.providerImplementationIds[0]}`));
assert.equal(distinct.size, rows.length);
const selected = prep.composition.plan.selections as { moduleId: string; implementationId: string }[];
const dependencies = new Map(selected.map(row => [row.implementationId, [] as string[]]));
for (const row of rows) dependencies.get(row.consumerImplementationId)?.push(...row.providerImplementationIds);
const depth = new Map<string, number>();
while (depth.size < dependencies.size) {
  const before = depth.size;
  for (const [id, providers] of dependencies) if (!depth.has(id) && providers.every(p => depth.has(p)))
    depth.set(id, 1 + Math.max(0, ...providers.map(p => depth.get(p) ?? 0)));
  assert.ok(depth.size > before, "graph must be acyclic");
}
const byModule = new Map(selected.map(row => [row.moduleId, row.implementationId]));
const pending = (prep.composition.plan.roots as string[]).map(id => byModule.get(id) ?? id);
const reached = new Set<string>();
while (pending.length > 0) {
  const current = pending.pop();
  assert.ok(current);
  if (reached.has(current)) continue;
  reached.add(current);
  pending.push(...dependencies.get(current) ?? []);
}
const graph = { treeNodes: entries.length + root.modules.length, entries: selected.length, bindings: rows.length,
  roots: prep.composition.plan.roots.length, reached: reached.size, pathNodes: Math.max(...depth.values()),
  zeroClients: rows.filter(row => row.providerImplementationIds.includes("fixture/wide/f0/default")).length,
  maxSlots: Math.max(...entries.map((entry: { declaration: { slots: unknown[] } }) => entry.declaration.slots.length)) };
{
  assert.equal(graph.treeNodes, size + size / width);
  assert.equal(graph.entries, size + 1);
  assert.equal(graph.bindings, size === 20 ? 21 : 3299);
  assert.equal(graph.reached, size + 1);
  assert.equal(graph.pathNodes, size === 20 ? 12 : 103);
  assert.equal(graph.zeroClients, size === 20 ? 2 : 300);
  assert.equal(graph.maxSlots, size === 20 ? 2 : 30);
  assert.equal(graph.roots, 1);
}
const runs = [];
const censusOracle = independentOrderAndReads(size, width);
for (const seed of [17, 23]) {
  metrics.counts.factories = 0;
  metrics.counts.reads = 0;
  metrics.counts.seedReads = 0;
  metrics.counts.order = [];
  metrics.counts.byProvider = Array(size).fill(0);
  const scope = resources.createScope({ name: `wide-${seed}` });
  const started = performance.now();
  let outcome;
  try {
    outcome = await prep.prepared.run({ inputs: { seed: { "fixture/wide/seed": { read: () => seed } } }, scope: scope.resources });
    assert.equal(outcome.status, "succeeded", JSON.stringify(outcome));
  } finally {
    const closed = await scope.control.close();
    assert.equal(closed.complete, true);
    assert.equal(closed.settled, true);
  }
  const value = outcome.roots.last.value;
  const oracle = expected(size, width, seed).at(-1);
  if (variant === "wrong") assert.notEqual(value, oracle);
  else if (variant !== "missing") {
    assert.equal(value, oracle);
    const values = expected(size, width, seed);
    assert.deepEqual(outcome.created.map((item: {instance: {value:number}}) => item.instance.value),
      censusOracle.order.map(index => values[index]));
    assert.equal(metrics.counts.factories, size);
    assert.equal(metrics.counts.reads, graph.bindings);
    assert.equal(metrics.counts.seedReads, 1);
    assert.deepEqual(metrics.counts.order, censusOracle.order);
    assert.deepEqual(metrics.counts.byProvider, censusOracle.reads);
  }
  runs.push({ seed, value, oracle, factories: metrics.counts.factories, reads: metrics.counts.reads,
    elapsedMs: performance.now() - started });
}
console.log(JSON.stringify({ variant, size, width, graph, prepareMs, runs }));
