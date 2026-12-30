import type { ProjectSnapshot, ProjectStorePort } from "../../../contracts/project-store.ts";

const initialProject: ProjectSnapshot = Object.freeze({
  projectId: "p1", name: "Alpha", revision: 1, history: Object.freeze([]),
});

function copySnapshot(snapshot: ProjectSnapshot): ProjectSnapshot {
  return Object.freeze({
    projectId: snapshot.projectId,
    name: snapshot.name,
    revision: snapshot.revision,
    history: Object.freeze(snapshot.history.map((entry) => Object.freeze({ ...entry }))),
  });
}

export function createMemoryProjectStore(seed: ProjectSnapshot = initialProject): ProjectStorePort {
  let snapshot = copySnapshot(seed);
  let tail: Promise<void> = Promise.resolve();

  return {
    read: async ({ projectId }, { signal }) => {
      signal.throwIfAborted();
      return projectId === snapshot.projectId ? copySnapshot(snapshot) : null;
    },
    renameProject: async ({ projectId, name, expectedRevision }, { signal }, authority) => {
      const previous = tail;
      const turn = Promise.withResolvers<void>();
      tail = turn.promise;
      try {
        await previous;
        signal.throwIfAborted();
        const decision = await authority.commit(projectId, signal, async () => {
          signal.throwIfAborted();
          if (projectId !== snapshot.projectId) return { kind: "rejected", reason: "not-found" } as const;
          if (expectedRevision !== snapshot.revision) return { kind: "rejected", reason: "revision-conflict" } as const;
          if (name === snapshot.name) return { kind: "unchanged", revision: snapshot.revision } as const;

          const revision = snapshot.revision + 1;
          const entry = Object.freeze({ projectId, previousName: snapshot.name, name, revision });
          const next = Object.freeze({ projectId, name, revision, history: Object.freeze([...snapshot.history, entry]) });
          signal.throwIfAborted();
          snapshot = next;
          return { kind: "applied", revision } as const;
        });
        return decision.kind === "forbidden" ? { kind: "rejected", reason: "forbidden" } : decision.value;
      } finally {
        turn.resolve();
      }
    },
  };
}
