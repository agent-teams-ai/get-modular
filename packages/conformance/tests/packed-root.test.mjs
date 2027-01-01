import { pinnedPnpmCli } from "./support/pinned-pnpm.ts";
import { supportedCompilers } from "./support/compilers.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspace = resolve(packageRoot, "../..");
const require = createRequire(join(workspace, "package.json"));
const PEERS = ["assembly", "core", "resources"];

function run(command, args, cwd, timeout) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, `${command}: ${result.stderr}\n${result.stdout}`);
  return result.stdout.trim();
}

test("the archive installs beside its peer archives as one root-only ESM package", async (t) => {
  const temporary = await mkdtemp(join(tmpdir(), "conformance-pack-"));
  try {
    const pnpm = await pinnedPnpmCli(resolve(packageRoot, "../.."));
    const consumer = join(temporary, "consumer");
    const sources = {};
    const archiveDigests = {};
    for (const name of ["conformance", ...PEERS]) {
      const root = join(workspace, "packages", name);
      const filename = run(process.execPath, [pnpm, "--pm-on-fail=ignore", "pack", "--pack-destination", temporary], root)
        .split(/\r?\n/u).at(-1);
      assert.match(filename, /\.tgz$/u);
      const archive = resolve(temporary, filename);
      archiveDigests[name] = Buffer.from(await globalThis.crypto.subtle.digest("SHA-256", await readFile(archive)))
        .toString("hex");
      if (name === "conformance") {
        const entries = run("tar", ["-tzf", archive], temporary).split(/\r?\n/u).map(entry => entry.replace(/^package\//u, ""));
        assert.deepEqual(entries.filter(entry => !entry.startsWith("dist/")).sort(),
          ["CHANGELOG.md", "LICENSE", "README.md", "package.json"]);
        assert.ok(entries.includes("dist/index.js") && entries.includes("dist/index.d.ts"));
        assert.ok(entries.every(entry => !entry.startsWith("dist/") || /\.(?:js|d\.ts)$/u.test(entry)), entries.join(", "));
      }
      const installed = join(consumer, "node_modules/@get-modular", name);
      await mkdir(installed, { recursive: true });
      run("tar", ["-xzf", archive, "--strip-components=1", "-C", installed], temporary);
      if (name === "resources") {
        // A distinct installed copy of the exact same archive, not a forged Resources object.
        const foreign = join(consumer, "node_modules/foreign-resources");
        await mkdir(foreign, { recursive: true });
        run("tar", ["-xzf", archive, "--strip-components=1", "-C", foreign], temporary);
      }
      sources[name] = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    }

    const manifest = JSON.parse(await readFile(join(consumer, "node_modules/@get-modular/conformance/package.json"), "utf8"));
    assert.deepEqual(Object.keys(manifest.exports), ["."]);
    assert.equal(manifest.type, "module");
    assert.equal(Object.hasOwn(manifest, "private"), false);
    assert.deepEqual(manifest.publishConfig, { access: "public", registry: "https://registry.npmjs.org/" });
    // governance:test binds the source range to SUPPORTED_NODE_RANGE; the archive must keep it.
    assert.deepEqual(manifest.engines, sources.conformance.engines);
    // pnpm turns each workspace:^ peer into the caret range of the one 0.x minor in this workspace.
    assert.deepEqual(manifest.peerDependencies, Object.fromEntries(PEERS.map(name =>
      [`@get-modular/${name}`, `^${sources[name].version}`])));
    for (const field of ["dependencies", "optionalDependencies", "devDependencies", "peerDependenciesMeta"]) {
      assert.equal(manifest[field], undefined, field);
    }

    await writeFile(join(consumer, "package.json"), '{"type":"module"}\n');
    // The suite lives outside the repository: only installed archives are imported.
    await writeFile(join(consumer, "suite.mjs"), `
      import { declareModule, defineContract } from '@get-modular/assembly';
      import { contractSuite, runContractSuite } from '@get-modular/conformance';
      const owner = { authority: 'acme', path: ['orders'] };
      const contract = revision => defineContract()({ id: 'acme/orders', revision });
      const declare = revision => declareModule({
        moduleId: 'acme/orders-fake', implementationId: 'acme/orders-fake/default', owner,
        provides: [contract(revision).provide()], slots: [],
      });
      const suite = contractSuite(contract(1), { 'lists orders': async orders => { if (orders.list().length !== 1) throw Error('no order'); } });
      const registered = [];
      runContractSuite(suite, { name: 'fake', declaration: declare(1), create: () => ({ list: () => ['o1'] }) },
        (name, body) => registered.push({ name, body }));
      if (registered.length !== 1) throw Error('registered ' + registered.length);
      await registered[0].body();
      try {
        runContractSuite(suite, { name: 'fake', declaration: declare(2), create: () => ({}) }, () => { throw Error('registered'); });
        throw Error('revision mismatch accepted');
      } catch (error) {
        if (error.code !== 'conformance.suite.revision-mismatch') throw error;
      }
      for (const entry of [import.meta.resolve('@get-modular/conformance'), import.meta.resolve('@get-modular/assembly')]) {
        if (!entry.includes('/consumer/node_modules/')) throw Error(entry);
      }
    `);
    run(process.execPath, ["suite.mjs"], consumer);
    await writeFile(join(consumer, "check.mjs"), `
      import * as conformance from '@get-modular/conformance';
      const names = Object.keys(conformance).sort().join(',');
      if (names !== 'ConformanceError,checkModuleLayout,checkNamespaces,checkWiring,contractSuite,describeWiring,fakeDependencies,guardHandles,isolate,portMemberViolations,portViolationError,runContractSuite,smoke') throw Error(names);
      try {
        await import('@get-modular/conformance/dist/index.js');
        throw Error('deep import succeeded');
      } catch (error) {
        if (error.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error;
      }
    `);
    run(process.execPath, ["check.mjs"], consumer);
    await writeFile(join(consumer, "preflight.mjs"), `
      import assert from 'node:assert/strict';
      import { assemblyFor, declareModule, defineContract, group, implement } from '@get-modular/assembly';
      import { required } from '@get-modular/core';
      import { createScope, scoped } from '@get-modular/resources';
      import { scoped as foreignScoped } from 'foreign-resources';
      import { smoke } from '@get-modular/conformance';
      assert.notEqual(scoped, foreignScoped);
      const Value = defineContract()({ id: 'acme/value', revision: 1 });
      const owner = { authority: 'acme', path: ['preflight'] };
      const provider = declareModule({ moduleId: 'acme/provider', implementationId: 'acme/provider', owner,
        provides: [Value.provide()], slots: [] });
      const reader = declareModule({ moduleId: 'acme/reader', implementationId: 'acme/reader', owner,
        provides: [], slots: [Value.slot('value', required())] });
      let calls = 0, released = 0;
      const first = implement()(provider, async (_deps, { resources }) => {
        calls++;
        const value = await resources.setup({ name: 'value', setup: () => 7, cleanup: () => { released++; } });
        return { instance: value, capabilities: { 'acme/value': value } };
      }, scoped);
      const make = adapter => implement()(reader, async (deps) => {
        calls++; return { instance: deps.value + 1, capabilities: {} };
      }, adapter);
      const prepare = (api, entry) => api.prepare({ profileId: 'acme/preflight',
        modules: [first, group('nested', [entry])], roots: { app: entry } });
      const api = assemblyFor(), local = make(scoped), foreign = make(foreignScoped);
      const host = createScope({ name: 'host' });
      const valid = await prepare(api, local), mixed = await prepare(api, foreign);
      assert.equal(valid.status, 'prepared'); assert.equal(mixed.status, 'prepared');
      const missing = await valid.prepared.run();
      const wrongCopy = await mixed.prepared.run({ scope: host.resources });
      for (const outcome of [missing, wrongCopy]) {
        assert.equal(outcome.phase, 'context'); assert.equal(outcome.code, 'assembly.run.invalid-context');
        assert.deepEqual(outcome.created, []);
      }
      assert.equal(wrongCopy.implementationId, 'acme/reader');
      assert.equal(wrongCopy.cause.code, 'resources.scoped.invalid-run-scope');
      assert.equal(calls, 0);
      await assert.rejects(smoke({ api, compose: instance => prepare(instance, foreign) }),
        { code: 'conformance.smoke.failed' });
      assert.equal(calls, 0, 'smoke must not lose the foreign validator while wrapping');
      const result = await valid.prepared.run({ scope: host.resources });
      assert.equal(result.status, 'succeeded'); assert.equal(result.roots.app, 8);
      assert.equal(calls, 2);
      assert.equal((await host.control.close()).complete, true);
      assert.equal(released, 1);
      const steps = await smoke({ api, compose: instance => prepare(instance, local) });
      assert.equal(steps.length, 5);
      assert.ok(steps.every(step => step.report.complete));
    `);
    run(process.execPath, ["preflight.mjs"], consumer);

    // The published declarations compile with exactly the libraries the README requires.
    await writeFile(join(consumer, "check.ts"), `
      import { assemblyFor, declareModule, defineContract, implement, group, wrapEntry, type CapabilitiesOf } from '@get-modular/assembly';
      import { createScope, scoped } from '@get-modular/resources';
      import { required } from '@get-modular/core';
      import { contractSuite, isolate, type Isolated } from '@get-modular/conformance';
      type Port = { read(): number };
      const Db = defineContract<Port>()({ id: 'acme/db', revision: 1 });
      const Reader = defineContract<Port>()({ id: 'acme/reader', revision: 1 });
      interface Capabilities extends CapabilitiesOf<typeof Db | typeof Reader> {}
      const reader = declareModule({
        moduleId: 'acme/reader', implementationId: 'acme/reader/default', owner: { authority: 'acme', path: ['reader'] },
        provides: [Reader.provide()], slots: [Db.slot('db', required())],
      });
      const entry = implement<Capabilities>()(reader,
        async deps => ({ instance: deps.db.read(), capabilities: { 'acme/reader': deps.db } }));
      const built: Promise<Isolated<number, { readonly 'acme/reader': Port }>> =
        isolate(entry, { dependencies: { db: { read: () => 1 } } });
      contractSuite(Reader, { reads: port => { const value: number = port.read(); void value; } });
      // @ts-expect-error a fake with a renamed method is not the contract's port
      void isolate(entry, { dependencies: { db: { red: () => 1 } } });
      void built;
      const provider = implement<Capabilities>()(declareModule({ moduleId: 'acme/db', implementationId: 'acme/db/default',
        owner: { authority: 'acme', path: ['db'] }, provides: [Db.provide()], slots: [] }),
        async () => ({ instance: 1, capabilities: { 'acme/db': { read: () => 1 } } }), scoped);
      const ready = await assemblyFor<Capabilities>().prepare({ profileId: 'acme/typed-preflight',
        modules: [group('provider', [wrapEntry(provider, factory => factory)]), entry], roots: { reader: entry } });
      if (ready.status === 'prepared') {
        const scope = createScope({ name: 'host' });
        void ready.prepared.run({ scope: scope.resources });
        // @ts-expect-error a scoped non-root inside a group makes scope required
        void ready.prepared.run();
        // @ts-expect-error a Scope is not its Resources facet
        void ready.prepared.run({ scope });
      }
    `);
    for (const { path: compiler } of await supportedCompilers()) {
      for (const resolution of ["NodeNext", "Bundler"]) {
        await writeFile(join(consumer, "tsconfig.json"), JSON.stringify({
          compilerOptions: {
            strict: true, noEmit: true, skipLibCheck: false, target: "ES2024", types: [],
            lib: ["ES2024", "ESNext.Disposable", "DOM"],
            module: resolution === "NodeNext" ? "NodeNext" : "ESNext",
            moduleResolution: resolution,
          },
          files: ["check.ts"],
        }));
        run(process.execPath, [compiler, "-p", "tsconfig.json"], consumer);
      }
    }

    // Execute both named and namespace-import migrations against the installed cohort.
    const codemod = join(workspace, "architecture/tooling/codemods/run.mjs");
    const hooks = join(temporary, "no-hooks");
    await mkdir(hooks);
    for (const [fixture, result] of [["nested", "nested-migration:passed"], ["namespace-connected", "namespace-migration:passed"]]) {
      const migration = join(consumer, fixture);
      await mkdir(migration);
      const source = join(workspace, "tests/codemods/0.8-0.9", fixture);
      await writeFile(join(migration, "entry.ts"), await readFile(join(source, "input.ts.txt")));
      // Track only the fixture. The packed dependencies resolve from the parent directory.
      run("git", ["init", "--template="], migration);
      run("git", ["add", "--", "entry.ts"], migration);
      run("git", ["-c", `core.hooksPath=${hooks}`, "-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid",
        "-c", "commit.gpgsign=false", "commit", "-m", "migration input"], migration);
      assert.equal(run("git", ["status", "--porcelain"], migration), "");
      const migrated = run(process.execPath, [codemod, "0.8-0.9", migration, "--write"], consumer, 180000);
      assert.match(migrated, /entry\.ts: 2 edits/u);
      assert.equal(run("git", ["status", "--porcelain"], migration), "M entry.ts");
      assert.deepEqual(await readFile(join(migration, "entry.ts")), await readFile(join(source, "output.ts.txt")));
      for (const { path: compiler } of await supportedCompilers()) {
        for (const [module, moduleResolution] of [["NodeNext", "NodeNext"], ["ESNext", "Bundler"]]) {
          await writeFile(join(migration, "tsconfig.json"), JSON.stringify({ compilerOptions: {
            target: "ES2024", lib: ["ES2024", "ESNext.Disposable", "DOM"], strict: true, noEmit: true,
            exactOptionalPropertyTypes: true, noUncheckedIndexedAccess: true, skipLibCheck: false, types: [], module, moduleResolution,
          }, files: ["entry.ts"] }));
          run(process.execPath, [compiler, "-p", "tsconfig.json"], migration, 180000);
        }
      }
      assert.equal(run(process.execPath, ["entry.ts"], migration, 60000), result);
      assert.match(run(process.execPath, [codemod, "0.8-0.9", migration, "--check"], consumer, 180000), /0 files would change/u);
    }

    // Reuse the four extracted archives for the canonical connected consumer.
    // Its Node declarations are separate from the existing types: [] projects.
    const semantic = join(consumer, "semantic");
    await cp(join(workspace, "tests/qualification/consumer-fixtures/semantic"), semantic, { recursive: true });
    const runtimeProject = join(semantic, "tsconfig.runtime.json");
    const runtimeConfig = JSON.parse(await readFile(runtimeProject, "utf8"));
    assert.equal(Object.hasOwn(runtimeConfig, "extends"), false);
    const nodeManifest = require.resolve("@types/node/package.json");
    runtimeConfig.compilerOptions.typeRoots = [dirname(dirname(nodeManifest))];
    await writeFile(runtimeProject, `${JSON.stringify(runtimeConfig, null, 2)}\n`);
    const compilerManifest = require.resolve("typescript/package.json");
    const compiler = join(dirname(compilerManifest), "bin/tsc");
    run(process.execPath, [compiler, "-p", "tsconfig.runtime.json", "--pretty", "false"], semantic, 180000);
    const connected = JSON.parse(run(process.execPath, ["out/tests/module/packed-entry.js"], semantic, 60000));
    assert.equal(connected.scenario, "C-05");
    assert.equal(connected.result, "packed:A:hello");
    assert.equal(connected.complete, true);
    assert.deepEqual(Object.keys(connected.resolvedPackagePaths).sort(), ["assembly", "conformance", "core", "resources"]);
    for (const name of ["core", "assembly", "resources", "conformance"]) {
      const installed = await realpath(join(consumer, "node_modules/@get-modular", name));
      const entry = await realpath(fileURLToPath(connected.resolvedPackagePaths[name]));
      const path = relative(installed, entry);
      assert.ok(path.length > 0 && !path.startsWith("..") && !isAbsolute(path), entry);
    }
    t.diagnostic(JSON.stringify({ ...connected, archiveDigests,
      compiler: JSON.parse(await readFile(compilerManifest, "utf8")).version,
      nodeTypes: JSON.parse(await readFile(nodeManifest, "utf8")).version }));
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
