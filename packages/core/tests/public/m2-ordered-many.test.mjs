import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as production from '../../dist/index.js';
import * as direct from '../../dist-stage0/self-composition/stage0-entry.js';
import { materializeDuplicateRecordExtendedOverlap } from '../qualification-support/m2-candidate/duplicate-record-extended-overlaps.mjs';
import { expectedDigest } from '../qualification-support/support/scale-output.mjs';

// Independently specified complete plans for the original relation-only case.
// These literal results predate Core replay. Neither candidate output nor input
// traversal supplies the expected plans. Original frozen relation stays intact.
const { members, vectorId } = JSON.parse(readFileSync(
  new URL('../qualification-support/m3-ordered-many.json', import.meta.url), 'utf8',
));

test('ordered-many independent complete expectations retain the original relation', () => {
  const { expectedRelation } = materializeDuplicateRecordExtendedOverlap(vectorId);
  const [forward, reverse] = members.map(row => row.expected);
  for (const { expected } of members) assert.equal(expectedDigest(expected.plan), expected.digest);
  assert.deepEqual(forward.plan.bindings[0].providerImplementationIds, expectedRelation.forwardPlanProviders);
  assert.deepEqual(reverse.plan.bindings[0].providerImplementationIds, expectedRelation.reversePlanProviders);
  assert.deepEqual(forward.plan.dependencyOrder, reverse.plan.dependencyOrder);
  assert.notDeepEqual(forward.plan, reverse.plan);
  assert.notEqual(forward.digest, reverse.digest);
});

for (const [name, subject] of [['production', production], ['direct', direct]]) {
  for (const mode of ['object', 'raw']) {
    test(`${name}/${mode}: ordered-many complete results and digest`, async () => {
      const { inputs } = materializeDuplicateRecordExtendedOverlap(vectorId);
      for (const { member, expected } of members) {
        const input = inputs[member];
        const encode = value => new TextEncoder().encode(JSON.stringify(value));
        const result = mode === 'object'
          ? await subject.compileComposition(input)
          : await subject.compileCompositionJson({
            declarations: input.declarations.map(encode), profile: encode(input.profile),
          });
        assert.deepEqual(result, expected, member);
      }
    });
  }
}
