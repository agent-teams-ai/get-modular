import { group } from "@get-modular/assembly";

import { renameModule } from "./rename.module.ts";

export const projectsGroup = group("projects", [
  renameModule,
]);
