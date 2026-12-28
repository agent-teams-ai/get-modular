import type { Assembly } from "@get-modular/assembly";

import type { HistoryCapabilities } from "../features/history/composition/history.contracts.ts";
import { historyGroup } from "../features/history/composition/history.group.ts";
import { historyModule } from "../features/history/composition/history.module.ts";
import type { ProjectsCapabilities } from "../features/projects/composition/projects.contracts.ts";
import { projectsGroup } from "../features/projects/composition/projects.group.ts";
import { projectSessionInput } from "../features/projects/composition/projects.inputs.ts";
import { renameModule } from "../features/projects/composition/rename.module.ts";
import type { StoreFileCapabilities } from "../features/store-file/composition/store-file.contracts.ts";
import { storeFileGroup } from "../features/store-file/composition/store-file.group.ts";

export interface ProjectsFileCapabilities extends ProjectsCapabilities, HistoryCapabilities, StoreFileCapabilities {}

export function composeProjectsFile(api: Assembly<ProjectsFileCapabilities>) {
  return api.prepare({
    profileId: "example/projects-file",
    modules: [projectsGroup, historyGroup, storeFileGroup],
    roots: { projects: renameModule, history: historyModule },
    inputs: { session: projectSessionInput },
  });
}
