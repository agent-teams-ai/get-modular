import { group } from "@get-modular/assembly";

import { projectStoreMemoryModule } from "./project-store-memory.module.ts";

export const storeMemoryGroup = group("store-memory", [
  projectStoreMemoryModule,
]);
