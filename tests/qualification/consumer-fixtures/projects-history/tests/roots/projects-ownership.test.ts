import { createProjectWriteAuthority } from "../../src/features/projects/composition/write-authority.ts";
import assert from "node:assert/strict";
import { access, open, type FileHandle } from "node:fs/promises";
import test from "node:test";

import { assemblyFor, entriesOf, group, implement, wrapEntry } from "@get-modular/assembly";
import { checkWiring } from "@get-modular/conformance";
import { createScope, scoped } from "@get-modular/resources";

import { openProjectsFile } from "../../src/composition/open-projects.ts";
import { composeProjectsBorrowed } from "../../src/composition/projects-borrowed.root.ts";
import type { ProjectsFileCapabilities } from "../../src/composition/projects-file.root.ts";
import { historyModule } from "../../src/features/history/composition/history.module.ts";
import { ProjectSession, ProjectStore, type ProjectsCapabilities } from "../../src/features/projects/composition/projects.contracts.ts";
import { projectsGroup } from "../../src/features/projects/composition/projects.group.ts";
import { projectSessionInput, projectStoreInput } from "../../src/features/projects/composition/projects.inputs.ts";
import { renameModule } from "../../src/features/projects/composition/rename.module.ts";
import type { ProjectStorePort } from "../../src/features/projects/contracts/project-store.ts";
import { nodeProjectStoreFiles } from "../../src/features/projects/adapters/outbound/store-file/node-project-store-files.ts";
import { openFileProjectStore } from "../../src/features/projects/adapters/outbound/store-file/open-file-project-store.ts";
import type { ProjectStoreFiles } from "../../src/features/projects/adapters/outbound/store-file/project-store-files.ts";
import { projectStoreFileDeclaration } from "../../src/features/store-file/composition/project-store-file.declaration.ts";
import { projectStoreFileModule } from "../../src/features/store-file/composition/project-store-file.module.ts";
import type { StoreFileCapabilities } from "../../src/features/store-file/composition/store-file.contracts.ts";

const ids = Object.freeze(["p1"]);
const writer = Object.freeze({ readableProjectIds: ids, writeAuthority: createProjectWriteAuthority(ids).authority });
const reader = Object.freeze({ readableProjectIds: ids, writeAuthority: createProjectWriteAuthority(Object.freeze([])).authority });
const inputs = { session: { [ProjectSession.id]: writer } };
const seed = Object.freeze({ projectId: "p1", name: "Alpha", revision: 1, history: Object.freeze([]) });
const query = { projectId: "p1" };
const rename = { projectId: "p1", name: "Beta", expectedRevision: 1 };

function prepareOwned(store = projectStoreFileModule, projects = renameModule, history = historyModule) {
  return assemblyFor<ProjectsFileCapabilities>().prepare({
    profileId: "example/projects-file",
    modules: [group("projects", [projects]), group("history", [history]), group("store-file", [store])],
    roots: { projects, history },
    inputs: { session: projectSessionInput },
  });
}

test("file scope preflight rejects missing, control and actively closing scopes before any factory", { timeout: 10000 }, async () => {
  const calls: string[] = [];
  const store = wrapEntry(projectStoreFileModule, factory => (dependencies, context) => {
    calls.push("store");
    return factory(dependencies, context);
  });
  const projects = wrapEntry(renameModule, factory => (dependencies, context) => {
    calls.push("projects");
    return factory(dependencies, context);
  });
  const history = wrapEntry(historyModule, factory => (dependencies, context) => {
    calls.push("history");
    return factory(dependencies, context);
  });
  const preparation = await prepareOwned(store, projects, history);
  assert.equal(preparation.status, "prepared");

  const valid = createScope({ name: "valid-file" });
  const closing = createScope({ name: "closing-file" });
  const cleanupStarted = Promise.withResolvers<void>();
  const releaseClosing = Promise.withResolvers<void>();
  await closing.resources.setup({
    name: "held-close",
    setup: () => undefined,
    cleanup: async () => {
      cleanupStarted.resolve();
      await releaseClosing.promise;
    },
  });
  const closingFlight = closing.control.close();
  try {
    await cleanupStarted.promise;
    for (const options of [{ inputs }, { inputs, scope: valid.control }, { inputs, scope: closing.resources }]) {
      // Cross the typed boundary deliberately so the run must validate its input in JavaScript.
      const outcome: unknown = await Reflect.apply(preparation.prepared.run, preparation.prepared, [options]);
      assert.ok(outcome && typeof outcome === "object" && "status" in outcome &&
        "phase" in outcome && "code" in outcome && "created" in outcome);
      assert.equal(outcome.status, "failed");
      assert.equal(outcome.phase, "context");
      assert.equal(outcome.code, "assembly.run.invalid-context");
      assert.deepEqual(outcome.created, []);
      assert.deepEqual(calls, []);
    }
    const opened = await preparation.prepared.run({ inputs, scope: valid.resources });
    assert.equal(opened.status, "succeeded");
    assert.deepEqual(calls, ["store", "projects", "history"]);
  } finally {
    releaseClosing.resolve();
    assert.deepEqual(await closingFlight, { complete: true, settled: true, debts: [] });
    assert.deepEqual(await valid.control.close(), { complete: true, settled: true, debts: [] });
  }
});

test("cancelling a file attempt retains its acquired store until the factory settles", { timeout: 10000 }, async () => {
  const controller = new AbortController();
  const reason = new Error("stop held file construction");
  const factoryHeld = Promise.withResolvers<unknown>();
  const releaseFactory = Promise.withResolvers<void>();
  const store = wrapEntry(projectStoreFileModule, factory => async (dependencies, context) => {
    const product = await factory(dependencies, context);
    factoryHeld.resolve(product);
    await releaseFactory.promise;
    return product;
  });
  const preparation = await prepareOwned(store);
  assert.equal(preparation.status, "prepared");
  let finished = false;
  const opening = openProjectsFile(preparation.prepared, writer, controller.signal).then(result => {
    finished = true;
    return result;
  });
  try {
    const product = await factoryHeld.promise;
    assert.ok(product && typeof product === "object" && "instance" in product &&
      product.instance && typeof product.instance === "object" && "read" in product.instance);
    const read = product.instance.read;
    assert.ok(typeof read === "function");
    const options = new AbortController();
    const readHeld = () => Reflect.apply(read, undefined, [query, options]);

    controller.abort(reason);
    assert.deepEqual(await readHeld(), seed);
    assert.equal(finished, false);
    releaseFactory.resolve();
    const result = await opening;
    assert.equal(result.status, "not-opened");
    assert.equal(result.outcome.status, "cancelled");
    assert.strictEqual(result.outcome.reason, reason);
    assert.deepEqual(result.outcome.created.map(({ implementationId }) => implementationId), [
      "example/projects/store-file/default",
    ]);
    assert.deepEqual(result.cleanup, { complete: true, settled: true, debts: [] });
    await assert.rejects(readHeld, { message: "Projects file store is closed" });
  } finally {
    releaseFactory.resolve();
    const result = await opening;
    if (result.status === "opened") await result.control.close();
    else await result.cleanupFlight;
  }
});

test("an abandoned cleanup wait retains the original file cleanup flight and control", { timeout: 10000 }, async context => {
  const cleanupStarted = Promise.withResolvers<void>();
  const releaseCleanup = Promise.withResolvers<void>();
  const cause = new Error("refuse after file acquisition");
  let cleanupCalls = 0;
  let port: ProjectStorePort | undefined;
  const store = implement<StoreFileCapabilities>()(
    projectStoreFileDeclaration,
    async (_dependencies, { resources }) => {
      const owned = await resources.setup({
        name: "project-store-file",
        setup: ({ signal }) => openFileProjectStore(seed, signal),
        cleanup: async (value) => {
          cleanupCalls += 1;
          cleanupStarted.resolve();
          await releaseCleanup.promise;
          await value.close();
        },
      });
      port = owned.port;
      return { instance: { read: owned.port.read }, capabilities: { [ProjectStore.id]: owned.port } };
    },
    scoped,
  );
  const rejected = wrapEntry(historyModule, () => () => { throw cause; });
  const preparation = await prepareOwned(store, renameModule, rejected);
  assert.equal(preparation.status, "prepared");
  const abandon = new AbortController();
  const options = new AbortController();
  const opening = openProjectsFile(preparation.prepared, writer, options.signal, abandon.signal);
  try {
    await cleanupStarted.promise;
    abandon.abort(new Error("stop waiting"));
    const result = await opening;
    assert.equal(result.status, "not-opened");
    assert.equal(result.outcome.status, "failed");
    assert.equal(result.outcome.phase, "factory");
    assert.equal(result.outcome.code, "assembly.run.factory-threw");
    assert.equal(result.outcome.implementationId, "example/history/tab/default");
    assert.strictEqual(result.outcome.cause, cause);
    assert.deepEqual(result.cleanup, {
      complete: false, settled: false,
      debts: [{ path: ["projects-file-run", "example/projects/store-file/default", "project-store-file"], state: "pending" }],
    });
    const acquiredPort = port;
    assert.ok(result.control && result.cleanupFlight && acquiredPort);
    assert.deepEqual(await acquiredPort.read(query, options), seed);
    assert.equal(cleanupCalls, 1);
    releaseCleanup.resolve();
    const finalReport = await result.cleanupFlight;
    assert.deepEqual(finalReport, { complete: true, settled: true, debts: [] });
    assert.strictEqual(await result.control.close(), finalReport);
    assert.equal(cleanupCalls, 1);
    context.diagnostic(JSON.stringify({
      profileId: "example/projects-file",
      implementationId: result.outcome.implementationId,
      phase: result.outcome.phase,
      code: result.outcome.code,
      cleanup: { owner: "projects-file-run", observation: "pending", complete: finalReport.complete },
    }));
    await assert.rejects(() => acquiredPort.read(query, options), { message: "Projects file store is closed" });
  } finally {
    releaseCleanup.resolve();
    const result = await opening;
    if (result.status === "opened") await result.control.close();
    else await result.cleanupFlight;
  }
});

test("closing two borrowing runs leaves their single external file owner untouched", { timeout: 10000 }, async () => {
  const preparation = await composeProjectsBorrowed(assemblyFor<ProjectsCapabilities>());
  assert.equal(preparation.status, "prepared");
  checkWiring(preparation.composition, [{
    providers: {
      "example/projects/store": "example/projects/store-input/borrowed",
      "example/projects/session": "example/projects/session/input",
      "example/projects/rename": "example/projects/rename/default",
      "example/projects/history": "example/projects/rename/default",
    },
    roots: ["example/projects/rename/default"],
    rows: [],
  }], {
    declarations: [
      ...entriesOf([projectsGroup]).map(entry => entry.declaration),
      projectSessionInput.declaration, projectStoreInput.declaration,
    ],
  });
  const firstScope = createScope({ name: "first-borrowing-run" });
  const secondScope = createScope({ name: "second-borrowing-run" });
  const options = new AbortController();
  const handles: FileHandle[] = [];
  let directory = "";
  let acquisitions = 0;
  let removals = 0;
  const files: ProjectStoreFiles = {
    ...nodeProjectStoreFiles,
    createDirectory: async () => {
      directory = await nodeProjectStoreFiles.createDirectory();
      acquisitions += 1;
      return directory;
    },
    openExclusive: async (path) => {
      const handle = await open(path, "wx", 0o600);
      handles.push(handle);
      return {
        write: (contents, signal) => handle.writeFile(contents, { encoding: "utf8", signal }),
        [Symbol.asyncDispose]: () => handle.close(),
      };
    },
    removeDirectory: async (path) => {
      await nodeProjectStoreFiles.removeDirectory(path);
      removals += 1;
    },
  };
  const owned = await openFileProjectStore(seed, options.signal, files);
  try {
    const store = { [ProjectStore.id]: owned.port };
    const first = await preparation.prepared.run({ inputs: { ...inputs, store }, scope: firstScope.resources });
    assert.equal(first.status, "succeeded");
    const second = await preparation.prepared.run({
      inputs: { session: { [ProjectSession.id]: reader }, store }, scope: secondScope.resources,
    });
    assert.equal(second.status, "succeeded");
    for (const outcome of [first, second]) {
      assert.deepEqual(outcome.created.map(({ implementationId }) => implementationId), ["example/projects/rename/default"]);
    }
    assert.deepEqual(await first.roots.projects.renameProject(rename, options), { kind: "applied", revision: 2 });
    assert.deepEqual(handles.map(({ fd }) => fd), [-1, -1]);
    assert.deepEqual(await firstScope.control.close(), { complete: true, settled: true, debts: [] });
    assert.deepEqual(await second.roots.projects.renameProject(rename, options), { kind: "rejected", reason: "forbidden" });
    assert.deepEqual(await second.roots.projects.readHistory(query, options), {
      kind: "found", projectId: "p1", revision: 2,
      entries: [{ projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 }],
    });
    assert.deepEqual(await secondScope.control.close(), { complete: true, settled: true, debts: [] });
    assert.equal(acquisitions, 1);
    assert.equal(removals, 0);
    assert.equal((await owned.port.read(query, options))?.revision, 2);
  } finally {
    await firstScope.control.close();
    await secondScope.control.close();
    await owned.close();
  }
  assert.equal(removals, 1);
  await assert.rejects(access(directory), { code: "ENOENT" });
  await assert.rejects(owned.port.read(query, options), { message: "Projects file store is closed" });
});
