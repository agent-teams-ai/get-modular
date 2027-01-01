import { declareModule } from "@get-modular/assembly";

import { ProjectStore } from "./projects.contracts.ts";

export const projectStoreInputDeclaration = declareModule({
  moduleId: "example/projects/store-input",
  implementationId: "example/projects/store-input/borrowed",
  owner: { authority: "example", path: ["projects"] },
  provides: [ProjectStore.provide()],
  slots: [],
});
