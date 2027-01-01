import { validateProjectName } from "../../domain/validate-project-name.ts";
import type { CallOptions, ProjectStore, ProjectWriteAuthority, RenameInput, StoreRenameResult } from "../ports/project-store.ts";

type RenameDependencies = Readonly<{
  store: Pick<ProjectStore, "renameProject">;
  session: { readonly writeAuthority: ProjectWriteAuthority };
}>;
type RenameResult = StoreRenameResult | { readonly kind: "rejected"; readonly reason: "forbidden" | "invalid-name" };

export async function renameProject(
  { store, session }: RenameDependencies,
  { input, options }: Readonly<{ input: RenameInput; options: CallOptions }>,
): Promise<RenameResult> {
  if (!session.writeAuthority.canWrite(input.projectId)) {
    return Object.freeze({ kind: "rejected", reason: "forbidden" });
  }
  const name = validateProjectName(input.name);
  if (name === null) {
    return Object.freeze({ kind: "rejected", reason: "invalid-name" });
  }
  const result = await store.renameProject({ projectId: input.projectId, name, expectedRevision: input.expectedRevision }, options, session.writeAuthority);
  return Object.freeze({ ...result });
}
