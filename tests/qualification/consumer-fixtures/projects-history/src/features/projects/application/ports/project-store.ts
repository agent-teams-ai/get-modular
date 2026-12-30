export type ProjectWriteAuthority = Readonly<{
  canWrite: (projectId: string) => boolean;
  commit: <T>(projectId: string, signal: AbortSignal, action: () => Promise<T>) => Promise<
    { readonly kind: "forbidden" } | { readonly kind: "authorized"; readonly value: T }
  >;
}>;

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
  | { readonly kind: "rejected"; readonly reason: "not-found" | "revision-conflict" | "forbidden" };

export type ProjectStore = {
  readonly read: (input: ReadProjectInput, options: CallOptions) => Promise<ProjectSnapshot | null>;
  readonly renameProject: (input: RenameInput, options: CallOptions, authority: ProjectWriteAuthority) => Promise<StoreRenameResult>;
};
