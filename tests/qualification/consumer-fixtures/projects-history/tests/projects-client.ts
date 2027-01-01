import type { ProjectHistoryPort } from "../src/features/projects/contracts/project-history.ts";
import type { ProjectsPort } from "../src/features/projects/contracts/projects.ts";

// This client has no Host, loader, LMU, or resource-lifetime dependency.
export function projectsClient(port: ProjectsPort & ProjectHistoryPort) {
  return Object.freeze({
    rename: port.renameProject,
    history: port.readHistory,
  });
}
