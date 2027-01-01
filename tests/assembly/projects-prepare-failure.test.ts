import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { captureProjectsFailures } from "../qualification/projects-failure-export.ts";

const gm = fileURLToPath(new URL("../../architecture/tooling/gm-cli-test/run.ts", import.meta.url));
const exporter = fileURLToPath(new URL("../qualification/projects-failure-export.ts", import.meta.url));
const scenarios = [
  { name: "missing-store.json", facts: ["assembly.prepare.unresolved-binding", "example/projects/rename/default", "store", "[]"],
    action: "Include a group that supplies the required contract." },
  { name: "ambiguous-store.json", facts: ["assembly.prepare.unresolved-binding", "example/projects/store-memory/default", "example/projects/store-file/default"],
    action: "Remove the unnecessary provider group or select a provider explicitly." },
  { name: "unreachable-store.json", facts: ["assembly.prepare.core-rejected", "profile.unreachable-selection", "example/projects/store-file/default"],
    action: "Remove the unused provider group or declare its intended dependency." },
  { name: "incompatible-store.json", facts: ["assembly.prepare.core-rejected", "binding.compatibility-mismatch", "example/projects/store/r1", "example/projects/store/r2"],
    action: "Align the provider and consumer contract revisions." },
] as const;

async function scratch(context: TestContext): Promise<string> {
  const parent = await mkdtemp(join(tmpdir(), "gm-prepare-failure-"));
  context.after(() => rm(parent, { recursive: true, force: true }));
  return parent;
}

function run(cwd: string, entry: string, args: readonly string[]) {
  const result = spawnSync(process.execPath, [entry, ...args], { cwd, encoding: "utf8", timeout: 15_000, maxBuffer: 65_536 });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  if (entry === gm) {assert.equal(result.stderr, "");}
  return result;
}

function object(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function parse(output: string): Record<string, unknown> {
  assert.equal(output.split("\n").length, 2);
  return object(JSON.parse(output));
}

function observeIssue(stdout: string, code: string): void {
  const response = parse(stdout);
  assert.ok(Array.isArray(response.issues) && response.issues.length === 1);
  assert.equal(object(response.issues[0]).code, code);
}

await test("four real prepare refusals retain independent explanation facts and stay failed", async context => {
  const parent = await scratch(context);
  const directory = "отказы 雪";
  const initial = run(parent, exporter, ["--out", directory]);
  assert.equal(initial.status, 0, initial.stderr);
  assert.equal(initial.stdout, "");
  assert.equal(initial.stderr, "");
  assert.deepEqual((await readdir(join(parent, directory))).toSorted(), scenarios.map(item => item.name).toSorted());
  const trusted = new Map((await captureProjectsFailures()).map(item => [item.name, item]));
  for (const scenario of scenarios) {
    const result = trusted.get(scenario.name);
    assert.ok(result !== undefined);
    const path = join(directory, scenario.name);
    const original = await readFile(join(parent, path), "utf8");
    const report = object(JSON.parse(original));
    assert.deepEqual(report, result.report);
    const plain = run(parent, gm, ["explain", "--failure", path]);
    const json = run(parent, gm, ["explain", "--failure", path, "--json"]);
    assert.equal(plain.status, 0, plain.stdout);
    assert.equal(json.status, 0, json.stdout);
    assert.match(plain.stdout, /Prepare failed:/u);
    assert.ok(plain.stdout.includes(scenario.action));
    for (const fact of scenario.facts) {
      assert.ok(result.trustedExplanation.includes(fact), fact);
      assert.ok(plain.stdout.includes(fact), fact);
    }
    const response = parse(json.stdout);
    assert.equal(response.status, "ok");
    assert.deepEqual(response.data, { prepareStatus: "failed", assurance: "reported", ...report });
    assert.equal(await readFile(join(parent, path), "utf8"), original);
  }
  const repeat = run(parent, exporter, ["--out", directory]);
  assert.equal(repeat.status, 1);
  assert.deepEqual((await readdir(join(parent, directory))).toSorted(), scenarios.map(item => item.name).toSorted());
});

await test("failure reports remain separate from snapshots and unavailable authoring fields remain absent", async context => {
  const parent = await scratch(context);
  const report = {
    version: 1, kind: "prepare-failure", code: "assembly.prepare.unresolved-binding", issues: [{
      consumerImplementationId: "example/projects/rename/default", slotId: "store", capabilityId: "example/projects/store", cardinality: "required",
    }],
  };
  const filename = "unverified.json";
  const path = join(parent, filename);
  const invoke = (...flags: string[]) => run(parent, gm, ["explain", "--failure", filename, ...flags, "--json"]);
  await writeFile(path, JSON.stringify(report));
  const success = invoke();
  assert.equal(success.status, 0);
  assert.deepEqual(parse(success.stdout).data, { prepareStatus: "failed", assurance: "reported", ...report });
  const plain = run(parent, gm, ["explain", "--failure", filename]);
  assert.match(plain.stdout, /Group path: unavailable\nCandidates: unavailable/u);

  const mixed = invoke("--snapshot", "absent.json");
  assert.equal(mixed.status, 64);
  const mixedId = invoke("example/projects/rename/default");
  assert.equal(mixedId.status, 64);
  const snapshot = run(parent, gm, ["explain", "example/projects/rename/default", "--slot", "store", "--snapshot", filename, "--json"]);
  assert.equal(snapshot.status, 2);
  observeIssue(snapshot.stdout, "snapshot.unsupported-schema");

  const marker = "private-untrusted-cause";
  for (const invalid of [
    { ...report, version: 2 },
    { ...report, cause: marker },
    { ...report, issues: [{ ...report.issues[0], candidates: ["id\u001b" + marker] }] },
    { ...report, issues: [{ ...report.issues[0], groupPath: null }] },
  ]) {
    await writeFile(path, JSON.stringify(invalid));
    const result = invoke();
    assert.equal(result.status, 2);
    assert.ok(!result.stdout.includes(marker));
    observeIssue(result.stdout, "failure.unsupported-schema");
  }
});
