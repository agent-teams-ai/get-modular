import type { ReadHistoryInput, RenameHistoryEntry } from "./project-history.ts";
import type { CallOptions, RenameInput } from "./projects.ts";
import type { ProjectWriteAuthority } from "./write-authority.ts";

export type ProjectSnapshot = Readonly<{
  projectId: string;
  name: string;
  revision: number;
  history: readonly RenameHistoryEntry[];
}>;

export type StoreRenameResult =
  | { readonly kind: "applied"; readonly revision: number }
  | { readonly kind: "unchanged"; readonly revision: number }
  | { readonly kind: "rejected"; readonly reason: "not-found" | "revision-conflict" | "forbidden" };

export type ProjectStorePort = {
  /** A single immutable, detached snapshot of the project's name, revision, and history. */
  readonly read: (input: ReadHistoryInput, options: CallOptions) => Promise<ProjectSnapshot | null>;
  /**
   * Serialize the operation; the supplied session authority serializes its commit
   * with revocation. Check cancellation, existence, revision, then name.
   * Apply the normalized name, next revision, and history entry in one commit.
   * Abort before the commit rejects with the original signal reason. A confirmed
   * commit returns applied even if the signal aborts later. I/O failures reject
   * with the original error.
   */
  readonly renameProject: (input: RenameInput, options: CallOptions, authority: ProjectWriteAuthority) => Promise<StoreRenameResult>;
};
