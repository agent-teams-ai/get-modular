import { dirname, join } from "node:path";
import type { Edit, SourceFile } from "../../contracts.js";
import type { AddRequest } from "./add-request.js";
import { inspectDirectory, readRegularText } from "./create-files.js";

const feature = "store-file";
const file = "project-store-file";
const moduleId = "example/projects/store-file";
const implementationId = moduleId + "/default";
const featureRoot = "src/features/" + feature;
const composition = featureRoot + "/composition";
export const fileEntry = composition + "/" + file + ".module.ts";
export const fileAdapterImport = "../../projects/composition/store-file-adapter.ts";
export const fileAdapterSource = "src/features/projects/adapters/outbound/store-file/open-file-project-store.ts";
const adapterSurface = "src/features/projects/composition/store-file-adapter.ts";

type FileProviderRequest = Extract<AddRequest, { readonly target: "module" }> & {
  readonly moduleId: typeof moduleId;
  readonly implementationId: string;
};

export function isProjectsFileProvider(request: AddRequest): request is FileProviderRequest {
  return request.target === "module" && request.feature === feature && request.file === file
    && request.provides === "example/projects/store" && request.moduleId === moduleId
    && request.implementationId === implementationId;
}

type FirstProvider = { readonly state: "missing-body" | "ready"; readonly source: SourceFile };

export async function firstFileProvider(root: string, sources: readonly SourceFile[]): Promise<FirstProvider | undefined> {
  if (!sources.some(({ relativePath }) => relativePath === adapterSurface)) {
    return undefined;
  }
  const selected = await inspectDirectory(join(root, featureRoot), true);
  if (selected.names.some(name => name !== "composition")) {
    return undefined;
  }
  const hasComposition = selected.names.includes("composition");
  if (hasComposition) {
    const plan = await inspectDirectory(join(root, composition));
    if (plan.names.length !== 1 || plan.names[0] !== file + ".module.ts") {
      return undefined;
    }
  }
  await inspectDirectory(join(root, dirname(fileAdapterSource)));
  const text = await readRegularText(join(root, fileAdapterSource), fileAdapterSource);
  return { state: hasComposition ? "ready" : "missing-body", source: { relativePath: fileAdapterSource, text } };
}

export function fileProviderEdits(): readonly Edit[] {
  const add = (name: string, after: string): Edit => ({ path: composition + "/" + name, before: null, after });
  return [
    add("store-file.contracts.ts", `import type { CapabilitiesOf } from "@get-modular/assembly";

import type { ProjectsContracts } from "../../projects/composition/projects.contracts.js";

export type StoreFileContracts = ProjectsContracts;
export interface StoreFileCapabilities extends CapabilitiesOf<ProjectsContracts> {}
`),
    add("project-store-file.declaration.ts", `import { declareModule } from "@get-modular/assembly";

import { ProjectStore } from "../../projects/composition/projects.contracts.js";

export const projectStoreFileDeclaration = declareModule({
  moduleId: "${moduleId}",
  implementationId: "${implementationId}",
  owner: { authority: "example", path: ["store-file"] },
  provides: [ProjectStore.provide()],
  slots: [],
});
`),
    add("store-file.group.ts", `import { group } from "@get-modular/assembly";

import { projectStoreFileModule } from "./project-store-file.module.js";

export const storeFileGroup = group("store-file", [
  projectStoreFileModule,
]);
`),
  ];
}
