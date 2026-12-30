import { createProjectWriteAuthority } from "../../../src/features/projects/composition/write-authority.ts";
import assert from "node:assert/strict";
import test from "node:test";

import { readProjectHistory } from "../../../src/features/projects/application/use-cases/read-project-history.ts";
import { renameProject } from "../../../src/features/projects/application/use-cases/rename-project.ts";
import type { ProjectHistoryPort } from "../../../src/features/projects/contracts/project-history.ts";
import type { ProjectStorePort } from "../../../src/features/projects/contracts/project-store.ts";
import type { ProjectsPort, ProjectSession } from "../../../src/features/projects/contracts/projects.ts";
import { ProjectHistory, Projects, ProjectSession as ProjectSessionContract, ProjectStore } from "../../../src/features/projects/composition/projects.contracts.ts";
import { createProjectStoreFake } from "./project-store-fake.ts";

const authorized = Object.freeze({
  readableProjectIds: Object.freeze(["p1", "missing"]),
  writeAuthority: createProjectWriteAuthority(Object.freeze(["p1", "missing"])).authority,
});
const readOnly = Object.freeze({
  readableProjectIds: Object.freeze(["p1"]),
  writeAuthority: createProjectWriteAuthority(Object.freeze([])).authority,
});
const privateSession = Object.freeze({
  readableProjectIds: Object.freeze([]),
  writeAuthority: createProjectWriteAuthority(Object.freeze([])).authority,
});
const freshOptions = () => ({ signal: new AbortController().signal });

function ports(store: ProjectStorePort, session: ProjectSession = authorized): ProjectsPort & ProjectHistoryPort {
  return {
    renameProject: (input, options) => renameProject({ store, session }, { input, options }),
    readHistory: (input, options) => readProjectHistory({ store, session }, { input, options }),
  };
}

test("Projects declares one stable revision for each capability", () => {
  assert.deepEqual([Projects, ProjectStore, ProjectHistory, ProjectSessionContract].map(({ id, revision }) => [id, revision]), [
    ["example/projects/rename", 1],
    ["example/projects/store", 2],
    ["example/projects/history", 1],
    ["example/projects/session", 2],
  ]);
});

test("rename trims the name and returns exactly one confirmed history entry", async () => {
  const { store, calls } = createProjectStoreFake();
  const projects = ports(store);
  const options = freshOptions();

  assert.deepEqual(await projects.renameProject({ projectId: "p1", name: "  Beta  ", expectedRevision: 1 }, options),
    { kind: "applied", revision: 2 });
  const result = await projects.readHistory({ projectId: "p1" }, options);
  assert.deepEqual(result, { kind: "found", projectId: "p1", revision: 2, entries: [
    { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 },
  ] });
  assert.deepEqual(calls, { reads: 1, renames: 1 });
});

test("rename permission is checked before validation or store access", async () => {
  const { store, calls } = createProjectStoreFake();
  const projects = ports(store, readOnly);
  assert.deepEqual(await projects.renameProject({ projectId: "p1", name: "Beta", expectedRevision: 1 }, freshOptions()),
    { kind: "rejected", reason: "forbidden" });
  assert.deepEqual(await projects.renameProject({ projectId: "p1", name: " ", expectedRevision: 1 }, freshOptions()),
    { kind: "rejected", reason: "forbidden" });
  assert.deepEqual(calls, { reads: 0, renames: 0 });
});

test("an invalid name rejects before store access", async () => {
  const { store, calls } = createProjectStoreFake();
  assert.deepEqual(await ports(store).renameProject({ projectId: "p1", name: " \t\n ", expectedRevision: 1 }, freshOptions()),
    { kind: "rejected", reason: "invalid-name" });
  assert.deepEqual(calls, { reads: 0, renames: 0 });
});

test("rename of an authorized unknown project reports not-found", async () => {
  const { store, calls } = createProjectStoreFake();
  assert.deepEqual(await ports(store).renameProject({ projectId: "missing", name: "Beta", expectedRevision: 1 }, freshOptions()),
    { kind: "rejected", reason: "not-found" });
  assert.deepEqual(calls, { reads: 0, renames: 1 });
});

test("equal normalized name with current revision keeps the existing history", async () => {
  const { store } = createProjectStoreFake();
  const projects = ports(store);
  const options = freshOptions();

  assert.deepEqual(await projects.renameProject({ projectId: "p1", name: " Alpha ", expectedRevision: 1 }, options),
    { kind: "unchanged", revision: 1 });
  assert.deepEqual(await projects.readHistory({ projectId: "p1" }, options),
    { kind: "found", projectId: "p1", revision: 1, entries: [] });
});

test("a stale revision conflicts even when the name already matches", async () => {
  const { store } = createProjectStoreFake();
  const projects = ports(store);
  const options = freshOptions();

  assert.deepEqual(await projects.renameProject({ projectId: "p1", name: "Beta", expectedRevision: 1 }, options),
    { kind: "applied", revision: 2 });
  assert.deepEqual(await projects.renameProject({ projectId: "p1", name: " Beta ", expectedRevision: 1 }, options),
    { kind: "rejected", reason: "revision-conflict" });
  assert.deepEqual(await projects.readHistory({ projectId: "p1" }, options),
    { kind: "found", projectId: "p1", revision: 2, entries: [
      { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 },
    ] });
});

test("readHistory checks its own permission before reading the store", async () => {
  const { store, calls } = createProjectStoreFake();
  assert.deepEqual(await ports(store, privateSession).readHistory({ projectId: "p1" }, freshOptions()),
    { kind: "rejected", reason: "forbidden" });
  assert.deepEqual(calls, { reads: 0, renames: 0 });
});

test("readHistory of an authorized unknown project reports not-found", async () => {
  const { store, calls } = createProjectStoreFake();
  assert.deepEqual(await ports(store).readHistory({ projectId: "missing" }, freshOptions()),
    { kind: "rejected", reason: "not-found" });
  assert.deepEqual(calls, { reads: 1, renames: 0 });
});

test("readHistory retains the original request and signal until its response", async () => {
  const { store } = createProjectStoreFake();
  const original = new AbortController();
  const replacement = new AbortController();
  const reason = new Error("original read cancelled");
  const mutableOptions = { signal: original.signal };
  const input = { projectId: "p1" };
  const observed: ProjectStorePort = {
    ...store,
    async read(request, options) {
      const snapshot = await store.read(request, options);
      input.projectId = "other";
      mutableOptions.signal = replacement.signal;
      original.abort(reason);
      return snapshot;
    },
  };
  await assert.rejects(ports(observed).readHistory(input, mutableOptions), error => error === reason);
  assert.equal(replacement.signal.aborted, false);
});

test("readHistory rechecks the captured project ID rather than a mutated input", async () => {
  const { store } = createProjectStoreFake();
  const input = { projectId: "P7" };
  const session: ProjectSession = { readableProjectIds: ["P7"], writeAuthority: createProjectWriteAuthority([]).authority };
  const observed: ProjectStorePort = {
    ...store,
    async read(request, options) {
      options.signal.throwIfAborted();
      input.projectId = "P8";
      return request.projectId === "P7"
        ? { projectId: "P7", name: "Seven", revision: 7, history: [{ projectId: "P7", previousName: "Old seven", name: "Seven", revision: 7 }] }
        : { projectId: "P8", name: "Eight", revision: 8, history: [{ projectId: "P8", previousName: "Old eight", name: "Eight", revision: 8 }] };
    },
  };
  assert.deepEqual(await ports(observed, session).readHistory(input, freshOptions()),
    { kind: "found", projectId: "P7", revision: 7, entries: [{ projectId: "P7", previousName: "Old seven", name: "Seven", revision: 7 }] });
});

test("earlier history stays frozen after a subsequent rename", async () => {
  const { store } = createProjectStoreFake();
  const projects = ports(store);
  const options = freshOptions();
  await projects.renameProject({ projectId: "p1", name: "Beta", expectedRevision: 1 }, options);
  const earlier = await projects.readHistory({ projectId: "p1" }, options);
  assert.equal(earlier.kind, "found");
  assert.ok(Object.isFrozen(earlier));
  assert.ok(Object.isFrozen(earlier.entries));
  assert.ok(Object.isFrozen(earlier.entries[0]));
  await projects.renameProject({ projectId: "p1", name: "Gamma", expectedRevision: 2 }, options);

  assert.deepEqual(earlier, { kind: "found", projectId: "p1", revision: 2, entries: [
    { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 },
  ] });
  assert.deepEqual(await projects.readHistory({ projectId: "p1" }, options), {
    kind: "found", projectId: "p1", revision: 3, entries: [
      { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 },
      { projectId: "p1", previousName: "Beta", name: "Gamma", revision: 3 },
    ],
  });
});

test("pre-commit cancellation preserves the original reason and leaves history unchanged", async () => {
  const controller = new AbortController();
  const reason = new Error("cancelled before commit");
  const { store } = createProjectStoreFake(() => controller.abort(reason));
  const projects = ports(store);
  await assert.rejects(projects.renameProject({ projectId: "p1", name: "Beta", expectedRevision: 1 }, controller),
    (error: unknown) => error === reason);
  assert.deepEqual(await projects.readHistory({ projectId: "p1" }, freshOptions()),
    { kind: "found", projectId: "p1", revision: 1, entries: [] });
});

test("a late abort preserves the committed result", async () => {
  const controller = new AbortController();
  const { store } = createProjectStoreFake();
  const abortAfterCommit: ProjectStorePort = {
    read: store.read,
    renameProject: async (input, options, authority) => {
      const committed = await store.renameProject(input, options, authority);
      controller.abort(new Error("cancelled after commit"));
      return committed;
    },
  };
  const projects = ports(abortAfterCommit);

  assert.deepEqual(await projects.renameProject({ projectId: "p1", name: "Beta", expectedRevision: 1 }, controller),
    { kind: "applied", revision: 2 });
  assert.equal(controller.signal.aborted, true);
  assert.deepEqual(await projects.readHistory({ projectId: "p1" }, freshOptions()),
    { kind: "found", projectId: "p1", revision: 2, entries: [
      { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 },
    ] });
});

test("technical store failures reject with their original reason", async () => {
  const reason = new Error("store unavailable");
  const projects = ports({
    read: async () => { throw reason; },
    renameProject: async () => { throw reason; },
  });

  await assert.rejects(projects.renameProject({ projectId: "p1", name: "Beta", expectedRevision: 1 }, freshOptions()),
    (error: unknown) => error === reason);
  await assert.rejects(projects.readHistory({ projectId: "p1" }, freshOptions()), (error: unknown) => error === reason);
});
