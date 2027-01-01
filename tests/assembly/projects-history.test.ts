import { createProjectWriteAuthority } from "../qualification/consumer-fixtures/projects-history/src/features/projects/composition/write-authority.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { assemblyFor, group, wrapEntry } from "@get-modular/assembly";

import "../qualification/consumer-fixtures/projects-history/tests/features/projects/projects.test.ts";
import "../qualification/consumer-fixtures/projects-history/tests/features/projects/write-revocation.test.ts";
import "../qualification/consumer-fixtures/projects-history/tests/roots/projects-ownership.test.ts";
import "../qualification/consumer-fixtures/projects-history/tests/features/projects/project-store-contract.test.ts";
import "../qualification/consumer-fixtures/projects-history/tests/roots/projects-admission-types.ts";
import "../qualification/consumer-fixtures/projects-history/tests/roots/projects-provider-comparison.test.ts";
import "../qualification/consumer-fixtures/projects-history/tests/features/projects/project-store-file.test.ts";
import "../qualification/consumer-fixtures/projects-history/tests/features/projects/project-store-reopen.test.ts";
import "../qualification/consumer-fixtures/projects-history/tests/roots/projects-layout.test.ts";
import "../qualification/consumer-fixtures/projects-history/tests/roots/projects-roots.test.ts";
import "../qualification/consumer-fixtures/projects-history/tests/roots/projects-add-feature.test.ts";
import {
  composeProjectsMemory, type ProjectsMemoryCapabilities,
} from "../qualification/consumer-fixtures/projects-history/src/composition/projects-memory.root.ts";
import {
  ProjectSession,
} from "../qualification/consumer-fixtures/projects-history/src/features/projects/composition/projects.contracts.ts";
import {
  projectSessionInput,
} from "../qualification/consumer-fixtures/projects-history/src/features/projects/composition/projects.inputs.ts";
import {
  renameModule,
} from "../qualification/consumer-fixtures/projects-history/src/features/projects/composition/rename.module.ts";
import {
  createMemoryProjectStore,
} from "../qualification/consumer-fixtures/projects-history/src/features/projects/adapters/outbound/store-memory/create-memory-project-store.ts";
import {
  projectStoreMemoryModule,
} from "../qualification/consumer-fixtures/projects-history/src/features/store-memory/composition/project-store-memory.module.ts";

const readableProjectIds = Object.freeze(["p1"]);
const writer = Object.freeze({ readableProjectIds, writeAuthority: createProjectWriteAuthority(["p1"]).authority });
const reader = Object.freeze({ readableProjectIds, writeAuthority: createProjectWriteAuthority([]).authority });

test("one prepared memory root gives each run its own state and borrowed session", async () => {
  const preparation = await composeProjectsMemory(assemblyFor<ProjectsMemoryCapabilities>());
  assert.equal(preparation.status, "prepared");
  const [first, second] = await Promise.all([
    preparation.prepared.run({ inputs: { session: { [ProjectSession.id]: writer } } }),
    preparation.prepared.run({ inputs: { session: { [ProjectSession.id]: reader } } }),
  ]);
  assert.equal(first.status, "succeeded");
  assert.equal(second.status, "succeeded");
  assert.deepEqual(first.created.map(({ implementationId }) => implementationId), [
    "example/projects/store-memory/default", "example/projects/rename/default", "example/history/tab/default",
  ]);

  const options = { signal: new AbortController().signal };
  assert.deepEqual(await first.roots.projects.renameProject({ projectId: "p1", name: "  Beta  ", expectedRevision: 1 }, options),
    { kind: "applied", revision: 2 });
  assert.deepEqual(await first.roots.projects.readHistory({ projectId: "p1" }, options), {
    kind: "found", projectId: "p1", revision: 2, entries: [
      { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 },
    ],
  });
  assert.deepEqual(await second.roots.projects.renameProject({ projectId: "p1", name: "Beta", expectedRevision: 1 }, options),
    { kind: "rejected", reason: "forbidden" });
  assert.deepEqual(await second.roots.projects.readHistory({ projectId: "p1" }, options),
    { kind: "found", projectId: "p1", revision: 1, entries: [] });
});

test("missing session fails before either memory-root factory is called", async () => {
  const calls: string[] = [];
  const observedStore = wrapEntry(projectStoreMemoryModule, (factory) => (dependencies, context) => {
    calls.push("store");
    return factory(dependencies, context);
  });
  const observedRename = wrapEntry(renameModule, (factory) => (dependencies, context) => {
    calls.push("rename");
    return factory(dependencies, context);
  });
  const preparation = await assemblyFor<ProjectsMemoryCapabilities>().prepare({
    profileId: "example/projects-memory",
    modules: [group("projects", [observedRename]), group("store-memory", [observedStore])],
    roots: { projects: observedRename },
    inputs: { session: projectSessionInput },
  });
  assert.equal(preparation.status, "prepared");

  // Cross the typed call boundary to exercise runtime admission for an invalid input.
  const outcome: unknown = await Reflect.apply(preparation.prepared.run, preparation.prepared, [{ inputs: {} }]);
  assert.ok(outcome && typeof outcome === "object" && "status" in outcome && "phase" in outcome &&
    "code" in outcome && "created" in outcome);
  assert.equal(outcome.status, "failed");
  assert.equal(outcome.phase, "inputs");
  assert.equal(outcome.code, "assembly.run.invalid-inputs");
  assert.deepEqual(outcome.created, []);
  assert.deepEqual(calls, []);

  const admitted = await preparation.prepared.run({ inputs: { session: { [ProjectSession.id]: writer } } });
  assert.equal(admitted.status, "succeeded");
  assert.deepEqual(calls, ["store", "rename"]);
});

test("the memory store copies its seed and supplies frozen snapshots", async () => {
  const entry = { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 };
  const seed = { projectId: "p1", name: "Beta", revision: 2, history: [entry] };
  const store = createMemoryProjectStore(seed);
  const options = { signal: new AbortController().signal };
  seed.name = "outside";
  entry.name = "outside";
  seed.history.push({ projectId: "p1", previousName: "Beta", name: "outside", revision: 3 });

  const snapshot = await store.read({ projectId: "p1" }, options);
  assert.ok(snapshot);
  assert.deepEqual(snapshot, { projectId: "p1", name: "Beta", revision: 2, history: [
    { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 },
  ] });
  assert.ok(Object.isFrozen(snapshot));
  assert.ok(Object.isFrozen(snapshot.history));
  assert.ok(Object.isFrozen(snapshot.history[0]));
  assert.notEqual(await store.read({ projectId: "p1" }, options), snapshot);
  assert.equal(await store.read({ projectId: "absent" }, options), null);
});

test("the memory store serializes competing rename requests and checks revision before name", async () => {
  const store = createMemoryProjectStore();
  const options = { signal: new AbortController().signal };

  assert.deepEqual(await Promise.all([
    store.renameProject({ projectId: "p1", name: "Beta", expectedRevision: 1 }, options, writer.writeAuthority),
    store.renameProject({ projectId: "p1", name: "Beta", expectedRevision: 1 }, options, writer.writeAuthority),
  ]), [
    { kind: "applied", revision: 2 },
    { kind: "rejected", reason: "revision-conflict" },
  ]);
  assert.deepEqual(await store.renameProject({ projectId: "p1", name: "Beta", expectedRevision: 2 }, options, writer.writeAuthority),
    { kind: "unchanged", revision: 2 });
  assert.deepEqual(await store.read({ projectId: "p1" }, options), {
    projectId: "p1", name: "Beta", revision: 2, history: [
      { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 },
    ],
  });
});

test("cancelling an admitted queued request releases its turn without writing history", async () => {
  const store = createMemoryProjectStore();
  const options = { signal: new AbortController().signal };
  const cancelQueued = new AbortController();
  const reason = new Error("queued rename cancelled");

  const first = store.renameProject({ projectId: "p1", name: "Beta", expectedRevision: 1 }, options, writer.writeAuthority);
  const queued = store.renameProject({ projectId: "p1", name: "Cancelled", expectedRevision: 2 }, cancelQueued, writer.writeAuthority);
  const cancelled = assert.rejects(queued, (error: unknown) => error === reason);
  const next = store.renameProject({ projectId: "p1", name: "Gamma", expectedRevision: 2 }, options, writer.writeAuthority);
  cancelQueued.abort(reason);

  assert.deepEqual(await Promise.all([first, cancelled, next]), [
    { kind: "applied", revision: 2 }, undefined, { kind: "applied", revision: 3 },
  ]);
  assert.deepEqual(await store.read({ projectId: "p1" }, options), {
    projectId: "p1", name: "Gamma", revision: 3, history: [
      { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 },
      { projectId: "p1", previousName: "Beta", name: "Gamma", revision: 3 },
    ],
  });
});
