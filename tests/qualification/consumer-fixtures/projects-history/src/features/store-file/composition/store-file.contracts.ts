import type { CapabilitiesOf } from "@get-modular/assembly";

import type { ProjectsContracts } from "../../projects/composition/projects.contracts.ts";

export type StoreFileContracts = ProjectsContracts;
export interface StoreFileCapabilities extends CapabilitiesOf<ProjectsContracts> {}
