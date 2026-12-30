import type { CallOptions } from "./projects.ts";

export type ReadHistoryInput = Readonly<{ projectId: string }>;

export type RenameHistoryEntry = Readonly<{
  projectId: string;
  previousName: string;
  name: string;
  revision: number;
}>;

export type ReadHistoryResult =
  | {
    readonly kind: "found";
    readonly projectId: string;
    readonly revision: number;
    readonly entries: readonly RenameHistoryEntry[];
  }
  | { readonly kind: "rejected"; readonly reason: "not-found" | "forbidden" };

export type ProjectHistoryPort = {
  /** A successful store read is released only while the current session can read.
   * A cancellation observed after that read rejects with the signal reason before
   * the final authorization decision; store failures remain failures. */
  readonly readHistory: (input: ReadHistoryInput, options: CallOptions) => Promise<ReadHistoryResult>;
};
