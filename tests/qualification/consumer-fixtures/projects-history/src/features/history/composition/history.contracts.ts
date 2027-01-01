import { defineContract, type CapabilitiesOf } from "@get-modular/assembly";

import type { ProjectsContracts } from "../../projects/composition/projects.contracts.ts";
import type { HistoryTabPort } from "../contracts/history-tab.ts";

export const HistoryTab = defineContract<HistoryTabPort>()({ id: "example/history/tab", revision: 1 });

export type HistoryContracts = ProjectsContracts | typeof HistoryTab;
export interface HistoryCapabilities extends
  CapabilitiesOf<ProjectsContracts>,
  CapabilitiesOf<typeof HistoryTab> {}
