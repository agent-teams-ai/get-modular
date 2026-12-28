import type { ProjectHistoryPort } from "../../projects/contracts/project-history.ts";

export type HistoryTabPort = {
  readonly readHistory: ProjectHistoryPort["readHistory"];
};
