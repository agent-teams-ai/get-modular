import { createProjectWriteAuthority } from "../../src/features/projects/composition/write-authority.ts";
import assert from "node:assert/strict";
import test from "node:test";

import { assemblyFor, entriesOf, group, wrapEntry, type AnyEntry } from "@get-modular/assembly";
import { checkWiring, type WiringOracle } from "@get-modular/conformance";
import { createScope } from "@get-modular/resources";

import type { ProjectsMemoryCapabilities } from "../../src/composition/projects-memory.root.ts";
import type { StoreFileCapabilities } from "../../src/features/store-file/composition/store-file.contracts.ts";
import { historyGroup } from "../../src/features/history/composition/history.group.ts";
import { historyModule } from "../../src/features/history/composition/history.module.ts";
import { ProjectSession } from "../../src/features/projects/composition/projects.contracts.ts";
import { projectsGroup } from "../../src/features/projects/composition/projects.group.ts";
import { projectSessionInput } from "../../src/features/projects/composition/projects.inputs.ts";
import { renameModule } from "../../src/features/projects/composition/rename.module.ts";
import { projectStoreFileModule } from "../../src/features/store-file/composition/project-store-file.module.ts";
import { storeFileGroup } from "../../src/features/store-file/composition/store-file.group.ts";
import { projectStoreMemoryModule } from "../../src/features/store-memory/composition/project-store-memory.module.ts";
import { storeMemoryGroup } from "../../src/features/store-memory/composition/store-memory.group.ts";

interface ComparisonCapabilities extends ProjectsMemoryCapabilities, StoreFileCapabilities {}

const api = assemblyFor<ComparisonCapabilities>();
const memoryId = "example/projects/store-memory/default";
const fileId = "example/projects/store-file/default";
const groups = [projectsGroup, historyGroup, storeMemoryGroup, storeFileGroup] as const;
const roots = { projects: renameModule, history: historyModule, memoryStore: projectStoreMemoryModule, fileStore: projectStoreFileModule };
const sessionEntry = { session: projectSessionInput };
const projectIds = Object.freeze(["p1"]);
const value = Object.freeze({ readableProjectIds: projectIds, writeAuthority: createProjectWriteAuthority(projectIds).authority });
const validInputs = { session: { [ProjectSession.id]: value } };
const complete = { complete: true, settled: true, debts: [] };
const query = { projectId: "p1" };
const original = { projectId: "p1", name: "Alpha", revision: 1, history: [] };
const renamed = { projectId: "p1", name: "Beta", revision: 2, history: [
  { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 },
] };

function row(id: string) {
  return { consumerImplementationId: "example/projects/rename/default", slotId: "store", providerImplementationIds: [id] };
}

function comparison(provider: string) {
  return api.prepare({
    profileId: "example/projects-comparison-test", modules: groups, roots, inputs: sessionEntry, bindings: [row(provider)],
  });
}

function observe<E extends AnyEntry>(entry: E, calls: string[]): E {
  return wrapEntry(entry, (factory) => (dependencies, context) => {
    calls.push(entry.declaration.implementationId);
    return factory(dependencies, context);
  });
}

test("ambiguous and unreachable providers are refused before any factory", async () => {
  const calls: string[] = [];
  const project = observe(renameModule, calls);
  const history = observe(historyModule, calls);
  const probed = {
    profileId: "example/projects-unused-provider-test",
    modules: [
      group("projects", [project]), group("history", [history]),
      group("store-memory", [observe(projectStoreMemoryModule, calls)]),
      group("store-file", [observe(projectStoreFileModule, calls)]),
    ] as const,
    roots: { projects: project, history },
    inputs: sessionEntry,
  };

  const ambiguous = await api.prepare(probed);
  assert.equal(ambiguous.status, "failed");
  assert.equal(ambiguous.error.code, "assembly.prepare.unresolved-binding");
  assert.deepEqual(ambiguous.error.cause, [{
    consumerImplementationId: "example/projects/rename/default", slotId: "store",
    capabilityId: "example/projects/store", cardinality: "required", groupPath: ["projects"],
    candidates: [fileId, memoryId],
  }]);

  const unreachable = await api.prepare({ ...probed, bindings: [row(memoryId)] });
  assert.equal(unreachable.status, "failed");
  assert.equal(unreachable.error.code, "assembly.prepare.core-rejected");
  assert.ok(unreachable.diagnostics.some((diagnostic) =>
    diagnostic.code === "profile.unreachable-selection" &&
    diagnostic.phase === "graph" && diagnostic.coordinate?.implementationId === fileId));
  assert.deepEqual(calls, []);
});

const selectionOracle: WiringOracle = {
  providers: {
    "example/projects/store": ["example/projects/store-file/default", "example/projects/store-memory/default"],
    "example/projects/rename": "example/projects/rename/default",
    "example/projects/history": "example/projects/rename/default",
    "example/projects/session": "example/projects/session/input",
    "example/history/tab": "example/history/tab/default",
  },
  roots: [
    "example/projects/rename/default", "example/history/tab/default",
    "example/projects/store-file/default", "example/projects/store-memory/default",
  ],
};
const memoryRow: WiringOracle = {
  providers: {},
  rows: [{ consumer: "example/projects/rename/default", slot: "store", providers: ["example/projects/store-memory/default"] }],
};
const fileRow: WiringOracle = {
  providers: {},
  rows: [{ consumer: "example/projects/rename/default", slot: "store", providers: ["example/projects/store-file/default"] }],
};

for (const selected of [
  { provider: memoryId, target: "memoryStore", untouched: "fileStore", oracle: memoryRow, wrongProvider: fileId },
  { provider: fileId, target: "fileStore", untouched: "memoryStore", oracle: fileRow, wrongProvider: memoryId },
] as const) {
  test(`two read-only store roots prove the effect occurs only at ${selected.target}`, async () => {
    const prepared = await comparison(selected.provider);
    assert.equal(prepared.status, "prepared");
    const declarations = [...entriesOf(groups).map((entry) => entry.declaration), projectSessionInput.declaration];
    checkWiring(prepared.composition, [selectionOracle, selected.oracle], { declarations });
    const wrongSelection = await comparison(selected.wrongProvider);
    assert.equal(wrongSelection.status, "prepared");
    assert.throws(() => checkWiring(wrongSelection.composition, [selectionOracle, selected.oracle], { declarations }),
      { code: "conformance.wiring.mismatch" });

    const scope = createScope({ name: "projects-comparison" });
    const options = new AbortController();
    try {
      const run = await prepared.prepared.run({ inputs: validInputs, scope: scope.resources, signal: options.signal });
      assert.equal(run.status, "succeeded");
      assert.deepEqual(await run.roots.projects.renameProject({ ...query, name: "Beta", expectedRevision: 1 }, options),
        { kind: "applied", revision: 2 });
      assert.deepEqual(await run.roots[selected.target].read(query, options), renamed);
      assert.deepEqual(await run.roots[selected.untouched].read(query, options), original);
      assert.deepEqual(await run.roots.history.readHistory(query, options), {
        kind: "found", projectId: "p1", revision: 2, entries: renamed.history,
      });
    } finally {
      assert.deepEqual(await scope.control.close(), complete);
    }
  });
}

test("an adversarial session record is refused without reading its getter or starting a factory", async () => {
  const calls: string[] = [];
  const store = observe(projectStoreFileModule, calls);
  const projects = observe(renameModule, calls);
  const preparation = await api.prepare({
    profileId: "example/projects-adversarial-input-test",
    modules: [group("projects", [projects]), group("store-file", [store])],
    roots: { projects },
    inputs: sessionEntry,
  });
  assert.equal(preparation.status, "prepared");
  let getterCalls = 0;
  const untrusted = Object.defineProperty({}, ProjectSession.id, {
    enumerable: true,
    get() {
      getterCalls += 1;
      return value;
    },
  });

  const scope = createScope({ name: "projects-adversarial-input" });
  try {
    const outcome: unknown = await Reflect.apply(preparation.prepared.run, preparation.prepared, [{
      inputs: { session: untrusted }, scope: scope.resources,
    }]);
    assert.ok(outcome && typeof outcome === "object" && "status" in outcome && "phase" in outcome &&
      "code" in outcome && "created" in outcome);
    assert.equal(outcome.status, "failed");
    assert.equal(outcome.phase, "inputs");
    assert.equal(outcome.code, "assembly.run.invalid-inputs");
    assert.deepEqual(outcome.created, []);
    assert.equal(getterCalls, 0);
    assert.deepEqual(calls, []);
  } finally {
    assert.deepEqual(await scope.control.close(), complete);
  }
});
