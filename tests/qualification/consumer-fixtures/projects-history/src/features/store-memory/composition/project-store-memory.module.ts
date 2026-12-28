import { implement } from "@get-modular/assembly";

import { ProjectStore } from "../../projects/composition/projects.contracts.ts";
import type { ProjectSnapshot, ProjectStorePort } from "../../projects/contracts/project-store.ts";
import { createMemoryProjectStore } from "../adapters/outbound/create-memory-project-store.ts";
import { projectStoreMemoryDeclaration } from "./project-store-memory.declaration.ts";
import type { StoreMemoryCapabilities } from "./store-memory.contracts.ts";

export function makeProjectStoreMemoryModule(
  seed?: ProjectSnapshot,
  observe: (store: ProjectStorePort) => ProjectStorePort = (store) => store,
) {
  return implement<StoreMemoryCapabilities>()(projectStoreMemoryDeclaration, async () => {
    const port = observe(createMemoryProjectStore(seed));
    return { instance: { read: port.read }, capabilities: { [ProjectStore.id]: port } };
  });
}

export const projectStoreMemoryModule = makeProjectStoreMemoryModule();
