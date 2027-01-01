import type { Assembly } from "@get-modular/assembly";

import type { HistoryCapabilities } from "../features/history/composition/history.contracts.ts";
import { historyGroup } from "../features/history/composition/history.group.ts";
import { historyModule } from "../features/history/composition/history.module.ts";
import type { ProjectsCapabilities } from "../features/projects/composition/projects.contracts.ts";
import { projectsGroup } from "../features/projects/composition/projects.group.ts";
import { projectSessionInput } from "../features/projects/composition/projects.inputs.ts";
import { renameModule } from "../features/projects/composition/rename.module.ts";
import type { StoreMemoryCapabilities } from "../features/store-memory/composition/store-memory.contracts.ts";
import { storeMemoryGroup } from "../features/store-memory/composition/store-memory.group.ts";

export interface ProjectsMemoryCapabilities extends ProjectsCapabilities, HistoryCapabilities, StoreMemoryCapabilities {}

export function composeProjectsMemory(api: Assembly<ProjectsMemoryCapabilities>) {
  return api.prepare({
    profileId: "example/projects-memory",
    modules: [projectsGroup, historyGroup, storeMemoryGroup],
    roots: { projects: renameModule, history: historyModule },
    inputs: { session: projectSessionInput },
  });
}
