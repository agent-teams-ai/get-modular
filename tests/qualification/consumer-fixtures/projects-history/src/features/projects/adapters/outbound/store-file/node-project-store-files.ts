import { mkdtemp, open, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ProjectStoreFiles } from "./project-store-files.ts";

async function preserveAbortReason<T>(signal: AbortSignal, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (signal.aborted && error instanceof Error && error.name === "AbortError" && error.cause === signal.reason) {
      throw signal.reason;
    }
    throw error;
  }
}

export const nodeProjectStoreFiles: ProjectStoreFiles = {
  createDirectory: () => mkdtemp(join(tmpdir(), "gm-projects-file-")),
  read: (path, signal) => preserveAbortReason(signal, () => readFile(path, { encoding: "utf8", signal })),
  openExclusive: async (path) => {
    const file = await open(path, "wx", 0o600);
    return {
      write: (contents, signal) => preserveAbortReason(signal, () => file.writeFile(contents, { encoding: "utf8", signal })),
      [Symbol.asyncDispose]: () => file.close(),
    };
  },
  replace: (from, to) => rename(from, to),
  removeStaging: (path) => rm(path, { force: true }),
  removeDirectory: (path) => rm(path, { recursive: true, force: true }),
};
