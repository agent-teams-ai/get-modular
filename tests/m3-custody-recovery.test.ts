import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix, resolve } from "node:path";
import test from "node:test";
import { create } from "tar";
import { captureAndRestore, relocateRecoverySubject, verifyRecoveryBootstrap,
  verifyRecoveryDependencies, verifyRetainedRecovery } from "./qualification/m3-custody-recovery.ts";

const commit = "a".repeat(40), digest = "b".repeat(64);
const encoded = (value: unknown): Buffer => Buffer.from(JSON.stringify(value) + "\n");
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
function subject() {
  return {
    status: "prepared", claim: "not-claimed", packInvocations: 1,
    input: { repositoryRoot: "/original/source", exactSourceSHA: commit,
      nodeExecutable: "/original/node/bin/node", npmCLI: "/original/node/lib/node_modules/npm/bin/npm-cli.js",
      outputDirectory: "/original/pack" },
    source: { commit, tree: "c".repeat(40), sha256: digest, entries: [] },
    node: { path: "/original/node/bin/node", version: "v26.11.1", sha256: digest },
    npm: { path: "/original/node/lib/node_modules/npm/bin/npm-cli.js", version: "11.7.0", sha256: digest },
    pnpm: { path: "/original/source/node_modules/.pnpm/pnpm@11.20.0/node_modules/pnpm/bin/pnpm.mjs", version: "11.20.0", sha256: digest },
    archive: { path: "/original/archive.tgz", bytes: 52202, identity: { sha256: digest, integrity: "original-pin" } },
    producerArchive: { path: "/original/producer.tgz", identity: { sha256: digest, integrity: "producer-pin" } },
    generatedWiring: { path: "packages/core/src/composition/generated/stage1.ts", bytes: 25, sha256: digest },
    registrySelection: { sourceCommit: commit, selected: "original-registry-bytes" }, inventory: [],
  };
}
const restored = resolve(tmpdir(), "gm-relocation-fixture");
const paths = { repository: join(restored, "source"), node: join(restored, "tools/node/bin/node"),
  npm: join(restored, "tools/node/lib/node_modules/npm/bin/npm-cli.js"), pnpm: join(restored, "source/node_modules/pnpm/bin/pnpm.mjs"),
  archive: join(restored, "retained-core.tgz"), output: join(restored, "evidence/relocated-pack") };

test("relocation retains original source, tool and archive identities without rewriting original evidence", () => {
  const original = subject(), before = JSON.stringify(original);
  Object.freeze(original.input); Object.freeze(original.node); Object.freeze(original.npm);
  Object.freeze(original.pnpm); Object.freeze(original.archive); Object.freeze(original);
  const moved = relocateRecoverySubject(original, paths);
  assert.equal(JSON.stringify(original), before);
  const expected = JSON.parse(before) as ReturnType<typeof subject>;
  expected.input.repositoryRoot = paths.repository; expected.input.nodeExecutable = paths.node;
  expected.input.npmCLI = paths.npm; expected.input.outputDirectory = paths.output;
  expected.node.path = paths.node; expected.npm.path = paths.npm;
  expected.pnpm.path = paths.pnpm; expected.archive.path = paths.archive;
  assert.deepEqual(moved, expected, "only the eight declared physical locations change");
  assert.equal(moved["source"], original.source);
  assert.equal(moved["producerArchive"], original.producerArchive, "original producer provenance remains historical");
  assert.equal(moved["registrySelection"], original.registrySelection);
});

test("relocation rejects relative, normalized-away and null-byte locations", () => {
  for (const path of ["relative/source", "/restored/../source", "/restored/with\0null"]) {
    assert.throws(() => relocateRecoverySubject(subject(), { ...paths, repository: path }), /recovery\./u);
  }
});

test("recovery refuses the wrong source before invoking any capture or execution command", {
  skip: process.platform !== "linux" || process.arch !== "x64",
}, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "custody-recovery-TEST-")));
  try {
    const repository = join(root, "source"); await mkdir(repository);
    const original = subject(); original.source.commit = "d".repeat(40);
    const subjectPath = join(root, "subject.json"), bytes = JSON.stringify(original);
    await writeFile(subjectPath, bytes);
    let commands = 0;
    await assert.rejects(captureAndRestore({ repository, sourceCommit: commit, subjectPath,
      archive: { path: join(root, "archive.tgz"), identity: { sha256: digest, integrity: "not-read" } },
      outputDirectory: join(root, "custody"),
      run: async () => { commands++; throw new Error("unexpected command"); },
    }));
    assert.equal(commands, 0);
    assert.equal(await readFile(subjectPath, "utf8"), bytes);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("restoration joins the original dependency bytes, not a newly accepted baseline", () => {
  // Synthetic inventories exercise this private join, never a successful M3 run.
  const rows = [{ path: "compiler/lib.js", kind: "file", bytes: 3, mode: 0o644, sha256: digest }];
  const before = { dependencySha256: sha256(encoded(rows)), dependencyEntries: rows.length,
    dependencyRoot: "/original/source/node_modules/.pnpm" };
  const after = { ...before, dependencyRoot: "/restored/source/node_modules/.pnpm" };
  assert.deepEqual(verifyRecoveryDependencies(encoded(rows), encoded(rows), before, after), {
    originalSha256: before.dependencySha256, restoredSha256: after.dependencySha256, entries: 1,
  });
  for (const mutated of [[{ ...rows[0], sha256: "c".repeat(64) }], [{ ...rows[0], mode: 0o755 }],
    [{ ...rows[0], bytes: 4 }], [{ ...rows[0], path: "another/lib.js" }],
    [...rows, { ...rows[0], path: "extra/lib.js" }]]) {
    const bytes = encoded(mutated);
    const repaired = { ...after, dependencySha256: sha256(bytes), dependencyEntries: mutated.length };
    assert.throws(() => verifyRecoveryDependencies(encoded(rows), bytes, before, repaired),
      /original dependency closure|ordinary dependency bytes/u, "repairing a new baseline hash cannot replace the original closure");
  }
  assert.throws(() => verifyRecoveryDependencies(encoded(rows), encoded(rows),
    { ...before, dependencySha256: "d".repeat(64) }, after), /recovery.original-dependency-binding/u);
  assert.throws(() => verifyRecoveryDependencies(encoded(rows), encoded(rows), before,
    { ...after, dependencyEntries: 2 }), /recovery.restored-dependency-count/u);
});

function bootstrapFixture() {
  const paths = { repository: "/tmp/gm-custody-recovery-TEST/source", node: "/tmp/gm-custody-recovery-TEST/restored/tools/node/bin/node",
    npm: "/tmp/gm-custody-recovery-TEST/restored/tools/node/lib/node_modules/npm/bin/npm-cli.js",
    pnpm: "/tmp/gm-custody-recovery-TEST/source/node_modules/.pnpm/pnpm@11.20.0/node_modules/pnpm/bin/pnpm.mjs",
    archive: "/tmp/gm-custody-recovery-TEST/retained-core.tgz", output: "/tmp/m3/diagnostics/custody/relocated-pack" };
  const temporary = posix.dirname(paths.repository), cache = posix.join(temporary, "bootstrap");
  const pnpm = posix.join(temporary, "restored/tools/pnpm/bin/pnpm.mjs"), store = posix.join(temporary, "restored/store/v11");
  const environment = {
    PATH: posix.dirname(paths.node) + ":/usr/bin:/bin", HOME: cache + "/home", TMPDIR: cache + "/tmp",
    XDG_CACHE_HOME: cache + "/cache", XDG_CONFIG_HOME: cache + "/home/config", XDG_DATA_HOME: cache + "/home/data",
    NODE_COMPILE_CACHE: cache + "/cache/node", GOCACHE: cache + "/cache/go", LANG: "C.UTF-8", LC_ALL: "C.UTF-8",
    TZ: "UTC", CI: "1", npm_execpath: pnpm, PNPM_CONFIG_STORE_DIR: store, PNPM_CONFIG_USERCONFIG: cache + "/empty.npmrc",
    GIT_NO_REPLACE_OBJECTS: "1",
  };
  const baseline = { namespace: "net:[123]", address: "127.0.0.1", port: 43210,
    checks: [{ operation: "install", outcome: "connected" }, { operation: "node", outcome: "connected" }] };
  const controls = [0, 1].map(index => ({ environment: { ...environment }, networkNamespace: `net:[${124 + index}]`,
    pid: 1, address: "127.0.0.1", port: 43210, outcome: "ENETUNREACH",
    readOnlyRoot: index === 0 ? store : paths.repository + "/node_modules", writeOutcome: "EROFS",
    pnpmPath: index === 0 ? pnpm : null, storePath: index === 0 ? store : null,
    userConfigPath: index === 0 ? cache + "/empty.npmrc" : null,
    globalConfigPath: index === 0 ? cache + "/home/config/pnpm/config.yaml" : null }));
  return { baseline, controls, paths };
}

test("bootstrap readback requires both positive controls and actual namespace/read-only refusals", () => {
  const fixture = bootstrapFixture();
  verifyRecoveryBootstrap(fixture.baseline, fixture.controls, fixture.paths, "bin/pnpm.mjs");
  const disconnected = structuredClone(fixture.baseline); disconnected.checks[0]!.outcome = "ECONNREFUSED";
  assert.throws(() => verifyRecoveryBootstrap(disconnected, fixture.controls, fixture.paths, "bin/pnpm.mjs"),
    /recovery.positive-network-controls/u);
  for (const change of [
    (row: typeof fixture.controls[number]) => { row.outcome = "ECONNREFUSED"; },
    (row: typeof fixture.controls[number]) => { row.writeOutcome = "EACCES"; },
    (row: typeof fixture.controls[number]) => { row.networkNamespace = fixture.baseline.namespace; },
    (row: typeof fixture.controls[number]) => { row.pid = 22; },
    (row: typeof fixture.controls[number]) => { row.port++; },
    (row: typeof fixture.controls[number]) => { row.readOnlyRoot = "/unrelated/store"; },
    (row: typeof fixture.controls[number]) => { row.environment.npm_execpath = "/unretained/pnpm.mjs"; },
    (row: typeof fixture.controls[number]) => { row.pnpmPath = "/unretained/pnpm.mjs"; },
    (row: typeof fixture.controls[number]) => { row.storePath = "/unretained/store"; },
  ]) {
    const controls = structuredClone(fixture.controls); change(controls[0]!);
    assert.throws(() => verifyRecoveryBootstrap(fixture.baseline, controls, fixture.paths, "bin/pnpm.mjs"));
  }
  assert.throws(() => verifyRecoveryBootstrap(fixture.baseline, fixture.controls.slice(0, 1), fixture.paths, "bin/pnpm.mjs"),
    /recovery.complete-bootstrap-controls/u);
  assert.throws(() => verifyRecoveryBootstrap(fixture.baseline, [...fixture.controls].reverse(), fixture.paths, "bin/pnpm.mjs"));
});

test("retained recovery binds the actual pack subject and refuses status-only records", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "custody-recovery-readback-TEST-")));
  try {
    const original = subject(), subjectBytes = encoded(original);
    const expected = { sourceCommit: commit, archiveIdentity: original.archive.identity, subjectBytes,
      recovery: { path: "recovery.tar.gz", sha256: digest, bytes: 1 } };
    await writeFile(join(root, "original-subject.json"), encoded({ ...original, source: { ...original.source, tree: "e".repeat(40) } }));
    await assert.rejects(verifyRetainedRecovery(root, expected), /recovery.actual-original-subject/u);
    await writeFile(join(root, "original-subject.json"), subjectBytes);
    await writeFile(join(root, "restoration.json"), encoded({ status: "verified" }));
    await assert.rejects(verifyRetainedRecovery(root, expected), /custody.closed-ordered-fields/u);
    await assert.rejects(verifyRetainedRecovery(root, { ...expected, recovery: { ...expected.recovery, path: "foreign.tar.gz" } }),
      /recovery.fixed-asset/u);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("repaired recovery refs cannot hide omitted members or undeclared subject changes", {
  skip: process.platform === "win32" ? "the retained recovery layout is the canonical Linux profile" : false,
}, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "custody-recovery-prefix-TEST-")));
  try {
    // This bounded transport fragment deliberately omits construction evidence.
    // Its admitted prefix must reach that missing owner; it never proves an M3 run.
    const fixture = bootstrapFixture(), original = subject();
    original.input.outputDirectory = "/tmp/m3/diagnostics/pack";
    const toolBytes = Buffer.from("synthetic transport bytes, never executed\n");
    for (const tool of [original.node, original.npm, original.pnpm]) tool.sha256 = sha256(toolBytes);
    const subjectBytes = encoded(original);
    const reference = (path: string, bytes: Buffer) => ({ path, sha256: sha256(bytes), bytes: bytes.length });
    const save = async (path: string, value: unknown) => {
      const bytes = encoded(value);
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), bytes, { mode: 0o600 });
      return reference(path, bytes);
    };
    const originalSubject = await save("original-subject.json", original);
    const relocated = relocateRecoverySubject(original, fixture.paths);
    let relocatedSubject = await save("relocated-subject.json", relocated);
    const relocation = { original: originalSubject, relocated: relocatedSubject, paths: fixture.paths,
      changedFields: ["input.repositoryRoot", "input.nodeExecutable", "input.npmCLI", "input.outputDirectory",
        "node.path", "npm.path", "pnpm.path", "archive.path"] };
    let relocationRef = await save("subject-relocation.json", relocation);
    const capture = join(root, "capture");
    const directories = ["store", "store/v11", "tools", "tools/node", "tools/node/bin", "tools/node/lib",
      "tools/node/lib/node_modules", "tools/node/lib/node_modules/npm", "tools/node/lib/node_modules/npm/bin", "tools/pnpm", "tools/pnpm/bin"];
    const files: readonly (readonly [string, Buffer])[] = [["source.bundle", Buffer.from("synthetic\n")], ["source.json", encoded(original.source)],
      ["tools/node/bin/node", toolBytes], ["tools/node/lib/node_modules/npm/bin/npm-cli.js", toolBytes],
      ["tools/pnpm/bin/pnpm.mjs", toolBytes],
      ["tools/pnpm/package.json", encoded({ name: "pnpm", version: "11.20.0", bin: { pnpm: "bin/pnpm.mjs" } })]];
    for (const path of directories) {
      await mkdir(join(capture, path), { recursive: true }); await chmod(join(capture, path), 0o755);
    }
    for (const [path, bytes] of files) {
      await writeFile(join(capture, path), bytes); await chmod(join(capture, path), 0o644);
    }
    const members = [
      ...directories.map(path => ({ path, type: "directory", mode: 0o755, bytes: 0, sha256: null, target: null })),
      ...files.map(([path, bytes]) => ({ path, type: "file", mode: 0o644, bytes: bytes.length, sha256: sha256(bytes), target: null })),
    ].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    await create({ file: join(root, "recovery.tar.gz"), cwd: capture, gzip: true, noMtime: true }, ["source.bundle", "source.json", "store", "tools"]);
    const recovery = reference("recovery.tar.gz", await readFile(join(root, "recovery.tar.gz")));
    const inventory = await save("recovery-inventory.json", members);
    const bootstrapBaseline = await save("bootstrap-baseline.json", fixture.baseline);
    const bootstrap = [await save("bootstrap-install.json", fixture.controls[0]), await save("bootstrap-node.json", fixture.controls[1])];
    const restoration = { status: "verified", sourceCommit: commit, sourceTree: original.source.tree, recovery, inventory,
      originalSubject, relocatedSubject, relocation: relocationRef, bootstrapBaseline, bootstrap,
      dependencies: reference("dependency-closure-join.json", Buffer.alloc(0)), result: reference("restored-result.json", Buffer.alloc(0)),
      archiveIdentity: original.archive.identity,
      limitation: "Exact source/tool/store restoration on the observed compatible Linux host; no immutable OS or hostile-code isolation claim." };
    await save("restoration.json", restoration);
    const expected = { sourceCommit: commit, archiveIdentity: original.archive.identity, subjectBytes, recovery };
    await assert.rejects(verifyRetainedRecovery(root, expected), /ENOENT.*restored-construction\/result\.json/u,
      "the valid transport fragment reaches the missing real construction owner");

    restoration.inventory = await save("recovery-inventory.json", members.filter(row => row.path !== "source.bundle"));
    await save("restoration.json", restoration);
    await assert.rejects(verifyRetainedRecovery(root, expected), /recovery.complete-frozen-inventory/u);
    restoration.inventory = await save("recovery-inventory.json", members);
    relocatedSubject = await save("relocated-subject.json", { ...relocated, generatedWiring: { ...original.generatedWiring, sha256: "f".repeat(64) } });
    relocation.relocated = relocatedSubject;
    relocationRef = await save("subject-relocation.json", relocation);
    restoration.relocatedSubject = relocatedSubject; restoration.relocation = relocationRef;
    await save("restoration.json", restoration);
    await assert.rejects(verifyRetainedRecovery(root, expected), /recovery.exact-derived-subject/u,
      "repairing all enclosing refs does not authorize a ninth changed subject field");
  } finally { await rm(root, { recursive: true, force: true }); }
});
