import assert from 'node:assert/strict';
import test from 'node:test';
import { readNpmPackResult } from './npm-pack-result.mjs';

const expected = { name: '@get-modular/core', version: '0.8.1' };
const artifact = { ...expected, id: '@get-modular/core@0.8.1',
  filename: 'get-modular-core-0.8.1.tgz', files: [{ path: 'package.json', size: 1, mode: 420 }] };
const encode = value => JSON.stringify(value, null, 2) + '\n';

for (const [name, wrap] of [
  ['npm 11 array', value => [value]],
  ['npm 12 package map', value => ({ [expected.name]: value })],
]) {
  test(`pack JSON accepts the single expected artifact in the ${name}`, () => {
    assert.deepEqual(readNpmPackResult(encode(wrap(artifact)), expected), artifact);
  });
  for (const [label, change] of [
    ['foreign package', { name: '@get-modular/foreign' }],
    ['foreign version', { version: '0.8.0' }],
    ['mismatched id', { id: '@get-modular/foreign@0.8.1' }],
    ['foreign filename', { filename: 'foreign-0.8.1.tgz' }],
    ['missing filename', { filename: undefined }],
    ['missing file inventory', { files: undefined }],
    ['empty file inventory', { files: [] }],
  ]) {
    test(`pack JSON rejects ${label} in the ${name}`, () => {
      assert.throws(() => readNpmPackResult(encode(wrap({ ...artifact, ...change })), expected));
    });
  }
}

for (const [label, inventory] of [
  ['missing array artifact', []],
  ['extra array artifact', [artifact, artifact]],
  ['missing map artifact', {}],
  ['extra map artifact', { [expected.name]: artifact, foreign: artifact }],
  ['wrong map key', { '@get-modular/foreign': artifact }],
  ['raw artifact without its package key', artifact],
  ['null inventory', null],
  ['scalar inventory', 'package'],
  ['null array row', [null]],
  ['array map row', { [expected.name]: [artifact] }],
]) {
  test(`pack JSON rejects ${label}`, () => {
    assert.throws(() => readNpmPackResult(encode(inventory), expected));
  });
}

for (const [label, stdout] of [
  ['duplicate package key', `{"${expected.name}":${JSON.stringify(artifact)},"${expected.name}":${JSON.stringify(artifact)}}`],
  ['duplicate escaped package key', `{"${expected.name}":${JSON.stringify(artifact)},"@get-modular/\\u0063ore":${JSON.stringify(artifact)}}`],
  ['duplicate row member', `[${JSON.stringify(artifact).replace('"name":', '"name":"foreign","name":')}]`],
  ['duplicate nested inventory member', `[${JSON.stringify(artifact).replace('"path":', '"path":"foreign","path":')}]`],
  ['trailing document', encode([artifact]) + '{}'],
  ['incomplete JSON', '['],
]) {
  test(`pack JSON rejects ${label}`, () => {
    assert.throws(() => readNpmPackResult(stdout, expected));
  });
}

test('pack JSON token checks do not confuse escaped strings or independent objects with duplicate members', () => {
  const escaped = { ...artifact, note: 'quote: " braces: {} key: "name":',
    files: [{ path: 'package.json', size: 1 }, { path: 'README.md', size: 2 }] };
  assert.deepEqual(readNpmPackResult(encode({ [expected.name]: escaped }), expected), escaped);
});
