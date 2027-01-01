import { declareModule, defineContract, implement, type InstanceOf } from "@get-modular/assembly";
import { required } from "@get-modular/core";

import { ProjectStore, type ProjectsCapabilities } from "../../src/features/projects/composition/projects.contracts.ts";
import type { ProjectHistoryPort } from "../../src/features/projects/contracts/project-history.ts";
import type { ProjectStorePort } from "../../src/features/projects/contracts/project-store.ts";
import type { projectStoreFileModule } from "../../src/features/store-file/composition/project-store-file.module.ts";
import type { projectStoreMemoryModule } from "../../src/features/store-memory/composition/project-store-memory.module.ts";

function rejectWrongRevision(store: ProjectStorePort): void {
  const StoreV1 = defineContract<ProjectStorePort>()({ id: ProjectStore.id, revision: 1 });
  const mismatched = declareModule({
    moduleId: "example/test/stale-provider",
    implementationId: "example/test/stale-provider/default",
    owner: { authority: "example", path: ["test"] },
    provides: [StoreV1.provide()],
    slots: [],
  });
  // @ts-expect-error The feature map accepts the r2 provider token only.
  implement<ProjectsCapabilities>()(mismatched, async () => ({ instance: {}, capabilities: { [ProjectStore.id]: store } }));
}

function rejectForeignSlot(): void {
  const Other = defineContract<string>()({ id: "example/test/foreign", revision: 1 });
  const foreign = declareModule({
    moduleId: "example/test/foreign-consumer",
    implementationId: "example/test/foreign-consumer/default",
    owner: { authority: "example", path: ["test"] },
    provides: [],
    slots: [Other.slot("foreign", required())],
  });
  // @ts-expect-error A slot outside the feature map cannot be bound.
  implement<ProjectsCapabilities>()(foreign, async () => ({ instance: {}, capabilities: {} }));
}

function rejectMissingSignal(history: ProjectHistoryPort): void {
  // @ts-expect-error An ordinary call needs a supplied AbortSignal.
  void history.readHistory({ projectId: "p1" });
}

function rejectWriteFromRoot(
  memory: InstanceOf<typeof projectStoreMemoryModule>, file: InstanceOf<typeof projectStoreFileModule>,
): void {
  // @ts-expect-error The memory root borrows only read.
  void memory.renameProject;
  // @ts-expect-error The file root borrows only read.
  void file.renameProject;
}

void [rejectWrongRevision, rejectForeignSlot, rejectMissingSignal, rejectWriteFromRoot];
