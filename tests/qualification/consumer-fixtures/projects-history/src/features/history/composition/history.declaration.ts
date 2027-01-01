import { declareModule } from "@get-modular/assembly";
import { required } from "@get-modular/core";

import { ProjectHistory } from "../../projects/composition/projects.contracts.ts";
import { HistoryTab } from "./history.contracts.ts";

export const historyDeclaration = declareModule({
  moduleId: "example/history/tab",
  implementationId: "example/history/tab/default",
  owner: { authority: "example", path: ["history"] },
  provides: [HistoryTab.provide()],
  slots: [ProjectHistory.slot("history", required())],
});
