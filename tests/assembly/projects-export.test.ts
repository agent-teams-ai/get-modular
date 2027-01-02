import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFile, cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { compileComposition } from "@get-modular/core";
import { linkProjectsWorkspacePackages } from "./projects-workspace-packages.ts";

const exporter = fileURLToPath(new URL("../qualification/projects-export.ts", import.meta.url));
const marker = "d41-private-caller-project";
const snapshotFiles = ["file.json", "memory.json", "missing-store.json"];

async function workspaceVersion(name: string): Promise<string> {
  const manifest = object(JSON.parse(await readFile(fileURLToPath(new URL(`../../packages/${name}/package.json`, import.meta.url)), "utf8")));
  assert.ok(typeof manifest.version === "string");
  return manifest.version;
}

function run(args: readonly string[], entry = exporter) {
  const outcome = spawnSync(process.execPath, [entry, ...args], { encoding: "utf8", timeout: 30_000 });
  assert.equal(outcome.error, undefined);
  assert.ok(!outcome.stdout.includes(marker) && !outcome.stderr.includes(marker));
  return outcome;
}

function object(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function array(value: unknown): readonly unknown[] {
  assert.ok(Array.isArray(value));
  return value;
}

function keys(value: Record<string, unknown>, expected: readonly string[]): void {
  assert.deepEqual(Object.keys(value).toSorted(), expected.toSorted());
}

function profileFrom(plan: Record<string, unknown>) {
  return {
    kind: "get-modular.composition-profile", schemaVersion: 1,
    profileId: plan.profileId, roots: plan.roots, selections: plan.selections,
    bindings: array(plan.bindings).map((value) => {
      const { consumerImplementationId, slotId, providerImplementationIds } = object(value);
      return { consumerImplementationId, slotId, providerImplementationIds };
    }),
  };
}

await test("two fresh Projects snapshots replay exact prepares and include the bound input declaration", async (context) => {
  const parent = await mkdtemp(join(tmpdir(), "gm-projects-export-"));
  context.after(() => rm(parent, { recursive: true, force: true }));
  const directory = join(parent, "snapshots");
  const result = run(["--out", directory]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "");
  assert.deepEqual((await readdir(directory)).toSorted(), snapshotFiles);

  const texts = await Promise.all(snapshotFiles.map((file) => readFile(join(directory, file), "utf8")));
  assert.ok(texts.every((text) => !text.includes(marker)));
  const outputs = texts.map((text) => object(JSON.parse(text)));
  const [file, memory, failure] = outputs;
  assert.ok(file !== undefined && memory !== undefined);
  assert.equal(file.buildId, memory.buildId);
  assert.match(String(file.buildId), /^sha256:[0-9a-f]{64}$/);
  assert.notEqual(memory.digest, file.digest);
  for (const [kind, output] of [["memory", memory], ["file", file]] as const) {
    keys(output, ["version", "kind", "buildId", "packages", "declarations", "plan", "digest"]);
    assert.equal(output.version, 1);
    assert.equal(output.kind, "composition-snapshot");
    assert.deepEqual(output.packages, {
      "@get-modular/core": await workspaceVersion("core"),
      "@get-modular/assembly": await workspaceVersion("assembly"),
      "@get-modular/resources": await workspaceVersion("resources"),
    });
    const plan = object(output.plan);
    const profile = profileFrom(plan);
    assert.equal(profile.profileId, `example/projects-${kind}`);
    assert.deepEqual(profile.roots, ["example/history/tab", "example/projects/rename"]);
    assert.deepEqual(profile.bindings, [
      { consumerImplementationId: "example/history/tab/default", slotId: "history", providerImplementationIds: ["example/projects/rename/default"] },
      { consumerImplementationId: "example/projects/rename/default", slotId: "session", providerImplementationIds: ["example/projects/session/input"] },
      { consumerImplementationId: "example/projects/rename/default", slotId: "store", providerImplementationIds: [`example/projects/store-${kind}/default`] },
    ]);
    const declarations = array(output.declarations).map(object);
    const expectedIds = [
      "example/history/tab/default", "example/projects/rename/default", "example/projects/session/input", `example/projects/store-${kind}/default`,
    ];
    const actualIds = declarations.map(({ implementationId }) => {
      assert.ok(typeof implementationId === "string");
      return implementationId;
    });
    assert.deepEqual(actualIds.toSorted(), expectedIds);
    for (const declaration of declarations) {
      keys(declaration, ["kind", "schemaVersion", "moduleId", "implementationId", "owner", "provides", "slots"]);
      keys(object(declaration.owner), ["authority", "path"]);
      for (const provided of array(declaration.provides).map(object)) {
        keys(provided, ["capabilityId", "compatibility"]);
        keys(object(provided.compatibility), ["family", "familyVersion", "token"]);
      }
      for (const slot of array(declaration.slots).map(object)) {
        keys(slot, ["capabilityId", "compatibility", "slotId", "cardinality"]);
        keys(object(slot.compatibility), ["family", "familyVersion", "token"]);
        keys(object(slot.cardinality), ["kind"]);
      }
    }
    const replay = await compileComposition({ declarations, profile });
    assert.ok("plan" in replay && "digest" in replay);
    assert.deepEqual(replay.plan, output.plan);
    assert.equal(replay.digest, output.digest);

    const declarationsWithoutInput = declarations.filter(({ implementationId }) => implementationId !== "example/projects/session/input");
    const rejected = await compileComposition({ declarations: declarationsWithoutInput, profile });
    assert.ok("diagnostics" in rejected);
    assert.ok(rejected.diagnostics.some(({ code }) => code === "profile.unknown-module"));
  }
  assert.deepEqual(failure, {
    version: 1, kind: "prepare-failure", code: "assembly.prepare.unresolved-binding", issues: [{
      consumerImplementationId: "example/projects/rename/default",
      slotId: "store", capabilityId: "example/projects/store", cardinality: "required", groupPath: ["projects"], candidates: [],
    }],
  });
});

await test("bad argv and an existing destination leave their data intact", async (context) => {
  const parent = await mkdtemp(join(tmpdir(), "gm-projects-existing-"));
  context.after(() => rm(parent, { recursive: true, force: true }));
  const original = join(parent, "memory.json");
  await writeFile(original, "keep");
  assert.equal(run(["--out", join(parent, "unused"), "--extra"]).status, 64);
  assert.equal(run(["--out", parent]).status, 1);
  assert.equal(await readFile(original, "utf8"), "keep");
  assert.deepEqual(await readdir(parent), ["memory.json"]);
  const linkedDestination = join(parent, "link");
  await symlink(parent, linkedDestination, process.platform === "win32" ? "junction" : "dir");
  assert.equal(run(["--out", linkedDestination]).status, 1);
  assert.equal(await readFile(original, "utf8"), "keep");
  assert.deepEqual((await readdir(parent)).toSorted(), ["link", "memory.json"]);
});

await test("a fresh trusted export detects a changed Projects build with the same plan", async (context) => {
  const parent = await mkdtemp(join(tmpdir(), "gm-projects-freshness-"));
  context.after(() => rm(parent, { recursive: true, force: true }));
  const baselineOut = join(parent, "original");
  const baseline = run(["--out", baselineOut]);
  assert.equal(baseline.status, 0, baseline.stderr);

  const qualifier = join(parent, "tests", "qualification");
  const copiedFixture = join(qualifier, "consumer-fixtures", "projects-history");
  const copiedExporter = join(qualifier, "projects-export.ts");
  await mkdir(copiedFixture, { recursive: true });
  await cp(exporter, copiedExporter);
  await cp(fileURLToPath(new URL("../qualification/consumer-fixtures/projects-history/src", import.meta.url)), join(copiedFixture, "src"), { recursive: true });
  await linkProjectsWorkspacePackages(parent, ["assembly", "core", "resources"]);

  const unchangedOut = join(parent, "unchanged");
  const unchanged = run(["--out", unchangedOut], copiedExporter);
  assert.equal(unchanged.status, 0, unchanged.stderr);
  const name = "memory.json";
  const original = await readFile(join(baselineOut, name), "utf8");
  assert.equal(await readFile(join(unchangedOut, name), "utf8"), original);

  await appendFile(join(copiedFixture, "src", "composition", "projects-memory.root.ts"), "\n// Same plan, changed fixture source.\n");
  const changedOut = join(parent, "changed");
  const changed = run(["--out", changedOut], copiedExporter);
  assert.equal(changed.status, 0, changed.stderr);
  const changedSnapshot = object(JSON.parse(await readFile(join(changedOut, name), "utf8")));
  const originalSnapshot = object(JSON.parse(original));
  assert.deepEqual(changedSnapshot.plan, originalSnapshot.plan);
  assert.equal(changedSnapshot.digest, originalSnapshot.digest);
  assert.notEqual(changedSnapshot.buildId, originalSnapshot.buildId);
});
