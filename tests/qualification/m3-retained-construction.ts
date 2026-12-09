import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, posix } from "node:path";
import {
  normalizedColdObservation, productionFixtureInputs, recoverColdConstruction,
  type FileObservation,
} from "./support/production-construction.ts";
import { closedEnvironment, installArguments } from "./support/closed-construction-command.ts";
import { verifyBuildDependencies } from "./support/build-dependencies.ts";
import type { ConstructionSource } from "./support/closed-construction.ts";

const digest = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");
const encode = (value: unknown): Buffer => Buffer.from(`${JSON.stringify(value)}\n`);
export const COLD_CONSTRUCTION_LIMITATION = "The canonical Linux build uses physically separate stage0 and stage1 source, dependency, output and cache roots, independent offline installs, explicit environments and fresh network namespaces. This qualifies cooperative per-stage process/dependency/cache separation, not hostile-code isolation, durable custody, runtime conformance or promotion.";

interface ArchiveIdentity { readonly sha256: string; readonly integrity: string }
interface ConstructionExpected {
  readonly sourceCommit: string;
  readonly runnerCommit: string;
  readonly archiveIdentity: ArchiveIdentity;
  readonly subjectSha256: string;
  readonly resultSha256: string;
}
function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return value as Record<string, unknown>;
}
function fields(value: Record<string, unknown>, names: readonly string[]): void {
  assert.deepEqual(Object.keys(value).sort(), [...names].sort(), "closed construction diagnostic fields");
}
function text(value: unknown): string { assert.equal(typeof value, "string"); return String(value); }
function hash(value: unknown): string { const result = text(value); assert.match(result, /^[a-f0-9]{64}$/u); return result; }
function integer(value: unknown): number {
  assert.ok(typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
  return value;
}
function identity(value: unknown): ArchiveIdentity {
  const row = record(value);
  fields(row, ["sha256", "integrity"]);
  const integrity = text(row.integrity);
  assert.match(integrity, /^sha512-[A-Za-z0-9+/]{86}==$/u);
  assert.equal(Buffer.from(integrity.slice(7), "base64").toString("base64"), integrity.slice(7));
  return { sha256: hash(row.sha256), integrity };
}
function fileRows(value: unknown, size = "bytes"): FileObservation[] {
  assert.ok(Array.isArray(value) && value.length > 0 && value.length <= 4096);
  const rows = value.map(item => {
    const row = record(item), path = text(row.path);
    assert.ok(!isAbsolute(path) && !/[\\\0\r\n]/u.test(path)
      && path.split("/").every(part => part !== "" && part !== "." && part !== ".."));
    return { path, bytes: integer(row[size]), sha256: hash(row.sha256) };
  });
  assert.equal(new Set(rows.map(row => row.path)).size, rows.length, "unique construction files");
  assert.deepEqual(rows, [...rows].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return rows;
}
function subject(bytes: Buffer) {
  assert.ok(bytes.length <= 2 * 1024 * 1024, "bounded pack subject");
  const value = record(JSON.parse(bytes.toString("utf8")));
  assert.equal(value.status, "prepared");
  assert.equal(value.claim, "not-claimed");
  assert.equal(value.packInvocations, 1, "one generated pack");
  const input = record(value.input), source = record(value.source), node = record(value.node), pnpm = record(value.pnpm);
  const generated = record(value.generatedWiring), archive = record(value.archive);
  const commit = text(source.commit);
  assert.match(commit, /^[a-f0-9]{40}$/u);
  assert.equal(input.exactSourceSHA, commit);
  assert.equal(hash(source.sha256), digest(`${JSON.stringify(source.entries, null, 2)}\n`), "pack source inventory binding");
  assert.equal(generated.path, "packages/core/src/composition/generated/stage1.ts");
  fields(node, ["path", "version", "sha256"]);
  fields(pnpm, ["path", "version", "sha256"]);
  assert.ok(isAbsolute(text(pnpm.path)), "absolute provisioned pnpm CLI");
  assert.equal(pnpm.version, "11.20.0");
  const sourceEntries = source.entries;
  assert.ok(Array.isArray(sourceEntries));
  const sourceFiles = fileRows(sourceEntries);
  const admittedSource: ConstructionSource[] = sourceFiles.map((entry, index) => {
    const mode = record(sourceEntries[index]).mode;
    assert.ok(mode === "100644" || mode === "100755", "regular exact source mode");
    return { ...entry, mode };
  });
  return {
    commit, sourceSha256: hash(source.sha256), source: sourceFiles, admittedSource,
    repositoryRoot: text(input.repositoryRoot), archivePath: text(archive.path),
    archiveIdentity: identity(archive.identity), inventory: fileRows(value.inventory, "size"),
    generated: { bytes: integer(generated.bytes), sha256: hash(generated.sha256) },
    node: { path: text(node.path), version: text(node.version), sha256: hash(node.sha256) },
    pnpm: { path: text(pnpm.path), version: text(pnpm.version), sha256: hash(pnpm.sha256) },
  };
}
function command(value: unknown, success: boolean): Record<string, unknown> {
  const row = record(value);
  fields(row, ["status", "signal", "error", "stdout", "stderr"]);
  assert.equal(row.signal, null, "construction child must close naturally");
  assert.equal(row.error, null, "construction child must execute");
  const status = integer(row.status);
  if (success) assert.equal(status, 0, "successful construction child");
  else assert.notEqual(status, 0, "broken source must fail");
  for (const key of ["stdout", "stderr"]) assert.ok(text(row[key]).length <= 4_000_000);
  return row;
}
function observation(value: unknown, packed: ReturnType<typeof subject>): Record<string, unknown> {
  const row = record(value);
  fields(row, ["p0", "p1", "w0", "w1", "directWitness", "generatedWitness", "node", "compiler"]);
  const p0 = record(row.p0);
  assert.equal(p0.ok, true, "complete successful own plan");
  assert.ok(typeof p0.plan === "object" && p0.plan !== null);
  assert.equal(typeof p0.digest, "string");
  assert.deepEqual(row.p1, row.p0, "retained P0/P1 equality");
  assert.equal(text(row.w1), text(row.w0), "retained W0/W1 equality");
  assert.equal(Buffer.byteLength(text(row.w0)), packed.generated.bytes);
  assert.equal(digest(text(row.w0)), packed.generated.sha256, "wiring belongs to packed source");
  const witness = record(row.directWitness);
  fields(witness, ["tuples", "digest"]);
  assert.ok(Array.isArray(witness.tuples) && witness.tuples.length > 0);
  assert.match(text(witness.digest), /^sha256:[a-f0-9]{64}$/u);
  assert.deepEqual(row.generatedWitness, row.directWitness, "retained construction witness equality");
  assert.deepEqual(row.node, { executable: packed.node.path, version: packed.node.version }, "same construction Node");
  const compiler = record(row.compiler);
  fields(compiler, ["path", "metadata"]);
  assert.ok(isAbsolute(text(compiler.path)));
  const metadata = record(JSON.parse(text(compiler.metadata)));
  assert.equal(metadata.name, "typescript");
  assert.equal(metadata.version, "7.0.2");
  return row;
}


function closedBuild(value: unknown, packed: ReturnType<typeof subject>,
  rows: readonly Record<string, unknown>[], failure: Record<string, unknown>): Record<string, unknown>[] {
  const closed = record(value);
  fields(closed, ["platform", "sourceSha256", "sourceFiles", "store", "tools", "networkBaseline",
    "installArguments", "dependencySha256", "dependencyRoot", "dependencyEntries", "roots"]);
  assert.equal(closed.platform, "linux");
  assert.equal(closed.sourceSha256, packed.sourceSha256);
  assert.equal(closed.sourceFiles, packed.source.length, "complete copied source inventory");
  assert.deepEqual(closed.installArguments, installArguments, "exact offline frozen copy install");
  const store = text(closed.store);
  assert.ok(isAbsolute(store));
  const tools = record(closed.tools);
  fields(tools, ["node", "pnpm", "unshare", "mount"]);
  for (const [name, value] of Object.entries(tools)) {
    const tool = record(value);
    fields(tool, name === "pnpm" ? ["path", "sha256", "version"] : ["path", "sha256"]);
    assert.ok(isAbsolute(text(tool.path)));
    hash(tool.sha256);
  }
  assert.deepEqual(tools.node, { path: packed.node.path, sha256: packed.node.sha256 });
  const pnpm = record(tools.pnpm);
  assert.deepEqual({ path: pnpm.path, version: pnpm.version, sha256: pnpm.sha256 },
    packed.pnpm, "same provisioned pnpm executable bytes");
  assert.equal(record(tools.unshare).path, "/usr/bin/unshare");
  assert.equal(record(tools.mount).path, "/usr/bin/mount");
  const baseline = record(closed.networkBaseline);
  fields(baseline, ["namespace", "port", "outcome"]);
  assert.match(text(baseline.namespace), /^net:\[\d+\]$/u);
  const port = integer(baseline.port);
  assert.ok(port > 0 && port <= 65535);
  assert.equal(baseline.outcome, "connected", "actual live parent listener");
  hash(closed.dependencySha256);
  assert.equal(closed.dependencyRoot, posix.join(packed.repositoryRoot, "node_modules/.pnpm"),
    "source-bound dependency root");
  const count = integer(closed.dependencyEntries);
  assert.ok(count > 0 && count <= 100000);
  assert.ok(Array.isArray(closed.roots) && closed.roots.length === 2, "two closed build workspaces");
  const roots = closed.roots.map(record);
  assert.deepEqual(roots.map(root => root.id), ["reference", "recovery"]);
  const parent = posix.dirname(text(roots[0]!.root));
  assert.ok(isAbsolute(parent));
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
  let probeArguments: unknown;
  for (const root of roots) {
    fields(root, ["id", "root", "stages", "handoff"]);
    const id = text(root.id), path = text(root.root);
    assert.equal(path, posix.join(parent, id), "separate physical build workspace");
    assert.ok(Array.isArray(root.stages) && root.stages.length === 2);
    const stages = root.stages.map(record);
    assert.deepEqual(stages.map(stage => stage.id), ["stage0", "stage1"]);
    for (const stage of stages) {
      fields(stage, ["id", "root", "source", "dependencies", "environment", "inventory", "commands", "cacheResets"]);
      const stageId = text(stage.id);
      const stageRoot = posix.join(path, stageId);
      const source = text(stage.source), dependencies = text(stage.dependencies);
      assert.equal(stage.root, stageRoot);
      assert.equal(source, posix.join(stageRoot, "source"));
      assert.equal(dependencies, posix.join(stageRoot, "dependencies"));
      assert.notEqual(source, dependencies, "source and dependency roots are physically separate");
      const cacheResets = integer(stage.cacheResets);
      assert.ok(cacheResets >= 3 && cacheResets <= 8, "each stage cache was reset before use and recovery");
      const environment = closedEnvironment(stageRoot, packed.node.path, text(pnpm.path), store);
      assert.deepEqual(stage.environment, environment, "stage-specific explicit environment");
      const inventory = record(stage.inventory);
      fields(inventory, ["path", "sha256", "entries"]);
      const inventoryPath = stageId === "stage1"
        ? "dependencies-" + id + ".json"
        : "dependencies-" + id + "-stage0.json";
      assert.equal(inventory.path, inventoryPath);
      hash(inventory.sha256);
      assert.equal(inventory.entries, count, "complete original dependency closure in each independent install");
      assert.ok(Array.isArray(stage.commands));
      const expectedCommandCount = stageId === "stage0" ? 2 : id === "reference" ? 3 : 6;
      assert.equal(stage.commands.length, expectedCommandCount, "complete per-stage command census");
      for (const [index, item] of stage.commands.entries()) {
        const step = record(item), control = record(step.control), install = index === 0;
        fields(step, ["operation", "cwd", "args", "result", "control"]);
        fields(control, ["environment", "networkNamespace", "pid", "address", "port", "outcome",
          "readOnlyRoot", "writeOutcome", "pnpmPath", "storePath", "userConfigPath", "globalConfigPath"]);
        assert.deepEqual(control.environment, environment, "actual child environment");
        assert.match(text(control.networkNamespace), /^net:\[\d+\]$/u);
        assert.notEqual(control.networkNamespace, baseline.namespace, "fresh network namespace per child");
        assert.equal(control.pid, 1, "disposable PID namespace");
        assert.equal(control.address, "127.0.0.1");
        assert.equal(control.port, port);
        assert.equal(control.outcome, "ENETUNREACH", "actual network denial");
        assert.equal(control.readOnlyRoot, install ? store : dependencies, "actual read-only root");
        assert.equal(control.writeOutcome, "EROFS", "actual denied write");
        assert.equal(control.pnpmPath, install ? pnpm.path : null, "actual selected pnpm entry");
        assert.equal(control.storePath, install ? store : null, "actual selected pnpm store");
        assert.equal(control.userConfigPath, install ? posix.join(stageRoot, "empty.npmrc") : null,
          "actual selected user config");
        assert.equal(control.globalConfigPath, install ? posix.join(stageRoot, "home/config/pnpm/config.yaml") : null,
          "actual selected global config");
        assert.equal(step.operation, install ? "install" : "node");
        assert.equal(step.cwd, install ? dependencies : source);
        if (install) {
          assert.deepEqual(step.args, []);
          command(step.result, true);
          continue;
        }
        const successful = !(stageId === "stage1" && id === "recovery" && index === 3);
        command(step.result, successful);
        if (stageId === "stage0") {
          const expectedStage0Build = id === "reference" ? rows[0]!.stage0Build : rows[1]!.stage0Build;
          assert.ok(expectedStage0Build && typeof expectedStage0Build === "object", "actual stage0 generation equals retained row");
          assert.deepEqual(step.result, expectedStage0Build, "actual stage0 generation equals retained row");
          assert.ok(Array.isArray(step.args) && step.args.length === 3);
          assert.deepEqual(step.args.slice(0, 2), ["--input-type=module", "-e"]);
          const script = text(step.args[2]);
          assert.equal(script, stage0Script, "fixed stage0 generation and handoff command");
        } else {
          const expected = id === "reference"
            ? [rows[0]!.build, rows[0]!.probe]
            : [rows[1]!.build, rows[1]!.probe, failure.build, rows[2]!.build, rows[2]!.probe];
          assert.deepEqual(step.result, expected[index - 1], "actual stage1 command equals retained cold observation");
          const probe = id === "reference" ? index === 2 : index === 2 || index === 5;
          assert.ok(Array.isArray(step.args));
          if (probe) {
            assert.equal(step.args.length, 3);
            assert.deepEqual(step.args.slice(0, 2), ["--input-type=module", "-e"]);
            const script = text(step.args[2]);
            assert.match(script, /observeColdBuild/u);
            probeArguments ??= step.args;
            assert.deepEqual(step.args, probeArguments, "same existing cold observation");
          } else {
            assert.equal(step.args.length, 3);
            assert.deepEqual(step.args.slice(0, 2), ["--input-type=module", "-e"]);
            const script = text(step.args[2]);
            assert.equal(script, stage1Script, "fixed stage1 build and handoff command");
          }
        }
      }
    }
    const stage0 = stages[0]!, stage1 = stages[1]!;
    assert.notEqual(stage0.dependencies, stage1.dependencies, "independent stage dependency roots");
    assert.notEqual(stage0.source, stage1.source, "independent stage source roots");
    assert.notEqual(posix.join(text(stage0.root), "cache"), posix.join(text(stage1.root), "cache"),
      "independent stage cache roots");
    const handoff = record(root.handoff);
    fields(handoff, ["schemaVersion", "inputSha256", "files", "sha256"]);
    assert.equal(handoff.schemaVersion, 1);
    hash(handoff.inputSha256);
    hash(handoff.sha256);
    assert.ok(Array.isArray(handoff.files) && handoff.files.length >= 2 && handoff.files.length <= 10000);
    let handoffBytes = 0;
    const handoffFiles = handoff.files.map(value => {
      const file = record(value);
      fields(file, ["path", "bytes", "mode", "sha256"]);
      const filePath = text(file.path), bytes = integer(file.bytes), mode = integer(file.mode);
      assert.ok(!isAbsolute(filePath) && !/[\\\0\r\n]/u.test(filePath)
        && filePath.split("/").every(part => part !== "" && part !== "." && part !== ".."),
      "handoff path is safe and relative");
      assert.ok(filePath === "packages/core/src/composition/generated/stage1.ts"
        || filePath.startsWith("packages/core/dist-stage0/"), "handoff path stays in the declared output set");
      assert.ok(Number.isSafeInteger(mode) && mode >= 0 && mode <= 0o777);
      hash(file.sha256);
      handoffBytes += bytes;
      return filePath;
    });
    assert.ok(handoffBytes <= 128 * 1024 * 1024);
    assert.equal(new Set(handoffFiles).size, handoffFiles.length);
    assert.deepEqual(handoffFiles, [...handoffFiles].sort((left, right) => left.localeCompare(right)));
    assert.ok(handoffFiles.includes("packages/core/src/composition/generated/stage1.ts"));
    assert.ok(handoffFiles.some(filePath => filePath.startsWith("packages/core/dist-stage0/")));
    const payload = {
      schemaVersion: handoff.schemaVersion,
      inputSha256: handoff.inputSha256,
      files: handoff.files,
    };
    assert.equal(digest(JSON.stringify(payload)), handoff.sha256, "stage0 handoff manifest digest");
  }
  return roots;
}

/** Transport join only. The existing cold operation and witness own execution. */
export function verifyRetainedConstructionJoin(
  subjectBytes: Buffer, resultBytes: Buffer, expected: ConstructionExpected,
): Record<string, unknown> {
  assert.ok(resultBytes.length <= 2 * 1024 * 1024, "bounded construction result");
  assert.equal(digest(subjectBytes), hash(expected.subjectSha256), "pack subject binding");
  assert.equal(digest(resultBytes), hash(expected.resultSha256), "construction result binding");
  const packed = subject(subjectBytes), result = record(JSON.parse(resultBytes.toString("utf8")));
  assert.equal(expected.runnerCommit, expected.sourceCommit, "exact construction runner");
  assert.equal(packed.commit, expected.sourceCommit, "same construction source");
  assert.deepEqual(packed.archiveIdentity, expected.archiveIdentity, "same retained construction archive");
  fields(result, ["status", "purpose", "claim", "custody", "promotion", "limitation", "sourceCommit",
    "runnerCommit", "sourceSha256", "archiveIdentity", "node", "inputs", "rows", "failure", "members", "closedBuild"]);
  for (const [key, value] of Object.entries({ status: "verified", purpose: "diagnostic", claim: "not-claimed",
    custody: "not-established", promotion: "none", limitation: COLD_CONSTRUCTION_LIMITATION })) assert.equal(result[key], value);
  assert.equal(result.sourceCommit, packed.commit);
  assert.equal(result.runnerCommit, expected.runnerCommit);
  assert.equal(result.sourceSha256, packed.sourceSha256, "same full source inventory");
  assert.deepEqual(result.archiveIdentity, packed.archiveIdentity);
  assert.deepEqual(result.node, packed.node, "same construction executable bytes");
  const selected = packed.source.filter(row => productionFixtureInputs.some(root => row.path === root || row.path.startsWith(root + "/")));
  assert.ok(productionFixtureInputs.every(root => selected.some(row => row.path === root || row.path.startsWith(root + "/"))),
    "every cold fixture input is retained");
  assert.deepEqual(result.inputs, selected, "complete exact cold source inputs");
  assert.ok(Array.isArray(result.rows) && result.rows.length === 3, "three cold construction rows");
  const rows = result.rows.map(record);
  assert.deepEqual(rows.map(row => row.id), ["reference", "isolated", "recovered"], "closed cold construction rows");
  const failure = record(result.failure);
  const roots = closedBuild(result.closedBuild, packed, rows, failure);
  let baseline: Record<string, unknown> | undefined, outputs: FileObservation[] | undefined;
  for (const [index, row] of rows.entries()) {
    fields(row, ["id", "stage0Build", "build", "probe", "observation", "outputs"]);
    if (row.id === "recovered") assert.equal(row.stage0Build, null, "recovered stage1 reuses the retained stage0 handoff");
    else {
      assert.ok(row.stage0Build && typeof row.stage0Build === "object",
        "actual stage0 generation equals retained row");
      command(row.stage0Build, true);
    }
    command(row.build, true);
    const probe = command(row.probe, true);
    assert.deepEqual(JSON.parse(text(probe.stdout)), row.observation, "retained probe output");
    const selectedRoot = record(roots[index === 0 ? 0 : 1]!);
    const selectedStages = selectedRoot.stages;
    assert.ok(Array.isArray(selectedStages) && selectedStages.length === 2);
    const stage1 = record(selectedStages[1]);
    const observed = normalizedColdObservation(observation(row.observation, packed),
      posix.join(text(stage1.dependencies), "node_modules")), current = fileRows(row.outputs);
    assert.deepEqual(row.outputs, current, "closed emitted file observations");
    assert.ok(current.every(file => file.path.startsWith("dist/")), "only emitted production outputs");
    baseline ??= observed; outputs ??= current;
    assert.deepEqual(observed, baseline, "same cold construction after recovery");
    assert.deepEqual(current, outputs, "same emitted production after recovery");
  }
  fields(failure, ["id", "build", "path", "beforeSha256", "brokenSha256", "restoredSha256"]);
  assert.equal(failure.id, "broken-source");
  assert.equal(failure.path, "packages/core/src/index.ts");
  const failed = command(failure.build, false);
  assert.match(text(failed.stdout) + text(failed.stderr), /build\.source-changed/u);
  const original = selected.find(row => row.path === failure.path);
  assert.ok(original, "recovery input is in the source inventory");
  assert.equal(failure.beforeSha256, original.sha256);
  assert.equal(failure.restoredSha256, original.sha256, "restore exact authored source");
  assert.notEqual(hash(failure.brokenSha256), original.sha256, "actual source failure injection");
  const members = packed.inventory.filter(row => row.path.startsWith("dist/"));
  assert.ok(members.some(row => row.path === "dist/composition/generated/stage1.js"));
  assert.deepEqual(result.members, members, "complete archived production member inventory");
  for (const member of members) assert.deepEqual(outputs?.find(row => row.path === member.path), member, "archived bytes equal cold emitted bytes");
  return result;
}


/** Re-read the retained emitted members; transport hashes alone do not check disk bytes. */
export async function verifyRetainedConstructionMembers(directory: string, value: unknown): Promise<void> {
  for (const member of fileRows(record(value).members)) {
    assert.ok(member.path.startsWith("dist/"), "only retained production members");
    const path = join(directory, "emitted", member.path);
    const info = await lstat(path);
    assert.ok(info.isFile() && !info.isSymbolicLink());
    assert.equal(await realpath(path), path, "retained member physical path");
    assert.equal(info.size, member.bytes);
    const bytes = await readFile(path);
    assert.equal(bytes.length, member.bytes);
    assert.equal(digest(bytes), member.sha256, "retained emitted member bytes");
  }

  const closed = record(record(value).closedBuild);
  assert.ok(Array.isArray(closed.roots) && closed.roots.length === 2);
  async function retained(path: string, maximum: number): Promise<Buffer> {
    const info = await lstat(path);
    assert.ok(info.isFile() && !info.isSymbolicLink() && info.size <= maximum);
    assert.equal(await realpath(path), path, "retained construction physical path");
    return readFile(path);
  }
  const baseline = await retained(join(directory, "dependencies-input.json"), 64 * 1024 * 1024);
  assert.equal(digest(baseline), closed.dependencySha256, "retained original dependency inventory bytes");
  const entries: unknown = JSON.parse(baseline.toString("utf8"));
  assert.ok(Array.isArray(entries));
  assert.equal(entries.length, closed.dependencyEntries);
  for (const value of closed.roots) {
    const root = record(value), id = text(root.id);
    assert.ok(id === "reference" || id === "recovery");
    assert.ok(Array.isArray(root.stages) && root.stages.length === 2);
    for (const value of root.stages) {
      const stage = record(value), stageId = text(stage.id), inventory = record(stage.inventory);
      assert.ok(stageId === "stage0" || stageId === "stage1");
      const installed = await retained(join(directory, text(inventory.path)), 64 * 1024 * 1024);
      assert.equal(digest(installed), inventory.sha256, "retained independent stage dependency inventory bytes");
      const installedEntries: unknown = JSON.parse(installed.toString("utf8"));
      assert.ok(Array.isArray(installedEntries));
      assert.equal(installedEntries.length, inventory.entries);
      verifyBuildDependencies(entries, installedEntries, text(closed.dependencyRoot),
        posix.join(text(stage.dependencies), "node_modules/.pnpm"));
      assert.ok(Array.isArray(stage.commands));
      for (const [index, value] of stage.commands.entries()) {
        const step = record(value);
        const suffix: string = stageId === "stage1" ? id + "-" + index : id + "-stage0-" + index;
        assert.deepEqual(await retained(join(directory, "namespace-" + suffix + ".json"), 64 * 1024),
          encode(step.control), "actual retained namespace control bytes");
        assert.deepEqual(await retained(join(directory, "command-" + suffix + ".json"), 8 * 1024 * 1024),
          encode({ operation: step.operation, cwd: step.cwd, args: step.args, result: step.result }),
          "actual retained command bytes");
      }
    }
  }
}
interface ConstructionOptions {
  readonly repositoryRoot: string;
  readonly sourceCommit: string;
  readonly subjectPath: string;
  readonly outputDirectory: string;
}

/** Rebuild disposable roots only; the retained generated archive is read, never replaced or repacked. */
export async function joinRetainedConstruction(options: ConstructionOptions) {
  const { readPackageArchive } = await import("./support/package-archive.mjs");
  const { readM3NodeExecutable } = await import("./m3-pack-subject.mjs");
  const { physicalOutputDestination } = await import("./m3-retained-parity.mjs");
  const { createClosedConstruction } = await import("./support/closed-construction.ts");
  const subjectBytes = await readFile(options.subjectPath), packed = subject(subjectBytes);
  assert.equal(packed.commit, options.sourceCommit);
  assert.equal(packed.repositoryRoot, await realpath(options.repositoryRoot));
  assert.equal(packed.node.path, await realpath(process.execPath));
  assert.equal(digest(await readM3NodeExecutable(packed.node.path)), packed.node.sha256);
  const archiveBytes = await readFile(packed.archivePath);
  const archive = readPackageArchive(archiveBytes, packed.archiveIdentity);
  assert.ok(archive, "retained package archive is readable");
  assert.deepEqual(fileRows(archive.inventory, "size"), packed.inventory, "actual retained archive inventory");
  const output = await physicalOutputDestination(options.repositoryRoot, options.outputDirectory);
  await mkdir(output, { mode: 0o700 });
  const put = (name: string, value: unknown) => writeFile(join(output, name), encode(value), { flag: "wx", mode: 0o600 });
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "gm-retained-construction-")));
  let disposeClosed: (() => Promise<void>) | undefined;
  try {
    const closed = await createClosedConstruction({ repository: options.repositoryRoot, temporary, output,
      source: packed.admittedSource, sourceSha256: packed.sourceSha256 });
    disposeClosed = closed.dispose;
    const observed = await recoverColdConstruction(closed.reference, closed.recovered, row => put(`${row.id}.json`, row));
    const closedBuild = await closed.finish();
    const emitted = new Map(observed.emittedBytes);
    const members = packed.inventory.filter(row => row.path.startsWith("dist/"));
    for (const member of members) {
      const actual = archive.files.get(member.path), cold = emitted.get(member.path);
      assert.ok(Buffer.isBuffer(actual) && cold, "every archived output was emitted cold");
      assert.deepEqual(actual, cold, "actual archive member differs from cold production bytes");
      const retained = join(output, "emitted", member.path);
      await mkdir(dirname(retained), { recursive: true });
      await writeFile(retained, cold, { flag: "wx", mode: 0o600 });
    }
    assert.deepEqual(await readFile(packed.archivePath), archiveBytes, "retained archive unchanged after recovery");
    assert.deepEqual(await readFile(options.subjectPath), subjectBytes, "pack subject unchanged after recovery");
    assert.equal(digest(await readM3NodeExecutable(packed.node.path)), packed.node.sha256);
    const result = {
      status: "verified", purpose: "diagnostic", claim: "not-claimed", custody: "not-established", promotion: "none",
      limitation: COLD_CONSTRUCTION_LIMITATION, sourceCommit: packed.commit, runnerCommit: options.sourceCommit,
      sourceSha256: packed.sourceSha256, archiveIdentity: packed.archiveIdentity, node: packed.node,
      inputs: observed.inputs, rows: observed.rows, failure: observed.failure, members, closedBuild,
    };
    const resultBytes = encode(result);
    const binding = { sourceCommit: options.sourceCommit, runnerCommit: options.sourceCommit,
      archiveIdentity: packed.archiveIdentity, subjectSha256: digest(subjectBytes), resultSha256: digest(resultBytes) };
    verifyRetainedConstructionJoin(subjectBytes, resultBytes, binding);
    await verifyRetainedConstructionMembers(output, result);
    await writeFile(join(output, "result.json"), resultBytes, { flag: "wx", mode: 0o600 });
    return binding;
  } catch (error) {
    await put("failure.json", { status: "failed", claim: "not-claimed", error: error instanceof Error ? error.stack : String(error) });
    throw error;
  } finally {
    await disposeClosed?.();
    await rm(temporary, { recursive: true, force: true });
  }
}
