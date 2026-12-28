import { implement } from "@get-modular/assembly";
import { scoped } from "@get-modular/resources";

import { ProjectStore } from "../../projects/composition/projects.contracts.ts";
import type { ProjectSnapshot, ProjectStorePort } from "../../projects/contracts/project-store.ts";
import { openFileProjectStore } from "../adapters/outbound/open-file-project-store.ts";
import type { ProjectStoreFiles } from "../adapters/outbound/project-store-files.ts";
import { projectStoreFileDeclaration } from "./project-store-file.declaration.ts";
import type { StoreFileCapabilities } from "./store-file.contracts.ts";

const defaultSeed = Object.freeze({ projectId: "p1", name: "Alpha", revision: 1, history: Object.freeze([]) });

export function makeProjectStoreFileModule(
  seed: ProjectSnapshot = defaultSeed,
  files?: ProjectStoreFiles,
  observe: (store: ProjectStorePort) => ProjectStorePort = (store) => store,
) {
  return implement<StoreFileCapabilities>()(
    projectStoreFileDeclaration,
    async (_dependencies, { resources }) => {
      const owned = await resources.setup({
        name: "project-store-file",
        setup: ({ signal }) => openFileProjectStore(seed, signal, files),
        cleanup: (store) => store.close(),
      });
      const port = observe(owned.port);
      return { instance: { read: port.read }, capabilities: { [ProjectStore.id]: port } };
    },
    scoped,
  );
}

export const projectStoreFileModule = makeProjectStoreFileModule();
