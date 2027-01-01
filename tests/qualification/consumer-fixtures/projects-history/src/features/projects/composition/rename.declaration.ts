import { declareModule } from "@get-modular/assembly";
import { required } from "@get-modular/core";

import { ProjectHistory, Projects, ProjectSession, ProjectStore } from "./projects.contracts.ts";

export const renameDeclaration = declareModule({
  moduleId: "example/projects/rename",
  implementationId: "example/projects/rename/default",
  owner: { authority: "example", path: ["projects"] },
  provides: [Projects.provide(), ProjectHistory.provide()],
  slots: [
    ProjectStore.slot("store", required()),
    ProjectSession.slot("session", required()),
  ],
});
