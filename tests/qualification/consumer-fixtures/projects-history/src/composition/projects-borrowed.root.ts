import type { Assembly } from "@get-modular/assembly";

import type { ProjectsCapabilities } from "../features/projects/composition/projects.contracts.ts";
import { projectsGroup } from "../features/projects/composition/projects.group.ts";
import { projectSessionInput, projectStoreInput } from "../features/projects/composition/projects.inputs.ts";
import { renameModule } from "../features/projects/composition/rename.module.ts";

export function composeProjectsBorrowed(api: Assembly<ProjectsCapabilities>) {
  return api.prepare({
    profileId: "example/projects-borrowed",
    modules: [projectsGroup],
    roots: { projects: renameModule },
    inputs: { session: projectSessionInput, store: projectStoreInput },
  });
}
