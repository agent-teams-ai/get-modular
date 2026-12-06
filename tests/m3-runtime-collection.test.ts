import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { collectRows, parseArguments, ROWS } from "./qualification/m3-runtime-matrix.mjs";
import { verifyRetainedArchiveJoin } from "./qualification/m3-retained-archive.ts";
import { COLD_CONSTRUCTION_LIMITATION, verifyRetainedConstructionJoin,
  verifyRetainedConstructionMembers } from "./qualification/m3-retained-construction.ts";
import { productionFixtureInputs } from "./qualification/support/production-construction.ts";
import { closedEnvironment, installArguments } from "./qualification/support/closed-construction-command.ts";
import { registerBuildDependencyCases } from "./qualification/support/build-dependencies-cases.ts";
import { ORDERED_SHA, ORDERED_MANY_AUTHORITY, RETAINED_M1_SCOPE, admitManifest, prepareCases } from "./qualification/m3-retained-parity.mjs";

// Transport completeness is separate from driver execution and release authority.
const requiredRows = [
  "node-24-linux", "node-24-macos", "node-24-windows",
  "chromium-window", "chromium-dedicated-worker", "electron-desktop-smoke",
] as const;
const expected = {
  sourceCommit: "a".repeat(40), runnerCommit: "a".repeat(40),
  archiveArtifactId: "123",
  archiveIdentity: {
    sha256: "b".repeat(64),
    integrity: `sha512-${Buffer.alloc(64, 1).toString("base64")}`,
  },
};
function fixtures() {
  const platforms = ["linux", "darwin", "win32", "linux", "linux", "linux"];
  return requiredRows.map((id, index) => ({
    group: `m3-rows-${id.startsWith("node-") ? id : "native"}`,
    file: `${id}.json`,
    record: {
      ...structuredClone(expected), runtimeCaseId: id as string,
      platform: platforms[index]!, claim: "not-claimed",
      scope: "partial-same-generated-archive-diagnostics", outcome: "verified",
      diagnostic: {
        path: id.startsWith("node-") ? `${id}-capture/summary.json`
          : id.startsWith("chromium-") ? "chromium/result.json" : "electron/result.json",
        sha256: "c".repeat(64),
      },
    },
  }));
}
type Rows = ReturnType<typeof fixtures>;
function rejects(mutate: (rows: Rows) => void, reason: RegExp) {
  const rows = fixtures();
  mutate(rows);
  assert.throws(() => collectRows(rows, expected), reason);
}

test("M3 collects all six same-archive rows without promoting their claim", () => {
  assert.deepEqual(ROWS, requiredRows);
  const result = collectRows(fixtures().reverse(), expected);
  assert.equal(result.outcome, "six-diagnostic-rows-verified");
  assert.equal(result.claim, "not-claimed");
  assert.equal(result.scope, "partial-same-generated-archive-diagnostics");
  assert.deepEqual(result.rows.map((row: { runtimeCaseId: string }) => row.runtimeCaseId), requiredRows);
  assert.match(result.limitation, /no custody, conformance or publication claim/u);
});

test("M3 rejects a missing, additional, duplicated or substituted runtime row", () => {
  for (let index = 0; index < requiredRows.length; index += 1) {
    rejects(rows => { rows.splice(index, 1); }, /exactly six rows/u);
  }
  rejects(rows => { rows.push(structuredClone(rows[0]!)); }, /exactly six rows/u);
  rejects(rows => { rows[1] = structuredClone(rows[0]!); }, /duplicate row/u);
  rejects(rows => { rows[0]!.record.runtimeCaseId = "node-26-linux"; }, /substituted row/u);
});

test("M3 rejects a changed source, runner, artifact or archive identity in any row", () => {
  const mutations = [
    ["sourceCommit", "d".repeat(40), /wrong source/u],
    ["runnerCommit", "d".repeat(40), /wrong runner/u],
    ["archiveArtifactId", "456", /wrong archive artifact/u],
  ] as const;
  for (let index = 0; index < requiredRows.length; index += 1) {
    for (const [field, value, reason] of mutations) {
      rejects(rows => { rows[index]!.record[field] = value; }, reason);
    }
    rejects(rows => { rows[index]!.record.archiveIdentity.sha256 = "d".repeat(64); }, /wrong archive bytes/u);
    rejects(rows => { rows[index]!.record.archiveIdentity.integrity = `sha512-${Buffer.alloc(64, 2).toString("base64")}`; }, /wrong archive bytes/u);
  }
});

test("M3 rejects misplaced records and substituted driver evidence locators", () => {
  rejects(rows => { rows[0]!.group = "m3-rows-native"; }, /substituted artifact group/u);
  rejects(rows => { rows[0]!.file = "chromium-window.json"; }, /substituted row filename/u);
  rejects(rows => { rows[0]!.record.platform = "darwin"; }, /wrong actual OS/u);
  for (const path of ["../summary.json", "/summary.json", "chromium/result.json"]) {
    rejects(rows => { rows[0]!.record.diagnostic.path = path; }, /wrong driver result/u);
  }
  rejects(rows => { rows[0]!.record.diagnostic.sha256 = "not-a-digest"; }, /match/u);
  rejects(rows => { Object.assign(rows[0]!.record.diagnostic, { alternate: "result.json" }); }, /deep-equal/u);
});

test("M3 refuses incomplete diagnostics, added fields and qualification claims", () => {
  for (const outcome of ["failed", "pending", "skipped"]) {
    rejects(rows => { rows[0]!.record.outcome = outcome; }, /failed or incomplete/u);
  }
  rejects(rows => { rows[0]!.record.claim = "release-eligible"; }, /not-claimed/u);
  rejects(rows => { rows[0]!.record.scope = "qualified"; }, /partial-same-generated-archive/u);
  rejects(rows => { Object.assign(rows[0]!.record, { releaseEligible: true }); }, /deep-equal/u);
});

test("M3 requires exact dispatch identity and closed driver commands", () => {
  for (const patch of [
    { sourceCommit: "main" }, { runnerCommit: "d".repeat(40) },
    { archiveArtifactId: "0" }, { archiveArtifactId: "123suffix" },
    { archiveIdentity: { ...expected.archiveIdentity, sha256: "invalid" } },
    { archiveIdentity: { ...expected.archiveIdentity, integrity: "sha512-invalid" } },
  ]) assert.throws(() => collectRows(fixtures(), { ...expected, ...patch }));
  for (const command of ["init", "pack", "native", "collect"]) {
    assert.deepEqual(parseArguments([command]), { command, row: undefined });
    assert.throws(() => parseArguments([command, "extra"]), /closed arguments/u);
  }
  for (const row of requiredRows.slice(0, 3)) assert.deepEqual(parseArguments(["node", row]), { command: "node", row });
  for (const args of [[], ["publish"], ["node"], ["node", "node-26-linux"], ["node", "chromium-window"]]) {
    assert.throws(() => parseArguments(args));
  }
});

const bytes = (value: unknown): Buffer => Buffer.from(`${JSON.stringify(value)}\n`);
const sha256 = (value: Buffer): string => createHash("sha256").update(value).digest("hex");
function parityFixtures() {
  const input = {
    trustedRunner: { path: resolve("/trusted"), sourceCommit: expected.runnerCommit, sha256: "c".repeat(64) },
    archives: [
      { assembly: "direct", path: resolve("/direct.tgz"), sourceCommit: expected.sourceCommit,
        sha256: "d".repeat(64), integrity: `sha512-${Buffer.alloc(64, 2).toString("base64")}` },
      { assembly: "generated", path: resolve("/generated.tgz"), sourceCommit: expected.sourceCommit,
        ...expected.archiveIdentity },
    ],
    outputDir: resolve("/parity"), nodePath: resolve("/tools/node"), npmPath: resolve("/tools/npm/bin/npm-cli.js"),
    orderedManyPath: resolve("/ordered-many.json"),
  };
  const result = {
    status: "verified", purpose: "diagnostic", claim: "not-claimed", promotion: "none", custody: "not-established",
    sourceCommit: expected.sourceCommit, runnerCommit: expected.runnerCommit, runnerSha256: input.trustedRunner.sha256,
    orderedManySha256: ORDERED_SHA, orderedManyAuthority: ORDERED_MANY_AUTHORITY,
    m2CallsPerSubject: 1903, m2CallsPair: 3806, concurrentCallsPerSubject: 8, concurrentOrdersPerSubject: 4,
    m1: RETAINED_M1_SCOPE,
    subjects: input.archives.map(({ assembly, sha256 }) => ({ assembly, sha256, m1Groups: 57, m2Calls: 1903, concurrentCalls: 8 })),
  };
  return { input, result };
}
function joinParity(input: unknown, result: unknown) {
  const inputBytes = bytes(input), resultBytes = bytes(result);
  return verifyRetainedArchiveJoin(inputBytes, resultBytes, { ...expected,
    inputSha256: sha256(inputBytes), resultSha256: sha256(resultBytes) });
}

test("M3 joins retained parity only to the generated archive dispatched to every runtime row", () => {
  const { input, result } = parityFixtures();
  assert.deepEqual(joinParity(input, result), result);
  for (const field of ["sha256", "integrity"] as const) {
    const changed = structuredClone(input);
    changed.archives[1]![field] = changed.archives[0]![field];
    if (field === "sha256") changed.archives[1]!.sha256 = "e".repeat(64);
    assert.throws(() => joinParity(changed, result), /dispatched generated archive/u);
  }
  const wrongSource = structuredClone(input);
  for (const archive of wrongSource.archives) archive.sourceCommit = "e".repeat(40);
  assert.throws(() => joinParity(wrongSource, result), /retained direct source/u);
  const wrongRunner = structuredClone(input);
  wrongRunner.trustedRunner.sourceCommit = "e".repeat(40);
  assert.throws(() => joinParity(wrongRunner, result), /retained parity runner/u);
});

test("M3 rejects changed parity bytes, incomplete subjects and broader claims", () => {
  const { input, result } = parityFixtures();
  const inputBytes = bytes(input), resultBytes = bytes(result);
  const anchored = { ...expected, inputSha256: sha256(inputBytes), resultSha256: sha256(resultBytes) };
  assert.throws(() => verifyRetainedArchiveJoin(Buffer.concat([inputBytes, Buffer.from(" ")]), resultBytes, anchored),
    /retained parity input binding/u);
  assert.throws(() => verifyRetainedArchiveJoin(inputBytes, Buffer.concat([resultBytes, Buffer.from(" ")]), anchored),
    /retained parity result binding/u);
  for (const patch of [
    { status: "failed" }, { sourceCommit: "e".repeat(40) }, { runnerCommit: "e".repeat(40) },
    { runnerSha256: "e".repeat(64) }, { orderedManySha256: "e".repeat(64) },
    { orderedManyAuthority: "new normative authority" }, { m1: "partial objectSubjectCases" },
    { m2CallsPerSubject: 1899 }, { m2CallsPair: 3805 }, { concurrentCallsPerSubject: 4 },
    { concurrentOrdersPerSubject: 3 }, { subjects: result.subjects.slice(1) },
    { subjects: [...result.subjects].reverse() },
    { claim: "self-composed-qualified" }, { purpose: "qualification" },
    { promotion: "approved" }, { custody: "established" }, { releaseEligible: true },
  ]) assert.throws(() => joinParity(input, { ...result, ...patch }));
  const missingCalls = structuredClone(result);
  missingCalls.subjects[0]!.m1Groups = 56;
  assert.throws(() => joinParity(input, missingCalls), /complete authored M1 group inventory/u);
  missingCalls.subjects[1]!.m1Groups = 56;
  assert.throws(() => joinParity(input, missingCalls), /complete authored M1 group inventory/u);
  const extraSubjectField = structuredClone(result);
  Object.assign(extraSubjectField.subjects[0]!, { releaseEligible: true });
  assert.throws(() => joinParity(input, extraSubjectField), /closed retained subject/u);
});

test("retained replay admits development metadata only from the exact generated source manifest", async () => {
  const source = await readFile(new URL("../packages/core/package.json", import.meta.url));
  const authored = JSON.parse(source.toString("utf8")) as Record<string, unknown>;
  assert.ok(Object.hasOwn(authored, "devDependencies"), "exercise the actual authored development metadata");
  const files = new Map<string, Buffer>([
    ["package.json", source],
    ["dist/index.js", Buffer.from("export {};")],
    ["dist/index.d.ts", Buffer.from("export {};")],
  ]);
  assert.deepEqual(admitManifest(files, "generated", source), authored);
  assert.throws(() => admitManifest(files, "generated"), /devDependencies/u);
  assert.throws(() => admitManifest(files, "generated", Buffer.concat([source, Buffer.from(" ")])),
    /authored source bytes/u);
  const changed = new Map(files);
  for (const development of [{ "fixture-tool": "catalog:" }, undefined]) {
    const substituted = { ...authored };
    if (development === undefined) delete substituted.devDependencies;
    else substituted.devDependencies = development;
    changed.set("package.json", bytes(substituted));
    assert.throws(() => admitManifest(changed, "generated", source), /authored source bytes/u);
  }
  for (const key of ["dependencies", "optionalDependencies", "peerDependencies", "scripts", "overrides"]) {
    const prohibited = bytes({ ...authored, [key]: {} });
    changed.set("package.json", prohibited);
    assert.throws(() => admitManifest(changed, "generated", prohibited),
      /dependency lookup or alternate carrier/u);
  }
  const stem = "./dist-stage0/self-composition/stage0-entry";
  const direct = { ...authored, exports: {
    ".": { import: { types: `${stem}.d.ts`, default: `${stem}.js` }, default: `${stem}.js` },
  } };
  const directFiles = new Map<string, Buffer>([
    ["package.json", bytes(direct)],
    [`${stem.slice(2)}.js`, Buffer.from("export {};")],
    [`${stem.slice(2)}.d.ts`, Buffer.from("export {};")],
  ]);
  assert.throws(() => admitManifest(directFiles, "direct", bytes(direct)), /devDependencies/u);
});

test("retained ordered-many fixture preserves the existing independently authored member results", async () => {
  const input = await readFile(new URL("../packages/core/tests/qualification-support/m3-ordered-many.json", import.meta.url));
  assert.equal(sha256(input), ORDERED_SHA);
  const fixture = JSON.parse(input.toString("utf8")) as { members: { expected: { digest: string } }[] };
  assert.deepEqual(fixture.members.map(row => row.expected.digest), [
    "gm-plan:v1:sha-256:4776af9296c66f725f03510faa8552446c0c2b893194f20619808fc5f42d8a25",
    "gm-plan:v1:sha-256:9b48afb145d97ed61f45994d5cebf3d338fb7e924ddb747a19de63150254cd70",
  ]);
  const prepared = await prepareCases(input);
  assert.equal(prepared.m1Groups, 57);
  assert.equal(prepared.cases.length, 1964);
  assert.equal(prepared.m2Calls, 1903);
  assert.equal(prepared.cases.filter((row: { suite: string }) => row.suite === "ordered").length, 4);
  await assert.rejects(prepareCases(Buffer.concat([input, Buffer.from(" ")])), /exact independent ordered-many/u);
});

test("the collector imports retained joins without installed compiler or archive tooling", async t => {
  const root = await mkdtemp(join(tmpdir(), "gm-m3-collector-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const name of ["m3-retained-archive.ts", "m3-retained-parity.mjs", "m3-retained-construction.ts",
    "support/production-construction.ts", "support/closed-construction-command.ts", "support/closed-construction-network.ts",
    "support/build-dependencies.ts", "support/m1-retained-observations.mjs"]) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await copyFile(new URL(`./qualification/${name}`, import.meta.url), join(root, name));
  }
  await writeFile(join(root, "package.json"), '{"type":"module"}\n');
  const run = spawnSync(process.execPath, ["--input-type=module", "-e",
    `const namespace = await import(${JSON.stringify(pathToFileURL(join(root, "m3-retained-archive.ts")).href)}); if (typeof namespace.verifyRetainedArchiveJoin !== "function") throw new Error("missing collector join");`],
  { cwd: root, encoding: "utf8" });
  assert.equal(run.error, undefined, run.stderr);
  assert.equal(run.status, 0, run.stderr);
  const construction = spawnSync(process.execPath, ["--input-type=module", "-e",
    `const namespace = await import(${JSON.stringify(pathToFileURL(join(root, "m3-retained-construction.ts")).href)}); if (typeof namespace.verifyRetainedConstructionJoin !== "function") throw new Error("missing construction join");`],
  { cwd: root, encoding: "utf8" });
  assert.equal(construction.error, undefined, construction.stderr);
  assert.equal(construction.status, 0, construction.stderr);
});

// Synthetic transport records exercise the join, never stand in for an executed
// plan, independent construction witness or retained production archive.
function constructionFixtures() {
  const content = Buffer.from("export {};\n"), wiring = "// generated transport fixture\n";
  const fact = (path: string) => ({ path, bytes: content.length, sha256: sha256(content) });
  const directories = new Map([
    ["packages/core/src", "packages/core/src/index.ts"],
    ["packages/core/self-composition", "packages/core/self-composition/own-profile.ts"],
    ["packages/core/tests/features/canonicalization/witness-variant",
      "packages/core/tests/features/canonicalization/witness-variant/index.ts"],
  ]);
  const entries = productionFixtureInputs.map(path => directories.get(path) ?? path).sort()
    .map(path => ({ ...fact(path), mode: "100644" as const }));
  const node = { path: posix.resolve("/tools/node"), version: "v26.11.1", sha256: "c".repeat(64) };
  const members = ["dist/composition/generated/stage1.js", "dist/index.js"].map(fact);
  const subject = {
    status: "prepared", claim: "not-claimed", packInvocations: 1,
    input: { repositoryRoot: posix.resolve("/source"), exactSourceSHA: expected.sourceCommit },
    source: { commit: expected.sourceCommit, entries,
      sha256: sha256(Buffer.from(`${JSON.stringify(entries, null, 2)}\n`)) },
    node, generatedWiring: { path: "packages/core/src/composition/generated/stage1.ts",
      bytes: Buffer.byteLength(wiring), sha256: sha256(Buffer.from(wiring)) },
    archive: { path: posix.resolve("/retained.tgz"), identity: expected.archiveIdentity },
    inventory: members.map(({ path, bytes: size, sha256 }) => ({ path, size, sha256 })),
  };
  const plan = { ok: true, plan: { dependencyOrder: ["fixture"] }, digest: "transport-fixture" };
  const witness = { tuples: [["fixture", 0, []]], digest: `sha256:${"d".repeat(64)}` };
  const observation = {
    p0: plan, p1: structuredClone(plan), w0: wiring, w1: wiring,
    directWitness: witness, generatedWitness: structuredClone(witness),
    node: { executable: node.path, version: node.version },
    compiler: { path: posix.resolve("/tools/typescript/package.json"),
      metadata: '{"name":"typescript","version":"7.0.2"}' },
  };
  const command = { status: 0, signal: null as string | null, error: null as string | null, stdout: "", stderr: "" };
  const result = {
    status: "verified", purpose: "diagnostic", claim: "not-claimed", custody: "not-established", promotion: "none",
    limitation: COLD_CONSTRUCTION_LIMITATION, sourceCommit: expected.sourceCommit, runnerCommit: expected.runnerCommit,
    sourceSha256: subject.source.sha256, archiveIdentity: expected.archiveIdentity, node,
    inputs: entries.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
    rows: ["reference", "isolated", "recovered"].map((id, index) => {
      const observed = structuredClone(observation);
      observed.compiler.path = posix.resolve(`/closed/${index === 0 ? "reference" : "recovery"}/dependencies/node_modules/typescript/package.json`);
      return { id, build: { ...command }, probe: { ...command, stdout: bytes(observed).toString("utf8") },
        observation: observed, outputs: structuredClone(members) };
    }),
    failure: { id: "broken-source", path: "packages/core/src/index.ts",
      build: { ...command, status: 1, stdout: "fixture diagnostic TS2322" },
      beforeSha256: sha256(content), brokenSha256: "e".repeat(64), restoredSha256: sha256(content) },
    members,
  };
  const dependencyEntries = [{ path: "typescript/package.json", kind: "file", bytes: 1, mode: 420, sha256: "d".repeat(64) }];
  const store = posix.resolve("/store"), pnpm = posix.resolve("/tools/pnpm.cjs");
  const dependencySha256 = sha256(bytes(dependencyEntries));
  const closedBuild = {
    platform: "linux", sourceSha256: subject.source.sha256, sourceFiles: entries.length, store,
    tools: { node: { path: node.path, sha256: node.sha256 },
      pnpm: { path: pnpm, version: "11.20.0", sha256: "d".repeat(64) },
      unshare: { path: "/usr/bin/unshare", sha256: "e".repeat(64) },
      mount: { path: "/usr/bin/mount", sha256: "f".repeat(64) } },
    networkBaseline: { namespace: "net:[100]", port: 12345, outcome: "connected" },
    installArguments, dependencySha256, dependencyRoot: "/source/node_modules/.pnpm", dependencyEntries: dependencyEntries.length,
    roots: ["reference", "recovery"].map(id => {
      const root = posix.resolve(`/closed/${id}`), source = posix.join(root, "source"), dependencies = posix.join(root, "dependencies");
      const environment = closedEnvironment(root, node.path, pnpm, store);
      const observations = id === "reference"
        ? [result.rows[0]!.build, result.rows[0]!.probe]
        : [result.rows[1]!.build, result.rows[1]!.probe, result.failure.build, result.rows[2]!.build, result.rows[2]!.probe];
      return { id, root, source, dependencies, environment,
        inventory: { path: `dependencies-${id}.json`, sha256: dependencySha256, entries: dependencyEntries.length },
        cacheResets: 2,
        commands: [{ ...command }, ...observations].map((result, index) => {
          const install = index === 0, probe = id === "reference" ? index === 2 : index === 2 || index === 5;
          return { operation: install ? "install" : "node", cwd: install ? dependencies : source,
            args: install ? [] : probe ? ["--input-type=module", "-e", "existing cold observation"] : ["architecture/tooling/build-core.ts"],
            result, control: { environment: { ...environment }, networkNamespace: "net:[101]", pid: 1,
              address: "127.0.0.1", port: 12345, outcome: "ENETUNREACH", readOnlyRoot: install ? store : dependencies,
              writeOutcome: "EROFS", pnpmPath: install ? pnpm : null, storePath: install ? store : null,
              userConfigPath: install ? posix.join(root, "empty.npmrc") : null,
              globalConfigPath: install ? posix.join(root, "home/config/pnpm/config.yaml") : null } };
        }) };
    }),
  };
  return { subject, result: { ...result, closedBuild }, content, dependencyEntries };
}
type ConstructionFixture = ReturnType<typeof constructionFixtures>;
function joinConstruction(subject: unknown, result: unknown) {
  const subjectBytes = bytes(subject), resultBytes = bytes(result);
  return verifyRetainedConstructionJoin(subjectBytes, resultBytes, { ...expected,
    subjectSha256: sha256(subjectBytes), resultSha256: sha256(resultBytes) });
}
function rejectConstruction(mutate: (fixture: ConstructionFixture) => void, reason?: RegExp) {
  const fixture = constructionFixtures();
  mutate(fixture);
  assert.throws(() => joinConstruction(fixture.subject, fixture.result), reason ?? /./u);
}

test("M3 joins cold P/W/construction and recovered emitted members to the same retained archive", () => {
  const { subject, result } = constructionFixtures();
  assert.deepEqual(joinConstruction(subject, result), result);
  assert.match(result.limitation, /two separately installed dependency\/source\/output\/cache roots/u);
  assert.match(result.limitation, /per-stage isolation remains unqualified/u);
  const subjectBytes = bytes(subject), resultBytes = bytes(result);
  const anchored = { ...expected, subjectSha256: sha256(subjectBytes), resultSha256: sha256(resultBytes) };
  assert.throws(() => verifyRetainedConstructionJoin(Buffer.concat([subjectBytes, Buffer.from(" ")]), resultBytes, anchored),
    /pack subject binding/u);
  assert.throws(() => verifyRetainedConstructionJoin(subjectBytes, Buffer.concat([resultBytes, Buffer.from(" ")]), anchored),
    /construction result binding/u);
  for (const patch of [{ sourceCommit: "e".repeat(40) }, { runnerCommit: "e".repeat(40) },
    { archiveIdentity: { ...expected.archiveIdentity, sha256: "e".repeat(64) } }]) {
    assert.throws(() => verifyRetainedConstructionJoin(subjectBytes, resultBytes, { ...anchored, ...patch }));
  }
  rejectConstruction(f => { f.subject.source.sha256 = sha256(bytes(f.subject.source.entries)); }, /pack source inventory binding/u);
});

test("M3 requires all three cold rows, complete selected inputs and matching actual probe output", () => {
  for (let index = 0; index < 3; index += 1) {
    rejectConstruction(f => { f.result.rows.splice(index, 1); }, /three cold construction rows/u);
    rejectConstruction(f => { f.result.rows[index]!.probe.stdout = "{}"; }, /retained probe output/u);
    rejectConstruction(f => { f.result.rows[index]!.build.status = 1; }, /successful construction child/u);
    rejectConstruction(f => { f.result.rows[index]!.probe.signal = "SIGKILL"; }, /close naturally/u);
    rejectConstruction(f => { f.result.rows[index]!.build.error = "spawn failed"; }, /must execute/u);
  }
  rejectConstruction(f => { f.result.rows.reverse(); }, /closed cold construction rows/u);
  rejectConstruction(f => { f.result.rows[1] = structuredClone(f.result.rows[0]!); }, /closed cold construction rows/u);
  rejectConstruction(f => { f.result.inputs = f.result.inputs.slice(1); }, /complete exact cold source inputs/u);
  rejectConstruction(f => {
    f.subject.source.entries = f.subject.source.entries.slice(1);
    f.subject.source.sha256 = sha256(Buffer.from(`${JSON.stringify(f.subject.source.entries, null, 2)}\n`));
    f.result.sourceSha256 = f.subject.source.sha256; f.result.inputs = f.subject.source.entries;
  }, /every cold fixture input/u);
});

test("M3 rejects changed plans, wiring, witnesses, tools and equally substituted emitted inventories", () => {
  const changes: ((f: ConstructionFixture["result"]["rows"][number]["observation"]) => void)[] = [
    value => { value.p1.digest = "changed"; },
    value => { value.w1 += "changed"; },
    value => { value.w0 = value.w1 = "changed"; },
    value => { value.generatedWitness.digest = `sha256:${"e".repeat(64)}`; },
    value => { value.node.executable = resolve("/other/node"); },
    value => { value.compiler.metadata = '{"name":"typescript","version":"6.0.0"}'; },
  ];
  for (const change of changes) rejectConstruction(f => {
    for (const row of f.result.rows) {
      change(row.observation); row.probe.stdout = bytes(row.observation).toString("utf8");
    }
  });
  rejectConstruction(f => { f.result.node = { ...f.result.node, sha256: "e".repeat(64) }; }, /same construction executable bytes/u);
  rejectConstruction(f => { for (const row of f.result.rows) row.outputs.pop(); }, /archived bytes equal cold emitted bytes/u);
  rejectConstruction(f => {
    for (const row of f.result.rows) row.outputs[0]!.sha256 = "e".repeat(64);
  }, /archived bytes equal cold emitted bytes/u);
  rejectConstruction(f => { f.result.members = f.result.members.slice(1); }, /complete archived production member inventory/u);
  rejectConstruction(f => { Object.assign(f.result.rows[0]!.outputs[0]!, { trusted: true }); }, /closed emitted file observations/u);
});

test("M3 requires actual failed-source recovery and refuses custody or promotion claims", () => {
  rejectConstruction(f => { f.result.failure.build.status = 0; }, /broken source must fail/u);
  rejectConstruction(f => { f.result.failure.build.stdout = "some other failure"; }, /TS2322/u);
  rejectConstruction(f => { f.result.failure.restoredSha256 = "e".repeat(64); }, /restore exact authored source/u);
  rejectConstruction(f => { f.result.failure.brokenSha256 = f.result.failure.beforeSha256; }, /actual source failure injection/u);
  const { subject, result } = constructionFixtures();
  for (const patch of [{ claim: "qualified" }, { custody: "established" }, { promotion: "approved" },
    { limitation: "hermetic" }, { sourceSha256: "e".repeat(64) }, { releaseEligible: true }]) {
    assert.throws(() => joinConstruction(subject, { ...result, ...patch }));
  }
  rejectConstruction(f => { Object.assign(f.result.rows[0]!, { releaseEligible: true }); }, /closed construction diagnostic fields/u);
});

test("M3 re-reads retained emitted member bytes and rejects missing or same-length replacements", async t => {
  const { result, content, dependencyEntries } = constructionFixtures();
  const directory = await realpath(await mkdtemp(join(tmpdir(), "gm-retained-construction-members-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const member of result.members) {
    const path = join(directory, "emitted", member.path);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }

  await writeFile(join(directory, "dependencies-input.json"), bytes(dependencyEntries));
  for (const root of result.closedBuild.roots) {
    await writeFile(join(directory, root.inventory.path), bytes(dependencyEntries));
    for (const [index, step] of root.commands.entries()) {
      await writeFile(join(directory, "namespace-" + root.id + "-" + index + ".json"), bytes(step.control));
      await writeFile(join(directory, "command-" + root.id + "-" + index + ".json"),
        bytes({ operation: step.operation, cwd: step.cwd, args: step.args, result: step.result }));
    }
  }
  await verifyRetainedConstructionMembers(directory, result);
  for (const root of result.closedBuild.roots) {
    await writeFile(join(directory, root.inventory.path), bytes([]));
    root.inventory.sha256 = sha256(bytes([]));
    root.inventory.entries = 0;
  }
  await assert.rejects(verifyRetainedConstructionMembers(directory, result), /complete original dependency closure/u);
  for (const root of result.closedBuild.roots) {
    await writeFile(join(directory, root.inventory.path), bytes(dependencyEntries));
    root.inventory.sha256 = sha256(bytes(dependencyEntries));
    root.inventory.entries = dependencyEntries.length;
  }
  const controlPath = join(directory, "namespace-reference-0.json");
  const controlBytes = await readFile(controlPath);
  await writeFile(controlPath, Buffer.concat([controlBytes, Buffer.from(" ")]));
  await assert.rejects(verifyRetainedConstructionMembers(directory, result), /actual retained namespace control bytes/u);
  await writeFile(controlPath, controlBytes);
  await verifyRetainedConstructionMembers(directory, result);
  const path = join(directory, "emitted", result.members[0]!.path);
  await writeFile(path, Buffer.alloc(content.length, 32));
  await assert.rejects(verifyRetainedConstructionMembers(directory, result), /retained emitted member bytes/u);
  await rm(path);
  await assert.rejects(verifyRetainedConstructionMembers(directory, result), { code: "ENOENT" });
});


test("M3 rejects shared roots, ambient child environments and incomplete closed construction", () => {
  rejectConstruction(f => { f.result.closedBuild.roots.pop(); }, /two closed build workspaces/u);
  rejectConstruction(f => { f.result.closedBuild.roots[1]!.root = f.result.closedBuild.roots[0]!.root; },
    /separate physical build workspace/u);
  rejectConstruction(f => { f.result.closedBuild.roots[1]!.dependencies = f.result.closedBuild.roots[0]!.dependencies; });
  rejectConstruction(f => { f.result.closedBuild.sourceFiles -= 1; }, /complete copied source inventory/u);
  for (const requiredArgument of ["--offline", "--frozen-store"]) {
    rejectConstruction(f => {
      Object.assign(f.result.closedBuild, { installArguments: installArguments.filter(value => value !== requiredArgument) });
    }, /exact offline frozen copy install/u);
  }
  rejectConstruction(f => { f.result.closedBuild.networkBaseline.outcome = "unavailable"; }, /live parent listener/u);
  for (let index = 0; index < 2; index += 1) {
    rejectConstruction(f => { f.result.closedBuild.roots[index]!.cacheResets = 1; }, /cache removal/u);
    rejectConstruction(f => { f.result.closedBuild.roots[index]!.commands.pop(); }, /actual command census/u);
    rejectConstruction(f => { f.result.closedBuild.roots[index]!.environment.NODE_PATH = "/ambient"; },
      /explicit construction environment/u);
    rejectConstruction(f => { f.result.closedBuild.roots[index]!.inventory.sha256 = "bad"; });
  }
  rejectConstruction(f => {
    for (const root of f.result.closedBuild.roots) root.inventory.entries = 0;
  }, /complete original dependency closure/u);
  rejectConstruction(f => {
    for (const row of f.result.rows) {
      row.observation.compiler.path = resolve("/other/typescript/package.json");
      row.probe.stdout = bytes(row.observation).toString("utf8");
    }
  }, /compiler belongs to its installed dependency root/u);
});

test("M3 binds every actual cold command to network denial and read-only dependency observations", () => {
  const mutations = [
    { outcome: "connected" }, { networkNamespace: "net:[100]" }, { pid: 2 },
    { writeOutcome: "allowed" }, { port: 12346 }, { hermetic: true },
  ];
  for (const [rootIndex, count] of [3, 6].entries()) {
    for (let commandIndex = 0; commandIndex < count; commandIndex += 1) {
      for (const mutation of mutations) rejectConstruction(f => {
        Object.assign(f.result.closedBuild.roots[rootIndex]!.commands[commandIndex]!.control, mutation);
      });
    }
  }
  rejectConstruction(f => {
    const step = f.result.closedBuild.roots[0]!.commands[1]!;
    step.result = { ...step.result, stdout: "different actual command" };
  }, /actual command equals retained cold observation/u);
  rejectConstruction(f => {
    f.result.closedBuild.roots[0]!.commands[0]!.control.pnpmPath = resolve("/other/pnpm.cjs");
  }, /actual selected pnpm entry/u);
  rejectConstruction(f => {
    f.result.closedBuild.roots[0]!.commands[0]!.control.storePath = "/unbound/store/v11";
  }, /actual selected pnpm store/u);
  rejectConstruction(f => {
    f.result.closedBuild.roots[0]!.commands[0]!.control.userConfigPath = "/unbound/user.npmrc";
  }, /actual selected user config/u);
  rejectConstruction(f => {
    f.result.closedBuild.roots[0]!.commands[0]!.control.globalConfigPath = "/unbound/config.yaml";
  }, /actual selected global config/u);
  rejectConstruction(f => {
    const environment = f.result.closedBuild.roots[0]!.environment;
    environment.npm_config_store_dir = environment.PNPM_CONFIG_STORE_DIR!;
    delete environment.PNPM_CONFIG_STORE_DIR;
  }, /explicit construction environment/u);
  rejectConstruction(f => {
    const environment = f.result.closedBuild.roots[0]!.environment;
    environment.NPM_CONFIG_USERCONFIG = environment.PNPM_CONFIG_USERCONFIG!;
    delete environment.PNPM_CONFIG_USERCONFIG;
  }, /explicit construction environment/u);
});

registerBuildDependencyCases();
