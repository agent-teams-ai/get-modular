import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test, { type TestContext } from "node:test";
import { gzipSync } from "node:zlib";
import { Header } from "tar";
import { makeQualification } from "../architecture/tooling/npm-release/custody-report.ts";
import { cellIds, qualification, type Run } from "../architecture/tooling/npm-release/custody.ts";
import { encode, fileRef, orderedRefs, sha256, type Ref } from "../architecture/tooling/npm-release/custody-transport.ts";
import { archiveHashes, list, record, repository } from "../architecture/tooling/npm-release/policy.ts";

// Deliberately tiny synthetic records test report projection and file bindings.
// Neither this archive nor these records qualify Core or execute a runtime cell.
const root = fileURLToPath(new URL("../", import.meta.url)), source = "a".repeat(40), tree = "b".repeat(40);
const prefix = "evidence/m3/expanded/", pack = prefix + "m3-diagnostics-pack/", native = prefix + "m3-diagnostics-native/";
const nodeIds = ["node-24-linux", "node-24-macos", "node-24-windows"] as const;
const nativeInputs = ["descriptor-expected.json", "descriptor-fixtures.json", "expected.json", "fixtures.json",
  "invocation-expected.json", "invocation-fixtures.json", "m3-object-inputs.json", "p500-expected.json", "p500-fixtures.json",
  "semantic-expected.json", "semantic-fixtures.json"];
const sourcePaths = ["packages/core/package.json", "docs/decisions/0046-admit-ordinary-0-x-retained-release-custody.md",
  "docs/decisions/README.md", "architecture/authority/diagnostic-generation-two-ledger.json",
  "architecture/authority/v1-qualification-ledger.json", "research/releases/custody-policy/applicability-281.json",
  "research/releases/custody-policy/budget-comment-7590354559.json", "research/releases/custody-policy/budget-records.json",
  "research/releases/custody-policy/budget-records.tar.gz", "docs/decisions/0018-close-implementation-readiness-rules.md",
  "docs/decisions/0044-admit-checked-public-release-automation-and-effect.md", "docs/decisions/0045-admit-public-lifecycle-kernel-releases.md",
  "architecture/contracts/v1/resource-profile.json", "architecture/qualification/v1/resource-profile-v2.json",
  "architecture/authority/implementation-clarifications-ledger.json", "architecture/authority/object-resource-coverage-ledger.json",
  "architecture/qualification/generation-two/contract.json", "architecture/qualification/v1/diagnostic-contract.json"].sort();
const ci: Run = { repository, workflow: ".github/workflows/ci.yml", sourceCommit: source, runId: "12345", attempt: 1 };
const m3: Run = { ...ci, workflow: ".github/workflows/m3-runtime-matrix.yml", runId: "67890", attempt: 2 };
const pretty = (value: unknown): Buffer => Buffer.from(JSON.stringify(value, null, 2) + "\n");
type Value = Record<string, unknown>;

async function temporary(t: TestContext): Promise<string> {
  const path = await realpath(await mkdtemp(join(tmpdir(), "gm-custody-report-TEST-")));
  t.after(() => rm(path, { recursive: true, force: true })); return path;
}
async function fixture(t: TestContext) {
  const workspace = await temporary(t);
  async function write(path: string, value: unknown): Promise<void> {
    await mkdir(dirname(join(workspace, path)), { recursive: true });
    await writeFile(join(workspace, path), Buffer.isBuffer(value) ? value : encode(value));
  }
  async function read(path: string): Promise<Value> { return record(JSON.parse((await readFile(join(workspace, path))).toString("utf8"))); }
  async function edit(path: string, mutate: (value: Value) => void): Promise<void> {
    const value = await read(path); mutate(value); await write(path, value);
  }
  const manifest = record(JSON.parse((await readFile(join(root, "packages/core/package.json"))).toString("utf8")));
  const packageBytes = encode({ name: "@get-modular/core", version: manifest.version });
  const header = Buffer.alloc(512);
  new Header({ path: "package/package.json", type: "File", mode: 0o644, uid: 0, gid: 0,
    mtime: new Date(0), size: packageBytes.length }).encode(header);
  const archive = gzipSync(Buffer.concat([header, packageBytes, Buffer.alloc((512 - packageBytes.length % 512) % 512), Buffer.alloc(1024)]));
  const identity = archiveHashes(archive);
  const entries = await Promise.all(sourcePaths.map(async path => {
    const bytes = await readFile(join(root, path));
    return { path, mode: "100644", object: createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),
      bytes: bytes.length, sha256: sha256(bytes) };
  }));
  const originalSource = { commit: source, tree, entries, sha256: sha256(pretty(entries)) };
  await write(pack + "pack/subject.json", pretty({ input: { exactSourceSHA: source }, source: originalSource, archive: { identity },
    inventory: [{ path: "package.json", size: packageBytes.length, mode: 0o644, sha256: sha256(packageBytes) }] }));
  await write(pack + "pack/source-inputs.json", pretty(originalSource));
  await write(prefix + "m3-generated-archive/core.tgz", archive);
  await write(prefix + "m3-diagnostics-collector/collection.json", { sourceCommit: source, runnerCommit: source,
    outcome: "six-diagnostic-rows-verified", claim: "not-claimed", archiveIdentity: identity });
  for (const file of ["build-tools-before.json", "build-tools-after.json", "pack-host.json", "trusted-runner.json",
    "construction/result.json", "retained/replay/input.json", "retained/replay/result.json", "custody/restoration.json"])
    await write(pack + file, { fixture: "report path only" });
  await write(pack + "retained/replay/case-inventory.json", [{ id: "fixture", suite: "synthetic" }]);
  await write(pack + "retained/replay/fixtures/00000.json", { id: "fixture" });
  for (const kind of ["direct", "generated"]) await write(pack + `retained/replay/${kind}/ordered-many.json`, []);
  for (const role of ["pack", ...nodeIds, "native", "collector"]) {
    const owner = `${prefix}m3-diagnostics-${role}/`;
    for (const file of ["producing-context.json", "producing-jobs.json"]) await write(owner + file, { role, fixture: true });
    await write(owner + "host-identity.json", { osType: "Linux", osRelease: "fixture-kernel", osVersion: "fixture-OS",
      architecture: "x64", nodeVersion: "v26.11.1", nodeExecutableSha256: "c".repeat(64) });
  }
  for (const [index, id] of nodeIds.entries()) {
    const owner = `${prefix}m3-diagnostics-${id}/`;
    const host = { osType: ["Linux", "Darwin", "Windows_NT"][index], osRelease: "fixture-kernel", osVersion: "fixture-OS",
      architecture: index === 1 ? "arm64" : "x64", nodeVersion: "v24.21.0", nodeExecutableSha256: "c".repeat(64) };
    const tools = { node: { path: index === 2 ? "C:\\original\\node.exe" : "/original/node", version: "v24.21.0", sha256: "c".repeat(64) } };
    await write(owner + "host-identity.json", host); await write(owner + "toolchain.json", tools);
    const expected = { platform: { type: host.osType, release: host.osRelease, version: host.osVersion, arch: host.architecture }, toolchain: tools };
    await write(owner + `${id}-capture/expected.json`, expected); await write(owner + `${id}-execution/seal.json`, expected);
    for (const file of ["observations-anchor.json", "seal-anchor.json", "summary.json"]) await write(owner + `${id}-capture/${file}`, { fixture: file });
    await write(owner + `${id}-execution/observations/000000.json`, { sequence: 0, fixture: "journal shape only" });
  }
  const browser = { product: "HeadlessChrome/150.0.0.0", revision: "fixture-revision" };
  const embedded = { os: "linux", arch: "x64", electron: "44.2.0", node: "26.0.0", chrome: "150.0.0.0" };
  await write(native + "chromium-runtime-identity.json", browser);
  await write(native + "electron-runtime-identity.json", { main: embedded, renderer: embedded });
  await write(native + "native-installation.json", {
    versions: { playwright: "1.63.0", electron: "44.2.0", browserVersion: "Chromium 150.0.0.0", electronVersion: "v44.2.0" },
    binaries: { chromium: { path: "/original/chromium", sha256: "d".repeat(64) }, electron: { path: "/original/electron", sha256: "e".repeat(64) } },
  });
  const result = { exactSourceSHA: source, archiveSha256: identity.sha256, integrity: identity.integrity };
  const observed = { os: embedded.os, arch: embedded.arch,
    versions: { electron: embedded.electron, node: embedded.node, chrome: embedded.chrome } };
  await write(native + "chromium/result.json", { ...result, observations: { version: browser } });
  await write(native + "electron/result.json", { ...result, executableHash: "e".repeat(64),
    observations: { main: observed, renderer: { identity: observed } } });
  await write(native + "chromium-input.json", { chromiumExecutable: "/original/chromium", expectedBrowserVersion: browser.product });
  await write(native + "electron-input.json", { absoluteelectronExecutable: "/original/electron", expectedElectronVersion: embedded.electron });
  for (const kind of ["chromium", "electron"]) {
    // Driver fixture helpers use pretty JSON + LF; object inputs use compact + LF.
    for (const file of nativeInputs) await write(`${native}${kind}/${file}`,
      file === "m3-object-inputs.json" ? encode({ fixture: file }) : pretty({ fixture: file }));
    for (const realm of kind === "chromium" ? ["window", "worker"] : ["main", "renderer"]) {
      const value = kind === "electron" ? realm === "main" ? observed : { identity: observed } : { realm };
      // Electron mainSource.save() has no LF; Chromium realm writes include LF.
      await write(`${native}${kind}/${realm}.json`, kind === "electron" ? Buffer.from(JSON.stringify(value)) : encode(value));
    }
  }
  await write("release/release.json", { fixture: "already prepared cohort owned by release verifier" });
  await write("evidence/api/ci/run.json", { fixture: "original API response" });
  await write("evidence/api/m3/run.json", { fixture: "original API response" });
  const api = await Promise.all(["evidence/api/ci/run.json", "evidence/api/m3/run.json"].map(path => fileRef(workspace, path)));
  return { workspace, write, read, edit, api, report: () => makeQualification(workspace, source, ci, m3, api) };
}
async function index(workspace: string, reference: unknown): Promise<Ref[]> {
  const row = record(reference);
  const bytes = await readFile(join(workspace, String(row.path)));
  assert.equal(sha256(bytes), row.sha256); assert.equal(bytes.length, row.bytes);
  return orderedRefs(JSON.parse(bytes.toString("utf8")));
}

test("report projection replays identical original bytes with all seven cells and complete real producer paths", async t => {
  const f = await fixture(t), bytes = await f.report(), report = qualification(bytes);
  assert.equal(report.row.claim, "not-claimed");
  const cells = list(report.envelope.cells).map(record);
  assert.deepEqual(cells.map(cell => cell.id), cellIds);
  for (const [position, id] of nodeIds.entries()) {
    const observations = await index(f.workspace, cells[position]!.observations);
    assert.equal(observations.length, 5); assert.ok(observations.some(row => row.path.endsWith("/observations/000000.json")));
    assert.ok(observations.some(row => row.path.endsWith("-execution/seal.json")));
    assert.ok(observations.every(row => !row.path.endsWith("observations.jsonl")));
    assert.equal(record(cells[position]!.runtime).version, "v24.21.0");
    assert.equal(record(cells[position]!.expected).path, `${prefix}m3-diagnostics-${id}/${id}-capture/expected.json`);
  }
  for (const cell of cells.slice(3)) assert.equal((await index(f.workspace, cell.expected)).length, 11);
  assert.equal(record(cells[3]!.runtime).version, "150.0.0.0");
  assert.equal(record(cells[4]!.observations).path, native + "chromium/worker.json");
  assert.equal(record(cells[6]!.runtime).embeddedNode, "26.0.0");
  const inputs = await index(f.workspace, report.envelope.caseInputs);
  assert.equal(inputs.length, 30); assert.ok(inputs.some(row => row.path.endsWith("/fixtures/00000.json")));
  for (const row of inputs) assert.deepEqual(await fileRef(f.workspace, row.path), row);
  assert.equal((await index(f.workspace, report.runs.observations)).length, 20);
  assert.deepEqual(await f.report(), bytes, "same workspace is idempotent");
  const restored = await temporary(t);
  await cp(join(f.workspace, "evidence"), join(restored, "evidence"), { recursive: true });
  await cp(join(f.workspace, "release"), join(restored, "release"), { recursive: true });
  await rm(join(restored, "evidence/report"), { recursive: true }); await rm(join(restored, "evidence/source"), { recursive: true });
  assert.deepEqual(await makeQualification(restored, source, ci, m3, [...f.api].reverse()), bytes,
    "fresh original-evidence projection is byte-identical regardless of destination or API input order");
});

test("actual producer JSON formats retain no-LF Electron realms and LF driver results without rewriting", async t => {
  const f = await fixture(t);
  const paths = [pack + "pack/source-inputs.json", native + "chromium/result.json", native + "electron/result.json",
    native + "electron/main.json", native + "electron/renderer.json", native + "electron/fixtures.json"];
  const before = new Map(await Promise.all(paths.map(async path => [path, await readFile(join(f.workspace, path))] as const)));
  const report = qualification(await f.report()), cells = list(report.envelope.cells).map(record);
  for (const [index, realm] of [[5, "main"], [6, "renderer"]] as const) {
    const path = native + `electron/${realm}.json`, bytes = before.get(path)!;
    assert.notEqual(bytes.at(-1), 10, "Electron save() deliberately emits no trailing LF");
    assert.deepEqual(cells[index]!.observations, { path, sha256: sha256(bytes), bytes: bytes.length });
  }
  const sourceInventory = await f.read(pack + "pack/source-inputs.json");
  assert.equal(sourceInventory.sha256, sha256(pretty(sourceInventory.entries)), "pack tracked() hashes pretty entries plus LF");
  for (const kind of ["chromium", "electron"]) {
    const path = native + `${kind}/result.json`, bytes = before.get(path)!;
    assert.equal(bytes.at(-1), 10, "both drivers explicitly append LF to result.pending.json before rename");
    await f.write(path, bytes.subarray(0, -1));
    await assert.rejects(f.report(), /custody.report-complete-json/u); await f.write(path, bytes);
  }
  for (const [path, bytes] of before) assert.deepEqual(await readFile(join(f.workspace, path)), bytes, path);
});

test("projection refuses missing, additional and gapped journal or parity inventory members", async t => {
  const f = await fixture(t), owner = `${prefix}m3-diagnostics-node-24-linux/`;
  const journal = owner + "node-24-linux-execution/observations/";
  await f.write(journal + "000002.json", { sequence: 2 });
  await assert.rejects(f.report(), /journal-gap-extra-or-partial/u); await rm(join(f.workspace, journal + "000002.json"));
  const first = await readFile(join(f.workspace, journal + "000000.json"));
  await rm(join(f.workspace, journal + "000000.json")); await assert.rejects(f.report(), /journal-record-count/u);
  await f.write(journal + "000000.json", first);
  await f.write(pack + "retained/replay/fixtures/00001.json", {});
  await assert.rejects(f.report(), /custody.report-parity-fixture-inventory/u);
  await rm(join(f.workspace, pack + "retained/replay/fixtures/00001.json"));
  await rm(join(f.workspace, native + "chromium/descriptor-expected.json"));
  await assert.rejects(f.report(), { code: "ENOENT" });
});

test("source copy is joined to the original inventory rather than a matching commit string", async t => {
  const f = await fixture(t), subjectPath = pack + "pack/subject.json", inputsPath = pack + "pack/source-inputs.json";
  const subject = await f.read(subjectPath), original = structuredClone(record(subject.source));
  async function changed(mutate: (value: Value) => void, reason: RegExp): Promise<void> {
    const value = structuredClone(original); mutate(value);
    value.sha256 = sha256(pretty(value.entries));
    await f.write(subjectPath, { ...subject, source: value }); await f.write(inputsPath, value);
    await assert.rejects(f.report(), reason);
  }
  await changed(value => { record(list(value.entries).find(entry => record(entry).path === sourcePaths[0])).sha256 = "0".repeat(64); },
    /custody.report-source-sha256/u);
  await changed(value => { value.entries = list(value.entries).filter(entry => record(entry).path !== "packages/core/package.json"); },
    /custody.report-source-member/u);
  await changed(value => { list(value.entries).push(list(value.entries)[0]); }, /custody.report-source-unique/u);
  await f.write(subjectPath, subject); await f.write(inputsPath, { ...original, tree: "c".repeat(40) });
  await assert.rejects(f.report(), /custody.report-source-inputs/u);
});

test("runtime projection binds actual host, toolchain, native results and installed binary versions", async t => {
  const f = await fixture(t);
  const variants: readonly (readonly [string, (value: Value) => void])[] = [
    [`${prefix}m3-diagnostics-node-24-macos/host-identity.json`, value => { value.architecture = "x64"; }],
    [`${prefix}m3-diagnostics-node-24-windows/toolchain.json`, value => { record(value.node).sha256 = "f".repeat(64); }],
    [`${prefix}m3-diagnostics-node-24-linux/node-24-linux-capture/expected.json`, value => { record(record(value.toolchain).node).version = "v26.11.1"; }],
    [native + "chromium-runtime-identity.json", value => { value.revision = "substituted-revision"; }],
    [native + "electron-runtime-identity.json", value => { record(value.renderer).node = "99.0.0"; }],
    [native + "electron/result.json", value => { value.executableHash = "f".repeat(64); }],
    [native + "native-installation.json", value => { record(value.versions).browserVersion = "Chromium 151.0.0.0"; }],
    [native + "native-installation.json", value => { record(value.versions).electronVersion = "v44.2.1"; }],
    [native + "chromium-input.json", value => { value.chromiumExecutable = "/different/chromium"; }],
  ];
  for (const [path, mutate] of variants) {
    const original = await readFile(join(f.workspace, path)); await f.edit(path, mutate);
    await assert.rejects(f.report(), path); await f.write(path, original);
  }
});

test("changed retained inputs cannot reuse an existing projection and API references remain exact and unique", async t => {
  const f = await fixture(t); await f.report();
  await assert.rejects(makeQualification(f.workspace, source, ci, m3, [...f.api, f.api[0]!]), /custody.sorted-unique-refs/u);
  await assert.rejects(makeQualification(f.workspace, source, { ...ci, sourceCommit: "f".repeat(40) }, m3, f.api));
  const path = pack + "retained/replay/fixtures/00000.json";
  const original = await readFile(join(f.workspace, path)); await f.write(path, { id: "changed fixture" });
  await assert.rejects(f.report(), /custody.report-projection-changed/u); await f.write(path, original);
  await f.write("evidence/api/m3/run.json", { substituted: true }); await assert.rejects(f.report());
});

test("projection refuses incomplete JSON and links in retained input or pre-existing output", async t => {
  const f = await fixture(t), path = native + "chromium-runtime-identity.json";
  const original = await readFile(join(f.workspace, path));
  for (const bytes of [original.subarray(0, -1), Buffer.from('{"product":"first","product":"second","revision":"r"}\n'),
    Buffer.from([0xff, 0x0a])]) {
    await f.write(path, bytes); await assert.rejects(f.report());
  }
  await f.write(path, original); await f.report();
  if (process.platform === "win32") return;
  const projection = "evidence/report/archive-inventory.json";
  await cp(join(f.workspace, projection), join(f.workspace, "aliased.json"));
  await rm(join(f.workspace, projection)); await symlink(join(f.workspace, "aliased.json"), join(f.workspace, projection));
  await assert.rejects(f.report(), /regular-canonical-path/u);
  assert.ok((await readdir(join(f.workspace, "evidence/report"))).includes("archive-inventory.json"));
  const other = await temporary(t);
  await rm(join(f.workspace, "evidence/report"), { recursive: true });
  await symlink(other, join(f.workspace, "evidence/report"));
  await assert.rejects(f.report(), /custody.report-output-parent/u);
  assert.deepEqual(await readdir(other), [], "reject the alias before writing projection files through it");
});
