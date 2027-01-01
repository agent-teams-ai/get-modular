import { implement, type FactoryDependencies } from "@get-modular/assembly";

import { readProjectHistory } from "../application/use-cases/read-project-history.ts";
import { renameProject } from "../application/use-cases/rename-project.ts";
import type { ProjectHistoryPort } from "../contracts/project-history.ts";
import type { ProjectsPort } from "../contracts/projects.ts";
import { ProjectHistory, Projects, type ProjectsCapabilities } from "./projects.contracts.ts";
import { renameDeclaration } from "./rename.declaration.ts";

export function createProjects(dependencies: FactoryDependencies<ProjectsCapabilities, typeof renameDeclaration>) {
  const commands: ProjectsPort = {
    renameProject: (input, options) => renameProject(dependencies, { input, options }),
  };
  const queries: ProjectHistoryPort = {
    readHistory: (input, options) => readProjectHistory(dependencies, { input, options }),
  };
  return {
    instance: { ...commands, ...queries },
    capabilities: { [Projects.id]: commands, [ProjectHistory.id]: queries },
  };
}

export const renameModule = implement<ProjectsCapabilities>()(renameDeclaration, async (dependencies) => createProjects(dependencies));
