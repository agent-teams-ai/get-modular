import { declareModule } from "@get-modular/assembly";

import { ProjectSession } from "./projects.contracts.ts";

export const projectSessionDeclaration = declareModule({
  moduleId: "example/projects/session",
  implementationId: "example/projects/session/input",
  owner: { authority: "example", path: ["projects"] },
  provides: [ProjectSession.provide()],
  slots: [],
});
