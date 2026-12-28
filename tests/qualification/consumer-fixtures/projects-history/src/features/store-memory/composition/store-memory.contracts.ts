import type { CapabilitiesOf } from "@get-modular/assembly";

import type { ProjectsContracts } from "../../projects/composition/projects.contracts.ts";

export type StoreMemoryContracts = ProjectsContracts;
export interface StoreMemoryCapabilities extends CapabilitiesOf<ProjectsContracts> {}
