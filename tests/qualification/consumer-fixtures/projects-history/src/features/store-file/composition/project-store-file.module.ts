import { implement } from "@get-modular/assembly";
import { scoped } from "@get-modular/resources";

import { ProjectStore } from "../../projects/composition/projects.contracts.ts";
import { openFileProjectStore } from "../adapters/outbound/open-file-project-store.ts";
import { projectStoreFileDeclaration } from "./project-store-file.declaration.ts";
import type { StoreFileCapabilities } from "./store-file.contracts.ts";

const seed = Object.freeze({ projectId: "p1", name: "Alpha", revision: 1, history: Object.freeze([]) });

export const projectStoreFileModule = implement<StoreFileCapabilities>()(
  projectStoreFileDeclaration,
  async (_dependencies, { resources }) => {
    const owned = await resources.setup({
      name: "project-store-file",
      setup: ({ signal }) => openFileProjectStore(seed, signal),
      cleanup: (store) => store.close(),
    });
    return { instance: { read: owned.port.read }, capabilities: { [ProjectStore.id]: owned.port } };
  },
  scoped,
);
