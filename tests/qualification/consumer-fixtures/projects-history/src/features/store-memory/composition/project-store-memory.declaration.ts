import { declareModule } from "@get-modular/assembly";

import { ProjectStore } from "../../projects/composition/projects.contracts.ts";

export const projectStoreMemoryDeclaration = declareModule({
  moduleId: "example/projects/store-memory",
  implementationId: "example/projects/store-memory/default",
  owner: { authority: "example", path: ["store-memory"] },
  provides: [ProjectStore.provide()],
  slots: [],
});
