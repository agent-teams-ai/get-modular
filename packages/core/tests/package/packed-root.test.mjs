import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readPackageArchive } from '../qualification-support/support/package-archive.mjs';
import { auditM1DeclarationClosure } from '../qualification-support/support/m1-declarations-closure.ts';
import { auditM1JavaScriptClosure } from '../qualification-support/support/m1-javascript-closure.ts';
import { prepareM1PackedConsumers, m1NodeEnvironment, m2RuntimeNames as runtimeNames } from '../qualification-support/support/m1-packed-consumers.mjs';
import { readNpmPackResult } from './npm-pack-result.mjs';

const repo = fileURLToPath(new URL('../../../../', import.meta.url));
const require = createRequire(import.meta.url);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function npmCli() {
  const binary = await realpath(process.execPath);
  const candidates = [join(dirname(binary), 'node_modules/npm/bin/npm-cli.js'),
    join(dirname(dirname(binary)), 'lib/node_modules/npm/bin/npm-cli.js')];
  if (process.env.npm_execpath?.endsWith('npm-cli.js')) candidates.unshift(process.env.npm_execpath);
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    try {
      const target = await realpath(join(directory, 'npm'));
      if (target.endsWith('npm-cli.js')) candidates.push(target);
    } catch (error) { if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error; }
  }
  for (const path of candidates) { try { await access(path); return await realpath(path); } catch {} }
  throw new Error('The pinned Node toolchain must provide npm-cli.js; no shell or download fallback is used.');
}

async function program(path, version) {
  path = await realpath(path);
  return { path, version, sha256: hash(await readFile(path)) };
}

// This adapter owns one disposable pack and all physical/content/source
// comparisons. Its local tool observations are not retained build provenance.
// The private shared harness owns the complete consumer inventory and bodies.
test('packed M2 exposes one root across Node and TypeScript consumers', async t => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'gm-packed-consumer-')));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const osEnvironment = {};
  if (process.platform === 'win32') {
    for (const key of ['SystemRoot', 'WINDIR']) {
      if (process.env[key] !== undefined) osEnvironment[key] = process.env[key];
    }
  }
  const node = await program(process.execPath, process.version);
  const npmPath = await npmCli();
  const npmManifest = JSON.parse(await readFile(join(dirname(dirname(npmPath)), 'package.json'), 'utf8'));
  assert.equal(npmManifest.name, 'npm');
  const npm = await program(npmPath, npmManifest.version);
  const compilers = [];
  for (const name of ['typescript', 'typescript-minimum']) {
    const manifestPath = require.resolve(`${name}/package.json`);
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    assert.equal(manifest.name, 'typescript');
    assert.equal(manifest.version, '7.0.2', `${name} stays exactly pinned`);
    if (!compilers.some(compiler => compiler.version === manifest.version)) compilers.push({ name, ...await program(join(dirname(manifestPath), 'bin/tsc'), manifest.version) });
  }
  assert.equal(compilers[0].version, '7.0.2', 'the build compiler remains pinned');
  assert.equal(compilers.length, 1, 'equal minimum and current versions execute once');

  const packContext = join(temporary, 'pack-context');
  await mkdir(packContext);
  await mkdir(join(packContext, 'cache'));
  await mkdir(join(packContext, 'tmp'));
  const userconfig = join(packContext, 'user.npmrc');
  const globalconfig = join(packContext, 'global.npmrc');
  await writeFile(userconfig, '\n', { flag: 'wx' });
  await writeFile(globalconfig, '\n', { flag: 'wx' });
  const env = m1NodeEnvironment({ node: node.path, temporary: join(packContext, 'tmp'),
    cache: join(packContext, 'cache'), userconfig, globalconfig, osEnvironment });
  const args = [npm.path, 'pack', '--ignore-scripts', '--json', '--pack-destination', temporary];
  const cwd = join(repo, 'packages/core');
  const manifestBytes = await readFile(join(cwd, 'package.json'));
  const manifest = JSON.parse(manifestBytes);
  const result = spawnSync(node.path, args, { cwd, env, encoding: 'utf8',
    timeout: 60_000, maxBuffer: 4_000_000, killSignal: 'SIGKILL', windowsHide: true });
  // Capture the pack outcome before any assertion or JSON parsing can throw.
  const packObservation = { phase: 'pack', command: { executable: node.path, args, cwd, env },
    status: result.status, signal: result.signal,
    error: result.error ? { code: result.error.code ?? null, message: result.error.message.slice(0, 8192) } : null,
    timedOut: result.error?.code === 'ETIMEDOUT',
    outputLimitExceeded: result.error?.code === 'ENOBUFS',
    stdout: (result.stdout ?? '').slice(0, 4_000_000), stderr: (result.stderr ?? '').slice(0, 4_000_000) };
  if (result.error || result.signal || result.status !== 0) t.diagnostic(JSON.stringify(packObservation));
  assert.ifError(result.error);
  assert.equal(result.signal, null, `child terminated by ${result.signal}`);
  assert.ok(Number.isInteger(result.status), 'child must complete with an exit status');
  assert.equal(result.status, 0, packObservation.stdout + packObservation.stderr);
  const packed = readNpmPackResult(result.stdout, manifest);
  assert.deepEqual((await readdir(temporary)).filter(name => name.endsWith('.tgz')), [packed.filename],
    'pack must create exactly the reported archive');
  assert.ok(packed.files.every(file => !/(?:^|\/)(?:tests|self-composition|dist-seed|dist-stage0|dist-qualification)(?:\/|$)|witness-variant|\.variant\./u.test(file.path)),
    'the actual packed inventory excludes qualification roots and the replacement provider');
  assert.match(packed.filename, /^[A-Za-z0-9_.-]+\.tgz$/u);
  const archive = join(temporary, packed.filename);
  const bytes = await readFile(archive);
  assert.equal(packed.integrity, `sha512-${createHash('sha512').update(bytes).digest('base64')}`);
  const archiveHash = hash(bytes);
  const identity = { sha256: archiveHash, integrity: packed.integrity };
  const audited = readPackageArchive(bytes, identity);
  assert.deepEqual((await auditM1JavaScriptClosure(audited.files, 'm2-generated')).exports, runtimeNames,
    'the physical JavaScript members have the closed M2 purpose, imports and construction');
  assert.deepEqual((await auditM1DeclarationClosure(audited.files, 2, 'm2')).rootExports,
    ['CompileCompositionResult', 'CompositionPlan', 'CompositionProfile', 'Diagnostic', 'DiagnosticCode',
      'ModuleDeclaration', 'PlanDigest'].map(name => ({ name, kind: 'type' }))
      .concat(runtimeNames.map(name => ({ name, kind: 'value' }))),
    'the physical declarations preserve all accepted signatures, shapes and owners');
  assert.deepEqual(await readFile(join(cwd, 'package.json')), manifestBytes,
    'the source manifest remains unchanged while packing and auditing');
  assert.deepEqual(audited.files.get('package.json'), manifestBytes);
  assert.deepEqual(audited.inventory.map(({ path, size, mode }) => ({ path, size, mode })),
    [...packed.files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    'byte-derived physical inventory agrees with the npm report without losing duplicates');
  assert.deepEqual(audited.inventory.map(file => file.path),
    [...manifest.files, 'LICENSE', 'README.md', 'package.json'].sort(),
    'the real archive has exactly the reviewed files, license, documentation and manifest');
  assert.ok(audited.inventory.every(file => file.mode === 0o644), 'this package ships no executable files');
  assert.deepEqual(audited.files.get('LICENSE'), await readFile(join(repo, 'LICENSE')));

  const workspace = join(temporary, 'consumers');
  await mkdir(workspace);
  try {
    // Boundary probes prepare plans using the selected physical entry bytes.
    // The complete matrix below verifies the selected binary's reported version.
    for (const version of ['v24.18.0', 'v24.20.1', 'v26.10.0', 'v26.100.1']) {
      await t.test(`packed preparation admits public Node ${version}`, async () => {
        const boundaryWorkspace = join(temporary, `node-version-accepted-${version}`);
        await mkdir(boundaryWorkspace);
        const boundary = await prepareM1PackedConsumers({ diagnosticGeneration: 2, surface: 'm2',
          archive: { path: archive, identity, files: audited.files }, workspace: boundaryWorkspace,
          toolchain: { node: { ...node, version }, npm, compilers },
          contextId: `node-version-accepted-${version}`, osEnvironment });
        assert.equal(boundary.toolchain.node.version, version);
      });
    }
    const invalidVersions = [
      ['Node 24 below the public floor', 'v24.17.999'],
      ['Node 26 below the public floor', 'v26.9.999'],
      ['Node 25', 'v25.10.0'],
      ['Node 27', 'v27.0.0'],
      ['a prerelease', 'v26.10.0-rc.1'],
      ['build metadata', 'v26.10.0+build.1'],
      ['a leading-zero major', 'v026.10.0'],
      ['a leading-zero minor', 'v26.010.0'],
      ['a leading-zero patch', 'v26.10.00'],
      ['an unprefixed version', '26.10.0'],
      ['a missing patch', 'v26.10'],
      ['an extra component', 'v26.10.0.1'],
      ['a trailing newline', 'v24.18.0\n'],
      ['trailing whitespace', 'v26.10.0 '],
      ['an unsafe minor', 'v26.9007199254740992.0'],
      ['an unsafe patch', 'v26.10.9007199254740992'],
    ];
    for (const [index, [label, version]] of invalidVersions.entries()) {
      await t.test(`packed preparation rejects ${label}`, async () => {
        const boundaryWorkspace = join(temporary, `node-version-rejected-${index}`);
        await mkdir(boundaryWorkspace);
        await assert.rejects(() => prepareM1PackedConsumers({ diagnosticGeneration: 2, surface: 'm2',
          archive: { path: archive, identity, files: audited.files }, workspace: boundaryWorkspace,
          toolchain: { node: { ...node, version }, npm, compilers },
          contextId: `node-version-rejected-${index}`, osEnvironment }),
        { code: 'ERR_ASSERTION',
          message: /Node must be a canonical release in >=24\.18\.0 <25 \|\| >=26\.10\.0 <27/u });
        assert.deepEqual(await readdir(boundaryWorkspace), [], 'invalid Node metadata must fail before preparation writes');
      });
    }
    const prepared = await prepareM1PackedConsumers({ diagnosticGeneration: 2, surface: 'm2', archive: { path: archive, identity, files: audited.files },
      workspace, toolchain: { node, npm, compilers }, contextId: 'disposable-packed-root', osEnvironment });
    let lastCommand;
    const observe = async event => {
      if (event.kind === 'case-started') lastCommand = undefined;
      if (event.kind === 'command') lastCommand = event;
      if (event.kind === 'case-failed' || event.kind === 'case-rejected') {
        if (lastCommand) t.diagnostic(JSON.stringify(lastCommand));
        t.diagnostic(JSON.stringify(event));
      }
    };
    for (const row of prepared.cases) {
      await t.test(row.title, () => prepared.runCase(row.id, observe));
      if (prepared.progress().failed !== null) break;
    }
    assert.equal(prepared.progress().failed, null, 'every prepared consumer case must pass');
    assert.deepEqual(prepared.progress().pending, [], 'every prepared consumer case must execute');
    const completion = prepared.progress();
    t.diagnostic(JSON.stringify({ phase: 'packed-m2-completion', archive: identity,
      node: node.version, compilers: compilers.map(compiler => compiler.version),
      completed: completion.completed.length, pending: completion.pending.length, failed: completion.failed }));
  } finally {
    // Preserve the original final guard even when a subtest or preparation fails.
    assert.equal(hash(await readFile(archive)), archiveHash);
  }
});
