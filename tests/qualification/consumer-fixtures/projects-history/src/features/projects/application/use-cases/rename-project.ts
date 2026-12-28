import { validateProjectName } from "../../domain/validate-project-name.ts";
import type { CallOptions, ProjectStore, RenameInput, StoreRenameResult } from "../ports/project-store.ts";

type RenameDependencies = Readonly<{
  store: Pick<ProjectStore, "renameProject">;
  session: { readonly writableProjectIds: readonly string[] };
}>;
type RenameResult = StoreRenameResult | { readonly kind: "rejected"; readonly reason: "forbidden" | "invalid-name" };

export async function renameProject(
  { store, session }: RenameDependencies,
  { input, options }: Readonly<{ input: RenameInput; options: CallOptions }>,
): Promise<RenameResult> {
  if (!session.writableProjectIds.includes(input.projectId)) {
    return Object.freeze({ kind: "rejected", reason: "forbidden" });
  }
  const name = validateProjectName(input.name);
  if (name === null) {
    return Object.freeze({ kind: "rejected", reason: "invalid-name" });
  }
  const result = await store.renameProject({ projectId: input.projectId, name, expectedRevision: input.expectedRevision }, options);
  return Object.freeze({ ...result });
}
