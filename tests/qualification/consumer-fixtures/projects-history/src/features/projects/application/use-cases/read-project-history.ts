import type { CallOptions, ProjectSnapshot, ProjectStore, ReadProjectInput } from "../ports/project-store.ts";

type ReadHistoryDependencies = Readonly<{
  store: Pick<ProjectStore, "read">;
  session: { readonly readableProjectIds: readonly string[] };
}>;
type ReadHistoryResult =
  | {
    readonly kind: "found";
    readonly projectId: string;
    readonly revision: number;
    readonly entries: ProjectSnapshot["history"];
  }
  | { readonly kind: "rejected"; readonly reason: "not-found" | "forbidden" };

export async function readProjectHistory(
  { store, session }: ReadHistoryDependencies,
  { input, options }: Readonly<{ input: ReadProjectInput; options: CallOptions }>,
): Promise<ReadHistoryResult> {
  const projectId = input.projectId;
  const signal = options.signal;
  if (!session.readableProjectIds.includes(projectId)) {
    return Object.freeze({ kind: "rejected", reason: "forbidden" });
  }
  const snapshot = await store.read({ projectId }, { signal });
  signal.throwIfAborted();
  if (!session.readableProjectIds.includes(projectId)) {
    return Object.freeze({ kind: "rejected", reason: "forbidden" });
  }
  if (snapshot === null) {
    return Object.freeze({ kind: "rejected", reason: "not-found" });
  }
  return Object.freeze({
    kind: "found", projectId: snapshot.projectId, revision: snapshot.revision, entries: snapshot.history,
  });
}
