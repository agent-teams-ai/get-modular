import assert from "node:assert/strict";
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, readlink, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  containerFile, containerInventory, fileRef, integer, limits, object, packContainer,
  parse, readRef, ref, restoreContainer, safePath, sha256, writeJson, type Member, type Ref,
} from "../../architecture/tooling/npm-release/custody-transport.ts";
import { record, text } from "../../architecture/tooling/npm-release/policy.ts";
import { provisionedPnpmCli } from "../../architecture/tooling/runtime/command.ts";
import { clearConstructionCaches, closedEnvironment } from "./support/closed-construction-command.ts";
import { connectionOutcome, createNetworkControl } from "./support/closed-construction-network.ts";
import { verifyBuildDependencies } from "./support/build-dependencies.ts";
import { readPackageArchive } from "./support/package-archive.mjs";
import { joinRetainedConstruction, verifyRetainedConstructionJoin, verifyRetainedConstructionMembers } from "./m3-retained-construction.ts";
import { joinRetainedArchive, verifyRetainedArchiveJoin } from "./m3-retained-archive.ts";
import { verifyRetainedParityOutcomes } from "./m3-custody-parity.ts";

interface Archive { readonly path: string; readonly identity: { readonly sha256: string; readonly integrity: string } }
/** The existing M3 logged command owner records execution and rejects every non-success. */
export type RecoveryRun = (name: string, executable: string, args: string[], cwd: string,
  environment: Record<string, string>, timeout: number) => Promise<string>;
interface RecoveryOptions {
  readonly repository: string;
  readonly sourceCommit: string;
  readonly subjectPath: string;
  readonly archive: Archive;
  readonly outputDirectory: string;
  readonly run: RecoveryRun;
}
interface RelocatedPaths {
  readonly repository: string;
  readonly node: string;
  readonly npm: string;
  readonly pnpm: string;
  readonly archive: string;
  readonly output: string;
}
const changedFields = ["input.repositoryRoot", "input.nodeExecutable", "input.npmCLI", "input.outputDirectory",
  "node.path", "npm.path", "pnpm.path", "archive.path"] as const;
const limitation = "Exact source/tool/store restoration on the observed compatible Linux host; no immutable OS or hostile-code isolation claim.";
const dependencyLimit = 64 * 1024 * 1024;

async function retained(root: string, name: string, maximum = 2 * 1024 * 1024, expected?: unknown): Promise<Buffer> {
  const actual = await fileRef(root, name);
  if (expected !== undefined) assert.deepEqual(ref(expected), actual, "recovery.retained-reference");
  return readRef(root, actual, maximum);
}

async function jsonRecord(path: string): Promise<Record<string, unknown>> {
  return parseRecord(await readFile(path));
}
function parseRecord(bytes: Buffer): Record<string, unknown> {
  assert.ok(bytes.length <= 2 * 1024 * 1024, "recovery.record-bound");
  return record(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown);
}

/** A derived physical-location binding, never a replacement for the original pack subject. */
export function relocateRecoverySubject(original: Record<string, unknown>, paths: RelocatedPaths): Record<string, unknown> {
  for (const path of Object.values(paths)) {
    assert.equal(resolve(path), path, "recovery.absolute-path");
    assert.ok(!path.includes("\0"), "recovery.path-characters");
  }
  return { ...original,
    input: { ...record(original["input"]), repositoryRoot: paths.repository, nodeExecutable: paths.node,
      npmCLI: paths.npm, outputDirectory: paths.output },
    node: { ...record(original["node"]), path: paths.node },
    npm: { ...record(original["npm"]), path: paths.npm },
    pnpm: { ...record(original["pnpm"]), path: paths.pnpm },
    archive: { ...record(original["archive"]), path: paths.archive },
  };
}

/** Join both actual inventories through the existing dependency-closure owner. */
export function verifyRecoveryDependencies(original: Buffer, restored: Buffer,
  before: Record<string, unknown>, after: Record<string, unknown>) {
  const first = parse(original, dependencyLimit), second = parse(restored, dependencyLimit);
  assert.ok(Array.isArray(first) && Array.isArray(second));
  assert.equal(sha256(original), before["dependencySha256"], "recovery.original-dependency-binding");
  assert.equal(sha256(restored), after["dependencySha256"], "recovery.restored-dependency-binding");
  assert.equal(first.length, before["dependencyEntries"], "recovery.original-dependency-count");
  assert.equal(second.length, after["dependencyEntries"], "recovery.restored-dependency-count");
  verifyBuildDependencies(first, second, text(before["dependencyRoot"]), text(after["dependencyRoot"]));
  return { originalSha256: sha256(original), restoredSha256: sha256(restored), entries: first.length };
}

/** Check actual captured controls, never a caller-supplied successful status alone. */
export function verifyRecoveryBootstrap(baselineValue: unknown, controls: readonly unknown[],
  paths: RelocatedPaths, pnpmRelative: string): void {
  safePath(pnpmRelative);
  const baseline = object(baselineValue, ["namespace", "address", "port", "checks"]);
  assert.match(text(baseline["namespace"]), /^net:\[\d+\]$/u);
  assert.equal(baseline["address"], "127.0.0.1");
  const port = integer(baseline["port"], true); assert.ok(port <= 65535);
  assert.deepEqual(baseline["checks"], [{ operation: "install", outcome: "connected" },
    { operation: "node", outcome: "connected" }], "recovery.positive-network-controls");
  assert.equal(controls.length, 2, "recovery.complete-bootstrap-controls");
  const temporary = posix.dirname(paths.repository), cache = posix.join(temporary, "bootstrap");
  const store = posix.join(temporary, "restored/store/v11");
  const pnpm = posix.join(temporary, "restored/tools/pnpm", pnpmRelative);
  const environment = { ...closedEnvironment(cache, paths.node, pnpm, store), GIT_NO_REPLACE_OBJECTS: "1" };
  for (const [index, value] of controls.entries()) {
    const control = object(value, ["environment", "networkNamespace", "pid", "address", "port", "outcome",
      "readOnlyRoot", "writeOutcome", "pnpmPath", "storePath", "userConfigPath", "globalConfigPath"]);
    assert.deepEqual(control["environment"], environment, "recovery.actual-bootstrap-environment");
    assert.match(text(control["networkNamespace"]), /^net:\[\d+\]$/u);
    assert.notEqual(control["networkNamespace"], baseline["namespace"], "recovery.fresh-network-namespace");
    assert.equal(control["pid"], 1);
    assert.equal(control["address"], "127.0.0.1"); assert.equal(control["port"], port);
    assert.equal(control["outcome"], "ENETUNREACH", "recovery.actual-network-denial");
    assert.equal(control["readOnlyRoot"], index === 0 ? store : posix.join(paths.repository, "node_modules"));
    assert.equal(control["writeOutcome"], "EROFS", "recovery.actual-read-only-denial");
    assert.equal(control["pnpmPath"], index === 0 ? pnpm : null);
    assert.equal(control["storePath"], index === 0 ? store : null);
    assert.equal(control["userConfigPath"], index === 0 ? posix.join(cache, "empty.npmrc") : null);
    assert.equal(control["globalConfigPath"], index === 0 ? posix.join(cache, "home/config/pnpm/config.yaml") : null);
  }
}

interface RetainedRecoveryExpected {
  readonly sourceCommit: string;
  readonly archiveIdentity: Archive["identity"];
  readonly subjectBytes: Buffer;
  readonly recovery: Ref;
}

/** Reinterpret fixed retained owners after the caller maps the actual frozen asset here. */
export async function verifyRetainedRecovery(directory: string, expected: RetainedRecoveryExpected) {
  assert.match(expected.sourceCommit, /^[a-f0-9]{40}$/u);
  assert.equal(expected.recovery.path, "recovery.tar.gz", "recovery.fixed-asset");
  const originalBytes = await retained(directory, "original-subject.json");
  assert.ok(originalBytes.equals(expected.subjectBytes), "recovery.actual-original-subject");
  const original = parseRecord(originalBytes), source = record(original["source"]), input = record(original["input"]);
  assert.equal(source["commit"], expected.sourceCommit);
  assert.deepEqual(record(original["archive"])["identity"], expected.archiveIdentity);
  const restorationBytes = await retained(directory, "restoration.json", limits.report);
  const restoration = object(parse(restorationBytes, limits.report), ["status", "sourceCommit", "sourceTree", "recovery", "inventory",
    "originalSubject", "relocatedSubject", "relocation", "bootstrapBaseline", "bootstrap", "dependencies", "result", "archiveIdentity", "limitation"]);
  assert.equal(restoration["status"], "verified"); assert.equal(restoration["sourceCommit"], expected.sourceCommit);
  assert.equal(restoration["sourceTree"], source["tree"]);
  assert.deepEqual(restoration["archiveIdentity"], expected.archiveIdentity);
  assert.equal(restoration["limitation"], limitation);
  assert.deepEqual(ref(restoration["originalSubject"]), await fileRef(directory, "original-subject.json"));
  assert.deepEqual(ref(restoration["recovery"]), expected.recovery, "recovery.frozen-asset-binding");
  assert.deepEqual(await fileRef(directory, "recovery.tar.gz"), expected.recovery, "recovery.actual-frozen-asset");
  const asset = join(directory, "recovery.tar.gz"), members = await containerInventory(asset, true);
  const inventoryBytes = await retained(directory, "recovery-inventory.json", limits.index, restoration["inventory"]);
  assert.deepEqual(parse(inventoryBytes, limits.index), members, "recovery.complete-frozen-inventory");
  const member = (path: string): Ref => {
    const row = members.find(row => row.path === path);
    assert.ok(row?.type === "file" && row.sha256 !== null, "recovery.fixed-regular-member: " + path);
    return { path, sha256: row.sha256, bytes: row.bytes };
  };
  assert.ok(member("source.bundle").bytes > 0);
  assert.deepEqual(parse(await containerFile(asset, "source.json", member("source.json"), 2 * 1024 * 1024), 2 * 1024 * 1024),
    source, "recovery.captured-source-inventory");
  const manifest = parseRecord(await containerFile(asset, "tools/pnpm/package.json", member("tools/pnpm/package.json")));
  assert.equal(manifest["name"], "pnpm"); assert.equal(manifest["version"], "11.20.0");
  const pnpmRelative = safePath(record(manifest["bin"])["pnpm"]);
  assert.match(pnpmRelative, /^bin\/pnpm\.(?:cjs|mjs|js)$/u);
  for (const [id, path] of [["node", "tools/node/bin/node"], ["npm", "tools/node/lib/node_modules/npm/bin/npm-cli.js"],
    ["pnpm", `tools/pnpm/${pnpmRelative}`]] as const) {
    assert.equal(member(path).sha256, record(original[id])["sha256"], "recovery.captured-tool-identity");
  }
  assert.equal(members.find(row => row.path === "store/v11")?.type, "directory", "recovery.complete-store-root");
  const relocatedBytes = await retained(directory, "relocated-subject.json", 2 * 1024 * 1024, restoration["relocatedSubject"]);
  const relocationBytes = await retained(directory, "subject-relocation.json", limits.report, restoration["relocation"]);
  const relocation = object(parse(relocationBytes, limits.report), ["original", "relocated", "paths", "changedFields"]);
  assert.deepEqual(ref(relocation["original"]), await fileRef(directory, "original-subject.json"));
  assert.deepEqual(ref(relocation["relocated"]), await fileRef(directory, "relocated-subject.json"));
  assert.deepEqual(relocation["changedFields"], changedFields);
  const captured = object(relocation["paths"], ["repository", "node", "npm", "pnpm", "archive", "output"]);
  const paths: RelocatedPaths = { repository: text(captured["repository"]), node: text(captured["node"]), npm: text(captured["npm"]),
    pnpm: text(captured["pnpm"]), archive: text(captured["archive"]), output: text(captured["output"]) };
  const temporary = posix.dirname(paths.repository), originalOutput = posix.join(posix.dirname(text(input["outputDirectory"])), "custody");
  const originalPnpm = safePath(posix.relative(text(input["repositoryRoot"]), text(record(original["pnpm"])["path"])));
  assert.ok(originalPnpm.startsWith("node_modules/.pnpm/") && originalPnpm.endsWith("/node_modules/pnpm/" + pnpmRelative),
    "recovery.original-installed-pnpm");
  assert.equal(posix.basename(paths.repository), "source");
  assert.deepEqual(paths, { repository: posix.join(temporary, "source"), node: posix.join(temporary, "restored/tools/node/bin/node"),
    npm: posix.join(temporary, "restored/tools/node/lib/node_modules/npm/bin/npm-cli.js"),
    pnpm: posix.join(paths.repository, originalPnpm), archive: posix.join(temporary, "retained-core.tgz"),
    output: posix.join(originalOutput, "relocated-pack") }, "recovery.fixed-relocated-paths");
  assert.deepEqual(parse(relocatedBytes, 2 * 1024 * 1024), relocateRecoverySubject(original, paths), "recovery.exact-derived-subject");
  const baseline = parse(await retained(directory, "bootstrap-baseline.json", limits.report, restoration["bootstrapBaseline"]), limits.report);
  assert.ok(Array.isArray(restoration["bootstrap"]) && restoration["bootstrap"].length === 2);
  const controls = [];
  for (const [index, operation] of ["install", "node"].entries()) {
    controls.push(parse(await retained(directory, `bootstrap-${operation}.json`, 64 * 1024, restoration["bootstrap"][index]), 64 * 1024));
  }
  verifyRecoveryBootstrap(baseline, controls, paths, pnpmRelative);
  const constructionBytes = await retained(directory, "restored-construction/result.json");
  const originalConstruction = await retained(directory, "original-construction.json");
  const binding = (subjectBytes: Buffer, resultBytes: Buffer) => ({ sourceCommit: expected.sourceCommit, runnerCommit: expected.sourceCommit,
    archiveIdentity: expected.archiveIdentity, subjectSha256: sha256(subjectBytes), resultSha256: sha256(resultBytes) });
  const before = verifyRetainedConstructionJoin(originalBytes, originalConstruction, binding(originalBytes, originalConstruction));
  const after = verifyRetainedConstructionJoin(relocatedBytes, constructionBytes, binding(relocatedBytes, constructionBytes));
  await verifyRetainedConstructionMembers(join(directory, "restored-construction"), after);
  const originalDependencies = await retained(directory, "original-dependencies.json", dependencyLimit);
  const restoredDependencies = await retained(directory, "restored-construction/dependencies-input.json", dependencyLimit);
  const dependencies = verifyRecoveryDependencies(originalDependencies, restoredDependencies, record(before["closedBuild"]), record(after["closedBuild"]));
  const dependencyRecord = parse(await retained(directory, "dependency-closure-join.json", limits.report, restoration["dependencies"]), limits.report);
  assert.deepEqual(dependencyRecord, { ...dependencies, original: await fileRef(directory, "original-dependencies.json"),
    restored: await fileRef(directory, "restored-construction/dependencies-input.json") }, "recovery.actual-dependency-join");
  const parityInput = await retained(directory, "restored-parity/replay/input.json", limits.report);
  const parityResult = await retained(directory, "restored-parity/replay/result.json", limits.report);
  const parityBinding = { sourceCommit: expected.sourceCommit, runnerCommit: expected.sourceCommit, archiveIdentity: expected.archiveIdentity,
    inputSha256: sha256(parityInput), resultSha256: sha256(parityResult) };
  const parity = verifyRetainedArchiveJoin(parityInput, parityResult, parityBinding);
  const parityPaths = parseRecord(parityInput);
  assert.equal(record(parityPaths["trustedRunner"])["path"], paths.repository);
  assert.equal(parityPaths["nodePath"], paths.node); assert.equal(parityPaths["npmPath"], paths.npm);
  assert.equal(parityPaths["outputDir"], posix.join(originalOutput, "restored-parity/replay"));
  const outcomes = await verifyRetainedParityOutcomes(join(directory, "restored-parity/replay"), parityInput, parity);
  const result = parse(await retained(directory, "restored-result.json", limits.report, restoration["result"]), limits.report);
  assert.deepEqual(result, { status: "verified", sourceCommit: expected.sourceCommit,
    original: await fileRef(directory, "original-subject.json"), relocated: await fileRef(directory, "relocated-subject.json"),
    relocation: await fileRef(directory, "subject-relocation.json"), construction: binding(relocatedBytes, constructionBytes),
    parity: { inputSha256: sha256(parityInput), resultSha256: sha256(parityResult),
      inputPath: posix.join(originalOutput, "restored-parity/replay/input.json"),
      resultPath: posix.join(originalOutput, "restored-parity/replay/result.json") } }, "recovery.actual-owner-results");
  assert.deepEqual(await fileRef(directory, "recovery.tar.gz"), expected.recovery, "recovery.readback-asset-unchanged");
  return { status: "verified", sourceCommit: expected.sourceCommit, recovery: expected.recovery,
    restoration: await fileRef(directory, "restoration.json"), dependencies, construction: binding(relocatedBytes, constructionBytes),
    parity: { ...parityBinding, outcomes } };
}

async function verifySource(repository: string, source: Record<string, unknown>): Promise<void> {
  const entries = source["entries"];
  assert.ok(Array.isArray(entries) && entries.length > 0 && entries.length <= 20_000, "recovery.source-count");
  assert.equal(sha256(Buffer.from(JSON.stringify(entries, null, 2) + "\n")), source["sha256"], "recovery.source-inventory");
  for (const item of entries) {
    const row = record(item), path = safePath(row["path"]);
    const actual = await fileRef(repository, path);
    assert.equal(actual.sha256, row["sha256"], "recovery.source-bytes");
    assert.equal(actual.bytes, row["bytes"], "recovery.source-size");
    assert.ok(row["mode"] === "100644" || row["mode"] === "100755", "recovery.source-mode");
    assert.equal((await lstat(join(repository, path))).mode & 0o777, row["mode"] === "100755" ? 0o755 : 0o644);
  }
}

/** Recheck the complete captured tree, including unlisted additions and link spellings. */
async function verifyTree(root: string, rows: readonly Member[]): Promise<void> {
  const children = new Map<string, string[]>();
  for (const row of rows) {
    if (row.path === "") continue;
    const parent = posix.dirname(row.path), names = children.get(parent) ?? [];
    names.push(posix.basename(row.path)); children.set(parent, names);
  }
  for (const row of rows) {
    const path = join(root, row.path), actual = await lstat(path);
    assert.equal(actual.mode & 0o777, row.mode, "recovery.captured-mode");
    if (row.type === "file") {
      const value = await fileRef(root, row.path);
      assert.equal(value.sha256, row.sha256, "recovery.captured-bytes");
      assert.equal(value.bytes, row.bytes, "recovery.captured-size");
    } else if (row.type === "directory") {
      assert.ok(actual.isDirectory() && !actual.isSymbolicLink());
      assert.deepEqual((await readdir(path)).sort(), (children.get(row.path || ".") ?? []).sort(), "recovery.complete-tree");
    } else {
      assert.ok(actual.isSymbolicLink());
      assert.equal(await readlink(path), row.target, "recovery.captured-link");
    }
  }
}

function subtree(rows: readonly Member[], prefix: string): Member[] {
  return rows.filter(row => row.path === prefix || row.path.startsWith(prefix + "/"))
    .map(row => ({ ...row, path: row.path === prefix ? "" : row.path.slice(prefix.length + 1) }));
}

async function verifyControl(path: string, root: string, port: number, namespace: string): Promise<void> {
  const control = await jsonRecord(path);
  assert.equal(control["pid"], 1);
  assert.equal(control["readOnlyRoot"], root);
  assert.equal(control["writeOutcome"], "EROFS");
  assert.equal(control["address"], "127.0.0.1");
  assert.equal(control["port"], port);
  assert.equal(control["outcome"], "ENETUNREACH");
  assert.notEqual(control["networkNamespace"], namespace);
}

async function replayRestored(repository: string, sourceCommit: string, output: string, archivePath: string): Promise<void> {
  const originalPath = join(output, "original-subject.json"), original = await jsonRecord(originalPath);
  assert.equal(record(original["source"])["commit"], sourceCommit);
  const node = await realpath(process.execPath), npm = join(dirname(dirname(node)), "lib/node_modules/npm/bin/npm-cli.js");
  const pnpm = provisionedPnpmCli({ PATH: join(repository, "node_modules/.bin") });
  for (const [id, path] of [["node", node], ["npm", npm], ["pnpm", pnpm]] as const) {
    assert.equal(sha256(await readFile(path)), record(original[id])["sha256"], "recovery.restored-tool-identity");
  }
  const paths = { repository, node, npm, pnpm, archive: archivePath, output: join(output, "relocated-pack") };
  const relocated = relocateRecoverySubject(original, paths);
  const originalRef = await fileRef(output, "original-subject.json");
  const relocatedRef = await writeJson(output, "relocated-subject.json", relocated);
  const relocation = await writeJson(output, "subject-relocation.json", {
    original: originalRef, relocated: relocatedRef, paths,
    changedFields,
  });
  const construction = await joinRetainedConstruction({ repositoryRoot: repository, sourceCommit,
    subjectPath: join(output, relocatedRef.path), outputDirectory: join(output, "restored-construction") });
  const identity = record(record(original["archive"])["identity"]);
  const parity = await joinRetainedArchive({ repositoryRoot: repository, sourceCommit, nodePath: node, npmPath: npm,
    generatedArchive: { path: archivePath, identity: { sha256: text(identity["sha256"]), integrity: text(identity["integrity"]) } },
    outputDirectory: join(output, "restored-parity") });
  await writeJson(output, "restored-result.json", { status: "verified", sourceCommit, original: originalRef,
    relocated: relocatedRef, relocation, construction, parity });
}

/** Capture first, then restore and execute existing owners from those exact independent bytes. */
export async function captureAndRestore(options: RecoveryOptions): Promise<{
  readonly recovery: Ref; readonly inventory: Ref; readonly restoration: Ref;
}> {
  assert.equal(process.platform, "linux", "recovery.compatible-linux-host");
  assert.equal(process.arch, "x64", "recovery.canonical-architecture");
  assert.match(options.sourceCommit, /^[a-f0-9]{40}$/u);
  const repository = await realpath(options.repository), output = resolve(options.outputDirectory);
  assert.equal(output, options.outputDirectory);
  assert.equal(await realpath(dirname(output)), dirname(output));
  await mkdir(output, { mode: 0o700 });
  const subjectBytes = await readFile(options.subjectPath), subject = parseRecord(subjectBytes);
  const source = record(subject["source"]);
  assert.equal(source["commit"], options.sourceCommit);
  assert.equal(record(subject["input"])["repositoryRoot"], repository);
  const originalPack = text(record(subject["input"])["outputDirectory"]);
  assert.equal(options.subjectPath, join(originalPack, "subject.json"), "recovery.fixed-original-subject");
  assert.equal(output, join(dirname(originalPack), "custody"), "recovery.fixed-output-owner");
  assert.deepEqual(record(subject["archive"])["identity"], options.archive.identity);
  const archiveBytes = await readFile(options.archive.path);
  assert.ok(readPackageArchive(archiveBytes, options.archive.identity));
  const constructionPath = join(dirname(options.subjectPath), "../construction/result.json");
  const constructionBytes = await readFile(constructionPath);
  const construction = verifyRetainedConstructionJoin(subjectBytes, constructionBytes, {
    sourceCommit: options.sourceCommit, runnerCommit: options.sourceCommit, archiveIdentity: options.archive.identity,
    subjectSha256: sha256(subjectBytes), resultSha256: sha256(constructionBytes),
  });
  await verifyRetainedConstructionMembers(dirname(constructionPath), construction);
  const originalDependencies = await retained(dirname(constructionPath), "dependencies-input.json", dependencyLimit);
  const closed = record(construction["closedBuild"]), store = await realpath(text(closed["store"]));
  assert.equal(basename(store), "v11", "recovery.pinned-pnpm-store-layout");
  const node = await realpath(text(record(subject["node"])["path"]));
  const nodeRoot = dirname(dirname(node)), pnpm = text(record(subject["pnpm"])["path"]);
  assert.equal(node, join(nodeRoot, "bin/node"), "recovery.complete-node-distribution");
  assert.equal(await realpath(text(record(subject["npm"])["path"])), join(nodeRoot, "lib/node_modules/npm/bin/npm-cli.js"));
  const pnpmRoot = dirname(createRequire(pnpm).resolve("pnpm"));
  const pnpmRelative = relative(pnpmRoot, pnpm); safePath(pnpmRelative);
  const selectedTools = [{ id: "node", path: node, retained: "tools/node/bin/node" },
    { id: "npm", path: text(record(subject["npm"])["path"]), retained: "tools/node/lib/node_modules/npm/bin/npm-cli.js" },
    { id: "pnpm", path: pnpm, retained: `tools/pnpm/${pnpmRelative}` }];
  for (const tool of selectedTools) {
    assert.equal(sha256(await readFile(tool.path)), record(subject[tool.id])["sha256"], "recovery.selected-tool-identity");
  }
  await writeFile(join(output, "original-subject.json"), subjectBytes, { flag: "wx", mode: 0o600 });
  await writeFile(join(output, "original-construction.json"), constructionBytes, { flag: "wx", mode: 0o600 });
  await writeFile(join(output, "original-dependencies.json"), originalDependencies, { flag: "wx", mode: 0o600 });
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "gm-custody-recovery-")));
  try {
    const capture = join(temporary, "capture"); await mkdir(capture);
    const gitEnvironment = { PATH: `${dirname(node)}:/usr/bin:/bin`, HOME: temporary, LANG: "C.UTF-8", LC_ALL: "C.UTF-8",
      TZ: "UTC", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_NO_REPLACE_OBJECTS: "1", GIT_TERMINAL_PROMPT: "0" };
    const git = (name: string, cwd: string, args: string[]) =>
      options.run(`recovery-${name}`, "/usr/bin/git", ["-c", "core.fsmonitor=false", ...args], cwd, gitEnvironment, 120_000);
    assert.equal(await git("source-head", repository, ["rev-parse", "HEAD"]), options.sourceCommit);
    assert.equal(await git("source-tree", repository, ["rev-parse", "HEAD^{tree}"]), source["tree"]);
    assert.equal(await git("source-clean", repository, ["status", "--porcelain=v1", "--untracked-files=all"]), "");
    assert.equal(await git("source-complete", repository, ["rev-parse", "--is-shallow-repository"]), "false");
    await verifySource(repository, source);
    await git("bundle", repository, ["bundle", "create", join(capture, "source.bundle"), "HEAD"]);
    const empty = join(temporary, "bundle-check"); await mkdir(empty);
    await git("bundle-empty", empty, ["init", "--quiet"]);
    await git("bundle-self-contained", empty, ["bundle", "verify", join(capture, "source.bundle")]);
    await writeJson(capture, "source.json", source);
    await mkdir(join(capture, "tools")); await mkdir(join(capture, "store"));
    const captured = [{ prefix: "tools/node", root: nodeRoot }, { prefix: "tools/pnpm", root: pnpmRoot },
      { prefix: "store/v11", root: store }];
    for (const entry of captured) {
      await cp(entry.root, join(capture, entry.prefix), {
        recursive: true, dereference: false, verbatimSymlinks: true, errorOnExist: true, force: false,
      });
    }
    const asset = join(output, "recovery.tar.gz");
    const members = await packContainer(capture, ["source.bundle", "source.json", "store", "tools"], asset, true);
    for (const entry of captured) await verifyTree(entry.root, subtree(members, entry.prefix));
    for (const tool of selectedTools) {
      assert.equal(members.find(member => member.path === tool.retained)?.sha256, record(subject[tool.id])["sha256"],
        "recovery.captured-selected-tool");
    }
    const inventory = await writeJson(output, "recovery-inventory.json", members);
    const recovery = await fileRef(output, "recovery.tar.gz");
    const restored = join(temporary, "restored");
    await restoreContainer(asset, restored, members, true);
    assert.deepEqual(await fileRef(output, "recovery.tar.gz"), recovery, "recovery.frozen-asset-before-execution");
    const restoredSource = join(temporary, "source");
    await git("clone", temporary, ["clone", "--quiet", "--no-checkout", join(restored, "source.bundle"), restoredSource]);
    await git("checkout", restoredSource, ["checkout", "--quiet", "--detach", options.sourceCommit]);
    assert.equal(await git("restored-head", restoredSource, ["rev-parse", "HEAD"]), options.sourceCommit);
    assert.equal(await git("restored-tree", restoredSource, ["rev-parse", "HEAD^{tree}"]), source["tree"]);
    await verifySource(restoredSource, source);
    const restoredNode = join(restored, "tools/node/bin/node"), restoredPnpm = join(restored, "tools/pnpm", pnpmRelative);
    const restoredStore = join(restored, "store/v11"), cacheRoot = join(temporary, "bootstrap");
    await mkdir(cacheRoot); await writeFile(join(cacheRoot, "empty.npmrc"), "", { flag: "wx" });
    await clearConstructionCaches(cacheRoot);
    const environment = closedEnvironment(cacheRoot, restoredNode, restoredPnpm, restoredStore);
    const control = await createNetworkControl();
    try {
      const namespace = await readlink("/proc/self/ns/net");
      const checks = [];
      const child = join(restoredSource, "tests/qualification/support/closed-construction-command.ts");
      for (const operation of ["install", "node"] as const) {
        const outcome = await connectionOutcome(control.port);
        assert.equal(outcome, "connected", "recovery.live-network-baseline");
        checks.push({ operation, outcome });
        const immutable = operation === "install" ? restoredStore : join(restoredSource, "node_modules");
        const report = join(output, `bootstrap-${operation}.json`);
        const args = operation === "install" ? [] : ["architecture/tooling/build-core.ts"];
        await options.run(`recovery-bootstrap-${operation}`, "/usr/bin/unshare", [
          "--user", "--map-root-user", "--mount", "--net", "--pid", "--fork", "--kill-child=SIGKILL",
          "--mount-proc", "--propagation=private", "--", restoredNode, child, "--closed-construction-child",
          operation, restoredSource, immutable, String(control.port), report, ...args,
        ], restoredSource, environment, 600_000);
        await verifyControl(report, immutable, control.port, namespace);
        await clearConstructionCaches(cacheRoot);
      }
      await writeJson(output, "bootstrap-baseline.json", { namespace, address: "127.0.0.1", port: control.port, checks });
    } finally { await control.dispose(); }
    const restoredArchive = join(temporary, "retained-core.tgz");
    await writeFile(restoredArchive, archiveBytes, { flag: "wx", mode: 0o600 });
    await options.run("recovery-replay", restoredNode, [join(restoredSource, "tests/qualification/m3-custody-recovery.ts"),
      "--restored-recovery", restoredSource, options.sourceCommit, output, restoredArchive],
    restoredSource, environment, 1_800_000);
    const result = await jsonRecord(join(output, "restored-result.json"));
    assert.equal(result["status"], "verified"); assert.equal(result["sourceCommit"], options.sourceCommit);
    const relocatedBytes = await readFile(join(output, "relocated-subject.json"));
    assert.deepEqual(parseRecord(relocatedBytes), relocateRecoverySubject(subject, {
      repository: restoredSource, node: restoredNode,
      npm: join(restored, "tools/node/lib/node_modules/npm/bin/npm-cli.js"),
      pnpm: provisionedPnpmCli({ PATH: join(restoredSource, "node_modules/.bin") }),
      archive: restoredArchive, output: join(output, "relocated-pack"),
    }), "recovery.exact-derived-subject");
    assert.deepEqual(result["original"], await fileRef(output, "original-subject.json"));
    assert.deepEqual(result["relocated"], await fileRef(output, "relocated-subject.json"));
    const resultBytes = await readFile(join(output, "restored-construction/result.json"));
    const verified = verifyRetainedConstructionJoin(relocatedBytes, resultBytes, {
      sourceCommit: options.sourceCommit, runnerCommit: options.sourceCommit, archiveIdentity: options.archive.identity,
      subjectSha256: sha256(relocatedBytes), resultSha256: sha256(resultBytes),
    });
    await verifyRetainedConstructionMembers(join(output, "restored-construction"), verified);
    const restoredDependencies = await retained(output, "restored-construction/dependencies-input.json", dependencyLimit);
    const dependencyProof = verifyRecoveryDependencies(originalDependencies, restoredDependencies,
      record(construction["closedBuild"]), record(verified["closedBuild"]));
    const dependencies = await writeJson(output, "dependency-closure-join.json", {
      ...dependencyProof, original: await fileRef(output, "original-dependencies.json"),
      restored: await fileRef(output, "restored-construction/dependencies-input.json"),
    });
    const parityInput = await readFile(join(output, "restored-parity/replay/input.json"));
    const parityResult = await readFile(join(output, "restored-parity/replay/result.json"));
    verifyRetainedArchiveJoin(parityInput, parityResult, { sourceCommit: options.sourceCommit, runnerCommit: options.sourceCommit,
      archiveIdentity: options.archive.identity, inputSha256: sha256(parityInput), resultSha256: sha256(parityResult) });
    for (const entry of captured) await verifyTree(join(restored, entry.prefix), subtree(members, entry.prefix));
    await verifySource(restoredSource, source);
    assert.ok((await readFile(options.subjectPath)).equals(subjectBytes), "recovery.original-subject-unchanged");
    assert.ok((await readFile(options.archive.path)).equals(archiveBytes), "recovery.publication-archive-unchanged");
    assert.ok((await readFile(restoredArchive)).equals(archiveBytes), "recovery.restored-archive-unchanged");
    assert.deepEqual(await fileRef(output, "recovery.tar.gz"), recovery, "recovery.frozen-asset-unchanged");
    const restoration = await writeJson(output, "restoration.json", {
      status: "verified", sourceCommit: options.sourceCommit, sourceTree: source["tree"], recovery, inventory,
      originalSubject: await fileRef(output, "original-subject.json"), relocatedSubject: await fileRef(output, "relocated-subject.json"),
      relocation: await fileRef(output, "subject-relocation.json"),
      bootstrapBaseline: await fileRef(output, "bootstrap-baseline.json"),
      bootstrap: [await fileRef(output, "bootstrap-install.json"), await fileRef(output, "bootstrap-node.json")],
      dependencies, result: await fileRef(output, "restored-result.json"), archiveIdentity: options.archive.identity, limitation,
    });
    await verifyRetainedRecovery(output, { sourceCommit: options.sourceCommit, archiveIdentity: options.archive.identity,
      subjectBytes, recovery });
    return { recovery, inventory, restoration };
  } catch (error) {
    await writeJson(output, "recovery-failure.json", { status: "failed", sourceCommit: options.sourceCommit,
      message: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv[2], "--restored-recovery");
  assert.equal(process.argv.length, 7);
  const [repository, sourceCommit, output, archive] = process.argv.slice(3);
  assert.ok(repository && sourceCommit && output && archive);
  await replayRestored(repository, sourceCommit, output, archive);
}
