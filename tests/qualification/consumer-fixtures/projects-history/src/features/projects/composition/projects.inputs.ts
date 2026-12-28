import { input } from "@get-modular/assembly";

import { projectSessionDeclaration } from "./project-session.declaration.ts";
import type { ProjectsCapabilities } from "./projects.contracts.ts";

export const projectSessionInput = input<ProjectsCapabilities>()(projectSessionDeclaration);
