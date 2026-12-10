import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, stat, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { dirname, join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { collectRows, parseArguments, ROWS } from "./qualification/m3-runtime-matrix.mjs";
import { verifyStage0HandoffAt } from "../architecture/tooling/build-core.ts";
import type { Stage0Handoff, Stage0HandoffFile } from "../architecture/tooling/generate-core.ts";
type MutableStage0HandoffFile = { -readonly [Key in keyof Stage0HandoffFile]: Stage0HandoffFile[Key] };
import { assertM3TypeConsumerCaseInventory, verifyRetainedNodeConsumers, verifyRetainedStructuralCounters,
  verifyRetainedArchiveJoin } from "./qualification/m3-retained-archive.ts";
import { COLD_CONSTRUCTION_LIMITATION, verifyRetainedConstructionJoin,
  verifyRetainedConstructionMembers } from "./qualification/m3-retained-construction.ts";
import { createProductionStageFixture, productionFixtureInputs } from "./qualification/support/production-construction.ts";
import { clearConstructionCaches, closedEnvironment, installArguments } from "./qualification/support/closed-construction-command.ts";
import { registerBuildDependencyCases } from "./qualification/support/build-dependencies-cases.ts";
import { ORDERED_SHA, ORDERED_MANY_AUTHORITY, RETAINED_M1_SCOPE, admitManifest, prepareCases } from "./qualification/m3-retained-parity.mjs";
import { readM3PackageCatalog, verifyM3PublishedManifest } from "./qualification/support/m3-published-manifest.ts";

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
test("M3 binds the packed Node/TypeScript consumer inventory to the four accepted 1000-declaration modes", () => {
  const definitions: [string, string, { status: 0 | "nonzero"; diagnosticCodes: string[] }][] = [
    ["diagnostic-contract", "diagnostic contract", { status: 0, diagnosticCodes: [] }],
    ["jsdoc-checkjs", "JSDoc checkJs", { status: 0, diagnosticCodes: [] }],
    ["NodeNext/mts", "NodeNext/mts preserves the packed contract and 1000 literal declarations", { status: 0, diagnosticCodes: [] }],
    ["Node16/mts", "Node16/mts preserves the packed contract and 1000 literal declarations", { status: 0, diagnosticCodes: [] }],
    ["NodeNext/cts", "NodeNext/cts preserves the packed contract and 1000 literal declarations", { status: 0, diagnosticCodes: [] }],
    ["Bundler/mts", "Bundler/mts preserves the packed contract and 1000 literal declarations", { status: 0, diagnosticCodes: [] }],
    ["Node16/cts", "Node16/cts rejects unsupported resolution", { status: "nonzero", diagnosticCodes: ["TS1479"] }],
    ["Node10/mts", "Node10/mts rejects unsupported resolution", { status: "nonzero", diagnosticCodes: ["TS5108"] }],
    ["Classic/mts", "Classic/mts rejects unsupported resolution", { status: "nonzero", diagnosticCodes: ["TS5108"] }],
  ];
  const rows = definitions.map(([id, title, expected]) => ({
    id: "typescript/typescript/" + id, title: "TypeScript 7.0.2 " + title,
    kind: "typescript", expected,
  }));
  const inventory = assertM3TypeConsumerCaseInventory(rows);
  assert.deepEqual(inventory.caseIds, rows.map(row => row.id));
  assert.deepEqual(inventory.typeScaleCaseIds, [
    "typescript/typescript/NodeNext/mts", "typescript/typescript/Node16/mts",
    "typescript/typescript/NodeNext/cts", "typescript/typescript/Bundler/mts",
  ]);
  assert.throws(() => assertM3TypeConsumerCaseInventory(rows.slice(0, -1)),
    /complete ADR-0012\/0018 packed TypeScript case inventory/u);
  const missingScale = structuredClone(rows);
  missingScale[2]!.title = "NodeNext/mts preserves the packed contract";
  assert.throws(() => assertM3TypeConsumerCaseInventory(missingScale),
    /1000-declaration type-scale fixture/u);
  for (const index of [0, 1]) {
    const rejectedContract = structuredClone(rows);
    rejectedContract[index]!.expected = { status: "nonzero", diagnosticCodes: ["TS9999"] };
    assert.throws(() => assertM3TypeConsumerCaseInventory(rejectedContract),
      /supported TypeScript contract consumer must compile/u);
  }
});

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
test("M3 retained Node consumer join rejects substituted summaries before interpreting observations", async () => {
  // Synthetic transport records exercise refusals only; they are not runtime evidence.
  const directory = await realpath(await mkdtemp(join(tmpdir(), "gm-m3-node-join-")));
  try {
    const summary = {
      status: "not-claimed", scope: "partial-Node272-only", capture: "cooperative-parent-owned",
      runtimeCaseId: "node-24-linux", sourceCommit: expected.sourceCommit, outcome: "verified",
      verified: {
        status: "not-claimed", scope: "reviewed-archive-runtime-diagnostics",
        runtimeCaseId: "node-24-linux", sourceCommit: expected.sourceCommit,
        trustedCommit: expected.runnerCommit, archiveIdentity: structuredClone(expected.archiveIdentity),
        sealSha256: "d".repeat(64), observationsSha256: "e".repeat(64),
      },
    };
    const options = {
      captureDirectory: directory, executionDirectory: join(directory, "execution"),
      summarySha256: sha256(bytes(summary)), sourceCommit: expected.sourceCommit,
      runnerCommit: expected.runnerCommit, archiveIdentity: expected.archiveIdentity,
      archiveInventory: [], toolchainEvidencePath: join(directory, "toolchain.json"),
    };
    await writeFile(join(directory, "summary.json"), bytes(summary));
    await assert.rejects(verifyRetainedNodeConsumers({ ...options, summarySha256: "f".repeat(64) }),
      /retained Node summary row binding/u);
    const mutations: [(value: typeof summary) => void, RegExp][] = [
      [value => { value.sourceCommit = "f".repeat(40); }, /retained Node source binding/u],
      [value => { value.outcome = "failed"; }, /retained Node execution must complete/u],
      [value => { value.verified.archiveIdentity.sha256 = "f".repeat(64); }, /retained Node archive binding/u],
      [value => { value.verified.status = "runtime-conformant"; }, /not-claimed/u],
    ];
    for (const [mutate, reason] of mutations) {
      const changed = structuredClone(summary);
      mutate(changed);
      const encoded = bytes(changed);
      await writeFile(join(directory, "summary.json"), encoded);
      await assert.rejects(verifyRetainedNodeConsumers({ ...options, summarySha256: sha256(encoded) }), reason);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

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
    subjects: input.archives.map(({ assembly, sha256 }) => ({ assembly, sha256, m1Groups: 57, m2Calls: 1903, concurrentCalls: 8,
      archiveRecordSha256: "d".repeat(64), structuralCounters: {
        path: `${assembly}/structural-counters.json`, sha256: "f".repeat(64),
      } })),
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
  for (const patch of [{ structuralCounters: undefined }, { archiveRecordSha256: "" },
    { structuralCounters: { path: "../other.json", sha256: "f".repeat(64) } },
    { structuralCounters: { path: "direct/structural-counters.json", sha256: "" } }]) {
    const changed = structuredClone(result);
    Object.assign(changed.subjects[0]!, patch);
    assert.throws(() => joinParity(input, changed));
  }
});

test("M3 rejects counter transport drift before interpreting private observations", async t => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "gm-m3-counters-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const { input, result } = parityFixtures();
  const subjectDirectory = join(directory, "direct");
  await mkdir(subjectDirectory);
  const archive = Buffer.from("opaque transport fixture; not an executed archive");
  await writeFile(join(subjectDirectory, "archive.tgz"), archive);
  const generated = Buffer.from("separately downloaded generated transport fixture");
  const generatedPath = join(directory, "incoming-core.tgz");
  await writeFile(generatedPath, generated);
  input.archives[1]!.sha256 = sha256(generated);
  input.archives[1]!.integrity = `sha512-${createHash("sha512").update(generated).digest("base64")}`;
  const runtime = { nodeVersion: process.version, platform: process.platform, arch: process.arch };
  const verify = () => verifyRetainedStructuralCounters(directory, bytes(input), result, runtime, generatedPath);
  await writeFile(generatedPath, Buffer.from("changed download"));
  await assert.rejects(verify, /downloaded generated counter archive SHA256 binding/u);
  await writeFile(generatedPath, generated);
  await assert.rejects(verify, /counter archive SHA256 binding/u);
  input.archives[0]!.sha256 = sha256(archive);
  await assert.rejects(verify, /counter archive integrity binding/u);
  input.archives[0]!.integrity = `sha512-${createHash("sha512").update(archive).digest("base64")}`;
  const metadata = bytes({ ...input.archives[0], inventory: [], manifest: {} });
  await writeFile(join(subjectDirectory, "archive.json"), metadata);
  await assert.rejects(verify, /counter archive inventory binding/u);
  result.subjects[0]!.archiveRecordSha256 = sha256(metadata);
  const observations = bytes({});
  await writeFile(join(subjectDirectory, "structural-counters.json"), observations);
  await assert.rejects(verify, /retained structural counter binding/u);
});

test("retained replay admits only the actual pinned pnpm catalog transformation", async t => {
  const source = await readFile(new URL("../packages/core/package.json", import.meta.url));
  const workspace = await readFile(new URL("../pnpm-workspace.yaml", import.meta.url));
  const catalog = await readM3PackageCatalog(workspace);
  const authored = JSON.parse(source.toString("utf8")) as Record<string, unknown>;
  assert.ok(Object.hasOwn(authored, "devDependencies"), "exercise the actual authored development metadata");
  const root = await realpath(await mkdtemp(join(tmpdir(), "gm-m3-pnpm-manifest-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const packageRoot = join(root, "packages/core"), output = join(root, "packed");
  await mkdir(packageRoot, { recursive: true });
  await mkdir(output);
  await writeFile(join(root, "pnpm-workspace.yaml"), workspace);
  await writeFile(join(root, "package.json"), JSON.stringify({ private: true, packageManager: "pnpm@11.20.0" }));
  await writeFile(join(packageRoot, "package.json"), source);
  const installed = await realpath(createRequire(import.meta.url).resolve("pnpm"));
  const manager = JSON.parse(await readFile(installed, "utf8")) as { name: string; version: string; bin: { pnpm: string } };
  assert.equal(manager.name, "pnpm");
  assert.equal(manager.version, "11.20.0");
  const packed = spawnSync(process.execPath, [join(dirname(installed), manager.bin.pnpm), "--pm-on-fail=ignore",
    "pack", "--json", "--pack-destination", output], {
    cwd: packageRoot, encoding: "utf8", timeout: 60000, maxBuffer: 1024 * 1024,
    env: { ...process.env, npm_config_ignore_scripts: "true", npm_config_offline: "true" },
  });
  assert.equal(packed.error, undefined, packed.stderr);
  assert.equal(packed.status, 0, packed.stderr);
  const report = JSON.parse(packed.stdout) as { filename: string };
  assert.equal(report.filename, join(output, `get-modular-core-${String(authored.version)}.tgz`));
  const archive = await readFile(report.filename);
  const { readPackageArchive } = await import("./qualification/support/package-archive.mjs");
  const payload = readPackageArchive(archive, { sha256: sha256(archive),
    integrity: "sha512-" + createHash("sha512").update(archive).digest("base64") });
  assert.ok(payload, "the real publisher archive has a complete admitted inventory");
  const published = payload.files.get("package.json") as Buffer;
  assert.ok(Buffer.isBuffer(published));
  const transformed = JSON.parse(published.toString("utf8")) as Record<string, unknown>;
  assert.notDeepEqual(published, source, "the real publisher resolves authored catalog metadata");
  assert.deepEqual(await readFile(join(packageRoot, "package.json")), source, "packing never rewrites authored source");
  const files = new Map<string, Buffer>([
    ["package.json", published],
    ["dist/index.js", Buffer.from("export {};")],
    ["dist/index.d.ts", Buffer.from("export {};")],
  ]);
  assert.deepEqual(admitManifest(files, "generated", source, catalog), transformed);
  assert.deepEqual(verifyM3PublishedManifest(published, source, catalog), {
    sourceSha256: sha256(source), publishedSha256: sha256(published),
  });
  assert.throws(() => admitManifest(files, "generated"), /devDependencies/u);
  assert.throws(() => admitManifest(files, "generated", source), /authenticated source catalog/u);
  assert.throws(() => verifyM3PublishedManifest(source, source, catalog), /exact pinned pnpm catalog transformation/u,
    "the historical npm carrier cannot stand in for the publisher carrier");
  assert.throws(() => verifyM3PublishedManifest(Buffer.concat([published, Buffer.from(" ")]), source, catalog),
    /exact pinned pnpm catalog transformation/u);
  assert.throws(() => verifyM3PublishedManifest(published, bytes({ ...authored, version: "9.9.9" }), catalog),
    /exact pinned pnpm catalog transformation/u);
  assert.throws(() => verifyM3PublishedManifest(published, source, { ...catalog, typescript: "7.0.3" }),
    /exact pinned pnpm catalog transformation/u);
  const missingCatalog = { ...catalog }; delete missingCatalog.typescript;
  assert.throws(() => verifyM3PublishedManifest(published, source, missingCatalog), /catalog entry must exist/u);
  await assert.rejects(readM3PackageCatalog(Buffer.from("catalog:\n  typescript: 7.0.2\n  typescript: 7.0.3\n")),
    /valid authenticated workspace/u);
  const changed = new Map(files);
  for (const development of [{ "fixture-tool": "catalog:" }, undefined, { ...(transformed.devDependencies as object), injected: "1.0.0" }]) {
    const substituted = { ...transformed };
    if (development === undefined) delete substituted.devDependencies;
    else substituted.devDependencies = development;
    changed.set("package.json", bytes(substituted));
    assert.throws(() => admitManifest(changed, "generated", source, catalog), /exact pinned pnpm catalog transformation/u);
  }
  for (const field of ["description", "sideEffects", "engines", "publishConfig", "repository", "files"]) {
    changed.set("package.json", Buffer.from(JSON.stringify({ ...transformed, [field]: "substituted" }, null, 2)));
    assert.throws(() => admitManifest(changed, "generated", source, catalog), /exact pinned pnpm catalog transformation/u,
      `all non-development metadata remains protected: ${field}`);
  }
  for (const key of ["dependencies", "optionalDependencies", "peerDependencies", "scripts", "overrides"]) {
    const prohibited = bytes({ ...authored, [key]: {} });
    changed.set("package.json", Buffer.from(JSON.stringify({ ...transformed, [key]: {} }, null, 2)));
    assert.throws(() => admitManifest(changed, "generated", prohibited, catalog),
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
  assert.throws(() => admitManifest(directFiles, "direct", bytes(direct), catalog), /devDependencies/u);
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
  for (const name of ["m3-retained-archive.ts", "m3-retained-parity.mjs", "m3-retained-construction.ts", "m3-structural-counters.ts",
    "support/production-construction.ts", "support/closed-construction-command.ts", "support/closed-construction-network.ts",
    "support/build-dependencies.ts", "support/m1-retained-observations.mjs", "support/m3-runtime-observations.mjs",
    "support/load-repo-json.mjs", "support/m3-object-runtime.ts", "support/m3-runtime-executor.mjs", "support/m3-published-manifest.ts",
    "support/m3-runtime-materializers.mjs", "support/m3-semantic-runtime-executor.mjs", "support/object-resource-coverage-cases.mjs"]) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await copyFile(new URL(`./qualification/${name}`, import.meta.url), join(root, name));
  }
  await writeFile(join(root, "package.json"), '{"type":"module"}\n');
  const run = spawnSync(process.execPath, ["--input-type=module", "-e",
    `const namespace = await import(${JSON.stringify(pathToFileURL(join(root, "m3-retained-archive.ts")).href)}); for (const name of ["verifyRetainedArchiveJoin", "verifyRetainedNodeConsumers"]) if (typeof namespace[name] !== "function") throw new Error("missing collector join");`],
  { cwd: root, encoding: "utf8" });
  assert.equal(run.error, undefined, run.stderr);
  assert.equal(run.status, 0, run.stderr);
  const construction = spawnSync(process.execPath, ["--input-type=module", "-e",
    `const namespace = await import(${JSON.stringify(pathToFileURL(join(root, "m3-retained-construction.ts")).href)}); if (typeof namespace.verifyRetainedConstructionJoin !== "function") throw new Error("missing construction join");`],
  { cwd: root, encoding: "utf8" });
  assert.equal(construction.error, undefined, construction.stderr);
  assert.equal(construction.status, 0, construction.stderr);
  const supplemental = spawnSync(process.execPath, ["--input-type=module", "-e",
    `const counters = await import(${JSON.stringify(pathToFileURL(join(root, "m3-structural-counters.ts")).href)}); const native = await import(${JSON.stringify(pathToFileURL(join(root, "support/m3-object-runtime.ts")).href)}); if (typeof counters.verifyM3StructuralCounters !== "function" || typeof native.verifyM3NativeSupplementInventory !== "function") throw new Error("missing supplemental verifier");`],
  { cwd: root, encoding: "utf8" });
  assert.equal(supplemental.error, undefined, supplemental.stderr);
  assert.equal(supplemental.status, 0, supplemental.stderr);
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
  const pnpm = { path: posix.resolve("/tools/pnpm.cjs"), version: "11.20.0", sha256: "d".repeat(64) };
  const members = ["dist/composition/generated/stage1.js", "dist/index.js"].map(fact);
  const subject = {
    status: "prepared", claim: "not-claimed", packInvocations: 1,
    input: { repositoryRoot: posix.resolve("/source"), exactSourceSHA: expected.sourceCommit },
    source: { commit: expected.sourceCommit, entries,
      sha256: sha256(Buffer.from(JSON.stringify(entries, null, 2) + "\n")) },
    node, pnpm,
    generatedWiring: { path: "packages/core/src/composition/generated/stage1.ts",
      bytes: Buffer.byteLength(wiring), sha256: sha256(Buffer.from(wiring)) },
    archive: { path: posix.resolve("/retained.tgz"), identity: expected.archiveIdentity },
    inventory: members.map(({ path, bytes: size, sha256 }) => ({ path, size, sha256 })),
  };
  const plan = { ok: true, plan: { dependencyOrder: ["fixture"] }, digest: "transport-fixture" };
  const witness = { tuples: [["fixture", 0, []]], digest: "sha256:" + "d".repeat(64) };
  const observation = {
    p0: plan, p1: structuredClone(plan), w0: wiring, w1: wiring,
    directWitness: witness, generatedWitness: structuredClone(witness),
    node: { executable: node.path, version: node.version },
    compiler: { path: posix.resolve("/tools/typescript/package.json"),
      metadata: '{"name":"typescript","version":"7.0.2"}' },
  };
  const command = { status: 0, signal: null as string | null, error: null as string | null, stdout: "", stderr: "" };
  const makeRow = (id: "reference" | "isolated" | "recovered", workspace: "reference" | "recovery", hasStage0: boolean) => {
    const observed = structuredClone(observation);
    observed.compiler.path = posix.resolve("/closed/" + workspace + "/stage1/dependencies/node_modules/typescript/package.json");
    return {
      id,
      stage0Build: hasStage0 ? { ...command, stdout: "stage0:" + id } : null,
      build: { ...command, stdout: "build:" + id },
      probe: { ...command, stdout: bytes(observed).toString("utf8") },
      observation: observed,
      outputs: structuredClone(members),
    };
  };
  const result = {
    status: "verified", purpose: "diagnostic", claim: "not-claimed", custody: "not-established", promotion: "none",
    limitation: COLD_CONSTRUCTION_LIMITATION, sourceCommit: expected.sourceCommit, runnerCommit: expected.runnerCommit,
    sourceSha256: subject.source.sha256, archiveIdentity: expected.archiveIdentity, node,
    inputs: entries.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
    rows: [
      makeRow("reference", "reference", true),
      makeRow("isolated", "recovery", true),
      makeRow("recovered", "recovery", false),
    ],
    failure: { id: "broken-source", path: "packages/core/src/index.ts",
      build: { ...command, status: 1, stdout: "build.source-changed" },
      beforeSha256: sha256(content), brokenSha256: "e".repeat(64), restoredSha256: sha256(content) },
    members,
  };
  const dependencyEntries = [{ path: "typescript/package.json", kind: "file", bytes: 1, mode: 420, sha256: "d".repeat(64) }];
  const store = posix.resolve("/store");
  const dependencySha256 = sha256(bytes(dependencyEntries));
  const stage0Script = [
    'import { writeFile } from "node:fs/promises";',
    'import { generateCore } from "./architecture/tooling/generate-core.ts";',
    "const result = await generateCore();",
    'await writeFile(".m3-stage0-handoff.json", JSON.stringify(result.handoff) + "\\n", { flag: "wx" });',
  ].join("\n");
  const stage1Script = [
    'import { readFile } from "node:fs/promises";',
    'import { buildCoreFromHandoff } from "./architecture/tooling/build-core.ts";',
    'const handoff = JSON.parse(await readFile(".m3-stage0-handoff.json", "utf8"));',
    "await buildCoreFromHandoff(handoff);",
  ].join("\n");
  const probeScript = "await observeColdBuild();";
  const stage0Arguments = () => ["--input-type=module", "-e", stage0Script];
  const stage1Arguments = () => ["--input-type=module", "-e", stage1Script];
  const probeArguments = ["--input-type=module", "-e", probeScript];
  let namespace = 101;
  const makeHandoff = () => {
    const files: MutableStage0HandoffFile[] = [
      { path: "packages/core/dist-stage0/index.js", bytes: content.length, mode: 0o644, sha256: sha256(content) },
      { path: "packages/core/src/composition/generated/stage1.ts", bytes: Buffer.byteLength(wiring),
        mode: 0o644, sha256: sha256(Buffer.from(wiring)) },
    ].sort((left, right) => left.path.localeCompare(right.path));
    const payload = { schemaVersion: 1, inputSha256: "a".repeat(64), files };
    return { ...payload, sha256: sha256(Buffer.from(JSON.stringify(payload))) };
  };
  const makeStage = (id: "reference" | "recovery", stageId: "stage0" | "stage1", root: string) => {
    const stageRoot = posix.join(root, stageId);
    const source = posix.join(stageRoot, "source");
    const dependencies = posix.join(stageRoot, "dependencies");
    const environment = closedEnvironment(stageRoot, node.path, pnpm.path, store);
    let observations: { status: number; signal: string | null; error: string | null; stdout: string; stderr: string }[];
    if (stageId === "stage0") {
      observations = [id === "reference" ? result.rows[0]!.stage0Build! : result.rows[1]!.stage0Build!];
    } else if (id === "reference") {
      observations = [result.rows[0]!.build, result.rows[0]!.probe];
    } else {
      observations = [result.rows[1]!.build, result.rows[1]!.probe, result.failure.build,
        result.rows[2]!.build, result.rows[2]!.probe];
    }
    const commands = [{ ...command, stdout: "install" }, ...observations].map((observed, index) => {
      const install = index === 0;
      const probe = stageId === "stage1" && (id === "reference" ? index === 2 : index === 2 || index === 5);
      const args = install ? [] : probe ? probeArguments
        : stageId === "stage0" ? stage0Arguments() : stage1Arguments();
      return {
        operation: install ? "install" : "node",
        cwd: install ? dependencies : source,
        args,
        result: observed,
        control: {
          environment: { ...environment }, networkNamespace: "net:[" + namespace++ + "]", pid: 1,
          address: "127.0.0.1", port: 12345, outcome: "ENETUNREACH",
          readOnlyRoot: install ? store : dependencies, writeOutcome: "EROFS",
          pnpmPath: install ? pnpm.path : null, storePath: install ? store : null,
          userConfigPath: install ? posix.join(stageRoot, "empty.npmrc") : null,
          globalConfigPath: install ? posix.join(stageRoot, "home/config/pnpm/config.yaml") : null,
        },
      };
    });
    return {
      id: stageId, root: stageRoot, source, dependencies, environment,
      inventory: {
        path: stageId === "stage1" ? "dependencies-" + id + ".json" : "dependencies-" + id + "-stage0.json",
        sha256: dependencySha256, entries: dependencyEntries.length,
      },
      commands, cacheResets: 3,
    };
  };
  const makeRoot = (id: "reference" | "recovery") => {
    const root = posix.resolve("/closed/" + id);
    return { id, root, stages: [makeStage(id, "stage0", root), makeStage(id, "stage1", root)], handoff: makeHandoff() };
  };
  const closedBuild = {
    platform: "linux", sourceSha256: subject.source.sha256, sourceFiles: entries.length, store,
    tools: { node: { path: node.path, sha256: node.sha256 }, pnpm: structuredClone(pnpm),
      unshare: { path: "/usr/bin/unshare", sha256: "e".repeat(64) },
      mount: { path: "/usr/bin/mount", sha256: "f".repeat(64) } },
    networkBaseline: { namespace: "net:[100]", port: 12345, outcome: "connected" },
    installArguments, dependencySha256, dependencyRoot: posix.join(subject.input.repositoryRoot, "node_modules/.pnpm"),
    dependencyEntries: dependencyEntries.length,
    roots: [makeRoot("reference"), makeRoot("recovery")],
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
  assert.match(result.limitation, /physically separate stage0 and stage1 source, dependency, output and cache roots/u);
  assert.match(result.limitation, /not hostile-code isolation, durable custody, runtime conformance or promotion/u);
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
    if (index < 2) rejectConstruction(f => { f.result.rows[index]!.stage0Build = null; }, /actual stage0 generation equals retained row/u);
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
  rejectConstruction(f => { f.subject.pnpm.sha256 = "e".repeat(64); }, /same provisioned pnpm executable bytes/u);
  rejectConstruction(f => { f.result.closedBuild.tools.pnpm.sha256 = "e".repeat(64); }, /same provisioned pnpm executable bytes/u);
  rejectConstruction(f => { f.result.closedBuild.roots[0]!.handoff.sha256 = "e".repeat(64); }, /stage0 handoff manifest digest/u);
  rejectConstruction(f => {
    const handoff = f.result.closedBuild.roots[0]!.handoff;
    handoff.files[0]!.path = "packages/core/dist-stage0/../outside";
    handoff.sha256 = sha256(Buffer.from(JSON.stringify({
      schemaVersion: handoff.schemaVersion, inputSha256: handoff.inputSha256, files: handoff.files,
    })));
  }, /handoff path is safe and relative/u);
  rejectConstruction(f => {
    const handoff = f.result.closedBuild.roots[0]!.handoff;
    handoff.files[0]!.path = "packages/core/dist-stage0-invalid/outside";
    handoff.sha256 = sha256(Buffer.from(JSON.stringify({
      schemaVersion: handoff.schemaVersion, inputSha256: handoff.inputSha256, files: handoff.files,
    })));
  }, /handoff path stays in the declared output set/u);
  rejectConstruction(f => { for (const row of f.result.rows) row.outputs.pop(); }, /archived bytes equal cold emitted bytes/u);
  rejectConstruction(f => {
    for (const row of f.result.rows) row.outputs[0]!.sha256 = "e".repeat(64);
  }, /archived bytes equal cold emitted bytes/u);
  rejectConstruction(f => { f.result.members = f.result.members.slice(1); }, /complete archived production member inventory/u);
  rejectConstruction(f => { Object.assign(f.result.rows[0]!.outputs[0]!, { trusted: true }); }, /closed emitted file observations/u);
});

test("M3 requires actual failed-source recovery and refuses custody or promotion claims", () => {
  rejectConstruction(f => { f.result.failure.build.status = 0; }, /broken source must fail/u);
  rejectConstruction(f => { f.result.failure.build.stdout = "some other failure"; }, /source-changed/u);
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
    for (const stage of root.stages) {
      await writeFile(join(directory, stage.inventory.path), bytes(dependencyEntries));
      for (const [index, step] of stage.commands.entries()) {
        const suffix = stage.id === "stage1" ? root.id + "-" + index : root.id + "-stage0-" + index;
        await writeFile(join(directory, "namespace-" + suffix + ".json"), bytes(step.control));
        await writeFile(join(directory, "command-" + suffix + ".json"),
          bytes({ operation: step.operation, cwd: step.cwd, args: step.args, result: step.result }));
      }
    }
  }
  await verifyRetainedConstructionMembers(directory, result);
  for (const root of result.closedBuild.roots) for (const stage of root.stages) {
    await writeFile(join(directory, stage.inventory.path), bytes([]));
    stage.inventory.sha256 = sha256(bytes([]));
    stage.inventory.entries = 0;
  }
  await assert.rejects(verifyRetainedConstructionMembers(directory, result), /complete original dependency closure/u);
  for (const root of result.closedBuild.roots) for (const stage of root.stages) {
    await writeFile(join(directory, stage.inventory.path), bytes(dependencyEntries));
    stage.inventory.sha256 = sha256(bytes(dependencyEntries));
    stage.inventory.entries = dependencyEntries.length;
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
  rejectConstruction(f => { f.result.closedBuild.roots[1]!.stages[1]!.dependencies = f.result.closedBuild.roots[0]!.stages[1]!.dependencies; });
  rejectConstruction(f => { f.result.closedBuild.sourceFiles -= 1; }, /complete copied source inventory/u);
  for (const requiredArgument of ["--offline", "--frozen-store"]) {
    rejectConstruction(f => {
      Object.assign(f.result.closedBuild, { installArguments: installArguments.filter(value => value !== requiredArgument) });
    }, /exact offline frozen copy install/u);
  }
  rejectConstruction(f => { f.result.closedBuild.networkBaseline.outcome = "unavailable"; }, /live parent listener/u);
  for (let rootIndex = 0; rootIndex < 2; rootIndex += 1) {
    for (let stageIndex = 0; stageIndex < 2; stageIndex += 1) {
      rejectConstruction(f => { f.result.closedBuild.roots[rootIndex]!.stages[stageIndex]!.cacheResets = 1; },
        /stage cache was reset/u);
      rejectConstruction(f => { f.result.closedBuild.roots[rootIndex]!.stages[stageIndex]!.commands.pop(); },
        /complete per-stage command census/u);
      rejectConstruction(f => { f.result.closedBuild.roots[rootIndex]!.stages[stageIndex]!.environment.NODE_PATH = "/ambient"; },
        /stage-specific explicit environment/u);
      rejectConstruction(f => { f.result.closedBuild.roots[rootIndex]!.stages[stageIndex]!.inventory.sha256 = "bad"; });
    }
  }
  rejectConstruction(f => {
    for (const root of f.result.closedBuild.roots) for (const stage of root.stages) stage.inventory.entries = 0;
  }, /complete original dependency closure/u);
  rejectConstruction(f => {
    for (const row of f.result.rows) {
      row.observation.compiler.path = resolve("/other/typescript/package.json");
      row.probe.stdout = bytes(row.observation).toString("utf8");
    }
  }, /compiler belongs to its installed dependency root/u);
});

test("M3 rejects handoff path or working-directory substitutions in either stage command", () => {
  for (const stageIndex of [0, 1]) {
    rejectConstruction(f => {
      for (const root of f.result.closedBuild.roots) {
        for (const step of root.stages[stageIndex]!.commands) {
          const script = step.args[2];
          if (script?.includes(".m3-stage0-handoff.json")) {
            step.args[2] = script.replaceAll(".m3-stage0-handoff.json", "../foreign-handoff.json");
          }
        }
      }
    }, /fixed stage[01] .*handoff command/u);
    rejectConstruction(f => {
      const stage = f.result.closedBuild.roots[0]!.stages[stageIndex]!;
      stage.commands[1]!.cwd = stage.dependencies;
    });
    rejectConstruction(f => {
      const stage = f.result.closedBuild.roots[0]!.stages[stageIndex]!;
      stage.commands[1]!.args.push("--", posix.join(stage.source, ".m3-stage0-handoff.json"));
    });
  }
});

test("M3 binds every actual cold command to network denial and read-only dependency observations", () => {
  const mutations = [
    { outcome: "connected" }, { networkNamespace: "net:[100]" }, { pid: 2 },
    { writeOutcome: "allowed" }, { port: 12346 }, { hermetic: true },
  ];
  const commandCounts = [[2, 3], [2, 6]];
  for (let rootIndex = 0; rootIndex < 2; rootIndex += 1) {
    for (let stageIndex = 0; stageIndex < 2; stageIndex += 1) {
      for (let commandIndex = 0; commandIndex < commandCounts[rootIndex]![stageIndex]!; commandIndex += 1) {
        for (const mutation of mutations) rejectConstruction(f => {
          Object.assign(f.result.closedBuild.roots[rootIndex]!.stages[stageIndex]!.commands[commandIndex]!.control, mutation);
        });
      }
    }
  }
  rejectConstruction(f => {
    const step = f.result.closedBuild.roots[0]!.stages[1]!.commands[1]!;
    step.result = { ...step.result, stdout: "different actual command" };
  }, /actual stage1 command equals retained cold observation/u);
  rejectConstruction(f => {
    f.result.closedBuild.roots[0]!.stages[0]!.commands[0]!.control.pnpmPath = resolve("/other/pnpm.cjs");
  }, /actual selected pnpm entry/u);
  rejectConstruction(f => {
    f.result.closedBuild.roots[0]!.stages[0]!.commands[0]!.control.storePath = "/unbound/store/v11";
  }, /actual selected pnpm store/u);
  rejectConstruction(f => {
    f.result.closedBuild.roots[0]!.stages[0]!.commands[0]!.control.userConfigPath = "/unbound/user.npmrc";
  }, /actual selected user config/u);
  rejectConstruction(f => {
    f.result.closedBuild.roots[0]!.stages[0]!.commands[0]!.control.globalConfigPath = "/unbound/config.yaml";
  }, /actual selected global config/u);
  rejectConstruction(f => {
    const environment = f.result.closedBuild.roots[0]!.stages[0]!.environment;
    environment.npm_config_store_dir = environment.PNPM_CONFIG_STORE_DIR!;
    delete environment.PNPM_CONFIG_STORE_DIR;
  }, /stage-specific explicit environment/u);
  rejectConstruction(f => {
    const environment = f.result.closedBuild.roots[0]!.stages[0]!.environment;
    environment.NPM_CONFIG_USERCONFIG = environment.PNPM_CONFIG_USERCONFIG!;
    delete environment.PNPM_CONFIG_USERCONFIG;
  }, /stage-specific explicit environment/u);
});

registerBuildDependencyCases();

test("M3 stage0 imports the real generator before creating its absent handoff under the closed environment", {
  skip: process.platform !== "linux" && "Native closed construction host is Linux.",
}, async t => {
  const repository = await realpath(new URL("../", import.meta.url));
  const temporary = await mkdtemp(join(tmpdir(), "gm-cold-stage0-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const stageRoot = join(temporary, "stage0");
  const source = join(stageRoot, "source");
  await mkdir(source, { recursive: true });
  await clearConstructionCaches(stageRoot);
  const node = await realpath(process.execPath);
  const pnpm = await realpath(join(repository, "node_modules/pnpm/bin/pnpm.mjs"));
  const environment = closedEnvironment(stageRoot, node, pnpm, join(temporary, "store"));
  const stage = await createProductionStageFixture(repository, source, {
    dependencyRoot: repository,
    cacheRoot: join(stageRoot, "cache"),
    clearCaches: () => clearConstructionCaches(stageRoot),
    run: (directory, args) => spawnSync(node, args, {
      cwd: directory, env: environment, encoding: "utf8", timeout: 120_000, maxBuffer: 4_000_000,
    }),
  }, "stage0");
  const handoffPath = join(source, ".m3-stage0-handoff.json");
  await assert.rejects(readFile(handoffPath), { code: "ENOENT" });
  const generated = await stage.generate();
  assert.equal(generated.result.status, 0, generated.result.stdout + generated.result.stderr);
  assert.deepEqual(JSON.parse(await readFile(handoffPath, "utf8")), generated.handoff);
  await verifyStage0HandoffAt(source, generated.handoff);
});

test('M3 production handoff rejects traversal, out-of-set paths and oversized manifests before reading outputs', async t => {
  type MutableHandoffFile = { path: string; bytes: number; mode: number; sha256: string };
  const root = await mkdtemp(join(tmpdir(), 'gm-stage0-handoff-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const stage0 = join(root, 'packages/core/dist-stage0');
  const generated = join(root, 'packages/core/src/composition/generated');
  await mkdir(stage0, { recursive: true });
  await mkdir(generated, { recursive: true });
  const stage0Path = join(stage0, 'index.js'), generatedPath = join(generated, 'stage1.ts');
  const stage0Bytes = Buffer.from('export const stage0 = true;\\n');
  const generatedBytes = Buffer.from('export const stage1 = true;\\n');
  await writeFile(stage0Path, stage0Bytes);
  await writeFile(generatedPath, generatedBytes);
  const stage0Mode = (await stat(stage0Path)).mode & 0o777;
  const generatedMode = (await stat(generatedPath)).mode & 0o777;
  const files: MutableHandoffFile[] = [
    { path: 'packages/core/dist-stage0/index.js', bytes: stage0Bytes.length, mode: stage0Mode,
      sha256: createHash('sha256').update(stage0Bytes).digest('hex') },
    { path: 'packages/core/src/composition/generated/stage1.ts', bytes: generatedBytes.length, mode: generatedMode,
      sha256: createHash('sha256').update(generatedBytes).digest('hex') },
  ].sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  const makeHandoff = (currentFiles: readonly MutableHandoffFile[]): Stage0Handoff => {
    const payload = { schemaVersion: 1 as const, inputSha256: 'a'.repeat(64), files: currentFiles };
    return { ...payload, sha256: createHash('sha256').update(JSON.stringify(payload)).digest('hex') };
  };
  await verifyStage0HandoffAt(root, makeHandoff(files));
  for (const unsafePath of [
    'packages/core/dist-stage0/../outside',
    'packages/core/dist-stage0\\outside',
    'packages/core/dist-stage0/\u0000outside',
    'packages/core/dist-stage0/\r',
    'packages/core/dist-stage0/\n',
  ]) {
    const unsafe = structuredClone(files);
    unsafe[0]!.path = unsafePath;
    await assert.rejects(verifyStage0HandoffAt(root, makeHandoff(unsafe)), /build.handoff-path-unsafe/u);
  }
  const outside = structuredClone(files);
  outside[0]!.path = 'packages/core/dist-stage0-invalid/outside';
  await assert.rejects(verifyStage0HandoffAt(root, makeHandoff(outside)), /build.handoff-paths-invalid/u);
  const oversized = structuredClone(files);
  oversized[0]!.bytes = 128 * 1024 * 1024 + 1;
  await assert.rejects(verifyStage0HandoffAt(root, makeHandoff(oversized)), /build.handoff-output-limit/u);
  await truncate(stage0Path, 128 * 1024 * 1024 + 1);
  const understated = structuredClone(files);
  understated[0]!.bytes = 1;
  await assert.rejects(verifyStage0HandoffAt(root, makeHandoff(understated)), /build.handoff-output-limit/u);
});
