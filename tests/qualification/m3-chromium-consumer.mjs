// Private diagnostic runner: node m3-chromium-consumer.mjs /absolute/input.json
// Input fields: chromiumExecutable, archivePath, expectedSha256, integrity,
// exactSourceSHA, uniqueOutputDir, expectedBrowserVersion (CDP product string).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile, rename, rm, open } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { arch, platform } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { produceRuntimeFixtures } from './support/m3-runtime-fixture-producer.mjs';
import { produceSemanticRuntimeFixtures } from './support/m3-semantic-runtime-fixtures.mjs';
import { produceDescriptorRuntimeFixtures } from './support/m3-descriptor-runtime-fixtures.mjs';
import { produceP500RuntimeFixtures } from './support/m3-p500-runtime-fixtures.mjs';
import { executeSemanticRuntimeFixture } from './support/m3-semantic-runtime-executor.mjs';
import { bounded, connectCDP } from './support/m3-cdp.mjs';
import { runInNewContext } from 'node:vm';
import { Buffer } from 'node:buffer';
import { produceInvocationRuntimeFixtures } from './support/m3-invocation-runtime-fixtures.mjs';
import { executeInvocationRuntimeFixture } from './support/m3-invocation-runtime-executor.mjs';
import { assertM3NativeController } from './support/m3-node-policy.ts';
import { prepareM3NativeSupplement, verifyM3NativeSupplementRecords } from './support/m3-object-runtime-fixtures.ts';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => `${JSON.stringify(value, null, 2)}\n`;
const keys = (value, expected) => assert.deepEqual(Object.keys(value), expected);

export function validateInput(input) {
  assert.ok(input && Object.getPrototypeOf(input) === Object.prototype);
  assert.deepEqual(Object.keys(input).sort(), [
    'archivePath', 'chromiumExecutable', 'exactSourceSHA', 'expectedBrowserVersion',
    'expectedSha256', 'integrity', 'uniqueOutputDir',
  ].sort());
  for (const name of ['archivePath', 'chromiumExecutable', 'uniqueOutputDir']) {
    assert.equal(typeof input[name], 'string');
    assert.ok(isAbsolute(input[name]) && !input[name].includes('\0'), name);
  }
  assert.match(input.exactSourceSHA, /^[a-f0-9]{40}$/, 'full source commit required');
  assert.match(input.expectedSha256, /^[a-f0-9]{64}$/);
  assert.match(input.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
  assert.match(input.expectedBrowserVersion, /^(?:HeadlessChrome|Chrome)\/\d+\.\d+\.\d+\.\d+$/);
  return Object.freeze({ ...input });
}

export function publicArchiveRoot(files) {
  const manifest = JSON.parse(files.get('package.json')?.toString('utf8'));
  assert.equal(manifest.name, '@get-modular/core');
  assert.equal(manifest.type, 'module');
  keys(manifest.exports, ['.']);
  const root = manifest.exports['.'];
  keys(root, ['import', 'default']);
  keys(root.import, ['types', 'default']);
  assert.equal(root.default, root.import.default);
  for (const [target, suffix] of [
    [root.default, '.js'], [root.import.types, '.d.ts'],
  ]) {
    assert.equal(typeof target, 'string');
    assert.ok(target.startsWith('./') && target.endsWith(suffix));
    assert.ok(target.slice(2).split('/').every(part =>
      /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(part) && !part.endsWith('.')));
    assert.ok(files.has(target.slice(2)), 'export target missing');
  }
  for (const name of [
    'main', 'module', 'types', 'typings', 'typesVersions', 'browser', 'scripts',
  ]) assert.ok(!Object.hasOwn(manifest, name), `forbidden manifest field: ${name}`);
  return `/archive/${root.default.slice(2)}`;
}

export function verifyRecords(records, fixtures) {
  assert.equal(fixtures.length, 123);
  assert.equal(new Set(fixtures.map(row => row.id)).size, 123);
  assert.ok(Array.isArray(records));
  assert.equal(records.length, 123, 'no skipped observations');
  assert.deepEqual(records.map(row => row.id), fixtures.map(row => row.id));
  for (let index = 0; index < fixtures.length; index += 1) {
    const row = records[index];
    keys(row, ['id', 'result', 'observations']);
    assert.deepEqual(row.result, fixtures[index].expected, `${row.id}: full expected result`);
    const observation = row.observations;
    keys(observation, [
      'containers', 'mutationRejections', 'mutatedBuffers', 'mutatedBytes',
      'callerWrapperMutated',
    ]);
    for (const name of ['containers', 'mutationRejections', 'mutatedBuffers', 'mutatedBytes']) {
      assert.ok(Number.isSafeInteger(observation[name]) && observation[name] >= 0);
    }
    assert.ok(observation.containers > 0);
    assert.ok(observation.mutationRejections >= observation.containers * 3);
    assert.equal(observation.callerWrapperMutated, true);
  }
}

export function verifySemanticRecords(records, fixtures) {
  verifySemanticInventory(records, fixtures, 818);
}

function verifySemanticInventory(records, fixtures, count) {
  assert.ok(Array.isArray(fixtures));
  assert.equal(fixtures.length, count, 'complete semantic fixture inventory');
  assert.equal(new Set(fixtures.map(row => row.id)).size, count, 'unique semantic IDs');
  assert.ok(Array.isArray(records), 'semantic observations required');
  assert.equal(records.length, count * 2, 'no skipped semantic observations');
  const measure = value => {
    if (value === null || typeof value !== 'object') {
      return { containers: 0, mutationRejections: 0 };
    }
    const total = {
      containers: 1, mutationRejections: 3 + 2 * Reflect.ownKeys(value).length,
    };
    for (const child of Object.values(value)) {
      const nested = measure(child);
      total.containers += nested.containers;
      total.mutationRejections += nested.mutationRejections;
    }
    return total;
  };
  let index = 0;
  for (const fixture of fixtures) {
    assert.equal(typeof fixture.id, 'string');
    assert.ok(fixture.id.length > 0);
    const resultShape = measure(fixture.expected);
    const mutatedObjects = measure(fixture.input).containers + 2;
    for (const mode of ['object', 'raw']) {
      const row = records[index++];
      keys(row, ['id', 'category', 'mode', 'result', 'observations']);
      assert.equal(row.id, fixture.id, 'semantic ID order');
      assert.equal(row.category, fixture.category, 'semantic category');
      assert.equal(row.mode, mode, 'semantic mode order');
      assert.deepEqual(row.result, fixture.expected,
        `${fixture.id}/${mode}: full expected result`);
      keys(row.observations, [
        'containers', 'mutationRejections', 'mutatedObjects',
        'mutatedBuffers', 'mutatedBytes', 'callerWrapperMutated',
      ]);
      assert.deepEqual(row.observations, {
        ...resultShape,
        mutatedObjects,
        mutatedBuffers: fixture.input.declarations.length + 1,
        mutatedBytes: fixture.rawEligibility.aggregateBytes,
        callerWrapperMutated: true,
      }, `${fixture.id}/${mode}: local observations`);
    }
  }
}

// Reuse the single-fixture semantic executor without changing its 818-case API.
export async function executeP500RuntimeFixtures(namespace, fixtures) {
  if (!Array.isArray(fixtures) || fixtures.length !== 5 ||
      new Set(fixtures.map(row => row.id)).size !== 5)
    throw new Error('complete P500 inventory required');
  const records = [];
  for (const fixture of fixtures) {
    for (const mode of ['object', 'raw'])
      records.push(await executeSemanticRuntimeFixture(namespace, fixture, mode));
  }
  return records;
}

export const p500RuntimeSource = `
import { executeSemanticRuntimeFixture } from './m3-semantic-runtime-executor.mjs';
export ${executeP500RuntimeFixtures.toString()}
`;

const preparedP500Evidence = new WeakSet();
export async function prepareP500Evidence() {
  const fixtures = [];
  for await (const fixture of produceP500RuntimeFixtures()) fixtures.push(fixture);
  const freeze = value => {
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) freeze(child);
      Object.freeze(value);
    }
    return value;
  };
  freeze(fixtures);
  // Independent fixture results drive only this preparation subject, before load.
  const expected = [];
  for (const fixture of fixtures) {
    const compile = () => Promise.resolve(freeze(structuredClone(fixture.expected)));
    for (const mode of ['object', 'raw']) {
      expected.push(await executeSemanticRuntimeFixture({
        compileComposition: compile, compileCompositionJson: compile,
      }, fixture, mode));
    }
  }
  verifySemanticInventory(expected, fixtures, 5);
  const evidence = freeze({ fixtures, expected });
  preparedP500Evidence.add(evidence);
  return evidence;
}

export function verifyP500Records(records, evidence) {
  assert.ok(preparedP500Evidence.has(evidence), 'precomputed independent P500 evidence required');
  verifySemanticInventory(records, evidence.fixtures, 5);
  assert.deepEqual(records, evidence.expected, 'complete P500 local proof');
}

export const descriptorHelperNames = Object.freeze([
  'm3-descriptor-runtime-materializers.mjs',
  'm3-descriptor-runtime-executor.mjs',
]);

export const descriptorBrowserSource = `
import {
  executeDescriptorRuntimeFixture, executeDescriptorRuntimeFixtures,
} from './m3-descriptor-runtime-executor.mjs';
export async function runDescriptors(namespace, worker = false) {
  const response = await fetch('/dev/descriptor-fixtures.json');
  if (!response.ok) throw new Error('descriptor fixtures unavailable');
  const fixtures = await response.json();
  if (fixtures.length !== 68 || new Set(fixtures.map(row => row.id)).size !== 68)
    throw new Error('incomplete descriptor inventory');
  const foreign = fixtures.filter(row =>
    ['foreign', 'foreign-null', 'foreign-object'].includes(row.recipe.parameters.mode));
  if (foreign.length !== 3) throw new Error('foreign descriptor inventory');
  for (const row of fixtures) {
    if (row.applicability.foreignRealm !==
        (foreign.includes(row) ? 'required' : 'nonapplicable'))
      throw new Error('foreign applicability mismatch');
  }
  if (worker) {
    const records = [];
    for (const fixture of fixtures) {
      if (!foreign.includes(fixture))
        records.push(await executeDescriptorRuntimeFixture(namespace, fixture));
    }
    return { records, unmet: foreign.map(row => ({
      id: row.id, capability: 'foreign-realm', applicability: 'non-applicable',
      code: 'descriptor.foreign-realm-unavailable',
    })) };
  }
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.src = '/dev/descriptor-blank.html';
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('descriptor frame timeout')), 10000);
      frame.onload = () => { clearTimeout(timer); resolve(); };
      frame.onerror = () => { clearTimeout(timer); reject(new Error('descriptor frame failed')); };
      document.body.append(frame);
    });
    const foreignWindow = frame.contentWindow;
    if (foreignWindow.location.origin !== location.origin ||
        foreignWindow.location.pathname !== '/dev/descriptor-blank.html')
      throw new Error('descriptor frame identity');
    const ObjectConstructor = foreignWindow.Object;
    const ArrayConstructor = foreignWindow.Array;
    const foreignRealmFactory = () => ({
      objectPrototype: ObjectConstructor.prototype,
      arrayPrototype: ArrayConstructor.prototype,
      record: () => new ObjectConstructor(),
      nullRecord: () => ObjectConstructor.create(null),
      array: () => new ArrayConstructor(),
    });
    return {
      records: await executeDescriptorRuntimeFixtures(namespace, fixtures, { foreignRealmFactory }),
      unmet: [],
    };
  } finally {
    frame.onload = null;
    frame.onerror = null;
    frame.remove();
  }
}
`;

export function descriptorUnmet(fixtures, worker = false) {
  const foreign = fixtures.filter(row =>
    ['foreign', 'foreign-null', 'foreign-object'].includes(row.recipe.parameters.mode));
  assert.equal(foreign.length, 3, 'three foreign descriptors');
  return worker ? foreign.map(row => ({
    id: row.id, capability: 'foreign-realm', applicability: 'non-applicable',
    code: 'descriptor.foreign-realm-unavailable',
  })) : [];
}

export function verifyDescriptorRecords(evidence, fixtures, worker = false) {
  assert.ok(Array.isArray(fixtures));
  assert.equal(fixtures.length, 68, 'complete descriptor inventory');
  assert.equal(new Set(fixtures.map(row => row.id)).size, 68, 'unique descriptor IDs');
  const foreign = fixtures.filter(row =>
    ['foreign', 'foreign-null', 'foreign-object'].includes(row.recipe.parameters.mode));
  assert.equal(foreign.length, 3, 'three foreign descriptors');
  for (const fixture of fixtures) {
    assert.equal(typeof fixture.id, 'string');
    assert.ok(fixture.id.length > 0);
    assert.equal(fixture.category, fixture.recipe.factoryId);
    assert.deepEqual(fixture.applicability, {
      object: 'applicable',
      raw: 'nonapplicable: descriptor semantics are not a byte carrier',
      foreignRealm: foreign.includes(fixture) ? 'required' : 'nonapplicable',
      privateSnapshot: 'nonapplicable: public result cannot expose admission snapshots',
      resultOwnership: 'applicable',
    }, 'descriptor applicability');
  }
  keys(evidence, ['records', 'unmet']);
  assert.deepEqual(evidence.unmet, descriptorUnmet(fixtures, worker),
    'exact non-applicable foreign capability IDs and reasons');
  const applicable = fixtures.filter(row => !worker || !foreign.includes(row));
  assert.ok(Array.isArray(evidence.records));
  assert.equal(evidence.records.length, worker ? 65 : 68, 'no skipped descriptor observations');
  assert.deepEqual(evidence.records.map(row => row.id), applicable.map(row => row.id));
  const measure = value => {
    if (value === null || typeof value !== 'object')
      return { containers: 0, mutationRejections: 0 };
    const total = { containers: 1,
      mutationRejections: 3 + 2 * Reflect.ownKeys(value).length };
    for (const child of Object.values(value)) {
      const nested = measure(child);
      total.containers += nested.containers;
      total.mutationRejections += nested.mutationRejections;
    }
    return total;
  };
  const mutations = value => {
    if (value === null || typeof value !== 'object') return 0;
    let count = 0;
    for (const key of Object.keys(value)) {
      const child = value[key];
      count += child !== null && typeof child === 'object' ? mutations(child) : 1;
    }
    return count;
  };
  for (let index = 0; index < applicable.length; index += 1) {
    const fixture = applicable[index], row = evidence.records[index];
    keys(row, ['id', 'category', 'mode', 'applicability', 'result', 'observations']);
    assert.equal(row.category, fixture.category);
    assert.equal(row.mode, 'object');
    assert.deepEqual(row.applicability, fixture.applicability);
    assert.deepEqual(row.result, fixture.expected, `${row.id}: full expected result`);
    assert.deepEqual(row.observations, {
      ...measure(fixture.expected),
      getterCalls: 0,
      lengthAttempt: fixture.fixtureExpected.lengthAttempt,
      foreignRealm: foreign.includes(fixture) ? 'supplied' : 'nonapplicable',
      callerWrapperMutated: true,
      nestedMutations: fixture.templates.declarations.reduce(
        (sum, document) => sum + mutations(document), 0) + mutations(fixture.templates.profile),
    }, `${row.id}: local descriptor observations`);
    assert.ok(row.observations.nestedMutations > 0);
  }
}

export const invocationHelperNames = Object.freeze([
  'm3-invocation-runtime-materializers.mjs',
  'm3-invocation-runtime-executor.mjs',
  'm2-raw-invocation-expectations.mjs',
]);

// Fixed literal code only; the selected identity is data passed to this factory.
export const invocationForeignSource = `((id) => {
  switch (id) {
    case 'foreign-null-frozen-wrapper':
      return { input: Object.freeze(Object.assign(Object.create(null), {
        declarations: Object.freeze([new Uint8Array([1])]),
        profile: new Uint8Array([2]),
      })) };
    case 'realm-array-cleared': {
      let input = {
        declarations: [new Uint8Array([1, 2])], profile: new Uint8Array([3]),
      };
      return { input, after() {
        input.declarations[0].fill(77); input.profile.fill(78); input = null;
      } };
    }
    case 'realm-shared-both':
      return { input: {
        declarations: [new Uint8Array(new SharedArrayBuffer(4))],
        profile: new Uint8Array(new SharedArrayBuffer(4, { maxByteLength: 8 })),
      } };
    default: throw new Error('unknown foreign invocation identity');
  }
})`;

const invocationForeignIds = Object.freeze([
  'foreign-null-frozen-wrapper', 'realm-array-cleared', 'realm-shared-both',
]);
export function invocationUnmet(fixtures, realm) {
  assert.ok(['main', 'window', 'worker'].includes(realm), 'invocation realm');
  return fixtures.flatMap(({ id }) => {
    const capability = realm === 'worker' && invocationForeignIds.includes(id)
      ? 'foreign-realm'
      : realm !== 'main' && id === 'dense-offset-buffer' ? 'node-buffer' : null;
    return capability ? [{
      id, capability, applicability: 'non-applicable',
      code: `invocation.${capability}-unavailable`,
    }] : [];
  });
}

export async function prepareInvocationEvidence(fixtures) {
  assert.deepEqual(fixtures, [...produceInvocationRuntimeFixtures()],
    'closed independent invocation fixtures');
  const foreignRealmFactory = runInNewContext(invocationForeignSource,
    Object.create(null), { contextCodeGeneration: { strings: false, wasm: false } });
  const freeze = value => {
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) freeze(child);
      Object.freeze(value);
    }
    return value;
  };
  const records = [];
  for (const fixture of fixtures) {
    // Independent expected result and native mutation proof, before candidate loading.
    const expected = freeze(structuredClone(fixture.expected));
    records.push(await executeInvocationRuntimeFixture({
      compileCompositionJson: () => Promise.resolve(expected),
    }, fixture, { nodeBuffer: Buffer, foreignRealmFactory }));
  }
  return Object.fromEntries(['main', 'window', 'worker'].map(realm => {
    const unmet = invocationUnmet(fixtures, realm);
    return [realm, {
      records: records.filter(row => !unmet.some(missing => missing.id === row.id)),
      unmet,
    }];
  }));
}

export function verifyInvocationRecords(evidence, fixtures, expected, realm) {
  assert.deepEqual(fixtures, [...produceInvocationRuntimeFixtures()],
    'closed independent invocation fixtures');
  keys(evidence, ['records', 'unmet']);
  const unmet = invocationUnmet(fixtures, realm);
  assert.deepEqual(evidence.unmet, unmet, 'exact unmet invocation capability IDs');
  const applicable = fixtures.filter(row => !unmet.some(missing => missing.id === row.id));
  assert.equal(evidence.records.length, { main: 62, window: 61, worker: 58 }[realm],
    'no skipped invocation observations');
  assert.deepEqual(evidence.records.map(row => row.id), applicable.map(row => row.id));
  for (let index = 0; index < applicable.length; index += 1) {
    const row = evidence.records[index], fixture = applicable[index];
    keys(row, ['id', 'mode', 'result', 'observations']);
    assert.equal(row.mode, 'raw');
    assert.deepEqual(row.result, fixture.expected, `${row.id}: full expected result`);
    assert.equal(row.observations.foreignRealm, invocationForeignIds.includes(row.id));
    assert.equal(row.observations.nodeBuffer, row.id === 'dense-offset-buffer');
    assert.equal(row.observations.getterCalls, 0);
  }
  assert.deepEqual(evidence, expected[realm], 'complete invocation local proof');
}

export const invocationBrowserSource = `
import { executeInvocationRuntimeFixture } from './m3-invocation-runtime-executor.mjs';
export async function runInvocations(namespace, fixtures, worker = false) {
  let frame;
  try {
    if (!worker) {
      frame = document.createElement('iframe');
      frame.hidden = true;
      frame.src = '/dev/descriptor-blank.html';
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('invocation frame timeout')), 10000);
        frame.onload = () => { clearTimeout(timer); resolve(); };
        frame.onerror = () => { clearTimeout(timer); reject(new Error('invocation frame failed')); };
        document.body.append(frame);
      });
      if (frame.contentWindow.location.origin !== location.origin ||
          frame.contentWindow.location.pathname !== '/dev/descriptor-blank.html')
        throw new Error('invocation frame identity');
    }
    const foreignRealmFactory = id => {
      const w = frame.contentWindow;
      const input = new w.Object();
      input.declarations = new w.Array();
      switch (id) {
        case 'foreign-null-frozen-wrapper':
          w.Object.setPrototypeOf(input, null);
          input.declarations.push(new w.Uint8Array([1]));
          input.profile = new w.Uint8Array([2]);
          w.Object.freeze(input.declarations); w.Object.freeze(input);
          return { input };
        case 'realm-array-cleared': {
          input.declarations.push(new w.Uint8Array([1, 2]));
          input.profile = new w.Uint8Array([3]);
          let retained = input;
          return { input, after() {
            retained.declarations[0].fill(77); retained.profile.fill(78); retained = null;
          } };
        }
        case 'realm-shared-both':
          input.declarations.push(new w.Uint8Array(new w.SharedArrayBuffer(4)));
          input.profile = new w.Uint8Array(new w.SharedArrayBuffer(4, { maxByteLength: 8 }));
          return { input };
        default: throw new Error('unknown foreign invocation identity');
      }
    };
    const records = [], unmet = [];
    for (const fixture of fixtures) {
      const capability = worker && fixture.applicability.foreignRealm === 'required'
        ? 'foreign-realm' : fixture.id === 'dense-offset-buffer' ? 'node-buffer' : null;
      if (capability) unmet.push({ id: fixture.id, capability, applicability: 'non-applicable',
        code: 'invocation.' + capability + '-unavailable' });
      else records.push(await executeInvocationRuntimeFixture(namespace, fixture,
        worker ? {} : { foreignRealmFactory }));
    }
    return { records, unmet };
  } finally {
    if (frame) { frame.onload = null; frame.onerror = null; frame.remove(); }
  }
}
`;

export function routeHandler(inputRoutes) {
  // Copy once; callers cannot mutate served bytes through their original map.
  const routes = new Map([...inputRoutes].map(([path, row]) =>
    [path, { type: row.type, bytes: Buffer.from(row.bytes) }]));
  return (request, response) => {
    const address = request.socket.localPort;
    const allowed = request.method === 'GET' &&
      request.headers.host === `127.0.0.1:${address}` &&
      typeof request.url === 'string' &&
      /^\/[A-Za-z0-9_./-]*$/.test(request.url) &&
      !request.url.split('/').some(part => part === '.' || part === '..');
    const row = allowed ? routes.get(request.url) : undefined;
    response.writeHead(row ? 200 : 404, {
      'Content-Type': row?.type ?? 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; frame-src 'self'; base-uri 'none'; frame-ancestors ${request.url === '/dev/descriptor-blank.html' ? "'self'" : "'none'"}`,
    });
    response.end(row?.bytes ?? 'unavailable');
  };
}

const realmSource = `
import { executeRuntimeFixtures } from './m3-runtime-executor.mjs';
import { executeSemanticRuntimeFixtures } from './m3-semantic-runtime-executor.mjs';
import { executeP500RuntimeFixtures } from './p500-runtime.mjs';
import { runDescriptors } from './descriptor-browser.mjs';
import { runInvocations } from './invocation-browser.mjs';
import { runM3NativeSupplement } from './m3-object-runtime.mjs';
import { factories } from './m3-object-factories.mjs';
export async function run(rootURL, realm) {
  if (!isSecureContext || !crossOriginIsolated ||
      typeof SharedArrayBuffer !== 'function' || !crypto.subtle) {
    throw new Error('required secure context / SAB unavailable');
  }
  const root = new URL(rootURL);
  if (root.origin !== location.origin || !root.pathname.startsWith('/archive/') ||
      root.search || root.hash) throw new Error('invalid explicit root URL');
  if ((realm === 'window') !== (typeof document === 'object')) {
    throw new Error('incorrect executing realm');
  }
  const response = await fetch('/dev/fixtures.json');
  if (!response.ok) throw new Error('fixtures unavailable');
  const fixtures = await response.json();
  const semanticResponse = await fetch('/dev/semantic-fixtures.json');
  if (!semanticResponse.ok) throw new Error('semantic fixtures unavailable');
  const semanticFixtures = await semanticResponse.json();
  const p500Response = await fetch('/dev/p500-fixtures.json');
  if (!p500Response.ok) throw new Error('P500 fixtures unavailable');
  const p500Fixtures = await p500Response.json();
  const invocationResponse = await fetch('/dev/invocation-fixtures.json');
  if (!invocationResponse.ok) throw new Error('invocation fixtures unavailable');
  const invocationFixtures = await invocationResponse.json();
  const objectResponse = await fetch('/dev/m3-object-inputs.json');
  if (!objectResponse.ok) throw new Error('object fixture authority unavailable');
  const objectInputs = await objectResponse.json();
  const namespace = await import(root.href);
  const invocations = await runInvocations(namespace, invocationFixtures, realm === 'dedicated-module-worker');
  const records = await executeRuntimeFixtures(namespace, fixtures);
  const semanticRecords = await executeSemanticRuntimeFixtures(namespace, semanticFixtures);
  const p500Records = await executeP500RuntimeFixtures(namespace, p500Fixtures);
  const descriptors = await runDescriptors(namespace, realm === 'dedicated-module-worker');
  const supplement = await runM3NativeSupplement(namespace, factories, objectInputs.authority,
    objectInputs.orderedManyFixtures, p500Fixtures[0]);
  return { realm, secureContext: isSecureContext, crossOriginIsolated,
    sharedArrayBuffer: typeof SharedArrayBuffer === 'function',
    userAgent: navigator.userAgent, records, semanticRecords, p500Records, descriptors, invocations, ...supplement };
}
`;
const workerSource = `
import { run } from './realm.mjs';
self.onmessage = async event => {
  self.onmessage = null;
  try {
    self.postMessage({ value: await run(event.data.rootURL, 'dedicated-module-worker') });
  } catch (error) {
    self.postMessage({ error: String(error?.stack ?? error) });
  } finally {
    self.close();
  }
};
`;

async function archiveIdentity(input) {
  const { readPackageArchive } = await import('./support/package-archive.mjs');
  return readPackageArchive(await readFile(input.archivePath), {
    sha256: input.expectedSha256, integrity: input.integrity,
  });
}

async function stopProcess(child, exited) {
  if (!child?.pid) return;
  const kill = signal => {
    try { process.kill(-child.pid, signal); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
  };
  // The detached process group belongs exclusively to this invocation.
  kill('SIGTERM');
  try { await bounded(exited, 5_000, 'Chromium exit'); }
  catch { kill('SIGKILL'); await bounded(exited, 5_000, 'Chromium kill'); }
  kill('SIGKILL');
}

export async function runChromiumConsumer(rawInput) {
  const { auditM1JavaScriptClosure } = await import('./support/m1-javascript-closure.ts');
  const input = validateInput(rawInput);
  assertM3NativeController(fileURLToPath(new URL('../../', import.meta.url)), input.exactSourceSHA, process.version);
  assert.ok(['linux', 'darwin'].includes(platform()), 'POSIX process groups required');
  const archive = await archiveIdentity(input);
  const publicRoot = publicArchiveRoot(archive.files);
  const closure = (await auditM1JavaScriptClosure(archive.files, 'm2-generated'));
  const fixtures = produceRuntimeFixtures();
  const semanticFixtures = [...produceSemanticRuntimeFixtures()];
  const p500Evidence = await prepareP500Evidence();
  const objectEvidence = await prepareM3NativeSupplement();
  const descriptorFixtures = [...produceDescriptorRuntimeFixtures()];
  const invocationFixtures = [...produceInvocationRuntimeFixtures()];
  const invocationExpected = await prepareInvocationEvidence(invocationFixtures);
  const out = input.uniqueOutputDir;
  await mkdir(out, { mode: 0o700 }); // Existing output is never reused.
  const profile = join(out, 'profile');
  let server, child, exited, cdp, log;
  let observations;
  try {
    await mkdir(profile, { mode: 0o700 });
    await mkdir(join(out, 'home'), { mode: 0o700 });
    await mkdir(join(out, 'tmp'), { mode: 0o700 });
    const routes = new Map();
    const add = (path, bytes, type = 'text/javascript; charset=utf-8') =>
      routes.set(path, { bytes: Buffer.from(bytes), type });
    for (const path of closure.modules) add(`/archive/${path}`, archive.files.get(path));
    add('/dev/fixtures.json', json(fixtures), 'application/json');
    add('/dev/semantic-fixtures.json', json(semanticFixtures), 'application/json');
    add('/dev/p500-fixtures.json', json(p500Evidence.fixtures), 'application/json');
    add('/dev/p500-runtime.mjs', p500RuntimeSource);
    for (const [name, source] of objectEvidence.modules) add(`/dev/${name}`, source);
    add('/dev/m3-object-inputs.json', json({ authority: objectEvidence.authority,
      orderedManyFixtures: objectEvidence.orderedManyFixtures }), 'application/json');
    add('/dev/descriptor-fixtures.json', json(descriptorFixtures), 'application/json');
    add('/dev/descriptor-browser.mjs', descriptorBrowserSource);
    add('/dev/invocation-browser.mjs', invocationBrowserSource);
    add('/dev/invocation-fixtures.json', json(invocationFixtures), 'application/json');
    add('/dev/descriptor-blank.html', '<!doctype html><title>Owned descriptor realm</title>',
      'text/html; charset=utf-8');
    add('/dev/realm.mjs', realmSource);
    add('/dev/worker.mjs', workerSource);
    add('/index.html', '<!doctype html><meta charset="utf-8"><title>M3 diagnostic</title>',
      'text/html; charset=utf-8');
    for (const name of ['m3-runtime-materializers.mjs', 'm3-runtime-executor.mjs', 'm3-semantic-runtime-executor.mjs', ...descriptorHelperNames, ...invocationHelperNames]) {
      add(`/dev/${name}`, await readFile(new URL(`./support/${name}`, import.meta.url)));
    }
    await writeFile(join(out, 'm3-object-inputs.json'), JSON.stringify({ authority: objectEvidence.authority,
      orderedManyFixtures: objectEvidence.orderedManyFixtures }) + '\n', { flag: 'wx' });
    await writeFile(join(out, 'invocation-fixtures.json'), json(invocationFixtures), { flag: 'wx' });
    await writeFile(join(out, 'invocation-expected.json'), json(invocationExpected), { flag: 'wx' });
    await writeFile(join(out, 'semantic-fixtures.json'), json(semanticFixtures), { flag: 'wx' });
    await writeFile(join(out, 'p500-fixtures.json'), json(p500Evidence.fixtures), { flag: 'wx' });
    await writeFile(join(out, 'p500-expected.json'), json(p500Evidence.expected), { flag: 'wx' });
    await writeFile(join(out, 'descriptor-fixtures.json'), json(descriptorFixtures), { flag: 'wx' });
    await writeFile(join(out, 'descriptor-expected.json'), json(descriptorFixtures.map(
      ({ id, category, applicability, expected }) =>
        ({ id, category, mode: 'object', applicability, result: expected }))), { flag: 'wx' });
    await writeFile(join(out, 'semantic-expected.json'), json(semanticFixtures.flatMap(
      ({ id, category, expected }) => ['object', 'raw'].map(mode =>
        ({ id, category, mode, result: expected })))), { flag: 'wx' });
    await writeFile(join(out, 'fixtures.json'), json(fixtures), { flag: 'wx' });
    await writeFile(join(out, 'expected.json'),
      json(fixtures.map(({ id, expected }) => ({ id, result: expected }))), { flag: 'wx' });
    await mkdir(join(out, 'dev'));
    for (const [path, row] of routes) {
      if (path.startsWith('/dev/')) {
        await writeFile(join(out, path.slice(1)), row.bytes, { flag: 'wx' });
      }
    }
    const runnerFiles = [
      new URL(import.meta.url), new URL('./support/m3-cdp.mjs', import.meta.url),
      new URL('./support/m3-runtime-fixture-producer.mjs', import.meta.url),
      new URL('./support/m3-semantic-runtime-fixtures.mjs', import.meta.url),
      new URL('./support/m3-p500-runtime-fixtures.mjs', import.meta.url),
      new URL('./support/resource-profile-v2.mjs', import.meta.url),
      new URL('./support/scale-output.mjs', import.meta.url),
      new URL('./support/m3-descriptor-runtime-fixtures.mjs', import.meta.url),
      new URL('./support/m3-invocation-runtime-fixtures.mjs', import.meta.url),
      new URL('./m2-candidate/object-descriptor-cases.mjs', import.meta.url),
      ...['m3-object-runtime.ts', 'm3-object-runtime-fixtures.ts', 'object-subject-cases.mjs',
        'object-resource-admission.mjs', 'object-resource-semantics.mjs',
        'object-resource-coverage-cases.mjs'].map(name => new URL(`./support/${name}`, import.meta.url)),
    ];
    const runnerIdentity = [];
    for (const url of runnerFiles) {
      runnerIdentity.push({ url: url.href, sha256: sha256(await readFile(url)) });
    }
    const metadata = {
      input, status: 'prepared', claim: 'not-claimed', scope: 'PARTIAL raw123 + semantic818/object+raw + P500 five/object+raw (10 calls per realm) + descriptor68/window and descriptor65/worker (3 explicitly non-applicable foreign-realm IDs); M1 object56 groups + ordered-many pair + four concurrent orders; runtime conformance not claimed',
      review: 'pending independent review', purpose: 'diagnostic',
      promotion: 'none; not the six-runtime matrix',
      node: process.version, os: platform(), arch: arch(), publicRoot,
      archiveSha256: archive.sha256, integrity: archive.integrity,
      inventory: archive.inventory, fixtureSha256: sha256(json(fixtures)),
      semanticFixtureSha256: sha256(json(semanticFixtures)),
      p500FixtureSha256: sha256(json(p500Evidence.fixtures)),
      p500ExpectedSha256: sha256(json(p500Evidence.expected)),
      descriptorFixtureSha256: sha256(json(descriptorFixtures)),
      invocationFixtureSha256: sha256(json(invocationFixtures)),
      invocationExpectedSha256: sha256(json(invocationExpected)),
      objectAuthoritySha256: objectEvidence.authoritySha256,
      objectAuthoritySources: objectEvidence.authoritySources,
      invocationCoverage: 'window61; worker58; Node Buffer non-applicable in browser realms; foreign-realm non-applicable in worker',
      runnerIdentity,
      routes: [...routes].map(([path, row]) => ({ path, sha256: sha256(row.bytes) })),
    };
    await writeFile(join(out, 'metadata.json'), json(metadata), { flag: 'wx' });
    server = createServer(routeHandler(routes));
    server.requestTimeout = 10_000;
    server.headersTimeout = 10_000;
    await bounded(new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    }), 10_000, 'HTTP startup');
    const origin = `http://127.0.0.1:${server.address().port}`;
    const args = [
      '--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
      `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
      '--disable-background-networking', '--disable-component-update', '--disable-sync',
      '--disable-extensions', '--disable-default-apps', '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', 'about:blank',
    ];
    const env = { HOME: join(out, 'home'), TMPDIR: join(out, 'tmp'), LANG: 'C.UTF-8' };
    await writeFile(join(out, 'launch.json'), json({ executable: input.chromiumExecutable, args, env, origin }),
      { flag: 'wx' });
    log = await open(join(out, 'chromium.log'), 'wx');
    child = spawn(input.chromiumExecutable, args, {
      env, cwd: out, detached: true, stdio: ['ignore', log.fd, log.fd],
    });
    exited = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
    exited.catch(() => {});
    let endpoint;
    const deadline = Date.now() + 30_000;
    while (!endpoint && Date.now() < deadline) {
      assert.ok(child.exitCode === null && child.signalCode === null, 'Chromium exited during startup');
      try {
        const lines = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).trim().split('\n');
        assert.equal(lines.length, 2);
        assert.match(lines[0], /^[1-9]\d{0,4}$/);
        assert.ok(Number(lines[0]) <= 65535);
        assert.match(lines[1], /^\/devtools\/browser\/[A-Za-z0-9-]+$/);
        endpoint = `ws://127.0.0.1:${lines[0]}${lines[1]}`;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await Promise.race([delay(100), exited.then(() => { throw new Error('Chromium exited'); })]);
      }
    }
    assert.ok(endpoint, 'Chromium startup timeout');
    cdp = await connectCDP(endpoint);
    const version = await cdp.call('Browser.getVersion');
    await writeFile(join(out, 'browser-version.json'), json(version), { flag: 'wx' });
    assert.equal(version.product, input.expectedBrowserVersion, 'exact browser version');
    const { targetId } = await cdp.call('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.call('Target.attachToTarget', { targetId, flatten: true });
    await cdp.call('Page.enable', {}, sessionId);
    const loaded = cdp.event('Page.loadEventFired', sessionId);
    const navigation = await cdp.call('Page.navigate', { url: `${origin}/index.html` }, sessionId);
    assert.ok(!navigation.errorText, navigation.errorText);
    await loaded;
    const evaluate = async expression => {
      const result = await cdp.call('Runtime.evaluate', {
        expression, awaitPromise: true, returnByValue: true,
      }, sessionId, 120_000);
      assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
      assert.ok(Object.hasOwn(result.result, 'value'), 'missing complete CDP value');
      return result.result.value;
    };
    const rootURL = JSON.stringify(`${origin}${publicRoot}`);
    const windowResult = await evaluate(`import('/dev/realm.mjs').then(m => m.run(${rootURL}, 'window'))`);
    await writeFile(join(out, 'window.json'), JSON.stringify(windowResult) + '\n', { flag: 'wx' });
    verifyRecords(windowResult.records, fixtures);
    verifySemanticRecords(windowResult.semanticRecords, semanticFixtures);
    verifyP500Records(windowResult.p500Records, p500Evidence);
    verifyDescriptorRecords(windowResult.descriptors, descriptorFixtures);
    verifyInvocationRecords(windowResult.invocations, invocationFixtures, invocationExpected, 'window');
    await verifyM3NativeSupplementRecords(windowResult, objectEvidence, p500Evidence.fixtures[0]);
    const workerResult = await evaluate(`new Promise((resolve, reject) => {
      const worker = new Worker('/dev/worker.mjs', { type: 'module' });
      const timer = setTimeout(() => { worker.terminate(); reject(new Error('worker timeout')); }, 110000);
      const finish = () => { clearTimeout(timer); worker.terminate(); };
      worker.onmessage = event => { finish(); event.data.error ? reject(new Error(event.data.error)) : resolve(event.data.value); };
      worker.onerror = event => { finish(); reject(new Error(event.message)); };
      worker.onmessageerror = () => { finish(); reject(new Error('worker transport')); };
      worker.postMessage({ rootURL: ${rootURL} });
    })`);
    await writeFile(join(out, 'worker.json'), JSON.stringify(workerResult) + '\n', { flag: 'wx' });
    verifyRecords(workerResult.records, fixtures);
    verifySemanticRecords(workerResult.semanticRecords, semanticFixtures);
    verifyP500Records(workerResult.p500Records, p500Evidence);
    verifyDescriptorRecords(workerResult.descriptors, descriptorFixtures, true);
    verifyInvocationRecords(workerResult.invocations, invocationFixtures, invocationExpected, 'worker');
    await verifyM3NativeSupplementRecords(workerResult, objectEvidence, p500Evidence.fixtures[0]);
    observations = { version, window: windowResult, worker: workerResult };
    for (const [name, realm] of [['window', 'window'], ['worker', 'dedicated-module-worker']]) {
      assert.equal(observations[name].realm, realm);
      for (const flag of ['secureContext', 'crossOriginIsolated', 'sharedArrayBuffer']) {
        assert.equal(observations[name][flag], true);
      }
    }
  } finally {
    cdp?.close();
    try { await stopProcess(child, exited); }
    finally {
      if (server) {
        server.closeAllConnections();
        await bounded(new Promise((resolve, reject) => server.close(error =>
          error && error.code !== 'ERR_SERVER_NOT_RUNNING' ? reject(error) : resolve())),
        5_000, 'HTTP teardown');
      }
      await log?.close();
    }
  }
  const after = await archiveIdentity(input);
  assert.equal(after.sha256, archive.sha256, 'unchanged archive after teardown');
  await rm(profile, { recursive: true, force: true });
  const result = { status: 'verified', claim: 'not-claimed', scope: 'PARTIAL raw123 + semantic818/object+raw + P500 five/object+raw (10 calls per realm) + descriptor68/window and descriptor65/worker (3 explicitly non-applicable foreign-realm IDs); M1 object56 groups + ordered-many pair + four concurrent orders; runtime conformance not claimed',
    review: 'pending independent review', promotion: 'none', exactSourceSHA: input.exactSourceSHA,
    archiveSha256: after.sha256, integrity: after.integrity, os: platform(), arch: arch(), observations };
  await writeFile(join(out, 'result.pending.json'), JSON.stringify(result) + '\n', { flag: 'wx' });
  await rename(join(out, 'result.pending.json'), join(out, 'result.json'));
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.equal(process.argv.length, 3, 'supply one absolute JSON input file');
  assert.ok(isAbsolute(process.argv[2]));
  await runChromiumConsumer(JSON.parse(await readFile(process.argv[2], 'utf8')));
}
