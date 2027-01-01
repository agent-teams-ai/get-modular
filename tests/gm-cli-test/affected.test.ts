import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";

import type {
  Change, CheckCatalog, FileRole, ModuleCoverage, RootSnapshot, SelectedPlan, SelectionInput, SideFacts, SourceEdge,
} from "../../architecture/tooling/gm-cli-test/features/affected/facts.ts";
import { selectAffected } from "../../architecture/tooling/gm-cli-test/features/affected/select.ts";
import { readCommitDiff, selectAffectedFromGit } from "../../architecture/tooling/gm-cli-test/features/affected/git-diff.ts";

const base = "a".repeat(40);
const head = "b".repeat(40);
const root = "sample/root";
const otherRoot = "sample/other";
const privateValidation = "src/validate.ts";
const history = "src/history.ts";
const cleanup = "src/cleanup.ts";
const adapters = ["projects", "history", "store", "store-file", "ui", "unused"] as const;
const checkIds = [
  "source", "root-smoke", "root-wiring", "other-smoke", "other-wiring",
  ...adapters.flatMap(id => [id + "-test", id + "-behavior", id + "-suite", id + "-types", id + "-lifetime"]),
];
const checks: CheckCatalog = {
  pin: "test-profile", observedPin: "test-profile", fullScopePaths: ["tooling/mapping.json"],
  required: checkIds.map(id => ({ id, script: id })),
  approved: checkIds.map(id => ({ id, script: id, command: "node --test tests/" + id + ".test.ts" })),
  observedScripts: Object.fromEntries(checkIds.map(id => [id, "node --test tests/" + id + ".test.ts"])),
};
function coverage(id: string): ModuleCoverage {
  return {
    id, tests: [id + "-test"], behavior: [id + "-behavior"], suites: [id + "-suite"],
    typeProbes: [id + "-types"], lifetime: [id + "-lifetime"],
    scopesDependingOn: id === "store" ? ["projects"] : id === "projects" ? ["history"] : [],
    roots: [],
  };
}
const files: SideFacts["mapping"]["files"] = [
  { path: privateValidation, owner: "projects", role: "private" },
  { path: history, owner: "history", role: "public" },
  { path: cleanup, owner: "store", role: "lifetime" },
  { path: "src/projects-contract.ts", owner: "projects" },
  { path: "src/ui.ts", owner: "ui" },
  { path: "src/unused.ts", owner: "unused", role: "private" },
  { path: "src/file.ts", owner: "store-file", role: "public" },
];
const imports: readonly SourceEdge[] = [
  { from: "src/ui.ts", to: history, mode: "type" },
  { from: "src/ui.ts", to: "src/projects-contract.ts", mode: "value" },
];
const compatibility = { family: "exact", familyVersion: 1, token: "contract/r1" } as const;
function selectedPlan(id: string, members: readonly string[], providers: readonly string[] = []): SelectedPlan {
  return {
    profileId: id, roots: [members[0]!], selections: members.map(moduleId => ({ moduleId, implementationId: moduleId + "/default" })),
    bindings: providers.length === 0 ? [] : [{
      consumerImplementationId: "history/default", providerImplementationIds: providers.map(provider => provider + "/default"),
      capabilityId: "sample/projects-history", slotId: "history", compatibility,
    }],
  };
}
function snapshot(plan: SelectedPlan, revision: string): RootSnapshot {
  return { root: plan.profileId, verified: { kind: "verified", plan, checks: ["composition-replay"] }, fresh: { plan, revision } };
}
function side(revision: string): SideFacts {
  return {
    revision,
    source: {
      revision, records: { files: files.map(file => file.path), imports },
      coverage: { source: true, exports: true, layout: true }, observation: { checks: [], findings: [] },
    },
    expectedRoots: [root, otherRoot],
    snapshots: [snapshot(selectedPlan(root, ["history", "projects", "store"], ["projects"]), revision),
      snapshot(selectedPlan(otherRoot, ["unused"]), revision)],
    mapping: {
      complete: true, files, modules: adapters.map(coverage), sourceChecks: ["source"],
      roots: [{ id: root, smoke: "root-smoke", wiring: "root-wiring" },
        { id: otherRoot, smoke: "other-smoke", wiring: "other-wiring" }],
    },
  };
}
function input(changes: readonly Change[]): SelectionInput {
  return { diff: { base, head, complete: true, changes }, base: side(base), head: side(head), checks };
}
const ids = (result: ReturnType<typeof selectAffected>) => result.selected.map(({ id }) => id);
const witness = (result: ReturnType<typeof selectAffected>, id: string) => result.selected.find(item => item.id === id)?.witness;

void test("source inventories cannot hide added or deleted files omitted from a complete diff", () => {
  const baseline = input([{ kind: "modified", path: privateValidation }]);
  const newFile = { path: "src/late-contract.ts", owner: "ui", role: "public" as const };
  const addedHead = {
    ...baseline.head,
    mapping: { ...baseline.head.mapping, files: [...baseline.head.mapping.files, newFile] },
    source: { ...baseline.head.source!, records: { ...baseline.head.source!.records,
      files: [...baseline.head.source!.records.files, newFile.path] } },
  };
  const removedFiles = baseline.head.mapping.files.filter(file => file.path !== "src/unused.ts");
  const removedHead = {
    ...baseline.head,
    mapping: { ...baseline.head.mapping, files: removedFiles },
    source: { ...baseline.head.source!, records: { ...baseline.head.source!.records,
      files: baseline.head.source!.records.files.filter(path => path !== "src/unused.ts") } },
  };
  for (const [headFacts, path] of [[addedHead, newFile.path], [removedHead, "src/unused.ts"]] as const) {
    const result = selectAffected({ ...baseline, head: headFacts });
    assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["incomplete", "full", 2], path);
    assert.ok(result.gaps.some(gap => gap.code === "affected.source-change-unexplained" && gap.path === path), path);
    assert.deepEqual(ids(result), [...checkIds].sort());
  }
});

void test("source edge changes between untouched endpoints make the diff incomplete", () => {
  const baseline = input([{ kind: "modified", path: privateValidation }]);
  const changed = { ...baseline.head, source: { ...baseline.head.source!, records: {
    ...baseline.head.source!.records,
    imports: baseline.head.source!.records.imports.filter(edge => edge.to !== history),
  } } };
  const result = selectAffected({ ...baseline, head: changed });
  assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["incomplete", "full", 2]);
  assert.ok(result.gaps.some(gap => gap.code === "affected.source-edge-change-unexplained" && gap.path === "src/ui.ts"));
  assert.deepEqual(ids(result), [...checkIds].sort());
});

void test("a changed edge from an untouched consumer to a private change cannot stay owner-only", () => {
  const baseline = input([{ kind: "modified", path: privateValidation }]);
  const edge = { from: history, to: privateValidation, mode: "value" as const };
  const changed = { ...baseline.head, source: { ...baseline.head.source!, records: {
    ...baseline.head.source!.records, imports: [...baseline.head.source!.records.imports, edge],
  } } };
  const result = selectAffected({ ...baseline, head: changed });
  assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["incomplete", "full", 2]);
  assert.ok(result.gaps.some(gap => gap.code === "affected.source-edge-change-unexplained" && gap.path === history));
  assert.ok(ids(result).includes("history-test"));
});

void test("a global policy change does not prove an unexplained source inventory change", () => {
  const baseline = input([{ kind: "modified", path: "tooling/mapping.json" }]);
  const newFile = { path: "src/new-contract.ts", owner: "ui", role: "public" as const };
  const changed = { ...baseline.head,
    mapping: { ...baseline.head.mapping, files: [...baseline.head.mapping.files, newFile] },
    source: { ...baseline.head.source!, records: { ...baseline.head.source!.records,
      files: [...baseline.head.source!.records.files, newFile.path] } },
  };
  const result = selectAffected({ ...baseline, head: changed });
  assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["incomplete", "full", 2]);
  assert.ok(result.gaps.some(gap => gap.code === "affected.source-change-unexplained" && gap.path === newFile.path));
  assert.deepEqual(ids(result), [...checkIds].sort());
});

void test("an unreported mapping owner or role change requires the full scope", () => {
  const baseline = input([{ kind: "modified", path: privateValidation }]);
  for (const update of [{ owner: "projects" }, { role: "private" as const }]) {
    const changed = { ...baseline.head, mapping: { ...baseline.head.mapping,
      files: baseline.head.mapping.files.map(file => file.path === "src/ui.ts" ? { ...file, ...update } : file),
    } };
    const result = selectAffected({ ...baseline, head: changed });
    assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["incomplete", "full", 2]);
    assert.ok(result.gaps.some(gap => gap.code === "affected.mapping-change-unexplained" && gap.path === "src/ui.ts"));
    assert.ok(ids(result).includes("ui-test"));
  }
});

void test("an unreported global mapping entry cannot bypass source inventory checks", () => {
  const baseline = input([{ kind: "modified", path: privateValidation }]);
  const added = { path: "policy/new.json", owner: "ui", role: "global" as const };
  const mapping = { ...baseline.head.mapping, files: [...baseline.head.mapping.files, added] };
  const result = selectAffected({ ...baseline, head: { ...baseline.head, mapping } });
  assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["incomplete", "full", 2]);
  assert.ok(result.gaps.some(gap => gap.code === "affected.mapping-change-unexplained" && gap.path === added.path));
});

void test("an unreported module coverage change requires the full scope", () => {
  const baseline = input([{ kind: "modified", path: privateValidation }]);
  const changed = { ...baseline.head, mapping: { ...baseline.head.mapping,
    modules: baseline.head.mapping.modules.map(owner => owner.id === "ui" ? { ...owner, tests: ["ui-behavior"] } : owner),
  } };
  const result = selectAffected({ ...baseline, head: changed });
  assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["incomplete", "full", 2]);
  assert.ok(result.gaps.some(gap => gap.code === "affected.coverage-change-unexplained" && gap.subject === "ui"));
  assert.ok(ids(result).includes("ui-test"));
});

void test("unreported root or source check changes cannot hide coverage", () => {
  const baseline = input([{ kind: "modified", path: privateValidation }]);
  const variants = [
    [{ ...baseline.head.mapping, roots: baseline.head.mapping.roots.map(row =>
      row.id === otherRoot ? { ...row, smoke: "other-wiring" } : row) }, "affected.root-coverage-change-unexplained"],
    [{ ...baseline.head.mapping, sourceChecks: ["source", "ui-test"] }, "affected.source-checks-change-unexplained"],
  ] as const;
  for (const [mapping, code] of variants) {
    const result = selectAffected({ ...baseline, head: { ...baseline.head, mapping } });
    assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["incomplete", "full", 2]);
    assert.ok(result.gaps.some(gap => gap.code === code), code);
    assert.deepEqual(ids(result), [...checkIds].sort());
  }
});

void test("an edge changed by its reported consumer is not an inventory inconsistency", () => {
  const baseline = input([{ kind: "modified", path: history }]);
  const changed = { ...baseline.head, source: { ...baseline.head.source!, records: {
    ...baseline.head.source!.records,
    imports: [...baseline.head.source!.records.imports, { from: history, to: "src/ui.ts", mode: "value" as const }],
  } } };
  const result = selectAffected({ ...baseline, head: changed });
  assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["complete", "affected", 0]);
  assert.ok(ids(result).includes("history-test"));
});

void test("an added diff cannot hide an existing base owner and its former clients", () => {
  const value = input([{ kind: "added", path: "src/projects-contract.ts" }]);
  const afterFiles = value.head.mapping.files.map(file => file.path === "src/projects-contract.ts"
    ? { ...file, owner: "store-file" } : file);
  const after = { ...value.head, mapping: { ...value.head.mapping, files: afterFiles },
    source: { ...value.head.source!, records: { ...value.head.source!.records,
      imports: value.head.source!.records.imports.filter(edge => edge.to !== "src/projects-contract.ts") } } };
  const result = selectAffected({ ...value, head: after });
  assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["incomplete", "full", 2], JSON.stringify(ids(result)));
  assert.ok(result.gaps.some(gap => gap.code === "affected.diff-contradiction"));
  assert.ok(ids(result).includes("root-wiring"));
});

void test("contradictory deleted and modified records require a full incomplete result", () => {
  const present = input([{ kind: "deleted", path: "src/projects-contract.ts" }]);
  const deleted = selectAffected(present);
  assert.deepEqual([deleted.status, deleted.scope, deleted.mandatoryExitCode], ["incomplete", "full", 2]);
  assert.ok(deleted.gaps.some(gap => gap.code === "affected.diff-contradiction"));
  assert.ok(ids(deleted).includes("root-wiring"));

  const modified = input([{ kind: "modified", path: "src/projects-contract.ts" }]);
  const without = modified.head.mapping.files.filter(file => file.path !== "src/projects-contract.ts");
  const after = { ...modified.head, mapping: { ...modified.head.mapping, files: without },
    source: { ...modified.head.source!, records: { files: without.map(row => row.path),
      imports: modified.head.source!.records.imports.filter(edge => edge.to !== "src/projects-contract.ts") } } };
  const absent = selectAffected({ ...modified, head: after });
  assert.deepEqual([absent.status, absent.scope, absent.mandatoryExitCode], ["incomplete", "full", 2]);
  assert.ok(absent.gaps.some(gap => gap.code === "affected.diff-contradiction"));
});

void test("repeated coordinates and a self-rename are inconsistent diff evidence", () => {
  const variants = [
    input([{ kind: "modified", path: privateValidation }, { kind: "modified", path: privateValidation }]),
    input([{ kind: "renamed", from: privateValidation, to: privateValidation }]),
  ];
  for (const value of variants) {
    const result = selectAffected(value);
    assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["incomplete", "full", 2]);
    assert.ok(result.gaps.some(gap => gap.code === "affected.diff-contradiction"));
  }
});

void test("valid added and deleted source files stay narrowly attributable", () => {
  const addedPath = "src/new-private.ts";
  const value = input([{ kind: "added", path: addedPath }]);
  const addedFiles = [...value.head.mapping.files, { path: addedPath, owner: "projects", role: "private" as const }];
  const addedHead = { ...value.head, mapping: { ...value.head.mapping, files: addedFiles },
    source: { ...value.head.source!, records: { ...value.head.source!.records,
      files: [...value.head.source!.records.files, addedPath] } } };
  const added = selectAffected({ ...value, head: addedHead });
  assert.deepEqual([added.status, added.scope, added.mandatoryExitCode], ["complete", "affected", 0]);
  assert.deepEqual(ids(added), ["projects-behavior", "projects-test", "root-smoke", "root-wiring", "source"]);

  const deletedPath = "src/unused.ts";
  const removed = input([{ kind: "deleted", path: deletedPath }]);
  const retained = removed.head.mapping.files.filter(file => file.path !== deletedPath);
  const removedHead = { ...removed.head, mapping: { ...removed.head.mapping, files: retained },
    source: { ...removed.head.source!, records: { ...removed.head.source!.records,
      files: removed.head.source!.records.files.filter(path => path !== deletedPath) } } };
  const deleted = selectAffected({ ...removed, head: removedHead });
  assert.deepEqual([deleted.status, deleted.scope, deleted.mandatoryExitCode], ["complete", "affected", 0]);
  assert.deepEqual(ids(deleted), ["other-smoke", "other-wiring", "source", "unused-behavior", "unused-test"]);
});

void test("changed ownership selects both earlier and current clients", () => {
  const value = input([{ kind: "modified", path: "src/projects-contract.ts" }]);
  const afterFiles = value.head.mapping.files.map(file => file.path === "src/projects-contract.ts"
    ? { ...file, owner: "store-file" } : file);
  const after = { ...value.head, mapping: { ...value.head.mapping, files: afterFiles },
    source: { ...value.head.source!, records: { ...value.head.source!.records,
      imports: value.head.source!.records.imports.filter(edge => edge.to !== "src/projects-contract.ts") } } };
  const result = selectAffected({ ...value, head: after });
  assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["complete", "affected", 0]);
  for (const check of ["projects-types", "history-types", "root-wiring", "store-file-types"]) {
    assert.ok(ids(result).includes(check), check);
  }
});

void test("missing or stale source, unresolved alias and unknown path refuse partial selection", () => {
  const baseline = input([{ kind: "modified", path: privateValidation }]);
  const alias = { status: "incomplete" as const, issue: { code: "foundation.source-unresolved-import", path: "src/ui.ts" } };
  const variants = [
    [{ ...baseline, head: { ...baseline.head, source: undefined } }, "affected.source-not-current"],
    [{ ...baseline, head: { ...baseline.head, source: { ...baseline.head.source!, revision: base } } }, "affected.source-not-current"],
    [{ ...baseline, head: { ...baseline.head, source: { ...baseline.head.source!,
      observation: { checks: [], findings: [alias] } } } }, "foundation.source-unresolved-import"],
    [input([{ kind: "modified", path: "src/unmapped-policy.ts" }]), "affected.diff-owner-unknown"],
  ] as const;
  for (const [value, code] of variants) {
    const result = selectAffected(value as SelectionInput);
    assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["incomplete", "full", 2], code);
    assert.ok(result.gaps.some(gap => gap.code === code), code);
    assert.deepEqual(ids(result), [...checkIds].sort(), code);
  }
});

void test("Projects-like two-root detector map covers public contracts, provider changes and cleanup", () => {
  const doubleRoots = (value: SideFacts): SideFacts => {
    const fileRoot = selectedPlan(otherRoot, ["history", "projects", "store-file"], ["projects"]);
    return { ...value, snapshots: [value.snapshots[0]!, snapshot(fileRoot, value.revision)], mapping: {
      ...value.mapping,
      files: value.mapping.files.map(file => file.path === "src/file.ts" ? { ...file, role: "lifetime" } : file),
      modules: value.mapping.modules.map(owner => owner.id === "store-file"
        ? { ...owner, scopesDependingOn: ["projects"] } : owner),
    } };
  };
  const make = (change: Change): SelectionInput => {
    const original = input([change]);
    return { ...original, base: doubleRoots(original.base), head: doubleRoots(original.head) };
  };
  const validation = selectAffected(make({ kind: "modified", path: privateValidation }));
  assert.equal(validation.status, "complete");
  for (const detector of ["projects-test", "projects-behavior", "root-smoke", "root-wiring", "other-smoke", "other-wiring"])
    assert.ok(ids(validation).includes(detector), detector);
  const contract = selectAffected(make({ kind: "modified", path: "src/projects-contract.ts" }));
  assert.equal(contract.status, "complete");
  for (const detector of ["projects-types", "projects-suite", "history-types", "history-suite",
    "root-wiring", "root-smoke", "other-wiring", "other-smoke", "source"]) assert.ok(ids(contract).includes(detector), detector);
  const deepInput = make({ kind: "modified", path: history });
  const deepFinding = { status: "failed" as const, issue: { code: "deep-import", path: history } };
  const deep = selectAffected({ ...deepInput, head: { ...deepInput.head, source: { ...deepInput.head.source!,
    observation: { checks: [], findings: [deepFinding] } } } });
  assert.deepEqual([deep.status, deep.scope, deep.mandatoryExitCode], ["incomplete", "full", 2]);
  assert.ok(ids(deep).includes("source"));
  assert.ok(deep.gaps.some(gap => gap.code === "deep-import"));
  const cleanup = selectAffected(make({ kind: "modified", path: "src/file.ts" }));
  assert.equal(cleanup.status, "complete");
  for (const detector of ["store-file-lifetime", "projects-lifetime", "history-lifetime", "other-smoke", "other-wiring"])
    assert.ok(ids(cleanup).includes(detector), detector);
  const substitution = make({ kind: "modified", path: "src/file.ts" });
  const oldFile = selectedPlan(otherRoot, ["history", "projects", "store"], ["projects"]);
  const before = { ...substitution.base, snapshots: [substitution.base.snapshots[0]!, snapshot(oldFile, base)] };
  const changedProvider = selectAffected({ ...substitution, base: before });
  assert.equal(changedProvider.status, "complete");
  for (const detector of ["store-suite", "store-file-suite", "other-smoke", "other-wiring"]) {
    assert.ok(ids(changedProvider).includes(detector), detector);
  }
  const lost = make({ kind: "modified", path: "src/file.ts" });
  const changed = { ...lost.head, mapping: { ...lost.head.mapping,
    files: lost.head.mapping.files.filter(file => file.path !== "src/file.ts") } };
  const fallback = selectAffected({ ...lost, head: changed });
  assert.deepEqual([fallback.status, fallback.scope, fallback.mandatoryExitCode], ["incomplete", "full", 2]);
  assert.ok(fallback.gaps.some(gap => gap.code === "affected.source-owner-unknown"));
  assert.deepEqual(ids(fallback), [...checkIds].sort());
});

void test("private changes choose behavioral checks and every root reaching their owner", () => {
  const result = selectAffected(input([{ kind: "modified", path: privateValidation }]));
  assert.deepEqual([result.status, result.scope, result.mandatoryExitCode, result.gaps], ["complete", "affected", 0, []]);
  assert.deepEqual(ids(result), ["projects-behavior", "projects-test", "root-smoke", "root-wiring", "source"]);
  assert.deepEqual(witness(result, "root-smoke"), [
    { kind: "file", side: "base", path: privateValidation, module: "projects" }, { kind: "root", root },
  ]);
  assert.deepEqual(result.excluded.find(item => item.id === "other-smoke"), { id: "other-smoke", reason: "unaffected" });
});

void test("public or unknown visibility crosses source type imports and bindings with one witness per check", () => {
  const result = selectAffected(input([{ kind: "modified", path: "src/projects-contract.ts" }]));
  assert.equal(result.status, "complete");
  assert.deepEqual(ids(result), [
    "history-behavior", "history-suite", "history-test", "history-types",
    "projects-behavior", "projects-suite", "projects-test", "projects-types",
    "root-smoke", "root-wiring", "source", "ui-behavior", "ui-suite", "ui-test", "ui-types",
  ]);
  assert.deepEqual(witness(result, "history-types")?.at(-1), {
    kind: "binding", side: "base", root, provider: "projects", consumer: "history", capability: "sample/projects-history", slot: "history",
  });
  assert.equal(witness(result, "ui-types")?.length, 2);

  const contract = selectAffected(input([{ kind: "modified", path: history }]));
  assert.deepEqual(witness(contract, "ui-types")?.at(-1), { kind: "source", side: "base", edge: imports[0] });
  assert.ok(ids(contract).includes("projects-suite"));
});

void test("rename joins both sides and deleted dependencies keep their former clients", () => {
  const value = input([{ kind: "renamed", from: "src/projects-contract.ts", to: "src/new-contract.ts" },
    { kind: "deleted", path: history }]);
  const newFiles = files.filter(file => file.path !== history && file.path !== "src/projects-contract.ts")
    .concat({ path: "src/new-contract.ts", owner: "store-file" });
  const after = { ...value.head, mapping: { ...value.head.mapping, files: newFiles },
    source: { ...value.head.source!, records: { files: newFiles.map(file => file.path), imports: [] } } };
  const result = selectAffected({ ...value, head: after });
  assert.equal(result.scope, "affected");
  assert.ok(ids(result).includes("ui-types"));
  assert.ok(ids(result).includes("store-file-suite"));
  assert.deepEqual(witness(result, "store-file-types"), [
    { kind: "file", side: "head", path: "src/new-contract.ts", module: "store-file" },
  ]);
});

void test("changing only the order of a many binding invalidates that root", () => {
  const value = input([]);
  const first = selectedPlan(root, ["history", "projects", "store"], ["projects", "store"]);
  const second = selectedPlan(root, ["history", "projects", "store"], ["store", "projects"]);
  const before = { ...value.base, snapshots: [snapshot(first, base), value.base.snapshots[1]!] };
  const after = { ...value.head, snapshots: [snapshot(second, head), value.head.snapshots[1]!] };
  const result = selectAffected({ ...value, base: before, head: after });
  assert.equal(result.status, "complete");
  assert.deepEqual(witness(result, "root-wiring"), [{ kind: "selection-change", root }, { kind: "root", root }]);
  assert.ok(!ids(result).includes("other-wiring"));
  assert.deepEqual(first.bindings[0]!.providerImplementationIds, ["projects/default", "store/default"]);
  assert.deepEqual(second.bindings[0]!.providerImplementationIds, ["store/default", "projects/default"]);
});

void test("lifetime covers dependent scopes transitively and stops at repeated stable module identities", () => {
  const value = input([{ kind: "modified", path: cleanup }]);
  const cycle = (facts: SideFacts): SideFacts => ({ ...facts, mapping: { ...facts.mapping,
    modules: facts.mapping.modules.map(owner => owner.id === "history" ? { ...owner, scopesDependingOn: ["store"] } : owner),
  } });
  const result = selectAffected({ ...value, base: cycle(value.base), head: cycle(value.head) });
  assert.equal(result.status, "complete");
  assert.deepEqual(ids(result).filter(id => id.endsWith("-lifetime")), ["history-lifetime", "projects-lifetime", "store-lifetime"]);
  assert.deepEqual(witness(result, "history-lifetime")?.map(step => step.kind), ["file", "scope", "scope"]);
});

void test("scope, freshness, unknown owner and observation gaps all select the full roster", () => {
  const baseline = input([{ kind: "modified", path: privateValidation }]);
  const variants = [
    [{ ...baseline, diff: { ...baseline.diff, complete: false } }, "affected.diff-incomplete"],
    [{ ...baseline, diff: { ...baseline.diff, head: base }, head: baseline.base }, "affected.diff-revision-conflict"],
    [input([{ kind: "deleted", path: "src/missing.ts" }]), "affected.diff-owner-unknown"],
    [{ ...baseline, head: { ...baseline.head, snapshots: baseline.base.snapshots } }, "affected.snapshot-not-fresh"],
    [{ ...baseline, head: { ...baseline.head, mapping: { ...baseline.head.mapping, roots: [] } } }, "affected.root-coverage-missing"],
    [{ ...baseline, head: { ...baseline.head, mapping: { ...baseline.head.mapping, files: [...files, files[0]!] } } },
      "affected.file-owner-conflict"],
    [{ ...baseline, base: { ...baseline.base, source: {
      ...baseline.base.source!, coverage: { source: false, exports: true, layout: true },
      observation: { checks: [], findings: [{ status: "incomplete", issue: { code: "foundation.source-unresolved-import", path: history } }] },
    } } }, "foundation.source-unresolved-import"],
  ] as const;
  for (const [candidate, code] of variants) {
    const result = selectAffected(candidate);
    assert.deepEqual([result.status, result.scope, result.mandatoryExitCode, result.excluded], ["incomplete", "full", 2, []], code);
    assert.deepEqual(ids(result), [...checkIds].sort(), code);
    assert.ok(result.gaps.some(gap => gap.code === code), code);
  }
});

void test("a lost scoped lifetime detector forces an incomplete full recommendation", () => {
  const value = input([{ kind: "modified", path: cleanup }]);
  const strip = (facts: SideFacts): SideFacts => ({ ...facts, mapping: {
    ...facts.mapping, modules: facts.mapping.modules.map(owner => owner.id === "history" ? { ...owner, lifetime: [] } : owner),
  } });
  const result = selectAffected({ ...value, base: strip(value.base), head: strip(value.head) });
  assert.deepEqual([result.status, result.scope, result.mandatoryExitCode], ["incomplete", "full", 2]);
  assert.ok(result.gaps.some(gap => gap.code === "affected.lifetime-checks-missing" && gap.subject === "history"));
});

void test("empty or changed command mappings fail closed even when the current script exits successfully", () => {
  const baseline = input([{ kind: "modified", path: privateValidation }]);
  const replaced = { ...checks, observedScripts: { ...checks.observedScripts, "root-wiring": "true" } };
  const result = selectAffected({ ...baseline, checks: replaced });
  assert.equal(result.mandatoryExitCode, 2);
  assert.equal(result.scope, "full");
  assert.equal(result.selected.find(check => check.id === "root-wiring")?.command, null);
  assert.ok(result.gaps.some(gap => gap.code === "affected.check-unverified" && gap.subject === "root-wiring"));

  const noOp = selectAffected({ ...baseline, checks: { ...checks, observedScripts: {
    ...checks.observedScripts, "root-wiring": 'node -e "process.exit(0)"',
  } } });
  assert.deepEqual([noOp.status, noOp.scope, noOp.mandatoryExitCode], ["incomplete", "full", 2]);
  assert.equal(noOp.selected.find(check => check.id === "root-wiring")?.command, null);
  assert.ok(noOp.gaps.some(gap => gap.code === "affected.check-unverified" && gap.subject === "root-wiring"));

  const empty = selectAffected({ ...baseline, checks: { ...checks, approved: [], required: [], observedScripts: {} } });
  assert.deepEqual([empty.mandatoryExitCode, empty.scope, empty.selected], [2, "full", []]);
  assert.ok(empty.gaps.some(gap => gap.code === "affected.check-scope-empty"));
});

void test("pinned repository workflow still approves only its repository-wide command", async () => {
  const policy = parse(await readFile(new URL("../../architecture/foundation/repository-agent-workflow.yaml", import.meta.url), "utf8")) as
    { schemaVersion: number; checks: { id: string; script: string; observation: string }[] };
  const manifest = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8")) as
    { scripts: Record<string, string>; devDependencies: Record<string, string> };
  assert.equal(manifest.devDependencies["@agent-teams/engineering-foundation"], "4.4.0");
  assert.equal(policy.schemaVersion, 2);
  assert.equal(manifest.scripts["check:changed"],
    "node architecture/tooling/runtime/command.ts tool agent-teams-foundation agent-workflow check-changed --consumer .");
  assert.deepEqual(policy.checks.map(({ id, script, observation }) => [id, script, observation]),
    [["repository", "check", "test-dispatch/v1"]]);
  const baseline = input([{ kind: "modified", path: "packages/core/src/index.ts" }]);
  const real = policy.checks.map(({ id, script }) => ({ id, script }));
  const approved = [{ id: "repository", script: "check", command: manifest.scripts.check! }];
  const owner = (value: SideFacts): SideFacts => ({ ...value, mapping: {
    ...value.mapping, roots: value.mapping.roots.map(({ id }) => ({ id, smoke: "repository", wiring: "repository" })),
    modules: value.mapping.modules.map(module => ({ ...module, tests: ["repository"], behavior: [], suites: [], typeProbes: [], lifetime: [] })),
    sourceChecks: ["repository"],
  } });
  const result = selectAffected({ ...baseline, base: owner(baseline.base), head: owner(baseline.head), checks: {
    pin: "foundation@4.4.0/workflow-v2", observedPin: "foundation@4.4.0/workflow-v2",
    required: real, approved, observedScripts: manifest.scripts, fullScopePaths: [],
  } });
  assert.equal(result.scope, "full");
  assert.equal(result.status, "complete");
  assert.deepEqual(ids(result), ["repository"]);
  assert.equal(result.selected[0]?.command, manifest.scripts.check);
});

function runFixtureGit(directory: string, hooks: string, ...args: string[]): string {
  return execFileSync("git", ["-c", `core.hooksPath=${hooks}`, ...args], {
    cwd: directory,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, SystemRoot: process.env.SystemRoot, TMPDIR: process.env.TMPDIR,
      TEMP: process.env.TEMP, TMP: process.env.TMP,
      GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" },
  }).trim();
}

void test("advisory Git selection derives changes from exact commit objects", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "affected-git-"));
  const shallowParent = await mkdtemp(join(tmpdir(), "affected-shallow-"));
  const hooks = await mkdtemp(join(tmpdir(), "affected-empty-hooks-"));
  try {
    runFixtureGit(directory, hooks, "init", "--quiet");
    const hostileHooks = join(directory, ".git", "hostile-hooks");
    await mkdir(hostileHooks);
    await writeFile(join(hostileHooks, "pre-commit"), "#!/bin/sh\nprintf invoked > .git/hostile-hook-ran\nexit 1\n", { mode: 0o755 });
    runFixtureGit(directory, hooks, "config", "core.hooksPath", hostileHooks);
    runFixtureGit(directory, hooks, "config", "user.name", "iliya");
    runFixtureGit(directory, hooks, "config", "user.email", "iliyazelenkog@gmail.com");
    await mkdir(join(directory, "src"));
    await writeFile(join(directory, "README.md"), "base\n");
    await writeFile(join(directory, privateValidation), "export const valid = 1;\n");
    await writeFile(join(directory, "src/renamed.ts"), "export const name = 1;\n");
    await writeFile(join(directory, "src/deleted.ts"), "export const gone = 1;\n");
    runFixtureGit(directory, hooks, "add", ".");
    runFixtureGit(directory, hooks, "commit", "--quiet", "-m", "test: base");
    const hookMarker = join(directory, ".git", "hostile-hook-ran");
    await assert.rejects(readFile(hookMarker), { code: "ENOENT" });
    assert.throws(() => runFixtureGit(directory, hostileHooks, "commit", "--allow-empty", "-m", "test: hostile hook"));
    assert.equal(await readFile(hookMarker, "utf8"), "invoked");
    await rm(hookMarker);
    const gitBase = runFixtureGit(directory, hooks, "rev-parse", "HEAD");
    await writeFile(join(directory, "README.md"), "head\n");
    await writeFile(join(directory, privateValidation), "export const valid = 2;\n");
    await rename(join(directory, "src/renamed.ts"), join(directory, "src/new-name.ts"));
    await rm(join(directory, "src/deleted.ts"));
    await writeFile(join(directory, "src/added.ts"), "export const added = 1;\n");
    runFixtureGit(directory, hooks, "add", "--all");
    runFixtureGit(directory, hooks, "commit", "--quiet", "-m", "test: changes");
    const gitHead = runFixtureGit(directory, hooks, "rev-parse", "HEAD");
    await assert.rejects(readFile(join(directory, ".git", "hostile-hook-ran")), { code: "ENOENT" });

    await t.test("modified content and both rename sides are retained", async () => {
      await writeFile(join(directory, "src/untracked.ts"), "not in HEAD");
      // A local Git setting must not hide changes above a supplied subdirectory.
      runFixtureGit(directory, hooks, "config", "diff.relative", "true");
      const relativeOnly = runFixtureGit(join(directory, "src"), hooks, "diff", "--name-only", "-z", gitBase, gitHead, "--");
      assert.ok(!relativeOnly.split("\0").includes("README.md"), "the configured Git default omits an outside file");
      const actual = await readCommitDiff(join(directory, "src"), gitBase, gitHead);
      assert.equal(actual.status, "complete");
      assert.deepEqual(actual.diff.changes, [
        { kind: "modified", path: "README.md" },
        { kind: "added", path: "src/added.ts" },
        { kind: "deleted", path: "src/deleted.ts" },
        { kind: "added", path: "src/new-name.ts" },
        { kind: "deleted", path: "src/renamed.ts" },
        { kind: "modified", path: privateValidation },
      ]);
      assert.equal(await readFile(join(directory, "src/untracked.ts"), "utf8"), "not in HEAD");
    });

    await t.test("modified contents without changed imports select the owner's checks", async () => {
      await writeFile(join(directory, privateValidation), "export const valid = 3;\n");
      runFixtureGit(directory, hooks, "add", privateValidation);
      runFixtureGit(directory, hooks, "commit", "--quiet", "-m", "test: private behavior");
      const tip = runFixtureGit(directory, hooks, "rev-parse", "HEAD");
      // The pure selector cannot independently disprove a falsely complete empty diff.
      const untrusted = selectAffected({ diff: { base: gitHead, head: tip, complete: true, changes: [] },
        base: side(gitHead), head: side(tip), checks });
      assert.equal(untrusted.status, "complete");
      assert.ok(!ids(untrusted).includes("projects-test"));
      const { selection, provenance } = await selectAffectedFromGit(directory,
        { base: side(gitHead), head: side(tip), checks });
      assert.equal(provenance.status, "complete");
      assert.deepEqual(provenance.diff.changes, [{ kind: "modified", path: privateValidation }]);
      assert.equal(selection.status, "complete");
      assert.equal(selection.scope, "affected");
      assert.ok(ids(selection).includes("projects-test"));
    });

    await t.test("invalid, absent, unrelated and tag object IDs fail closed", async () => {
      const unchanged = await readCommitDiff(directory, gitHead, gitHead);
      assert.equal(unchanged.status, "complete");
      assert.deepEqual(unchanged.diff.changes, []);
      runFixtureGit(directory, hooks, "-c", "tag.gpgSign=false", "tag", "-a", "fixture-tag", "-m", "tag", gitHead);
      const tag = runFixtureGit(directory, hooks, "rev-parse", "refs/tags/fixture-tag");
      for (const [left, right, reason] of [["HEAD", gitHead, "invalid-commit"],
        ["f".repeat(40), gitHead, "git-failed"], [gitHead, gitBase, "unrelated"],
        [tag, gitHead, "invalid-commit"]] as const) {
        const actual = await readCommitDiff(directory, left, right);
        assert.equal(actual.status, "incomplete");
        if (actual.status === "incomplete") assert.equal(actual.reason, reason);
        assert.equal(actual.diff.complete, false);
        assert.deepEqual(actual.diff.changes, []);
      }
      const unavailable = await readCommitDiff(join(directory, "absent"), gitBase, gitHead);
      assert.equal(unavailable.status, "incomplete");
      if (unavailable.status === "incomplete") assert.equal(unavailable.reason, "git-failed");
      const { selection } = await selectAffectedFromGit(directory,
        { base: side("f".repeat(40)), head: side(gitHead), checks });
      assert.equal(selection.status, "incomplete");
      assert.equal(selection.scope, "full");
      assert.equal(selection.mandatoryExitCode, 2);
      assert.ok(selection.gaps.some(gap => gap.code === "affected.diff-incomplete"));
    });

    await t.test("shallow history and partial clone configuration fail closed", async () => {
      const shallow = join(shallowParent, "clone");
      runFixtureGit(shallowParent, hooks, "clone", "--quiet", "--depth=1", pathToFileURL(directory).href, shallow);
      const result = await readCommitDiff(shallow, gitHead, gitHead);
      assert.equal(result.status, "incomplete");
      if (result.status === "incomplete") assert.equal(result.reason, "shallow");
      runFixtureGit(directory, hooks, "config", "remote.origin.promisor", "true");
      const partial = await readCommitDiff(directory, gitBase, gitHead);
      assert.equal(partial.status, "incomplete");
      if (partial.status === "incomplete") assert.equal(partial.reason, "partial-clone");
      runFixtureGit(directory, hooks, "config", "--unset", "remote.origin.promisor");
    });

    await t.test("foreign config and graft environment do not rewrite advisory history", async () => {
      const tree = runFixtureGit(directory, hooks, "rev-parse", `${gitHead}^{tree}`);
      const unrelated = runFixtureGit(directory, hooks, "commit-tree", tree, "-m", "test: foreign graft");
      const graft = join(shallowParent, "foreign-grafts");
      const config = join(shallowParent, "foreign-config");
      await writeFile(graft, `${gitHead} ${unrelated}\n`);
      await writeFile(config, '[remote "foreign"]\n\tpromisor = true\n');
      // The synthetic graft really would forge ancestry if it reached Git.
      execFileSync("git", ["merge-base", "--is-ancestor", unrelated, gitHead], {
        cwd: directory, stdio: "pipe", env: { ...process.env, GIT_GRAFT_FILE: graft,
          GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      });
      const injected: Record<string, string> = { GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "0",
        GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "remote.foreign.promisor", GIT_CONFIG_VALUE_0: "true",
        GIT_GRAFT_FILE: graft, GIT_NO_REPLACE_OBJECTS: "0" };
      const original = Object.fromEntries(Object.keys(injected).map(key => [key, process.env[key]]));
      Object.assign(process.env, injected);
      try {
        const safe = await readCommitDiff(directory, gitBase, gitHead);
        assert.equal(safe.status, "complete");
        const refused = await readCommitDiff(directory, unrelated, gitHead);
        assert.equal(refused.status, "incomplete");
        if (refused.status === "incomplete") assert.equal(refused.reason, "unrelated");
      } finally {
        for (const [key, value] of Object.entries(original)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    });

    await t.test("graft metadata cannot make unrelated commits appear related", async () => {
      const tree = runFixtureGit(directory, hooks, "rev-parse", `${gitHead}^{tree}`);
      const unrelated = runFixtureGit(directory, hooks, "commit-tree", tree, "-m", "test: unrelated");
      await mkdir(join(directory, ".git", "info"), { recursive: true });
      await writeFile(join(directory, ".git", "info", "grafts"), `${gitHead} ${unrelated}\n`);
      runFixtureGit(directory, hooks, "merge-base", "--is-ancestor", unrelated, gitHead);
      const result = await readCommitDiff(directory, unrelated, gitHead);
      assert.equal(result.status, "incomplete");
      if (result.status === "incomplete") assert.equal(result.reason, "grafts");
      const linked = join(shallowParent, "linked");
      runFixtureGit(directory, hooks, "worktree", "add", "--quiet", "--detach", linked, gitHead);
      const linkedResult = await readCommitDiff(linked, unrelated, gitHead);
      assert.equal(linkedResult.status, "incomplete");
      if (linkedResult.status === "incomplete") assert.equal(linkedResult.reason, "grafts");
    });
  } finally {
    await rm(hooks, { recursive: true, force: true });
    await rm(shallowParent, { recursive: true, force: true });
    await rm(directory, { recursive: true, force: true });
  }
});
