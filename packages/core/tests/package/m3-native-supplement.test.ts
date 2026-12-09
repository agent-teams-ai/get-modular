import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareP500Evidence } from '../qualification-support/m3-chromium-consumer.mjs';
import {
  prepareM3NativeSupplement, verifyM3NativeSupplementRecords,
} from '../qualification-support/support/m3-object-runtime-fixtures.ts';
import {
  M3_OBJECT_GROUPS, collectCallerContainers, createNativeObjectCases, fixtureAssertions,
  runM3NativeConcurrentCases, runM3NativeSupplement, verifyM3NativeSupplementInventory,
  type ObjectFactories, type NativeSupplement,
} from '../qualification-support/support/m3-object-runtime.ts';

test('native supplement executes the original lazy 56 M1 groups, ordered pair and four concurrent orders', async () => {
  const loaded: unknown = await import(new URL('../../dist/index.js', import.meta.url).href);
  assert.ok(loaded !== null && typeof loaded === 'object'
    && 'compileComposition' in loaded && typeof loaded.compileComposition === 'function'
    && 'compileCompositionJson' in loaded && typeof loaded.compileCompositionJson === 'function');
  const namespace = loaded as Parameters<typeof runM3NativeSupplement>[0];
  const prepared = await prepareM3NativeSupplement();
  const source = prepared.modules.get('m3-object-factories.mjs');
  assert.ok(source);
  // A separate module closure detects accidental Node/module-level captures in
  // the exact fixed function source served to Window, Worker and Electron.
  const generated = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const factories: ObjectFactories = generated.factories;
  const p500 = await prepareP500Evidence();
  const baseline = p500.fixtures[0];
  assert.ok(baseline);
  const observed = await runM3NativeSupplement(namespace, factories, prepared.authority,
    prepared.orderedManyFixtures, baseline);
  assert.equal(observed.objectGroups.length, 56);
  assert.equal(observed.objectGroups.reduce((count, group) => count + group.calls.length, 0),
    M3_OBJECT_GROUPS.reduce((count, [, calls]) => count + calls, 0));
  assert.equal(observed.orderedManyRecords.length, 4);
  assert.equal(observed.concurrentRecords.length, 4);
  await verifyM3NativeSupplementRecords(observed, prepared, baseline);

  const first = observed.objectGroups[0];
  assert.ok(first);
  const mutators: ((value: NativeSupplement) => unknown)[] = [
    value => ({ ...value, objectGroups: value.objectGroups.slice(1) }),
    value => ({ ...value, objectGroups: [first, first, ...value.objectGroups.slice(2)] }),
    value => ({ ...value, objectGroups: [{ ...first, id: 'foreign' }, ...value.objectGroups.slice(1)] }),
    value => ({ ...value, objectGroups: [{ ...first, calls: first.calls.slice(1) }, ...value.objectGroups.slice(1)] }),
    value => ({ ...value, objectGroups: [{ ...first, completed: false }, ...value.objectGroups.slice(1)] }),
    value => ({ ...value, orderedManyRecords: value.orderedManyRecords.slice(1) }),
    value => ({ ...value, orderedManyRecords: [...value.orderedManyRecords].reverse() }),
    value => ({ ...value, concurrentRecords: value.concurrentRecords.slice(1) }),
    value => ({ ...value, concurrentRecords: [{ ...value.concurrentRecords[0], independent: false },
      ...value.concurrentRecords.slice(1)] }),
  ];
  for (const mutate of mutators) assert.throws(() => verifyM3NativeSupplementInventory(mutate(observed)));

  // The same expected values in two results cannot hide shared returned state.
  const shared = await namespace.compileComposition(structuredClone(baseline.input));
  await assert.rejects(runM3NativeConcurrentCases({
    compileComposition: () => Promise.resolve(shared),
  }, baseline), /caller alias/u);

  const snapshotCase = createNativeObjectCases(factories, prepared.authority)
    .find(row => row.id === 'normalized-plan-digest-permutations-and-synchronous-snapshots');
  assert.ok(snapshotCase);
  await assert.rejects(snapshotCase.run(input => Promise.resolve().then(() =>
    namespace.compileComposition(input))));
});

test('native fixture assertions and caller census preserve exact values, sparse arrays and cycles', () => {
  for (const [left, right] of [[-0, 0], [[], new Array(1)],
    [Object.create(null), {}], [{ x: undefined }, {}]]) {
    assert.throws(() => fixtureAssertions.deepEqual(left, right));
  }
  fixtureAssertions.deepEqual({ b: 2, a: 1 }, { a: 1, b: 2 });
  const shared = {}, cycle: Record<string, unknown> = { a: shared, b: shared };
  cycle.self = cycle;
  let calls = 0;
  Object.defineProperty(cycle, 'getter', { get() { calls += 1; return {}; } });
  assert.equal(collectCallerContainers(cycle).size, 2);
  assert.equal(calls, 0);
});
