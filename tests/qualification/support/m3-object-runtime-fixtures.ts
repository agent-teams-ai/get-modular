import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { materialize } from '../../../architecture/checks/implementation-clarifications.mjs';
import { createObjectResourceAdmissionCases } from './object-resource-admission.mjs';
import { createObjectResourceSemanticCases } from './object-resource-semantics.mjs';
import { createObjectSubjectCases, objectSubjectCases } from './object-subject-cases.mjs';
import { fixtureCanonical } from './scale-output.mjs';
import { loadP500Recipe } from './resource-profile-v2.mjs';
import { repoFileUrl } from './load-repo-json.mjs';
import { materializeDuplicateRecordExtendedOverlap } from '../m2-candidate/duplicate-record-extended-overlaps.mjs';
import { ORDERED_SHA } from '../m3-retained-parity.mjs';
import { executeSemanticRuntimeFixture } from './m3-semantic-runtime-executor.mjs';
import {
  M3_OBJECT_GROUPS, M3_ORDERED_RELATION, M3_CONCURRENT_MODES,
  verifyM3NativeSupplementInventory, type NativeSupplement, type ObjectAuthority,
} from './m3-object-runtime.ts';

type ValueRecord = Record<string, unknown>;
const sha256 = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex');
const json = (value: unknown): string => `${JSON.stringify(value)}\n`;
function record(value: unknown): ValueRecord {
  assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value));
  return value as ValueRecord;
}
function freeze(value: unknown): void {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return;
  for (const child of Object.values(value)) freeze(child);
  Object.freeze(value);
}

export interface PreparedNativeSupplement {
  readonly authority: ObjectAuthority;
  readonly authoritySha256: string;
  readonly authoritySources: readonly { readonly path: string; readonly sha256: string }[];
  readonly modules: ReadonlyMap<string, string>;
  readonly orderedManyFixtures: readonly ValueRecord[];
}

export async function prepareM3NativeSupplement(): Promise<PreparedNativeSupplement> {
  const paths = {
    resource: 'architecture/qualification/v1/resource-profile-v2.json',
    boundaries: 'architecture/qualification/v1/resource-boundary-vectors.json',
    contract: 'architecture/qualification/v1/diagnostic-contract.json',
    manifest: 'architecture/qualification/v1/qualification-case-manifest.json',
    normalization: 'architecture/qualification/v1/normalization-vectors.json',
    clarification: 'architecture/qualification/implementation-clarifications/cases.json',
    coverage: 'architecture/qualification/object-resource-coverage/cases.json',
  } as const;
  const authoritySources = [];
  const values: Record<string, unknown> = {};
  for (const [key, path] of Object.entries(paths)) {
    const bytes = await readFile(repoFileUrl(path));
    authoritySources.push({ path, sha256: sha256(bytes) });
    values[key] = JSON.parse(bytes.toString('utf8')) as unknown;
  }
  const authority: ObjectAuthority = {
    resource: values.resource, boundaries: values.boundaries, contract: values.contract,
    manifest: values.manifest, normalization: values.normalization, clarification: values.clarification,
    coverage: values.coverage, recipe: await loadP500Recipe(),
  };
  freeze(authority);
  // These fixed named functions have explicit context or a closed pure body.
  // No import rewriting, general source translation, or candidate code is used.
  const factorySource = [
    `export ${createObjectResourceAdmissionCases.toString()}`,
    `export ${createObjectResourceSemanticCases.toString()}`,
    `export ${createObjectSubjectCases.toString()}`,
    `export ${materialize.toString()}`,
    `export function createFixtureCanonical(assert) { return ${fixtureCanonical.toString()}; }`,
    'export const factories = Object.freeze({',
    '  admission: createObjectResourceAdmissionCases, semantics: createObjectResourceSemanticCases,',
    '  subjects: createObjectSubjectCases, canonical: createFixtureCanonical, materialize,',
    '});',
    '',
  ].join('\n');
  const modules = new Map<string, string>([
    ['m3-object-factories.mjs', factorySource],
    ['m3-object-runtime.mjs', stripTypeScriptTypes(await readFile(new URL('./m3-object-runtime.ts', import.meta.url), 'utf8'),
      { mode: 'strip' })],
    ['object-resource-coverage-cases.mjs', await readFile(new URL('./object-resource-coverage-cases.mjs', import.meta.url), 'utf8')],
  ]);
  const orderedPath = 'packages/core/tests/qualification-support/m3-ordered-many.json';
  const orderedBytes = await readFile(repoFileUrl(orderedPath));
  assert.equal(sha256(orderedBytes), ORDERED_SHA, 'same independent ordered-many expected bytes');
  authoritySources.push({ path: orderedPath, sha256: sha256(orderedBytes) });
  const ordered = record(JSON.parse(orderedBytes.toString('utf8')));
  assert.equal(ordered.vectorId, M3_ORDERED_RELATION);
  assert.ok(Array.isArray(ordered.members));
  const relation = materializeDuplicateRecordExtendedOverlap(M3_ORDERED_RELATION);
  assert.ok('inputs' in relation, 'the closed ordered-many relation has two inputs');
  const orderedManyFixtures = ordered.members.map((value: unknown) => {
    const member = record(value);
    assert.ok(member.member === 'forward' || member.member === 'reverse');
    const input = relation.inputs[member.member];
    const declarationBytes = input.declarations.map((row: unknown) => Buffer.byteLength(JSON.stringify(row)));
    const profileBytes = Buffer.byteLength(JSON.stringify(input.profile));
    const aggregateBytes = declarationBytes.reduce((sum: number, bytes: number) => sum + bytes, profileBytes);
    assert.ok(declarationBytes.every((bytes: number) => bytes <= 1048576)
      && profileBytes <= 8388608 && aggregateBytes <= 16777216);
    const expected = record(member.expected);
    assert.equal(expected.ok, true);
    assert.equal(expected.digest, `gm-plan:v1:sha-256:${sha256(String(member.canonicalEnvelope))}`);
    assert.deepEqual(record(JSON.parse(String(member.canonicalEnvelope))).plan, expected.plan);
    return { id: `${M3_ORDERED_RELATION}/${member.member}`, category: 'independent-member', input,
      expected, rawEligibility: { declarationBytes, profileBytes, aggregateBytes } };
  });
  assert.deepEqual(orderedManyFixtures.map(row => row.id),
    ['forward', 'reverse'].map(member => `${M3_ORDERED_RELATION}/${member}`));
  assert.deepEqual(objectSubjectCases.filter(row => row.id !== 'P500-independent-whole-plan-and-fixed-digest')
    .map(row => row.id), M3_OBJECT_GROUPS.map(([id]) => id));
  return { authority, authoritySha256: sha256(json(authority)), authoritySources, modules, orderedManyFixtures };
}

/** Reinterpret complete retained native results through the original Node oracles.
 * Freezing transported values only lets those oracles read JSON; actual realm
 * immutability is separately captured by the native executor's local proof.
 */
export async function verifyM3NativeSupplementRecords(value: unknown, evidence: PreparedNativeSupplement,
  baseline: unknown): Promise<void> {
  verifyM3NativeSupplementInventory(value);
  const data = value as NativeSupplement;
  const fixtures = objectSubjectCases.filter(row => row.id !== 'P500-independent-whole-plan-and-fixed-digest');
  for (const [index, fixture] of fixtures.entries()) {
    const group = data.objectGroups[index];
    assert.ok(group);
    let sequence = 0;
    await fixture.run(async () => {
      const call = group.calls[sequence++];
      assert.ok(call, `${fixture.id}: missing subcall result`);
      freeze(call.result);
      return call.result;
    });
    assert.equal(sequence, group.calls.length, `${fixture.id}: unexpected subcall result`);
  }
  let position = 0;
  for (const fixture of evidence.orderedManyFixtures) for (const mode of ['object', 'raw']) {
    freeze(fixture.expected);
    const expected = await executeSemanticRuntimeFixture({
      compileComposition: () => Promise.resolve(fixture.expected),
      compileCompositionJson: () => Promise.resolve(fixture.expected),
    }, fixture, mode);
    assert.deepEqual(data.orderedManyRecords[position++], expected, 'complete ordered-many native proof');
  }
  const fixture = record(baseline);
  freeze(fixture.expected);
  for (const [index, modes] of M3_CONCURRENT_MODES.entries()) {
    const expected = await Promise.all(modes.map(mode => executeSemanticRuntimeFixture({
      compileComposition: () => Promise.resolve(fixture.expected),
      compileCompositionJson: () => Promise.resolve(fixture.expected),
    }, fixture, mode)));
    assert.deepEqual(data.concurrentRecords[index]?.records, expected, 'complete concurrent native results');
  }
}
