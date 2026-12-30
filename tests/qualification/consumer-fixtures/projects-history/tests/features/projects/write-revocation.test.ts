import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import test from "node:test";
import { renameProject } from "../../../src/features/projects/application/use-cases/rename-project.ts";
import { createMemoryProjectStore } from "../../../src/features/projects/adapters/outbound/store-memory/create-memory-project-store.ts";
import { nodeProjectStoreFiles } from "../../../src/features/projects/adapters/outbound/store-file/node-project-store-files.ts";
import { openFileProjectStore } from "../../../src/features/projects/adapters/outbound/store-file/open-file-project-store.ts";
import { createProjectWriteAuthority } from "../../../src/features/projects/composition/write-authority.ts";

const seed = { projectId: "p1", name: "Alpha", revision: 1, history: [] };
const input = { projectId: "p1", name: "Beta", expectedRevision: 1 };
const options = { signal: new AbortController().signal };
const denied = { kind: "rejected", reason: "forbidden" };

test("negative control exposes a missing commit authorization despite the entry check", async () => {
  const store = createMemoryProjectStore(seed);
  const owner = createProjectWriteAuthority(["p1"]);
  const bypass = { ...owner.authority, commit: async <T>(_id: string, _signal: AbortSignal, action: () => Promise<T>) =>
    ({ kind: "authorized" as const, value: await action() }) };
  const pending = renameProject({ store, session: { writeAuthority: bypass } }, { input, options });
  await owner.revoke("p1");
  assert.deepEqual(await pending, { kind: "applied", revision: 2 });
  assert.equal((await store.read({ projectId: "p1" }, options))?.history.length, 1);
});

test("memory rejects revocation after entering the receiver; the next authorized session works", async () => {
  const store = createMemoryProjectStore(seed);
  const owner = createProjectWriteAuthority(["p1"]);
  let entered = 0;
  const observed = { ...store, renameProject: (...args: Parameters<typeof store.renameProject>) => { entered++; return store.renameProject(...args); } };
  const call = () => renameProject({ store: observed, session: { writeAuthority: owner.authority } }, { input, options });
  const pending = call();
  assert.equal(entered, 1);
  await owner.revoke("p1");
  assert.deepEqual(await pending, denied);
  assert.deepEqual(await store.read({ projectId: "p1" }, options), seed);
  const next = createProjectWriteAuthority(["p1"]);
  assert.deepEqual(await renameProject({ store, session: { writeAuthority: next.authority } }, { input, options }), { kind: "applied", revision: 2 });
  assert.deepEqual(await call(), denied);
  assert.equal(entered, 1);
});

for (const kind of ["memory", "file"] as const) {
  for (const request of [
    { ...input, name: "Gamma", expectedRevision: 0 },
    { ...input, name: "Alpha" },
    { ...input, projectId: "missing" },
  ]) {
    test(`${kind} hides receiver results after revocation: ${JSON.stringify(request)}`, async () => {
      const owner = createProjectWriteAuthority(["p1", "missing"]);
      const file = kind === "file" ? await openFileProjectStore(seed, options.signal) : undefined;
      const store = file?.port ?? createMemoryProjectStore(seed);
      try {
        const pending = renameProject({ store, session: { writeAuthority: owner.authority } }, { input: request, options });
        await owner.revoke(request.projectId);
        assert.deepEqual(await pending, denied);
        assert.deepEqual(await store.read({ projectId: "p1" }, options), seed);
      } finally { await file?.close(); }
    });
  }

  test(`${kind} preserves abort while revocation is queued ahead of the receiver`, async () => {
    const owner = createProjectWriteAuthority(["p1"]);
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    const blocker = owner.authority.commit("p1", options.signal, async () => { entered.resolve(); await release.promise; });
    await entered.promise;
    const readDone = Promise.withResolvers<void>();
    const files = { ...nodeProjectStoreFiles, read: async (path: string, signal: AbortSignal) => {
      const value = await nodeProjectStoreFiles.read(path, signal);
      readDone.resolve();
      return value;
    } };
    let file: Awaited<ReturnType<typeof openFileProjectStore>> | undefined;
    try {
      file = kind === "file" ? await openFileProjectStore(seed, options.signal, files) : undefined;
      const store = file?.port ?? createMemoryProjectStore(seed);
      const controller = new AbortController(), reason = new Error("cancelled before authorization");
      const revoke = owner.revoke("p1");
      const pending = renameProject({ store, session: { writeAuthority: owner.authority } }, { input, options: controller });
      if (file) await readDone.promise;
      await Promise.resolve();
      controller.abort(reason);
      release.resolve();
      await blocker;
      await revoke;
      await assert.rejects(pending, error => error === reason);
      assert.deepEqual(await store.read({ projectId: "p1" }, options), seed);
    } finally { release.resolve(); await blocker; await file?.close(); }
  });
}

test("file rejects revoke during staging and cleans staging; later permission can commit", async () => {
  const owner = createProjectWriteAuthority(["p1"]);
  const writing = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let directory = "", armed = false, replacements = 0;
  const files = { ...nodeProjectStoreFiles,
    createDirectory: async () => directory = await nodeProjectStoreFiles.createDirectory(),
    openExclusive: async (path: string) => {
      const writer = await nodeProjectStoreFiles.openExclusive(path);
      return { write: async (contents: string, signal: AbortSignal) => {
        await writer.write(contents, signal);
        if (armed) { writing.resolve(); await release.promise; }
      }, [Symbol.asyncDispose]: () => writer[Symbol.asyncDispose]() };
    },
    replace: async (from: string, to: string) => { replacements++; await nodeProjectStoreFiles.replace(from, to); },
  };
  const owned = await openFileProjectStore(seed, options.signal, files);
  try {
    armed = true;
    const pending = renameProject({ store: owned.port, session: { writeAuthority: owner.authority } }, { input, options });
    await writing.promise;
    await owner.revoke("p1");
    release.resolve();
    assert.deepEqual(await pending, denied);
    assert.equal(replacements, 1);
    assert.deepEqual(await readdir(directory), ["projects.json"]);
    assert.deepEqual(await owned.port.read({ projectId: "p1" }, options), seed);
    armed = false;
    const next = createProjectWriteAuthority(["p1"]);
    assert.deepEqual(await renameProject({ store: owned.port, session: { writeAuthority: next.authority } }, { input, options }), { kind: "applied", revision: 2 });
    assert.equal(replacements, 2);
  } finally { release.resolve(); await owned.close(); }
});

test("file negative control exposes missing final authorization after staging", async () => {
  const owner = createProjectWriteAuthority(["p1"]);
  const writing = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let armed = false, replacements = 0;
  const files = { ...nodeProjectStoreFiles, replace: async (from: string, to: string) => {
    replacements++;
    await nodeProjectStoreFiles.replace(from, to);
  }, openExclusive: async (path: string) => {
    const writer = await nodeProjectStoreFiles.openExclusive(path);
    return { write: async (contents: string, signal: AbortSignal) => {
      await writer.write(contents, signal);
      if (armed) { writing.resolve(); await release.promise; }
    }, [Symbol.asyncDispose]: () => writer[Symbol.asyncDispose]() };
  } };
  const owned = await openFileProjectStore(seed, options.signal, files);
  try {
    armed = true;
    let calls = 0;
    const bypass = { ...owner.authority, commit: async <T>(id: string, signal: AbortSignal, action: () => Promise<T>) => {
      calls++;
      if (calls === 1) return owner.authority.commit(id, signal, action);
      return { kind: "authorized" as const, value: await action() };
    } };
    const pending = renameProject({ store: owned.port, session: { writeAuthority: bypass } }, { input, options });
    await writing.promise;
    await owner.revoke("p1");
    release.resolve();
    assert.deepEqual(await pending, { kind: "applied", revision: 2 });
    assert.equal((await owned.port.read({ projectId: "p1" }, options))?.history.length, 1);
    assert.equal(replacements, 2, "one seed replacement and one forbidden replacement");
    assert.equal(calls, 2);
  } finally { release.resolve(); await owned.close(); }
});

test("file abort after staging removes staging even if permission is also revoked", async () => {
  const owner = createProjectWriteAuthority(["p1"]);
  const writing = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let directory = "", armed = false, replacements = 0;
  const files = { ...nodeProjectStoreFiles,
    createDirectory: async () => directory = await nodeProjectStoreFiles.createDirectory(),
    openExclusive: async (path: string) => {
      const writer = await nodeProjectStoreFiles.openExclusive(path);
      return { write: async (contents: string, signal: AbortSignal) => {
        await writer.write(contents, signal);
        if (armed) { writing.resolve(); await release.promise; }
      }, [Symbol.asyncDispose]: () => writer[Symbol.asyncDispose]() };
    },
    replace: async (from: string, to: string) => { replacements++; await nodeProjectStoreFiles.replace(from, to); },
  };
  const owned = await openFileProjectStore(seed, options.signal, files);
  try {
    const controller = new AbortController(), reason = new Error("abort staged request");
    armed = true;
    const pending = renameProject({ store: owned.port, session: { writeAuthority: owner.authority } }, { input, options: controller });
    await writing.promise;
    await owner.revoke("p1");
    controller.abort(reason);
    release.resolve();
    await assert.rejects(pending, error => error === reason);
    assert.equal(replacements, 1);
    assert.deepEqual(await readdir(directory), ["projects.json"]);
    assert.deepEqual(await owned.port.read({ projectId: "p1" }, options), seed);
  } finally { release.resolve(); await owned.close(); }
});

test("file revoke waits for an already started replace and preserves its applied result", async () => {
  const owner = createProjectWriteAuthority(["p1"]);
  const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let armed = false, revoked = false;
  const files = { ...nodeProjectStoreFiles, replace: async (from: string, to: string) => {
    if (armed) { started.resolve(); await release.promise; }
    await nodeProjectStoreFiles.replace(from, to);
  } };
  const owned = await openFileProjectStore(seed, options.signal, files);
  try {
    armed = true;
    const pending = renameProject({ store: owned.port, session: { writeAuthority: owner.authority } }, { input, options });
    await started.promise;
    const revoke = owner.revoke("p1").then(() => { revoked = true; });
    await Promise.resolve();
    assert.equal(revoked, false);
    release.resolve();
    assert.deepEqual(await pending, { kind: "applied", revision: 2 });
    await revoke;
    assert.equal(revoked, true);
    assert.equal((await owned.port.read({ projectId: "p1" }, options))?.history.length, 1);
    assert.deepEqual(await renameProject({ store: owned.port, session: { writeAuthority: owner.authority } },
      { input: { ...input, name: "Gamma", expectedRevision: 2 }, options }), denied);
  } finally { release.resolve(); await owned.close(); }
});

test("failed file replace releases the authority queue and preserves the I/O error", async () => {
  const owner = createProjectWriteAuthority(["p1"]);
  const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const failure = new Error("replace failed");
  let armed = false, directory = "";
  const files = { ...nodeProjectStoreFiles,
    createDirectory: async () => directory = await nodeProjectStoreFiles.createDirectory(),
    replace: async (from: string, to: string) => {
      if (armed) { started.resolve(); await release.promise; throw failure; }
      await nodeProjectStoreFiles.replace(from, to);
    },
  };
  const owned = await openFileProjectStore(seed, options.signal, files);
  try {
    armed = true;
    const pending = renameProject({ store: owned.port, session: { writeAuthority: owner.authority } }, { input, options });
    await started.promise;
    const revoke = owner.revoke("p1");
    release.resolve();
    await assert.rejects(pending, error => error === failure);
    await revoke;
    assert.deepEqual(await owned.port.read({ projectId: "p1" }, options), seed);
    assert.deepEqual(await readdir(directory), ["projects.json"]);
  } finally { release.resolve(); await owned.close(); }
});
