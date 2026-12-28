import type { CallOptions, ProjectHistory, ReadHistoryInput, ReadHistoryResult } from "../ports/project-history.ts";

export function readProjectHistory(
  history: ProjectHistory,
  { input, options }: Readonly<{ input: ReadHistoryInput; options: CallOptions }>,
): Promise<ReadHistoryResult> {
  return history.readHistory(input, options);
}
