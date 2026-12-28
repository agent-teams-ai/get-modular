import { join } from "node:path";

import type { ProjectSnapshot, ProjectStorePort } from "../../../projects/contracts/project-store.ts";
import { nodeProjectStoreFiles } from "./node-project-store-files.ts";
import { decodeProjectDocument, encodeProjectDocument } from "./project-document.ts";
import type { ProjectStoreFiles } from "./project-store-files.ts";

type OpenFileStore = Readonly<{ port: ProjectStorePort; close: () => Promise<void> }>;
type StorePaths = Readonly<{ current: string; staging: string }>;

async function cleanupAndReject(cause: unknown, cleanup: () => Promise<void>): Promise<never> {
  try {
    await cleanup();
  } catch (cleanupError) {
    throw new AggregateError([cause, cleanupError], "Projects file operation and cleanup both failed");
  }
  throw cause;
}

async function replaceDocument(
  files: ProjectStoreFiles, paths: StorePaths, contents: string, signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  let ownsStaging = false;
  try {
    {
      await using writer = await files.openExclusive(paths.staging);
      ownsStaging = true;
      signal.throwIfAborted();
      await writer.write(contents, signal);
    }
    signal.throwIfAborted();
    await files.replace(paths.staging, paths.current);
  } catch (cause) {
    if (!ownsStaging) throw cause;
    await cleanupAndReject(cause, () => files.removeStaging(paths.staging));
  }
}

export async function openFileProjectStore(
  seed: ProjectSnapshot, signal: AbortSignal, files: ProjectStoreFiles = nodeProjectStoreFiles,
): Promise<OpenFileStore> {
  signal.throwIfAborted();
  const initialContents = encodeProjectDocument(seed);
  const directory = await files.createDirectory();
  const paths = { current: join(directory, "projects.json"), staging: join(directory, "projects.next.json") };
  try {
    await replaceDocument(files, paths, initialContents, signal);
    signal.throwIfAborted();
  } catch (cause) {
    await cleanupAndReject(cause, () => files.removeDirectory(directory));
  }

  let accepting = true;
  let tail: Promise<void> = Promise.resolve();
  let closing: Promise<void> | undefined;

  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    if (!accepting) return Promise.reject(new Error("Projects file store is closed"));
    const result = tail.then(work);
    tail = result.then(() => undefined, () => undefined);
    return result;
  }

  async function readSnapshot(operationSignal: AbortSignal): Promise<ProjectSnapshot> {
    operationSignal.throwIfAborted();
    const text = await files.read(paths.current, operationSignal);
    operationSignal.throwIfAborted();
    return decodeProjectDocument(text);
  }

  const port: ProjectStorePort = {
    read: ({ projectId }, { signal }) => enqueue(async () => {
      const snapshot = await readSnapshot(signal);
      return projectId === snapshot.projectId ? snapshot : null;
    }),
    renameProject: ({ projectId, name, expectedRevision }, { signal }) => enqueue(async () => {
      const snapshot = await readSnapshot(signal);
      if (projectId !== snapshot.projectId) return { kind: "rejected", reason: "not-found" };
      if (expectedRevision !== snapshot.revision) return { kind: "rejected", reason: "revision-conflict" };
      if (name === snapshot.name) return { kind: "unchanged", revision: snapshot.revision };

      const revision = snapshot.revision + 1;
      const entry = { projectId, previousName: snapshot.name, name, revision };
      const next = { projectId, name, revision, history: [...snapshot.history, entry] };
      await replaceDocument(files, paths, encodeProjectDocument(next), signal);
      return { kind: "applied", revision };
    }),
  };

  return {
    port,
    close: () => {
      accepting = false;
      closing ??= tail.then(() => files.removeDirectory(directory)).catch((error: unknown) => {
        closing = undefined;
        throw error;
      });
      return closing;
    },
  };
}
