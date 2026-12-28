import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test, { type TestContext } from "node:test";
import { compileComposition, many, optional, required, type CompositionProfile, type ModuleDeclaration } from "@get-modular/core";

const gm = fileURLToPath(new URL("../../architecture/tooling/gm-cli-test/run.ts", import.meta.url));
const exporter = fileURLToPath(new URL("../qualification/projects-export.ts", import.meta.url));
const rename = "example/projects/rename/default";
const storeMemory = "example/projects/store-memory/default";
const storeFile = "example/projects/store-file/default";
const history = "example/history/tab/default";

async function scratch(context: TestContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "gm-explain-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

function run(cwd: string, entry: string, args: readonly string[]) {
  const result = spawnSync(process.execPath, [entry, ...args], { encoding: "utf8", cwd, timeout: 15_000, maxBuffer: 65_536 });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.stderr, "");
  return result;
}

function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function array(value: unknown): readonly unknown[] {
  assert.ok(Array.isArray(value));
  return value;
}

function payload(stdout: string): Record<string, unknown> {
  assert.equal(stdout.split("\n").length, 2);
  return record(JSON.parse(stdout));
}

function issue(result: ReturnType<typeof run>, exit: number, code: string): Record<string, unknown> {
  assert.equal(result.status, exit, result.stdout);
  const issues = array(payload(result.stdout).issues);
  assert.equal(issues.length, 1);
  const first = record(issues[0]);
  assert.equal(first.code, code);
  return first;
}

async function projects(parent: string): Promise<string> {
  const directory = "снимки 雪";
  assert.equal(run(parent, exporter, ["--out", directory]).status, 0);
  return directory;
}

await test("real Projects snapshots explain different providers and the reverse client chain", async context => {
  const parent = await scratch(context);
  const relative = await projects(parent);
  const select = (name: string) => join(relative, name);
  for (const [name, provider] of [["memory.json", storeMemory], ["file.json", storeFile]] as const) {
    const result = run(parent, gm, ["explain", rename, "--slot", "store", "--snapshot", select(name), "--json"]);
    assert.equal(result.status, 0, result.stdout);
    const explanation = record(payload(result.stdout).data);
    assert.deepEqual(explanation.providerImplementationIds, [provider]);
    assert.equal(explanation.capabilityId, "example/projects/store");
    assert.equal(explanation.token, "example/projects/store/r1");
    assert.deepEqual(explanation.cardinality, { kind: "required" });
    assert.deepEqual(explanation.pathFromRoot, [rename]);
    const text = run(parent, gm, ["explain", rename, "--slot", "store", "--snapshot", select(name)]);
    assert.equal(text.status, 0);
    assert.ok(text.stdout.includes(`Providers: ${provider}`) && text.stdout.includes("snapshot self-consistency"));
  }
  const reverse = run(parent, gm, ["explain", storeMemory, "--reverse", "--snapshot", select("memory.json"), "--json"]);
  assert.equal(reverse.status, 0);
  assert.deepEqual(record(payload(reverse.stdout).data).directClients, [{ consumerImplementationId: rename, slotId: "store" }]);
  assert.deepEqual(record(payload(reverse.stdout).data).roots, [history, rename]);

  issue(run(parent, gm, ["explain", storeFile, "--reverse", "--snapshot", select("memory.json"), "--json"]),
    1, "explain.implementation-not-selected");
});

await test("the file budget is enforced before parsing and the CLI preserves files while refusing malformed inputs", async context => {
  const parent = await scratch(context);
  const directory = await projects(parent);
  const original = await readFile(join(parent, directory, "memory.json"), "utf8");
  const boundary = 16_384;
  const args = (path: string) => ["explain", rename, "--slot", "store", "--snapshot", path, "--json"];
  const padded = original + " ".repeat(boundary - Buffer.byteLength(original));
  await writeFile(join(parent, "within.json"), padded);
  await writeFile(join(parent, "too-large.json"), padded + " ");
  const accepted = run(parent, gm, args("within.json"));
  assert.equal(accepted.status, 0, accepted.stdout);
  const limited = issue(run(parent, gm, args("too-large.json")), 2, "snapshot.byte-limit");
  assert.deepEqual(limited.details, { limit: boundary });
  assert.equal(await readFile(join(parent, "within.json"), "utf8"), padded);
  assert.equal(await readFile(join(parent, "too-large.json"), "utf8"), padded + " ");
  issue(run(parent, gm, args("absent.json")), 2, "snapshot.unreadable");
  issue(run(parent, gm, args(directory)), 2, "snapshot.not-file");
  issue(run(parent, gm, args(join(directory, "missing-store.json"))), 2, "snapshot.unsupported-schema");
  await writeFile(join(parent, "invalid.json"), Buffer.from([0xff, 0x00, 0xfe]));
  issue(run(parent, gm, args("invalid.json")), 2, "snapshot.invalid-json");
  const help = run(parent, gm, ["explain", "--help"]);
  assert.ok(help.stdout.includes(String(boundary)));
  issue(run(parent, gm, [...args("absent.json"), "--reverse"]), 64, "usage.explain-target");
});

await test("semantic mutants identify the first difference and origin claims stay unverified", async context => {
  const parent = await scratch(context);
  const directory = await projects(parent);
  const original = record(JSON.parse(await readFile(join(parent, directory, "memory.json"), "utf8")));
  const target = join(parent, "mutant.json");
  const args = ["explain", rename, "--slot", "store", "--snapshot", target, "--json"];
  const mutate = async (value: unknown) => {
    await writeFile(target, JSON.stringify(value));
    return run(parent, gm, args);
  };
  const wrongDigest = await mutate({ ...original, digest: "gm-plan:v1:sha-256:" + "0".repeat(64) });
  assert.deepEqual(issue(wrongDigest, 1, "snapshot.plan-mismatch").details, { coordinate: "digest" });

  const plan = record(original.plan);
  const altered = array(plan.bindings).map((value, index) => {
    const binding = record(value);
    return index === 0 ? { ...binding, compatibility: { ...record(binding.compatibility), token: "different/r9" } } : binding;
  });
  const wrongPlan = await mutate({ ...original, plan: { ...plan, bindings: altered } });
  assert.deepEqual(issue(wrongPlan, 1, "snapshot.plan-mismatch").details, { coordinate: "plan/bindings/0/compatibility/token" });

  const declarations = array(original.declarations);
  const missing = declarations.filter(declaration => record(declaration).implementationId !== "example/projects/session/input");
  const missingInput = await mutate({ ...original, declarations: missing });
  assert.equal(record(issue(missingInput, 1, "snapshot.core-rejected").details).diagnosticCode, "profile.unknown-module");
  const throughCoreLimit = declarations.map((value, index) => index === 0
    ? { ...record(value), moduleId: "example/" + "a".repeat(128) }
    : value);
  const overCoreBudget = await mutate({ ...original, declarations: throughCoreLimit });
  assert.equal(record(issue(overCoreBudget, 2, "snapshot.core-limit").details).diagnosticCode, "input.limit-exceeded");
  const extra = {
    kind: "get-modular.module-declaration", schemaVersion: 1,
    moduleId: "example/extra", implementationId: "example/extra/default",
    owner: { authority: "example", path: ["extra"] }, provides: [], slots: [],
  };
  issue(await mutate({ ...original, declarations: [...declarations, extra] }), 1, "snapshot.declaration-census");
  issue(await mutate({ ...original, version: 2 }), 2, "snapshot.unsupported-schema");

  const marker = "origin-private-claims-must-stay-untrusted";
  const option = await mutate({ ...original, buildId: "sha256:" + "0".repeat(64), origins: [{
    consumerImplementationId: rename, slotId: "store", source: marker,
  }] });
  assert.equal(option.status, 0);
  const observed = record(payload(option.stdout).data);
  assert.equal(observed.assurance, "self-consistency");
  assert.equal(observed.origin, "unknown");
  assert.ok(!option.stdout.includes(marker));
});

const route = "example/diamond/route";
const leaf = "example/diamond/leaf";
const missing = "example/diamond/missing";
const impl = (name: string) => `example/diamond/${name}/default`;
const compat = (capabilityId: string) => ({ family: "exact", familyVersion: 1, token: `${capabilityId}/r1` } as const);
const capability = (capabilityId: string) => ({ capabilityId, compatibility: compat(capabilityId) });
const slot = (slotId: string, capabilityId: string, cardinality: ModuleDeclaration["slots"][number]["cardinality"]) =>
  ({ slotId, ...capability(capabilityId), cardinality });

function diamondDeclaration(name: string, provides: ModuleDeclaration["provides"], slots: ModuleDeclaration["slots"]): ModuleDeclaration {
  return {
    kind: "get-modular.module-declaration", schemaVersion: 1, moduleId: `example/diamond/${name}`, implementationId: impl(name),
    owner: { authority: "example", path: ["diamond", name] }, provides, slots,
  };
}

await test("a diamond keeps both client edges, a deterministic shortest path and explicit empty rows", async context => {
  const parent = await scratch(context);
  const declarations = [
    diamondDeclaration("root", [], [slot("routes", route, many({ min: 2, max: 2 }))]),
    diamondDeclaration("a", [capability(route)], [slot("leaf", leaf, required())]),
    diamondDeclaration("b", [capability(route)], [slot("leaf", leaf, required())]),
    diamondDeclaration("shared", [capability(leaf)], [slot("maybe", missing, optional())]),
  ];
  const ordered = [impl("b"), impl("a")];
  const profile: CompositionProfile = {
    kind: "get-modular.composition-profile", schemaVersion: 1, profileId: "example/diamond-demo",
    roots: ["example/diamond/root"],
    selections: declarations.map(({ moduleId, implementationId }) => ({ moduleId, implementationId })),
    bindings: [
      { consumerImplementationId: impl("root"), slotId: "routes", providerImplementationIds: ordered },
      { consumerImplementationId: impl("a"), slotId: "leaf", providerImplementationIds: [impl("shared")] },
      { consumerImplementationId: impl("b"), slotId: "leaf", providerImplementationIds: [impl("shared")] },
      { consumerImplementationId: impl("shared"), slotId: "maybe", providerImplementationIds: [] },
    ],
  };
  const initial = await compileComposition({ declarations, profile });
  assert.ok("plan" in initial);
  const envelope = {
    version: 1, kind: "composition-snapshot", buildId: "sha256:" + "1".repeat(64),
    packages: { "@get-modular/core": "0.9.0" }, declarations,
    plan: initial.plan, digest: initial.digest,
  };
  const path = join(parent, "diamond.json");
  await writeFile(path, JSON.stringify(envelope));
  const invoke = (id: string, ...flags: string[]) => run(parent, gm, ["explain", id, ...flags, "--snapshot", path, "--json"]);
  const routes = invoke(impl("root"), "--slot", "routes");
  assert.equal(routes.status, 0, routes.stdout);
  assert.deepEqual(record(payload(routes.stdout).data).providerImplementationIds, ordered);

  const shortest = invoke(impl("shared"), "--slot", "maybe");
  assert.equal(shortest.status, 0, shortest.stdout);
  const result = record(payload(shortest.stdout).data);
  assert.deepEqual(result.providerImplementationIds, []);
  assert.deepEqual(result.pathFromRoot, [impl("root"), impl("b"), impl("shared")]);
  const reverse = invoke(impl("shared"), "--reverse");
  assert.equal(reverse.status, 0, reverse.stdout);
  assert.deepEqual(record(payload(reverse.stdout).data).directClients, [
    { consumerImplementationId: impl("a"), slotId: "leaf" }, { consumerImplementationId: impl("b"), slotId: "leaf" },
  ]);
  assert.deepEqual(record(payload(reverse.stdout).data).roots, [impl("root")]);

  const permutedProfile = { ...profile, bindings: profile.bindings.map(row => row.slotId === "routes"
    ? { ...row, providerImplementationIds: ordered.toReversed() }
    : row) };
  const permuted = await compileComposition({ declarations, profile: permutedProfile });
  assert.ok("plan" in permuted);
  assert.notEqual(initial.digest, permuted.digest);
  await writeFile(path, JSON.stringify({ ...envelope, plan: permuted.plan }));
  assert.deepEqual(issue(invoke(impl("root"), "--slot", "routes"), 1, "snapshot.plan-mismatch").details, { coordinate: "digest" });
  await writeFile(path, JSON.stringify({ ...envelope, plan: permuted.plan, digest: permuted.digest }));
  assert.deepEqual(record(payload(invoke(impl("root"), "--slot", "routes").stdout).data).providerImplementationIds, ordered.toReversed());
});
