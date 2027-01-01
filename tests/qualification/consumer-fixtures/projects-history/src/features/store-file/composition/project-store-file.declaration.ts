import { declareModule } from "@get-modular/assembly";

import { ProjectStore } from "../../projects/composition/projects.contracts.ts";

export const projectStoreFileDeclaration = declareModule({
  moduleId: "example/projects/store-file",
  implementationId: "example/projects/store-file/default",
  owner: { authority: "example", path: ["store-file"] },
  provides: [ProjectStore.provide()],
  slots: [],
});
