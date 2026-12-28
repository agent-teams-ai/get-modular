import { createScope } from "@get-modular/resources";

import { ProjectSession } from "../features/projects/composition/projects.contracts.ts";
import type { ProjectSession as ProjectSessionValue } from "../features/projects/contracts/projects.ts";
import type { composeProjectsFile } from "./projects-file.root.ts";
import type { composeProjectsMemory } from "./projects-memory.root.ts";

type MemoryPreparation = Extract<Awaited<ReturnType<typeof composeProjectsMemory>>, { status: "prepared" }>["prepared"];
type FilePreparation = Extract<Awaited<ReturnType<typeof composeProjectsFile>>, { status: "prepared" }>["prepared"];

export function openProjectsMemory(prepared: MemoryPreparation, session: ProjectSessionValue, signal: AbortSignal) {
  return prepared.run({ inputs: { session: { [ProjectSession.id]: session } }, signal });
}

export async function openProjectsFile(prepared: FilePreparation, session: ProjectSessionValue, signal: AbortSignal) {
  const scope = createScope({ name: "projects-file-run" });
  const outcome = await prepared.run({
    inputs: { session: { [ProjectSession.id]: session } }, signal, scope: scope.resources,
  });
  if (outcome.status === "succeeded") {
    return { status: "opened", roots: outcome.roots, control: scope.control } as const;
  }
  const cleanup = await scope.control.close();
  return { status: "not-opened", outcome, cleanup, control: cleanup.complete ? undefined : scope.control } as const;
}
