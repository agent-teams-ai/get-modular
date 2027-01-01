export interface ProjectStoreWriter extends AsyncDisposable {
  readonly write: (contents: string, signal: AbortSignal) => Promise<void>;
}

export type ProjectStoreFiles = {
  readonly createDirectory: () => Promise<string>;
  readonly read: (path: string, signal: AbortSignal) => Promise<string>;
  readonly openExclusive: (path: string) => Promise<ProjectStoreWriter>;
  readonly replace: (from: string, to: string) => Promise<void>;
  readonly removeStaging: (path: string) => Promise<void>;
  readonly removeDirectory: (path: string) => Promise<void>;
};
