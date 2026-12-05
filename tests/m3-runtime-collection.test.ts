import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { collectRows, parseArguments, ROWS } from "./qualification/m3-runtime-matrix.mjs";
import { verifyRetainedArchiveJoin } from "./qualification/m3-retained-archive.ts";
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
  for (const name of ["m3-retained-archive.ts", "m3-retained-parity.mjs"]) {
    await copyFile(new URL(`./qualification/${name}`, import.meta.url), join(root, name));
  }
  await writeFile(join(root, "package.json"), '{"type":"module"}\n');
  const run = spawnSync(process.execPath, ["--input-type=module", "-e",
    `const namespace = await import(${JSON.stringify(pathToFileURL(join(root, "m3-retained-archive.ts")).href)}); if (typeof namespace.verifyRetainedArchiveJoin !== "function") throw new Error("missing collector join");`],
  { cwd: root, encoding: "utf8" });
  assert.equal(run.error, undefined, run.stderr);
  assert.equal(run.status, 0, run.stderr);
});
