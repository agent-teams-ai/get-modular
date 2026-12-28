import type { ProjectSnapshot, ProjectStorePort } from "../../../src/features/projects/contracts/project-store.ts";

export function createProjectStoreFake(beforeCommit?: () => void) {
  let snapshot: ProjectSnapshot = Object.freeze({
    projectId: "p1",
    name: "Alpha",
    revision: 1,
    history: Object.freeze([]),
  });
  const calls = { reads: 0, renames: 0 };

  const store: ProjectStorePort = {
    read: async ({ projectId }, { signal }) => {
      calls.reads += 1;
      signal.throwIfAborted();
      return projectId === snapshot.projectId ? snapshot : null;
    },
    renameProject: async ({ projectId, name, expectedRevision }, { signal }) => {
      calls.renames += 1;
      signal.throwIfAborted();
      if (projectId !== snapshot.projectId) return { kind: "rejected", reason: "not-found" };
      if (expectedRevision !== snapshot.revision) return { kind: "rejected", reason: "revision-conflict" };
      if (name === snapshot.name) return { kind: "unchanged", revision: snapshot.revision };

      const revision = snapshot.revision + 1;
      const entry = Object.freeze({ projectId, previousName: snapshot.name, name, revision });
      const next = Object.freeze({ projectId, name, revision, history: Object.freeze([...snapshot.history, entry]) });
      beforeCommit?.();
      signal.throwIfAborted();
      snapshot = next;
      return { kind: "applied", revision };
    },
  };

  return { store, calls };
}
