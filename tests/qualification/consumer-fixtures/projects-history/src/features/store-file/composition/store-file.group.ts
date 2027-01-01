import { group } from "@get-modular/assembly";

import { projectStoreFileModule } from "./project-store-file.module.ts";

export const storeFileGroup = group("store-file", [
  projectStoreFileModule,
]);
