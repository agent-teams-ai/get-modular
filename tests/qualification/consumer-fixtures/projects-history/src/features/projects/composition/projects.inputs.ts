import { input } from "@get-modular/assembly";

import { projectSessionDeclaration } from "./project-session.declaration.ts";
import { projectStoreInputDeclaration } from "./project-store-input.declaration.ts";
import type { ProjectsCapabilities } from "./projects.contracts.ts";

export const projectSessionInput = input<ProjectsCapabilities>()(projectSessionDeclaration);
export const projectStoreInput = input<ProjectsCapabilities>()(projectStoreInputDeclaration);
