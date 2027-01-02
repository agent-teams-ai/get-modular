import { createProjectWriteAuthority } from "../../../src/features/projects/composition/write-authority.ts";
import assert from "node:assert/strict";
import { access, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

import { nodeProjectStoreFiles } from "../../../src/features/projects/adapters/outbound/store-file/node-project-store-files.ts";
import { openFileProjectStore } from "../../../src/features/projects/adapters/outbound/store-file/open-file-project-store.ts";
import type { ProjectStoreFiles } from "../../../src/features/projects/adapters/outbound/store-file/project-store-files.ts";

const authority = createProjectWriteAuthority(["p1"]).authority;
const seed = Object.freeze({ projectId: "p1", name: "Alpha", revision: 1, history: Object.freeze([]) });
const rename = { projectId: "p1", name: "Beta", expectedRevision: 1 };
const confirmed = { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 };

function trackFiles(overrides: Partial<ProjectStoreFiles> = {}) {
  let directory: string | undefined;
  const files: ProjectStoreFiles = {
    ...nodeProjectStoreFiles,
    ...overrides,
    createDirectory: async () => {
      directory = await (overrides.createDirectory ?? nodeProjectStoreFiles.createDirectory)();
      return directory;
    },
  };
  return { files, directory: () => {
    assert.ok(directory, "the directory was created");
    return directory;
  } };
}

for (const failure of ["write", "replace"] as const) {
  test(`file rename preserves previous bytes when ${failure} fails`, async (t) => {
    const reason = new Error(`injected ${failure} failure`);
    let armed = false;
    let openHandles = 0;
    const tracked = trackFiles({
      openExclusive: async (path) => {
        const writer = await nodeProjectStoreFiles.openExclusive(path);
        openHandles += 1;
        return {
          write: async (contents, signal) => {
            if (armed && failure === "write") {
              await writer.write(contents.slice(0, 8), signal);
              throw reason;
            }
            await writer.write(contents, signal);
          },
          [Symbol.asyncDispose]: async () => {
            await writer[Symbol.asyncDispose]();
            openHandles -= 1;
          },
        };
      },
      replace: async (from, to) => {
        assert.equal(openHandles, 0, "the writer closed before target replacement");
        if (armed && failure === "replace") throw reason;
        await nodeProjectStoreFiles.replace(from, to);
      },
    });
    const options = new AbortController();
    const owned = await openFileProjectStore(seed, options.signal, tracked.files);
    t.after(() => owned.close());
    const current = join(tracked.directory(), "projects.json");
    const original = await readFile(current, "utf8");
    armed = true;

    await assert.rejects(owned.port.renameProject(rename, options, authority), (error: unknown) => error === reason);
    assert.equal(openHandles, 0);
    assert.equal(await readFile(current, "utf8"), original);
    assert.deepEqual(await readdir(tracked.directory()), ["projects.json"]);
    assert.deepEqual(await owned.port.read({ projectId: "p1" }, options), seed);
    await owned.close();
    await assert.rejects(access(tracked.directory()), { code: "ENOENT" });
  });
}

test("failed seed acquisition removes its own directory and closes its writer", async () => {
  const reason = new Error("failed initial write");
  let writerClosed = false;
  const tracked = trackFiles({
    openExclusive: async (path) => {
      const writer = await nodeProjectStoreFiles.openExclusive(path);
      return {
        write: async (contents, signal) => {
          await writer.write(contents.slice(0, 8), signal);
          throw reason;
        },
        [Symbol.asyncDispose]: async () => {
          await writer[Symbol.asyncDispose]();
          writerClosed = true;
        },
      };
    },
  });

  await assert.rejects(openFileProjectStore(seed, new AbortController().signal, tracked.files), (error: unknown) => error === reason);
  assert.equal(writerClosed, true);
  await assert.rejects(access(tracked.directory()), { code: "ENOENT" });
});

test("aborting after staging but before replacement keeps the old document", async (t) => {
  const controller = new AbortController();
  const reason = new Error("cancelled before replacement");
  let stopAfterWrite = false;
  let replacements = 0;
  const tracked = trackFiles({
    openExclusive: async (path) => {
      const writer = await nodeProjectStoreFiles.openExclusive(path);
      return {
        write: async (contents, signal) => {
          assert.equal(signal, controller.signal);
          await writer.write(contents, signal);
          if (stopAfterWrite) controller.abort(reason);
        },
        [Symbol.asyncDispose]: () => writer[Symbol.asyncDispose](),
      };
    },
    replace: async (from, to) => {
      await nodeProjectStoreFiles.replace(from, to);
      replacements += 1;
    },
  });
  const owned = await openFileProjectStore(seed, controller.signal, tracked.files);
  t.after(() => owned.close());
  stopAfterWrite = true;

  await assert.rejects(owned.port.renameProject(rename, controller, authority), (error: unknown) => error === reason);
  assert.equal(replacements, 1, "only the seed was committed");
  assert.deepEqual(await readdir(tracked.directory()), ["projects.json"]);
  assert.deepEqual(await owned.port.read({ projectId: "p1" }, new AbortController()), seed);
});

for (const mode of ["late abort", "lost result"] as const) {
  test(`file rename lets the caller confirm one committed document after a ${mode}`, async (t) => {
    const controller = new AbortController();
    const reason = new Error(mode);
    let armed = false;
    let replacements = 0;
    const tracked = trackFiles({
      replace: async (from, to) => {
        await nodeProjectStoreFiles.replace(from, to);
        replacements += 1;
        if (armed && mode === "late abort") controller.abort(reason);
        if (armed && mode === "lost result") throw reason;
      },
    });
    const owned = await openFileProjectStore(seed, controller.signal, tracked.files);
    t.after(() => owned.close());
    armed = true;

    const result = owned.port.renameProject(rename, controller, authority);
    if (mode === "late abort") {
      assert.deepEqual(await result, { kind: "applied", revision: 2 });
      assert.equal(controller.signal.aborted, true);
    } else {
      await assert.rejects(result, (error: unknown) => error === reason);
    }
    assert.equal(replacements, 2, "one seed and one rename");
    assert.deepEqual(JSON.parse(await readFile(join(tracked.directory(), "projects.json"), "utf8")), {
      projects: [{ projectId: "p1", name: "Beta", revision: 2 }], history: [confirmed],
    });
    const snapshot = await owned.port.read({ projectId: "p1" }, new AbortController());
    assert.deepEqual(snapshot, { projectId: "p1", name: "Beta", revision: 2, history: [confirmed] });
    assert.ok(Object.isFrozen(snapshot));
    assert.ok(Object.isFrozen(snapshot?.history));
    assert.ok(Object.isFrozen(snapshot?.history[0]));
  });
}

test("file owner stops admission and retains its directory until queued calls settle", { timeout: 10_000 }, async () => {
  const entering = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let blockNext = false;
  let removals = 0;
  const tracked = trackFiles({
    replace: async (from, to) => {
      if (blockNext) {
        blockNext = false;
        entering.resolve();
        await release.promise;
      }
      await nodeProjectStoreFiles.replace(from, to);
    },
    removeDirectory: async (directory) => {
      await nodeProjectStoreFiles.removeDirectory(directory);
      removals += 1;
    },
  });
  const options = new AbortController();
  const owned = await openFileProjectStore(seed, options.signal, tracked.files);
  blockNext = true;

  try {
    const first = owned.port.renameProject(rename, options, authority);
    const competitor = owned.port.renameProject({ ...rename, name: "Gamma" }, options, authority);
    const results = Promise.all([first, competitor]);
    try {
      await entering.promise;
      const close = owned.close();
      assert.equal(close, owned.close());
      await assert.rejects(owned.port.read({ projectId: "p1" }, options), { message: "Projects file store is closed" });
      assert.equal(removals, 0);
      await access(tracked.directory());
    } finally {
      release.resolve();
    }
    assert.deepEqual(await results, [
      { kind: "applied", revision: 2 }, { kind: "rejected", reason: "revision-conflict" },
    ]);
  } finally {
    await owned.close();
  }
  assert.equal(removals, 1);
  await assert.rejects(access(tracked.directory()), { code: "ENOENT" });
});

test("cancelling behind an active file writer leaves the next queued rename usable", { timeout: 10_000 }, async () => {
  const writing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let blockNext = false;
  const tracked = trackFiles({
    openExclusive: async (path) => {
      const writer = await nodeProjectStoreFiles.openExclusive(path);
      return {
        write: async (contents, signal) => {
          if (blockNext) {
            blockNext = false;
            writing.resolve();
            await release.promise;
          }
          await writer.write(contents, signal);
        },
        [Symbol.asyncDispose]: () => writer[Symbol.asyncDispose](),
      };
    },
  });
  const options = new AbortController();
  const cancelled = new AbortController();
  const reason = new Error("cancel the queued file rename");
  const owned = await openFileProjectStore(seed, options.signal, tracked.files);
  blockNext = true;
  const first = owned.port.renameProject(rename, options, authority);
  try {
    await writing.promise;
    const skipped = owned.port.renameProject({ ...rename, name: "Cancelled", expectedRevision: 2 }, cancelled, authority);
    const expectedCancellation = assert.rejects(skipped, (error: unknown) => error === reason);
    const next = owned.port.renameProject({ ...rename, name: "Gamma", expectedRevision: 2 }, options, authority);
    const settled = Promise.all([first, expectedCancellation, next]);
    cancelled.abort(reason);
    release.resolve();

    assert.deepEqual(await settled, [{ kind: "applied", revision: 2 }, undefined, { kind: "applied", revision: 3 }]);
    assert.deepEqual(await owned.port.read({ projectId: "p1" }, options), {
      projectId: "p1", name: "Gamma", revision: 3, history: [
        confirmed, { projectId: "p1", previousName: "Beta", name: "Gamma", revision: 3 },
      ],
    });
  } finally {
    release.resolve();
    await owned.close();
  }
  await assert.rejects(access(tracked.directory()), { code: "ENOENT" });
});

test("rename refuses without overwriting a target changed after the snapshot read", async (t) => {
  let mutateAfterRead = false;
  let directory: string | undefined;
  const files: ProjectStoreFiles = {
    ...nodeProjectStoreFiles,
    createDirectory: async () => {
      directory = await nodeProjectStoreFiles.createDirectory();
      return directory;
    },
    read: async (path, signal) => {
      const contents = await nodeProjectStoreFiles.read(path, signal);
      if (mutateAfterRead) {
        mutateAfterRead = false;
        await writeFile(path, JSON.stringify({ projects: [{ projectId: "p1", name: "External", revision: 9 }], history: [] }));
      }
      return contents;
    },
  };
  const options = new AbortController();
  const owned = await openFileProjectStore(seed, options.signal, files);
  t.after(() => owned.close());
  assert.ok(directory, "the directory was created");
  const current = join(directory, "projects.json");
  mutateAfterRead = true;

  assert.deepEqual(await owned.port.renameProject(rename, options, authority), { kind: "rejected", reason: "revision-conflict" });
  assert.deepEqual(JSON.parse(await readFile(current, "utf8")), {
    projects: [{ projectId: "p1", name: "External", revision: 9 }], history: [],
  });
  assert.deepEqual(await readdir(directory), ["projects.json"]);
  assert.deepEqual(await owned.port.read({ projectId: "p1" }, options), {
    projectId: "p1", name: "External", revision: 9, history: [],
  });
  await owned.close();
});
