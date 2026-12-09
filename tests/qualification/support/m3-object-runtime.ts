import { inspectRuntimeResult } from './m3-runtime-executor.mjs';
import { executeSemanticRuntimeFixture } from './m3-semantic-runtime-executor.mjs';
import { coverageInput } from './object-resource-coverage-cases.mjs';

type RecordValue = Record<string, unknown>;
type Mode = 'object' | 'raw';
interface ObjectInput { readonly declarations: readonly unknown[]; readonly profile: unknown; }
type Compile = (input: ObjectInput) => Promise<unknown>;
export interface ObjectCase { readonly id: string; readonly run: (compile: Compile) => Promise<void>; }
export interface ProofObservations { containers: number; mutationRejections: number; }
export interface ObjectCall { readonly sequence: number; readonly result: unknown; readonly observations: ProofObservations; }
export interface ObjectGroup { readonly id: string; readonly completed: true; readonly calls: readonly ObjectCall[]; }
export interface SemanticRecord {
  readonly id: string; readonly category: string; readonly mode: Mode;
  readonly result: unknown; readonly observations: RecordValue;
}
export interface ConcurrentRecord {
  readonly id: string; readonly modes: readonly Mode[];
  readonly records: readonly SemanticRecord[]; readonly independent: true;
}
export interface NativeSupplement {
  readonly objectGroups: readonly ObjectGroup[];
  readonly orderedManyRecords: readonly SemanticRecord[];
  readonly concurrentRecords: readonly ConcurrentRecord[];
}
export interface FixtureAssertions {
  equal(actual: unknown, expected: unknown, message?: string): void;
  notEqual(actual: unknown, expected: unknown, message?: string): void;
  deepEqual(actual: unknown, expected: unknown, message?: string): void;
  ok(value: unknown, message?: string): void;
}
export interface ObjectFactories {
  readonly admission: (context: RecordValue) => readonly ObjectCase[];
  readonly semantics: (context: RecordValue) => readonly ObjectCase[];
  readonly subjects: (context: RecordValue) => readonly ObjectCase[];
  readonly canonical: (assertions: FixtureAssertions) => (value: unknown) => string;
  readonly materialize: (recipe: unknown) => unknown;
}
export interface ObjectAuthority {
  readonly resource: unknown; readonly boundaries: unknown; readonly contract: unknown;
  readonly manifest: unknown; readonly normalization: unknown; readonly clarification: unknown;
  readonly coverage: unknown; readonly recipe: unknown;
}

// Closed original M1 group identities and subcall counts. P500's five worlds
// already execute through the existing native P500 adapter in both modes.
export const M3_OBJECT_GROUPS = Object.freeze([
  ['object-resource-ownerPathSegments-boundary', 2],
  ['object-resource-capabilitiesPerDeclaration-boundary', 2],
  ['object-resource-slotsPerDeclaration-boundary', 2],
  ['object-resource-declarations-boundary', 3],
  ['object-resource-json-values-boundary', 2],
  ['object-resource-decoded-strings-boundary', 2],
  ['object-resource-json-depth-boundary', 5],
  ['object-resource-totalCapabilities-boundary', 2],
  ['object-resource-totalSlots-boundary', 2],
  ['object-resource-identifier-module', 4],
  ['object-resource-identifier-implementation', 4],
  ['object-resource-identifier-owner-authority', 6],
  ['object-resource-identifier-owner-path-token', 6],
  ['object-resource-identifier-provided-capability', 4],
  ['object-resource-identifier-provided-token', 4],
  ['object-resource-identifier-declared-slot', 6],
  ['object-resource-identifier-slot-capability', 4],
  ['object-resource-identifier-slot-token', 4],
  ['object-resource-identifier-profile-id', 4],
  ['object-resource-identifier-root', 4],
  ['object-resource-identifier-selection-module', 4],
  ['object-resource-identifier-selection-implementation', 4],
  ['object-resource-identifier-consumer', 4],
  ['object-resource-identifier-binding-slot', 6],
  ['object-resource-identifier-provider', 4],
  ['object-resource-identifier-exclusions-and-precedence', 8],
  ['object-resource-roots-selections-selected-nodes-at', 1],
  ['object-resource-roots-plus-one', 1],
  ['object-resource-selections-plus-one', 1],
  ['object-resource-bindings-at-inert-unselected-rows', 1],
  ['object-resource-bindings-plus-one', 1],
  ['object-resource-edges-at-many-at-ordered-plan', 1],
  ['object-resource-edges-plus-one-invalid-occurrence', 1],
  ['object-resource-many-at-duplicates-independent-cycle', 1],
  ['object-resource-many-over-known', 1],
  ['object-resource-many-over-offset', 1],
  ['object-resource-many-over-partial-selection', 1],
  ['object-resource-many-over-partial-selection-large', 1],
  ['object-resource-many-over-unknown-consumer', 1],
  ['object-resource-many-over-unselected-consumer', 1],
  ['object-resource-many-over-unknown-slot', 1],
  ['object-resource-many-over-ambiguous-consumer', 1],
  ['object-resource-many-over-ambiguous-slot', 1],
  ['object-resource-many-over-required', 1],
  ['object-resource-many-over-optional', 1],
  ['object-resource-many-over-invalid-consumer', 1],
  ['object-resource-many-over-unrelated-invalid', 1],
  ['object-resource-diagnostics-256', 3],
  ['object-resource-diagnostics-257', 3],
  ['object-resource-diagnostics-258', 1],
  ['object-resource-omitted-maximum', 1],
  ['object-resource-omitted-saturated', 1],
  ['complete-object-diagnostic-partitions', 22],
  ['normalized-plan-digest-permutations-and-synchronous-snapshots', 4],
  ['all-eight-mixed-cycle-depth-recipes', 24],
  ['accepted-resource-envelope-coverage', 19],
] as const);
export const M3_ORDERED_RELATION = 'od006.extended-overlap.v1/ordered-many-reversal';
export const M3_CONCURRENT_MODES = Object.freeze([
  ['object', 'object'], ['raw', 'raw'], ['object', 'raw'], ['raw', 'object'],
] as const);

function demand(value: unknown, message: string): asserts value {
  if (!value) throw new Error(`M3 native supplement: ${message}`);
}
function record(value: unknown): RecordValue {
  demand(value !== null && typeof value === 'object' && !Array.isArray(value), 'record required');
  return value as RecordValue;
}
function same(actual: unknown, expected: unknown): boolean {
  if (Object.is(actual, expected)) return true;
  if (!actual || !expected || typeof actual !== 'object' || typeof expected !== 'object') return false;
  if (Object.getPrototypeOf(actual) !== Object.getPrototypeOf(expected)) return false;
  const left = Reflect.ownKeys(actual), right = Reflect.ownKeys(expected);
  if (left.length !== right.length) return false;
  return right.every(key => {
    const a = Object.getOwnPropertyDescriptor(actual, key), b = Object.getOwnPropertyDescriptor(expected, key);
    return a !== undefined && b !== undefined && a.enumerable === b.enumerable
      && Object.hasOwn(a, 'value') && Object.hasOwn(b, 'value') && same(a.value, b.value);
  });
}
export const fixtureAssertions: FixtureAssertions = Object.freeze({
  equal: (actual: unknown, expected: unknown, message = 'equal') => demand(Object.is(actual, expected), message),
  notEqual: (actual: unknown, expected: unknown, message = 'notEqual') => demand(!Object.is(actual, expected), message),
  deepEqual: (actual: unknown, expected: unknown, message = 'deepEqual') => demand(same(actual, expected), message),
  ok: (value: unknown, message = 'ok') => demand(value, message),
});

export function collectCallerContainers(value: unknown): Set<object> {
  const seen = new Set<object>(), pending: unknown[] = [value];
  while (pending.length) {
    const next = pending.pop();
    if (next === null || typeof next !== 'object' || seen.has(next)) continue;
    seen.add(next);
    for (const key of Reflect.ownKeys(next)) {
      const descriptor = Object.getOwnPropertyDescriptor(next, key);
      // Descriptor-only traversal preserves sparse arrays, aliases and cycles
      // without invoking any getter before the actual public compiler does.
      if (descriptor && Object.hasOwn(descriptor, 'value') && descriptor.value !== null
          && typeof descriptor.value === 'object') pending.push(descriptor.value);
    }
  }
  return seen;
}

export function createNativeObjectCases(factories: ObjectFactories, authority: ObjectAuthority): readonly ObjectCase[] {
  const canonical = factories.canonical(fixtureAssertions);
  const expectedDigest = async (plan: unknown): Promise<string> => {
    const bytes = new TextEncoder().encode(canonical({ canonicalization: 'RFC8785', hashAlgorithm: 'SHA-256',
      kind: 'get-modular.plan-content', plan, protocolVersion: 1 }));
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return `gm-plan:v1:sha-256:${Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')}`;
  };
  const context = { ...authority, assert: fixtureAssertions, expectedDigest,
    resourceProfile: authority.resource };
  const objectResourceAdmissionCases = factories.admission(context);
  const objectResourceSemanticCases = factories.semantics(context);
  const p500OwnedElsewhere = () => { throw new Error('P500 uses the existing native five-world adapter'); };
  const cases = factories.subjects({ ...context, objectResourceAdmissionCases, objectResourceSemanticCases,
    isDeepStrictEqual: same, materialize: factories.materialize, coverageInput,
    generateDenseProfile: p500OwnedElsewhere, expectedP500Plan: p500OwnedElsewhere,
    p500Digest: 'gm-plan:v1:sha-256:30ebe42d0c5fd429fe20177551c739bca784e74f97d4c7bf42300c9c46b46f55',
  }).filter(row => row.id !== 'P500-independent-whole-plan-and-fixed-digest');
  fixtureAssertions.deepEqual(cases.map(row => row.id), M3_OBJECT_GROUPS.map(([id]) => id),
    'complete original non-P500 M1 group inventory');
  return cases;
}

function proofCounts(value: unknown): ProofObservations {
  if (value === null || typeof value !== 'object') return { containers: 0, mutationRejections: 0 };
  const keys = Reflect.ownKeys(value);
  const result = { containers: 1, mutationRejections: 3 + keys.length * 2 };
  for (const key of keys) {
    const child = proofCounts(Object.getOwnPropertyDescriptor(value, key)?.value);
    result.containers += child.containers;
    result.mutationRejections += child.mutationRejections;
  }
  return result;
}

export function verifyM3NativeSupplementInventory(value: unknown): void {
  const data = record(value);
  demand(Array.isArray(data.objectGroups) && data.objectGroups.length === M3_OBJECT_GROUPS.length,
    'all 56 object groups required');
  for (const [index, [id, count]] of M3_OBJECT_GROUPS.entries()) {
    const group = record(data.objectGroups[index]);
    fixtureAssertions.deepEqual(Object.keys(group).sort(), ['calls', 'completed', 'id']);
    demand(group.id === id && group.completed === true, 'object group order and completion');
    demand(Array.isArray(group.calls) && group.calls.length === count, `${id}: complete subcall inventory`);
    for (const [sequence, callValue] of group.calls.entries()) {
      const call = record(callValue);
      fixtureAssertions.deepEqual(Object.keys(call).sort(), ['observations', 'result', 'sequence']);
      demand(call.sequence === sequence, `${id}: subcall sequence`);
      const result = record(call.result);
      demand(typeof result.ok === 'boolean', `${id}: full compiler result`);
      fixtureAssertions.deepEqual(call.observations, proofCounts(result), `${id}: local result proof`);
    }
  }
  demand(Array.isArray(data.orderedManyRecords) && data.orderedManyRecords.length === 4,
    'both ordered-many members in both modes required');
  let index = 0;
  for (const member of ['forward', 'reverse']) for (const mode of ['object', 'raw']) {
    const row = record(data.orderedManyRecords[index++]);
    demand(row.id === `${M3_ORDERED_RELATION}/${member}` && row.mode === mode,
      'exact ordered-many member and mode');
    demand(record(row.result).ok === true, 'ordered-many success');
  }
  demand(Array.isArray(data.concurrentRecords) && data.concurrentRecords.length === 4,
    'all four concurrent start orders required');
  for (const [position, modes] of M3_CONCURRENT_MODES.entries()) {
    const row = record(data.concurrentRecords[position]);
    fixtureAssertions.deepEqual(Object.keys(row).sort(), ['id', 'independent', 'modes', 'records']);
    demand(row.id === `concurrent/${modes.join('/')}` && row.independent === true, 'concurrent completion');
    fixtureAssertions.deepEqual(row.modes, modes, 'concurrent modes');
    demand(Array.isArray(row.records) && row.records.length === 2, 'two completed concurrent calls');
    for (const [call, mode] of modes.entries()) {
      const observed = record(row.records[call]);
      demand(observed.mode === mode && observed.id === 'p500/500-48-48-499/baseline-identity',
        'concurrent baseline and order');
      demand(record(observed.result).ok === true, 'concurrent full result');
    }
  }
}

export async function runM3NativeConcurrentCases(namespace: { compileComposition: Compile },
  baseline: unknown): Promise<readonly ConcurrentRecord[]> {
  demand(record(baseline).id === 'p500/500-48-48-499/baseline-identity', 'closed concurrent baseline');
  const concurrentRecords: ConcurrentRecord[] = [];
  for (const modes of M3_CONCURRENT_MODES) {
    const pending = modes.map(mode => executeSemanticRuntimeFixture(namespace, baseline, mode));
    const records = await Promise.all(pending);
    demand(records.length === 2 && records[0] && records[1], 'two concurrent observations');
    const first = collectCallerContainers(records[0].result);
    inspectRuntimeResult(records[1].result, record(baseline).expected, first,
      { containers: 0, mutationRejections: 0 });
    concurrentRecords.push({ id: `concurrent/${modes.join('/')}`, modes, records, independent: true });
  }
  return concurrentRecords;
}

export async function runM3NativeSupplement(namespace: { compileComposition: Compile },
  factories: ObjectFactories, authority: ObjectAuthority,
  orderedManyFixtures: readonly unknown[], baseline: unknown): Promise<NativeSupplement> {
  const objectGroups: ObjectGroup[] = [];
  for (const fixture of createNativeObjectCases(factories, authority)) {
    const calls: ObjectCall[] = [];
    await fixture.run(input => {
      const callers = collectCallerContainers(input);
      const pending = namespace.compileComposition(input);
      demand(pending instanceof Promise, `${fixture.id}: local public Promise`);
      // Transparent wrapper: the original recipe owns mutation and reuse. No
      // clone, poisoning, or await separates its invocation and immediate mutation.
      return pending.then(result => {
        const observations = { containers: 0, mutationRejections: 0 };
        inspectRuntimeResult(result, result, callers, observations);
        calls.push({ sequence: calls.length, result, observations });
        return result;
      });
    });
    objectGroups.push({ id: fixture.id, completed: true, calls });
  }
  demand(orderedManyFixtures.length === 2, 'ordered-many pair required');
  const orderedManyRecords: SemanticRecord[] = [];
  for (const fixture of orderedManyFixtures) for (const mode of ['object', 'raw'] as const) {
    orderedManyRecords.push(await executeSemanticRuntimeFixture(namespace, fixture, mode));
  }
  const concurrentRecords = await runM3NativeConcurrentCases(namespace, baseline);
  const result = { objectGroups, orderedManyRecords, concurrentRecords };
  verifyM3NativeSupplementInventory(result);
  return result;
}
