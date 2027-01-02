import { join } from "node:path";

import type { ProjectSnapshot, ProjectStorePort } from "../../../contracts/project-store.ts";
import type { ProjectWriteAuthority } from "../../../contracts/write-authority.ts";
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
  authorization?: Readonly<{ authority: ProjectWriteAuthority; projectId: string; expected: string }>,
): Promise<"applied" | "forbidden" | "stale"> {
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
    if (authorization) {
      const decision = await authorization.authority.commit(authorization.projectId, signal, async () => {
        signal.throwIfAborted();
        if (await files.read(paths.current, signal) !== authorization.expected) return "stale" as const;
        await files.replace(paths.staging, paths.current);
        return "applied" as const;
      });
      if (decision.kind === "forbidden") {
        ownsStaging = false;
        await files.removeStaging(paths.staging);
        return "forbidden";
      }
      if (decision.value === "stale") {
        ownsStaging = false;
        await files.removeStaging(paths.staging);
        return "stale";
      }
    } else {
      await files.replace(paths.staging, paths.current);
    }
    return "applied";
  } catch (cause) {
    if (!ownsStaging) throw cause;
    return cleanupAndReject(cause, () => files.removeStaging(paths.staging));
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

  return activateFileProjectStore(directory, files, true);
}
/** TEST: caller owns the directory; use one active store and close before reopening. */
export async function createFileProjectStoreAt(directory: string, seed: ProjectSnapshot, signal: AbortSignal, files: ProjectStoreFiles = nodeProjectStoreFiles): Promise<OpenFileStore> {
  signal.throwIfAborted();
  const current = join(directory, "projects.json");
  let created = false;
  try {
    await using writer = await files.openExclusive(current);
    created = true;
    await writer.write(encodeProjectDocument(seed), signal);
    signal.throwIfAborted();
  } catch (cause) {
    if (!created) throw cause;
    await cleanupAndReject(cause, () => files.removeStaging(current));
  }
  return activateFileProjectStore(directory, files, false);
}
/** TEST: caller owns the directory and has closed any previous store before reopening. */
export async function openExistingFileProjectStore(directory: string, signal: AbortSignal, files: ProjectStoreFiles = nodeProjectStoreFiles): Promise<OpenFileStore> {
  signal.throwIfAborted();
  const contents = await files.read(join(directory, "projects.json"), signal);
  signal.throwIfAborted();
  decodeProjectDocument(contents);
  return activateFileProjectStore(directory, files, false);
}
function activateFileProjectStore(directory: string, files: ProjectStoreFiles, ownsDirectory: boolean): OpenFileStore {
  const paths = { current: join(directory, "projects.json"), staging: join(directory, "projects.next.json") };
  let accepting = true;
  let tail: Promise<void> = Promise.resolve();
  let closing: Promise<void> | undefined;

  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    if (!accepting) return Promise.reject(new Error("Projects file store is closed"));
    const result = tail.then(work);
    tail = result.then(() => undefined, () => undefined);
    return result;
  }

  async function readSnapshot(operationSignal: AbortSignal): Promise<{ text: string; snapshot: ProjectSnapshot }> {
    operationSignal.throwIfAborted();
    const text = await files.read(paths.current, operationSignal);
    operationSignal.throwIfAborted();
    return { text, snapshot: decodeProjectDocument(text) };
  }

  const port: ProjectStorePort = {
    read: ({ projectId }, { signal }) => enqueue(async () => {
      const { snapshot } = await readSnapshot(signal);
      return projectId === snapshot.projectId ? snapshot : null;
    }),
    renameProject: ({ projectId, name, expectedRevision }, { signal }, authority) => enqueue(async () => {
      const { text, snapshot } = await readSnapshot(signal);
      const admission = await authority.commit(projectId, signal, async () => {
        signal.throwIfAborted();
        if (projectId !== snapshot.projectId) return { kind: "rejected", reason: "not-found" } as const;
        if (expectedRevision !== snapshot.revision) return { kind: "rejected", reason: "revision-conflict" } as const;
        if (name === snapshot.name) return { kind: "unchanged", revision: snapshot.revision } as const;
        return null;
      });
      if (admission.kind === "forbidden") return { kind: "rejected", reason: "forbidden" };
      if (admission.value !== null) return admission.value;

      const revision = snapshot.revision + 1;
      const entry = { projectId, previousName: snapshot.name, name, revision };
      const next = { projectId, name, revision, history: [...snapshot.history, entry] };
      const committed = await replaceDocument(files, paths, encodeProjectDocument(next), signal, { authority, projectId, expected: text });
      if (committed === "forbidden") return { kind: "rejected", reason: "forbidden" };
      if (committed === "stale") return { kind: "rejected", reason: "revision-conflict" };
      return { kind: "applied", revision };
    }),
  };

  return {
    port,
    close: () => {
      accepting = false;
      closing ??= tail.then(() => ownsDirectory ? files.removeDirectory(directory) : Promise.resolve()).catch((error: unknown) => {
        closing = undefined;
        throw error;
      });
      return closing;
    },
  };
}
