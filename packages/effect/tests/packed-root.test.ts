import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { pinnedPnpmCli } from "../../../tests/qualification/support/pinned-pnpm.ts";
import { supportedCompilers } from "../../../architecture/tooling/test-assembly-types.mjs";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspace = resolve(packageRoot, "../..");
const require = createRequire(join(workspace, "package.json"));
const projectsFixture = "tests/qualification/consumer-fixtures/projects-history";

function run(command: string, args: readonly string[], cwd: string, expectedStatus = 0): string {
  const env = { ...process.env };
  delete env.NODE_PATH;
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", timeout: 60000, maxBuffer: 8 * 1024 * 1024, shell: false });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, expectedStatus, `${command}: ${result.stderr}\n${result.stdout}`);
  return expectedStatus === 0 ? result.stdout.trim() : `${result.stdout}\n${result.stderr}`;
}

async function sha256(path: string): Promise<string> {
  return Buffer.from(await globalThis.crypto.subtle.digest("SHA-256", await readFile(path))).toString("hex");
}

// Follow only links contained by this installation, including pnpm's local links.
// Scan package manifests and paths as well as the lock; unreadable/escaping links fail closed.
async function assertNoLiveUpdates(consumer: string, lock: string): Promise<void> {
  assert.doesNotMatch(await readFile(lock, "utf8"), /live-module-updates/iu);
  const root = join(consumer, "node_modules");
  assert.ok((await lstat(root)).isDirectory(), "node_modules must be an owned directory");
  const modules = await realpath(root);
  const visited = new Set<string>();
  async function visit(path: string): Promise<void> {
    assert.notEqual(basename(path).toLowerCase(), "live-module-updates", `unexpected LMU path: ${path}`);
    const entry = await lstat(path);
    const resolved = entry.isSymbolicLink() ? await realpath(path) : path;
    const inside = relative(modules, resolved);
    assert.ok(inside === "" || (!inside.startsWith("..") && !isAbsolute(inside)), `dependency escapes installation: ${path}`);
    if (visited.has(resolved)) return;
    visited.add(resolved);
    const info = entry.isSymbolicLink() ? await stat(resolved) : entry;
    if (info.isDirectory()) {
      for (const name of await readdir(resolved)) await visit(join(resolved, name));
    } else if (info.isFile() && basename(resolved) === "package.json") {
      const manifest: unknown = JSON.parse(await readFile(resolved, "utf8"));
      assert.ok(manifest !== null && typeof manifest === "object" && !Array.isArray(manifest));
      assert.notEqual((manifest as { name?: unknown }).name, "live-module-updates", `unexpected LMU manifest: ${resolved}`);
    } else {
      assert.ok(info.isFile(), `unsupported dependency entry: ${resolved}`);
    }
  }
  await visit(modules);
}

async function archiveConsumer(
  pnpm: string, consumer: string, dependencies: Readonly<Record<string, string>>, expectedRefusal?: RegExp,
): Promise<string | undefined> {
  await mkdir(consumer, { recursive: true });
  await writeFile(join(consumer, "package.json"), JSON.stringify({
    name: "packed-effect-consumer", private: true, type: "module", dependencies,
  }));
  // Transitive releases must resolve to the same local archives as their direct peers.
  await writeFile(join(consumer, "pnpm-workspace.yaml"), JSON.stringify({ overrides: dependencies }));
  const install = [pnpm, "install", "--offline", "--ignore-scripts", "--strict-peer-dependencies",
    "--config.auto-install-peers=false", "--store-dir", join(consumer, "store")];
  if (expectedRefusal !== undefined) {
    const refusal = run(process.execPath, [...install, "--lockfile-only"], consumer, 1);
    assert.match(refusal, expectedRefusal);
    await assert.rejects(stat(join(consumer, "node_modules", "@get-modular", "effect")), { code: "ENOENT" });
    return undefined;
  }
  run(process.execPath, [...install, "--lockfile-only"], consumer);
  const lock = join(consumer, "pnpm-lock.yaml");
  const before = await sha256(lock);
  run(process.execPath, [...install, "--frozen-lockfile"], consumer);
  assert.equal(await sha256(lock), before);
  return before;
}

async function checkPortableTypes(consumer: string, files: readonly string[], nodeTypes = false): Promise<void> {
  for (const { path: compiler } of supportedCompilers()) {
    for (const resolution of ["NodeNext", "Bundler"]) {
      await writeFile(join(consumer, "tsconfig.json"), JSON.stringify({ compilerOptions: {
        strict: true, noEmit: true, skipLibCheck: false, target: "ES2024", types: nodeTypes ? ["node"] : [],
        ...(nodeTypes ? { typeRoots: [join(workspace, "node_modules/@types")] } : {}), allowImportingTsExtensions: true,
        lib: ["ES2024", "ESNext.Disposable", "ESNext.Promise", "DOM"],
        module: resolution === "NodeNext" ? "NodeNext" : "ESNext", moduleResolution: resolution,
      }, files }));
      run(process.execPath, [compiler, "-p", "tsconfig.json"], consumer);
    }
  }
}

function assertSuite(output: string, count: number, name: string): void {
  for (const summary of [`# tests ${count}`, `# pass ${count}`, "# fail 0", "# cancelled 0", "# skipped 0"]) {
    assert.ok(output.split(/\r?\n/u).includes(summary), `${name} lacks ${summary}\n${output}`);
  }
}

test("matched public archives preserve native execution, portable types and neutral optionality", async context => {
  const temporary = await mkdtemp(join(tmpdir(), "effect-pack-"));
  try {
    const probe = join(temporary, "closure-probe"), probeModules = join(probe, "node_modules");
    const probeLock = join(probe, "pnpm-lock.yaml"), nested = join(probeModules, "outer", "node_modules", "live-module-updates");
    await mkdir(probeModules, { recursive: true });
    await writeFile(probeLock, "clean lock\n");
    await assertNoLiveUpdates(probe, probeLock);
    await mkdir(nested, { recursive: true });
    await assert.rejects(assertNoLiveUpdates(probe, probeLock), /unexpected LMU path/u);
    await rm(join(probeModules, "outer"), { recursive: true });
    const hidden = join(probeModules, "renamed-package");
    await mkdir(hidden);
    await writeFile(join(hidden, "package.json"), '{"name":"live-module-updates"}\n');
    await assert.rejects(assertNoLiveUpdates(probe, probeLock), /unexpected LMU manifest/u);
    await rm(hidden, { recursive: true });
    await writeFile(probeLock, "live-module-updates\n");
    await assert.rejects(assertNoLiveUpdates(probe, probeLock));
    await writeFile(probeLock, "clean lock\n");
    const outside = join(temporary, "outside-dependency");
    await mkdir(outside);
    try {
      await symlink(outside, join(probeModules, "escape"), "junction");
      await assert.rejects(assertNoLiveUpdates(probe, probeLock), /dependency escapes installation/u);
    } catch (error) {
      if (process.platform !== "win32" || !["EPERM", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      context.diagnostic("Windows link privilege unavailable; escaping-link negative control not exercised");
    }
    const pnpm = await pinnedPnpmCli(workspace);
    const consumer = join(temporary, "consumer");
    const plain = join(temporary, "plain-projects");
    const archives: Record<string, string> = {};
    const versions: Record<string, string> = {};
    const digests: Record<string, string> = {};
    let readmeExample = "";
    for (const name of ["core", "assembly", "resources", "conformance", "observation", "effect"]) {
      const root = join(workspace, "packages", name);
      const filename = run(process.execPath, [pnpm, "--pm-on-fail=ignore", "pack", "--pack-destination", temporary], root).split(/\r?\n/u).at(-1);
      assert.ok(filename && /\.tgz$/u.test(filename));
      const archive = resolve(temporary, filename);
      digests[name] = await sha256(archive);
      archives[`@get-modular/${name}`] = `file:../${basename(archive)}`;
      const installed = join(temporary, "inspect", name);
      await mkdir(installed, { recursive: true });
      run("tar", ["-xzf", archive, "--strip-components=1", "-C", installed], temporary);
      const manifest = JSON.parse(await readFile(join(installed, "package.json"), "utf8"));
      versions[name] = manifest.version;
      assert.deepEqual(Object.keys(manifest.exports), name === "observation" || name === "effect" ? [".", "./testing"] : ["."]);
      assert.equal(manifest.type, "module");
      if (name === "assembly") assert.deepEqual(manifest.dependencies, { "@get-modular/core": versions.core });
      if (name === "conformance") assert.deepEqual(manifest.peerDependencies, {
        "@get-modular/assembly": `^${versions.assembly}`, "@get-modular/core": `^${versions.core}`,
        "@get-modular/resources": `^${versions.resources}`,
      });
      if (name === "observation") assert.deepEqual(manifest.peerDependencies, {
        "@get-modular/resources": `^${versions.resources}`,
      });
      if (name !== "effect") {
        for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
          assert.equal(manifest[field]?.effect, undefined, `${name}.${field}.effect`);
        }
      } else {
        assert.deepEqual(manifest.peerDependencies, {
          "@get-modular/assembly": `^${versions.assembly}`, "@get-modular/conformance": `^${versions.conformance}`,
          "@get-modular/core": `^${versions.core}`, effect: "4.2.2",
        });
        assert.deepEqual(manifest.peerDependenciesMeta, { "@get-modular/conformance": { optional: true } });
        const entries = run("tar", ["-tzf", archive], temporary).split(/\r?\n/u).map(entry => entry.replace(/^package\//u, ""));
        assert.deepEqual(entries.filter(entry => !entry.startsWith("dist/")).sort(),
          ["CHANGELOG.md", "LICENSE", "README.md", "docs/practices.md", "package.json"]);
        assert.ok(entries.includes("dist/index.js") && entries.includes("dist/index.d.ts"));
        assert.ok(entries.includes("dist/testing.js") && entries.includes("dist/testing.d.ts"));
        const readme = await readFile(join(installed, "README.md"), "utf8");
        const installation = readme.split(/^## /mu).find(section => /^Installation\r?\n/u.test(section));
        assert.ok(installation, "the installed README has an Installation section");
        const commands = [...installation.matchAll(/^npm install ([^\r\n]+)$/gmu)];
        assert.equal(commands.length, 1, "the installed README has one production install command");
        const install = commands[0]?.[1]?.split(" ");
        // The command follows the documented release pair; the archived manifests above bind its actual peers.
        const corePeer = install?.find(entry => entry.startsWith("@get-modular/core@"));
        const assemblyPeer = install?.find(entry => entry.startsWith("@get-modular/assembly@"));
        assert.ok(corePeer !== undefined && assemblyPeer !== undefined, "the README pins Core and Assembly");
        assert.equal(assemblyPeer, corePeer.replace("@get-modular/core@", "@get-modular/assembly@"),
          "the README pins one matched Core/Assembly pair");
        assert.deepEqual(install, [corePeer, assemblyPeer, "@get-modular/effect",
          `effect@${manifest.peerDependencies.effect}`],
          "installed README install command must select one matched Core/Assembly pair and the qualified Effect peer");
        assert.match(readme, /`@get-modular\/conformance@\d+\.\d+\.\d+`/u);
        assert.match(readme, /`@get-modular\/resources@\d+\.\d+\.\d+`/u);
        assert.ok(readme.includes("From adapter **0.4.1**, `inputs`"), "recipe availability is versioned separately");
        assert.ok(readme.includes("(docs/practices.md)"));
        const example = /```ts\n([\s\S]*?)\n```/u.exec(readme)?.[1];
        assert.ok(example, "the complete public README example is present");
        readmeExample = example;
        const guide = await readFile(join(installed, "docs/practices.md"), "utf8");
        assert.ok(guide.includes("# Effect integration practices"));
        assert.ok(guide.includes("From adapter **0.4.1**"), "the guide states the recipe's minimum version");
        assert.ok(guide.includes("packages/effect/README.md#installation"), "the guide points to the README install command");
        assert.doesNotMatch(guide, /^npm install /mu, "the guide must not define a second install command");
        assert.equal(/\]\((?:\.\.\/|\.\/)/u.test(guide), false, "the installed guide must not require repository-relative files");
      }
    }
    const plainArchives = Object.fromEntries(Object.entries(archives).filter(([name]) => name !== "@get-modular/effect"));
    const plainLock = await archiveConsumer(pnpm, plain, plainArchives);
    assert.ok(plainLock);
    await assert.rejects(stat(join(plain, "node_modules", "effect")), { code: "ENOENT" });
    await assert.rejects(stat(join(plain, "node_modules", "@get-modular", "effect")), { code: "ENOENT" });
    await cp(join(workspace, "tests/qualification/effect-communication"), join(plain, "communication"), { recursive: true });
    const plainProjects = join(plain, "projects-history");
    await cp(join(workspace, projectsFixture, "src"), join(plainProjects, "src"), { recursive: true });

    const plainProjectTests = [
      "tests/roots/projects-roots.test.ts",
      "tests/roots/projects-ownership.test.ts",
      "tests/features/projects/project-store-file.test.ts",
    ];
    for (const path of plainProjectTests) {
      const target = join(plainProjects, path);
      await mkdir(dirname(target), { recursive: true });
      await cp(join(workspace, projectsFixture, path), target);
    }
    // Run the same feature-addition test against the installed packages. Only its
    // compiler/tooling location changes; all application imports still resolve
    // inside this clean consumer, not through the producer's source tree.
    const additionPath = "tests/roots/projects-add-feature.test.ts";
    const additionSource = await readFile(join(workspace, projectsFixture, additionPath), "utf8");
    const checkoutRoot = 'const repository = fileURLToPath(new URL("../../../../../../", import.meta.url));';
    assert.equal(additionSource.split(checkoutRoot).length, 2, "feature test must declare its tooling root once");
    const configRoots = "files: [root], include: []";
    assert.equal(additionSource.split(configRoots).length, 2, "feature test must declare its compiler roots once");
    const additionInstalled = additionSource.replace(checkoutRoot, `const repository = ${JSON.stringify(workspace)};`)
      // The portable feature has no Node types; the clean consumer does not install dev dependencies.
      .replace(configRoots, `compilerOptions: { types: [] }, ${configRoots}`);
    await writeFile(join(plainProjects, additionPath), additionInstalled);
    const plainOutput = run(process.execPath, ["--test", "--test-reporter=tap", ...plainProjectTests, additionPath], plainProjects);
    const plainRuntimeTests = 20;
    assertSuite(plainOutput, plainRuntimeTests, "plain Projects");

    await writeFile(join(plain, "neutral.ts"), `
      import assert from "node:assert/strict";
      import { assemblyFor, declareModule, implement } from "@get-modular/assembly";
      import { required } from "@get-modular/core";
      assert.equal(required().kind, "required");
      for (const name of ["effect", "@get-modular/effect"]) {
        assert.throws(() => import.meta.resolve(name), { code: "ERR_MODULE_NOT_FOUND" });
      }
      const app = implement()(declareModule({ moduleId: "neutral/app", implementationId: "neutral/app",
        owner: { authority: "neutral", path: ["app"] }, provides: [], slots: [] }), async () => ({ instance: 42, capabilities: {} }));
      const result = await assemblyFor().prepare({ profileId: "neutral/test", modules: [app], roots: { app } });
      assert.equal(result.status, "prepared");
      if (result.status !== "prepared") throw Error("neutral preparation");
      const run = await result.prepared.run();
      assert.equal(run.status, "succeeded");
      assert.equal(run.roots.app, 42);
    `);
    run(process.execPath, ["neutral.ts"], plain);
    run(process.execPath, ["communication/neutral.ts"], plain);
    run(process.execPath, ["communication/neutral-admission.ts"], plain);
    // A type-only Effect dependency must fail here too, not hide behind later installation.
    await checkPortableTypes(plain, ["communication/neutral-session.ts", "communication/event-target.ts",
      "communication/watch-progress.ts"]);

    await archiveConsumer(pnpm, join(temporary, "missing-peer"), archives,
      /ERR_PNPM_PEER_DEP_ISSUES[\s\S]*missing peer effect\b[\s\S]*4\.2\.2/u);
    const effectRoot = dirname(require.resolve("effect/package.json"));
    const effect = JSON.parse(await readFile(join(effectRoot, "package.json"), "utf8"));
    assert.equal(effect.version, "4.2.2");
    for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) assert.deepEqual(effect[field] ?? {}, {});
    const peerFilename = run(process.execPath, [pnpm, "--pm-on-fail=ignore", "pack", "--pack-destination", temporary],
      effectRoot).split(/\r?\n/u).at(-1);
    assert.ok(peerFilename && /\.tgz$/u.test(peerFilename));
    const peerArchive = resolve(temporary, peerFilename);
    const nativeLock = await archiveConsumer(pnpm, consumer, { ...archives, effect: `file:../${basename(peerArchive)}` });
    assert.ok(nativeLock);
    await cp(join(plain, "communication"), join(consumer, "communication"), { recursive: true });
    const projectsConsumer = join(consumer, "projects-history");
    await cp(join(plainProjects, "src/features"), join(projectsConsumer, "src/features"), { recursive: true });
    await cp(join(workspace, projectsFixture, "p7-fixture.ts"), join(projectsConsumer, "p7-fixture.ts"));
    await cp(join(workspace, projectsFixture, "native-session.ts"), join(projectsConsumer, "native-session.ts"));
    await mkdir(join(projectsConsumer, "tests"));
    for (const name of ["projects-client.ts", "projects-oracle.ts"]) {
      await cp(join(workspace, projectsFixture, "tests", name), join(projectsConsumer, "tests", name));
    }
    await assertNoLiveUpdates(consumer, join(consumer, "pnpm-lock.yaml"));
    const journeyInputs = await readFile(join(workspace, projectsFixture, "native-journey-inputs.ts"), "utf8");
    await writeFile(join(projectsConsumer, "native-journey-inputs.ts"),
      journeyInputs.replace('"../../effect-communication/state.ts"', '"../communication/state.ts"'));
    await writeFile(join(consumer, "readme.ts"), readmeExample);
    const publicCarriers: Readonly<Record<string, number>> = {
      "support.ts": 1,
      "construction.test.ts": 1,
      "consumer.test.ts": 1,
      "lifecycle.test.ts": 1,
      "communication.test.ts": 0,
      "communication-load.test.ts": 0,
      "native-session.ts": 1,
      "projects-adapter.ts": 1,
      "projects-journey.ts": 1,
      "portable.ts": 1,
      "types.ts": 1,
    };
    for (const [name, expectedCarriers] of Object.entries(publicCarriers)) {
      const source = await readFile(join(packageRoot, "tests", name), "utf8");
      const publicCarrier = 'from "../dist/index.js"';
      assert.equal(source.split(publicCarrier).length - 1, expectedCarriers,
        `${name} must retain its exact public carrier inventory`);
      await writeFile(join(consumer, name), source.replace(publicCarrier, 'from "@get-modular/effect"')
        .replaceAll('"../../../tests/qualification/effect-communication/', '"./communication/')
        .replaceAll(`"../../../${projectsFixture}/`, '"./projects-history/')
        .replaceAll('"../../../tests/effect-carrier.types.ts"', '"./effect-carrier.types.ts"'));
    }
    await cp(join(workspace, "tests/effect-carrier.types.ts"), join(consumer, "effect-carrier.types.ts"));
    const staticRoot = join(consumer, "packages/effect/tests");
    const staticProjects = join(consumer, projectsFixture);
    await mkdir(staticRoot, { recursive: true });
    await mkdir(staticProjects, { recursive: true });
    await cp(join(projectsConsumer, "src"), join(staticProjects, "src"), { recursive: true });
    await cp(join(projectsConsumer, "tests"), join(staticProjects, "tests"), { recursive: true });
    await cp(join(projectsConsumer, "native-session.ts"), join(staticProjects, "native-session.ts"));
    const staticFixture = join(packageRoot, "tests/projects-static.ts");
    const installedStatic = join(staticRoot, "projects-static.ts");
    const privateCarrier = 'from "../dist/index.js"';
    const staticSource = await readFile(staticFixture, "utf8");
    assert.equal(staticSource.split(privateCarrier).length, 2, "static fixture has exactly one public carrier");
    // Only the local carrier is projected to the installed public package.
    const installedSource = staticSource.replace(privateCarrier, 'from "@get-modular/effect"');
    await writeFile(installedStatic, installedSource);
    const sourceHash = await sha256(staticFixture);
    const installedStaticHash = await sha256(installedStatic);
    assert.notEqual(installedStaticHash, sourceHash);
    const adapter = await readFile(join(packageRoot, "tests/projects-adapter.ts"), "utf8");
    assert.equal(adapter.split(privateCarrier).length, 2);
    await writeFile(join(staticRoot, "projects-adapter.ts"), adapter.replace(privateCarrier, 'from "@get-modular/effect"'));
    run(process.execPath, ["packages/effect/tests/projects-static.ts"], consumer);
    await checkPortableTypes(consumer, ["packages/effect/tests/projects-static.ts"], true);
    assert.equal(await sha256(installedStatic), installedStaticHash);
    assert.equal(await sha256(staticFixture), sourceHash);
    assert.equal(await readFile(installedStatic, "utf8"), installedSource);
    const communication = await readFile(join(workspace, "tests/effect-communication.test.ts"), "utf8");
    await writeFile(join(consumer, "consumer-communication.test.ts"),
      communication.replaceAll('"./qualification/effect-communication/', '"./communication/'));
    const output = run(process.execPath, ["--test", "--test-reporter=tap", "construction.test.ts", "consumer.test.ts", "lifecycle.test.ts", "communication.test.ts", "communication-load.test.ts", "consumer-communication.test.ts"], consumer);
    const runtimeTests = 58;
    assertSuite(output, runtimeTests, "native Projects and Effect");
    assert.ok(output.split(/\r?\n/u).includes("# Subtest: a timed-out observer retains a failed rename and reads the unchanged owner state"),
      "installed suite must execute the late rename failure scenario");
    assert.ok(output.split(/\r?\n/u).includes("# Subtest: Host-owner path closes a late file store on interruption before returning its Exit"),
      "installed suite must execute the Host-owner late resource scenario");
    const workload = output.split(/\r?\n/u).filter(line => line.startsWith("# communication-workload "));
    assert.equal(workload.length, 1, "installed workload must produce exactly one measurement record");
    context.diagnostic(`installed ${workload[0]?.slice(2)}`);
    await writeFile(join(consumer, "public.ts"), `
      import assert from "node:assert/strict";
      import * as adapter from "@get-modular/effect";
      import { runPortable } from "./portable.ts";
      import "./readme.ts";
      assert.deepEqual(Object.keys(adapter).sort(), ["InvalidInputs", "effectFor", "entriesOf", "group", "implement", "input"]);
      assert.equal(await runPortable(), "packed/value");
      await assert.rejects(import("@get-modular/effect/dist/index.js"), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
      for (const name of ["core", "assembly", "resources", "conformance", "observation", "effect"]) {
        assert.ok(import.meta.resolve("@get-modular/" + name).startsWith(new URL("./node_modules/", import.meta.url).href));
      }
    `);
    run(process.execPath, ["public.ts"], consumer);
    await writeFile(join(consumer, "testing.ts"), `
      import assert from "node:assert/strict";
      import { declareModule } from "@get-modular/assembly";
      import { implement } from "@get-modular/effect";
      import { isolate } from "@get-modular/effect/testing";
      import { Effect } from "effect";
      const module = implement()(declareModule({ moduleId: "packed/module", implementationId: "packed/module",
        owner: { authority: "packed", path: ["module"] }, provides: [], slots: [] }),
        () => Effect.succeed({ instance: 7, capabilities: {} }));
      const report = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
        const isolated = yield* isolate(module, { dependencies: {} });
        assert.equal(isolated.instance, 7);
        return yield* isolated.close;
      })));
      assert.deepEqual(report, { complete: true, failures: [] });
    `);
    run(process.execPath, ["testing.ts"], consumer);
    // The optional peer is for tests only: without it, and without resources, the root entry still works.
    const bare = join(temporary, "bare");
    for (const path of ["node_modules/@get-modular/core", "node_modules/@get-modular/assembly",
      "node_modules/@get-modular/effect", "node_modules/effect"]) {
      await cp(join(consumer, path), join(bare, path), { recursive: true, dereference: true });
    }
    await writeFile(join(bare, "package.json"), '{"type":"module"}\n');
    await writeFile(join(bare, "root.ts"), `
      import assert from "node:assert/strict";
      import { effectFor } from "@get-modular/effect";
      assert.equal(typeof effectFor().prepare, "function");
      await assert.rejects(import("@get-modular/effect/testing"), { code: "ERR_MODULE_NOT_FOUND" });
    `);
    run(process.execPath, ["root.ts"], bare);
    await writeFile(join(bare, "readme.ts"), readmeExample);
    run(process.execPath, ["readme.ts"], bare);
    await checkPortableTypes(consumer, ["portable.ts", "readme.ts", "native-session.ts", "types.ts", "communication/native.ts",
      "communication/callback.ts", "communication/state.ts"]);
    context.diagnostic(JSON.stringify({ versions, effect: effect.version, archiveDigests: { ...digests, effectPeer: await sha256(peerArchive) },
      lockDigests: { plain: plainLock, native: nativeLock }, plainRuntimeTests, runtimeTests,
      missingRequiredPeer: "ERR_PNPM_PEER_DEP_ISSUES",
      publicTypeResolutions: ["NodeNext", "Bundler"], neutralEffectDependency: false,
      neutralTypesBeforeEffect: true }));
  } finally { await rm(temporary, { recursive: true, force: true }); }
});
