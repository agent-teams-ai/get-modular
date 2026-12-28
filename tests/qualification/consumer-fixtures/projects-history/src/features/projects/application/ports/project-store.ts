export type RenameInput = Readonly<{
  projectId: string;
  name: string;
  expectedRevision: number;
}>;

export type ReadProjectInput = Readonly<{ projectId: string }>;
export type CallOptions = Readonly<{ signal: AbortSignal }>;

type RenameHistoryEntry = Readonly<{
  projectId: string;
  previousName: string;
  name: string;
  revision: number;
}>;

export type ProjectSnapshot = Readonly<{
  projectId: string;
  name: string;
  revision: number;
  history: readonly RenameHistoryEntry[];
}>;

export type StoreRenameResult =
  | { readonly kind: "applied"; readonly revision: number }
  | { readonly kind: "unchanged"; readonly revision: number }
  | { readonly kind: "rejected"; readonly reason: "not-found" | "revision-conflict" };

export type ProjectStore = {
  readonly read: (input: ReadProjectInput, options: CallOptions) => Promise<ProjectSnapshot | null>;
  readonly renameProject: (input: RenameInput, options: CallOptions) => Promise<StoreRenameResult>;
};
