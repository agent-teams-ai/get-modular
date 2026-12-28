export type RenameInput = Readonly<{
  projectId: string;
  name: string;
  expectedRevision: number;
}>;

export type RenameResult =
  | { readonly kind: "applied"; readonly revision: number }
  | { readonly kind: "unchanged"; readonly revision: number }
  | {
    readonly kind: "rejected";
    readonly reason: "invalid-name" | "not-found" | "revision-conflict" | "forbidden";
  };

export type CallOptions = Readonly<{ signal: AbortSignal }>;

export type ProjectSession = Readonly<{
  readableProjectIds: readonly string[];
  writableProjectIds: readonly string[];
}>;

export type ProjectsPort = {
  readonly renameProject: (input: RenameInput, options: CallOptions) => Promise<RenameResult>;
};
