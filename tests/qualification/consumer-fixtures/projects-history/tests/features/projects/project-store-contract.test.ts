import { createProjectWriteAuthority } from "../../../src/features/projects/composition/write-authority.ts";
import assert from "node:assert/strict";
import test from "node:test";

import { declareModule } from "@get-modular/assembly";
import { contractSuite, isolate, runContractSuite, type ContractSubject } from "@get-modular/conformance";

import { ProjectStore } from "../../../src/features/projects/composition/projects.contracts.ts";
import { projectStoreFileModule } from "../../../src/features/store-file/composition/project-store-file.module.ts";
import { projectStoreMemoryModule } from "../../../src/features/store-memory/composition/project-store-memory.module.ts";
import { createProjectStoreFake } from "./project-store-fake.ts";

const authority = createProjectWriteAuthority(["p1", "absent"]).authority;
const request = { projectId: "p1", name: "Beta", expectedRevision: 1 };
const seed = { projectId: "p1", name: "Alpha", revision: 1, history: [] };
const query = { projectId: "p1" };

const suite = contractSuite(ProjectStore, {
  "reads a detached immutable snapshot": async (store, { signal }) => {
    const initial = await store.read(query, { signal });
    assert.deepEqual(initial, seed);
    assert.ok(Object.isFrozen(initial));
    assert.ok(Object.isFrozen(initial?.history));

    assert.deepEqual(await store.renameProject(request, { signal }, authority), { kind: "applied", revision: 2 });
    assert.deepEqual(initial, seed);
    const renamed = await store.read(query, { signal });
    assert.deepEqual(renamed, { projectId: "p1", name: "Beta", revision: 2, history: [
      { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 },
    ] });
    assert.ok(Object.isFrozen(renamed?.history[0]));
  },
  "reports absence for reads and writes": async (store, { signal }) => {
    assert.equal(await store.read({ projectId: "absent" }, { signal }), null);
    assert.deepEqual(await store.renameProject({ ...request, projectId: "absent" }, { signal }, authority),
      { kind: "rejected", reason: "not-found" });
    assert.deepEqual(await store.read(query, { signal }), seed);
  },
  "checks the revision before treating the name as unchanged": async (store, { signal }) => {
    assert.deepEqual(await store.renameProject({ ...request, name: "Alpha", expectedRevision: 0 }, { signal }, authority),
      { kind: "rejected", reason: "revision-conflict" });
    assert.deepEqual(await store.renameProject({ ...request, name: "Alpha" }, { signal }, authority),
      { kind: "unchanged", revision: 1 });
    assert.deepEqual(await store.read(query, { signal }), seed);
  },
  "admits one commit when two requests start from the same revision": async (store, { signal }) => {
    const start = Promise.withResolvers<void>();
    const candidates = ["Beta", "Gamma"] as const;
    const attempts = candidates.map((name) => start.promise.then(() => store.renameProject({ ...request, name }, { signal }, authority)));
    start.resolve();

    const results = await Promise.all(attempts);
    const winner = candidates[results.findIndex(({ kind }) => kind === "applied")];
    assert.ok(winner);
    assert.equal(results.filter(({ kind }) => kind === "applied").length, 1);
    assert.deepEqual(results.find(({ kind }) => kind === "applied"), { kind: "applied", revision: 2 });
    assert.deepEqual(results.find(({ kind }) => kind === "rejected"), { kind: "rejected", reason: "revision-conflict" });
    assert.deepEqual(await store.read(query, { signal }), { projectId: "p1", name: winner, revision: 2, history: [
      { projectId: "p1", previousName: "Alpha", name: winner, revision: 2 },
    ] });
  },
  "preserves the cancellation reason and does not commit": async (store, { signal }) => {
    const reason = new Error("cancel before store operation");
    const options = { signal: AbortSignal.abort(reason) };

    await assert.rejects(store.read(query, options), (error: unknown) => error === reason);
    await assert.rejects(store.renameProject(request, options, authority), (error: unknown) => error === reason);
    assert.deepEqual(await store.read(query, { signal }), seed);
  },
});

const fakeDeclaration = declareModule({
  moduleId: "example/projects/store-fake",
  implementationId: "example/projects/store-fake/default",
  owner: { authority: "example", path: ["projects"] },
  provides: [ProjectStore.provide()],
  slots: [],
});

const subjects: readonly ContractSubject<typeof ProjectStore>[] = [
  { name: "ProjectStore fake", declaration: fakeDeclaration, create: () => createProjectStoreFake().store },
  {
    name: "ProjectStore memory",
    declaration: projectStoreMemoryModule.declaration,
    create: async ({ resources, signal }) => {
      const isolated = await isolate(projectStoreMemoryModule, { dependencies: {}, within: resources, signal });
      return isolated.capabilities[ProjectStore.id];
    },
  },
  {
    name: "ProjectStore file",
    declaration: projectStoreFileModule.declaration,
    create: async ({ resources, signal }) => {
      const isolated = await isolate(projectStoreFileModule, { dependencies: {}, within: resources, signal });
      return isolated.capabilities[ProjectStore.id];
    },
  },
];
for (const subject of subjects) runContractSuite(suite, subject, test);
