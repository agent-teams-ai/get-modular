import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { nodeProjectStoreFiles } from "../../../src/features/projects/adapters/outbound/store-file/node-project-store-files.ts";
import {
  createFileProjectStoreAt, openExistingFileProjectStore,
} from "../../../src/features/projects/adapters/outbound/store-file/open-file-project-store.ts";
import { createProjectWriteAuthority } from "../../../src/features/projects/composition/write-authority.ts";

const seed = { projectId: "p1", name: "Alpha", revision: 1, history: [] };
const options = new AbortController();
const authority = createProjectWriteAuthority(["p1"]).authority;

test("close and reopen retain committed history", async () => {
  const directory = await mkdtemp(join(tmpdir(), "projects-reopen-"));
  try {
    const first = await createFileProjectStoreAt(directory, seed, options.signal);
    assert.deepEqual(await first.port.renameProject({ projectId: "p1", name: "Beta", expectedRevision: 1 }, options, authority), {
      kind: "applied", revision: 2,
    });
    await first.close();
    await assert.rejects(first.port.read({ projectId: "p1" }, options), /closed/u);

    const file = join(directory, "projects.json");
    const originalBytes = await readFile(file, "utf8");
    const second = await openExistingFileProjectStore(directory, options.signal);
    assert.equal(await readFile(file, "utf8"), originalBytes);
    assert.deepEqual(await second.port.read({ projectId: "p1" }, options), {
      projectId: "p1", name: "Beta", revision: 2,
      history: [{ projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 }],
    });
    assert.deepEqual(await second.port.renameProject({ projectId: "p1", name: "Gamma", expectedRevision: 2 }, options, authority), {
      kind: "applied", revision: 3,
    });
    await second.close();

    const third = await openExistingFileProjectStore(directory, options.signal);
    const state = await third.port.read({ projectId: "p1" }, options);
    assert.ok(state);
    assert.equal(state.revision, 3);
    assert.deepEqual(state.history.map((entry) => entry.name), ["Beta", "Gamma"]);
    await third.close();
    await access(file);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("missing, invalid, and failed reopen do not create or overwrite", async () => {
  const root = await mkdtemp(join(tmpdir(), "projects-reopen-negative-"));
  try {
    const missing = join(root, "missing");
    await assert.rejects(openExistingFileProjectStore(missing, options.signal), { code: "ENOENT" });
    assert.deepEqual(await readdir(root), []);

    const directory = join(root, "present");
    await mkdir(directory);
    await assert.rejects(openExistingFileProjectStore(directory, options.signal), { code: "ENOENT" });
    assert.deepEqual(await readdir(directory), []);

    const file = join(directory, "projects.json");
    await writeFile(file, "invalid JSON");
    await assert.rejects(openExistingFileProjectStore(directory, options.signal), SyntaxError);
    assert.equal(await readFile(file, "utf8"), "invalid JSON");
    await assert.rejects(createFileProjectStoreAt(directory, seed, options.signal), { code: "EEXIST" });
    assert.equal(await readFile(file, "utf8"), "invalid JSON");

    const failure = new Error("read refused");
    const files = { ...nodeProjectStoreFiles, read: async () => { throw failure; } };
    await assert.rejects(openExistingFileProjectStore(directory, options.signal, files), (error: unknown) => error === failure);
    assert.equal(await readFile(file, "utf8"), "invalid JSON");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("cancelled and failed creation never leaves a seed file", async () => {
  const directory = await mkdtemp(join(tmpdir(), "projects-create-negative-"));
  try {
    const cancelled = new Error("already cancelled");
    await assert.rejects(createFileProjectStoreAt(directory, seed, AbortSignal.abort(cancelled)), (error: unknown) => error === cancelled);
    await assert.rejects(openExistingFileProjectStore(directory, AbortSignal.abort(cancelled)), (error: unknown) => error === cancelled);
    assert.deepEqual(await readdir(directory), []);

    for (const mode of ["write", "close"] as const) {
      const failure = new Error(`injected ${mode} failure`);
      const files = {
        ...nodeProjectStoreFiles,
        openExclusive: async (path: string) => {
          const writer = await nodeProjectStoreFiles.openExclusive(path);
          return {
            write: async (contents: string, signal: AbortSignal) => {
              if (mode === "write") {
                await writer.write(contents.slice(0, 8), signal);
                throw failure;
              }
              await writer.write(contents, signal);
            },
            [Symbol.asyncDispose]: async () => {
              await writer[Symbol.asyncDispose]();
              if (mode === "close") throw failure;
            },
          };
        },
      };
      await assert.rejects(createFileProjectStoreAt(directory, seed, options.signal, files), (error: unknown) => error === failure);
      assert.deepEqual(await readdir(directory), []);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
