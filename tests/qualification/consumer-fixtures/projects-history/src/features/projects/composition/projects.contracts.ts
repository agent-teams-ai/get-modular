import { defineContract, type CapabilitiesOf } from "@get-modular/assembly";

import type { ProjectHistoryPort } from "../contracts/project-history.ts";
import type { ProjectStorePort } from "../contracts/project-store.ts";
import type { ProjectsPort, ProjectSession as ProjectSessionValue } from "../contracts/projects.ts";

export const Projects = defineContract<ProjectsPort>()({ id: "example/projects/rename", revision: 1 });
export const ProjectHistory = defineContract<ProjectHistoryPort>()({ id: "example/projects/history", revision: 1 });
export const ProjectStore = defineContract<ProjectStorePort>()({ id: "example/projects/store", revision: 1 });
export const ProjectSession = defineContract<ProjectSessionValue>()({ id: "example/projects/session", revision: 1 });

export type ProjectsContracts = typeof Projects | typeof ProjectHistory | typeof ProjectStore | typeof ProjectSession;
export interface ProjectsCapabilities extends CapabilitiesOf<ProjectsContracts> {}
