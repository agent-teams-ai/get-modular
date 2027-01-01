import { createProjectWriteAuthority } from "../../src/features/projects/composition/write-authority.ts";
import assert from "node:assert/strict";
import test from "node:test";

import { assemblyFor, entriesOf, wrapEntry } from "@get-modular/assembly";
import { checkNamespaces, checkWiring, smoke, type WiringOracle } from "@get-modular/conformance";

import { openProjectsFile, openProjectsMemory } from "../../src/composition/open-projects.ts";
import { composeProjectsFile, type ProjectsFileCapabilities } from "../../src/composition/projects-file.root.ts";
import { composeProjectsMemory, type ProjectsMemoryCapabilities } from "../../src/composition/projects-memory.root.ts";
import { historyGroup } from "../../src/features/history/composition/history.group.ts";
import { historyModule } from "../../src/features/history/composition/history.module.ts";
import { ProjectSession } from "../../src/features/projects/composition/projects.contracts.ts";
import { projectsGroup } from "../../src/features/projects/composition/projects.group.ts";
import { projectSessionInput } from "../../src/features/projects/composition/projects.inputs.ts";
import { renameModule } from "../../src/features/projects/composition/rename.module.ts";
import { storeFileGroup } from "../../src/features/store-file/composition/store-file.group.ts";
import { storeMemoryGroup } from "../../src/features/store-memory/composition/store-memory.group.ts";

const ids = Object.freeze(["p1"]);
const session = Object.freeze({ readableProjectIds: ids, writeAuthority: createProjectWriteAuthority(ids).authority });
const writeOnly = Object.freeze({ readableProjectIds: Object.freeze([]), writeAuthority: createProjectWriteAuthority(ids).authority });
const readOnly = Object.freeze({ readableProjectIds: ids, writeAuthority: createProjectWriteAuthority(Object.freeze([])).authority });
const inputs = { session: { [ProjectSession.id]: session } };
const rename = { projectId: "p1", name: "Beta", expectedRevision: 1 };
const query = { projectId: "p1" };
const expectedHistory = {
  kind: "found", projectId: "p1", revision: 2,
  entries: [{ projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 }],
};

const sharedProviders = {
  "example/projects/rename": "example/projects/rename/default",
  "example/projects/history": "example/projects/rename/default",
  "example/projects/session": "example/projects/session/input",
  "example/history/tab": "example/history/tab/default",
};
const rootIds = ["example/projects/rename/default", "example/history/tab/default"];
const memoryOracle: WiringOracle = {
  providers: { ...sharedProviders, "example/projects/store": "example/projects/store-memory/default" },
  roots: rootIds,
  rows: [],
};
const fileOracle: WiringOracle = {
  providers: { ...sharedProviders, "example/projects/store": "example/projects/store-file/default" },
  roots: rootIds,
  rows: [],
};

test("adding History without its Projects contract refuses before any factory", async () => {
  let creations = 0;
  const history = wrapEntry(historyModule, (factory) => (dependencies, context) => {
    creations += 1;
    return factory(dependencies, context);
  });
  const result = await assemblyFor<ProjectsMemoryCapabilities>().prepare({
    profileId: "example/history-without-projects",
    modules: [history],
    roots: { history },
  });
  assert.equal(result.status, "failed");
  assert.equal(result.error.code, "assembly.prepare.unresolved-binding");
  assert.deepEqual(result.error.cause, [{
    consumerImplementationId: "example/history/tab/default", slotId: "history",
    capabilityId: "example/projects/history", cardinality: "required", groupPath: [], candidates: [],
  }]);
  assert.equal(creations, 0);
});

test("memory and file plans satisfy separate literal provider and root oracles", async () => {
  const memory = await composeProjectsMemory(assemblyFor<ProjectsMemoryCapabilities>());
  const file = await composeProjectsFile(assemblyFor<ProjectsFileCapabilities>());
  assert.equal(memory.status, "prepared");
  assert.equal(file.status, "prepared");

  const memoryDeclarations = [
    ...entriesOf([projectsGroup, historyGroup, storeMemoryGroup]).map((entry) => entry.declaration),
    projectSessionInput.declaration,
  ];
  const fileDeclarations = [
    ...entriesOf([projectsGroup, historyGroup, storeFileGroup]).map((entry) => entry.declaration),
    projectSessionInput.declaration,
  ];
  checkNamespaces({ namespace: "example", declarations: memoryDeclarations });
  checkNamespaces({ namespace: "example", declarations: fileDeclarations });
  checkWiring(memory.composition, [memoryOracle], { declarations: memoryDeclarations });
  checkWiring(file.composition, [fileOracle], { declarations: fileDeclarations });
  assert.throws(() => checkWiring(file.composition, [memoryOracle], { declarations: fileDeclarations }),
    { code: "conformance.wiring.mismatch" });
});

test("memory History reads the confirmation and applies its own permission", async () => {
  const preparation = await composeProjectsMemory(assemblyFor<ProjectsMemoryCapabilities>());
  assert.equal(preparation.status, "prepared");
  const options = new AbortController();
  const outcome = await openProjectsMemory(preparation.prepared, session, options.signal);
  assert.equal(outcome.status, "succeeded");
  assert.deepEqual(await outcome.roots.projects.renameProject(rename, options), { kind: "applied", revision: 2 });
  assert.deepEqual(await outcome.roots.history.readHistory(query, options), expectedHistory);
  assert.deepEqual(outcome.created.map(({ implementationId }) => implementationId), [
    "example/projects/store-memory/default", "example/projects/rename/default", "example/history/tab/default",
  ]);

  const denied = await openProjectsMemory(preparation.prepared, writeOnly, options.signal);
  assert.equal(denied.status, "succeeded");
  assert.deepEqual(await denied.roots.history.readHistory(query, options), { kind: "rejected", reason: "forbidden" });
});

test("file History receives the same confirmed result and closing the scope ends access", async (t) => {
  const preparation = await composeProjectsFile(assemblyFor<ProjectsFileCapabilities>());
  assert.equal(preparation.status, "prepared");

  const options = new AbortController();
  const opened = await openProjectsFile(preparation.prepared, session, options.signal);
  assert.equal(opened.status, "opened");
  t.after(() => opened.control.close());
  assert.deepEqual(await opened.roots.projects.renameProject(rename, options), { kind: "applied", revision: 2 });
  assert.deepEqual(await opened.roots.history.readHistory(query, options), expectedHistory);
  assert.deepEqual(await opened.control.close(), { complete: true, settled: true, debts: [] });
  await assert.rejects(opened.roots.history.readHistory(query, options), { message: "Projects file store is closed" });

  const denied = await openProjectsFile(preparation.prepared, readOnly, options.signal);
  assert.equal(denied.status, "opened");
  t.after(() => denied.control.close());
  assert.deepEqual(await denied.roots.projects.renameProject(rename, options), { kind: "rejected", reason: "forbidden" });
  assert.deepEqual(await denied.roots.history.readHistory(query, options),
    { kind: "found", projectId: "p1", revision: 1, entries: [] });
  assert.deepEqual(await denied.control.close(), { complete: true, settled: true, debts: [] });
});

test("a cancelled file construction closes its unsuccessful attempt", async () => {
  const preparation = await composeProjectsFile(assemblyFor<ProjectsFileCapabilities>());
  assert.equal(preparation.status, "prepared");
  const controller = new AbortController();
  const reason = new Error("cancel before construction");
  controller.abort(reason);
  const attempt = await openProjectsFile(preparation.prepared, session, controller.signal);
  assert.equal(attempt.status, "not-opened");
  assert.deepEqual(attempt.outcome, { status: "cancelled", reason, created: [] });
  assert.deepEqual(attempt.cleanup, { complete: true, settled: true, debts: [] });
});

test("canonical history is available in a profile without the History view", async () => {
  const preparation = await assemblyFor<ProjectsMemoryCapabilities>().prepare({
    profileId: "example/projects-memory-without-history-view",
    modules: [projectsGroup, storeMemoryGroup],
    roots: { projects: renameModule },
    inputs: { session: projectSessionInput },
  });
  assert.equal(preparation.status, "prepared");
  const options = new AbortController();
  const run = await preparation.prepared.run({ inputs, signal: options.signal });
  assert.equal(run.status, "succeeded");
  assert.deepEqual(await run.roots.projects.renameProject(rename, options), { kind: "applied", revision: 2 });
  assert.deepEqual(await run.roots.projects.readHistory(query, options), expectedHistory);
});

test("both exact roots pass genuine Promise failure and abort smoke", async () => {
  const memory = await smoke({
    api: assemblyFor<ProjectsMemoryCapabilities>(), compose: composeProjectsMemory, inputs,
  });
  const file = await smoke({
    api: assemblyFor<ProjectsFileCapabilities>(), compose: composeProjectsFile, inputs,
  });
  assert.equal(memory.length, 7);
  assert.equal(file.length, 7);
  assert.ok(memory.every((step) => step.report.complete && step.report.debts.length === 0));
  assert.ok(file.every((step) => step.report.complete && step.report.debts.length === 0));
});
