import { implement } from "@get-modular/assembly";

import { ProjectStore } from "../../projects/composition/projects.contracts.ts";
import { createMemoryProjectStore } from "../adapters/outbound/create-memory-project-store.ts";
import { projectStoreMemoryDeclaration } from "./project-store-memory.declaration.ts";
import type { StoreMemoryCapabilities } from "./store-memory.contracts.ts";

export const projectStoreMemoryModule = implement<StoreMemoryCapabilities>()(projectStoreMemoryDeclaration, async () => {
  const store = createMemoryProjectStore();
  return { instance: { read: store.read }, capabilities: { [ProjectStore.id]: store } };
});
