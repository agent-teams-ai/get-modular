import { join } from "node:path";
import type { Edit, SourceFile } from "../../contracts.ts";
import type { AddRequest } from "./add-request.ts";
import { inspectDirectory, readRegularText } from "./create-files.ts";

const feature = "store-file";
const file = "project-store-file";
const moduleId = "example/projects/store-file";
const implementationId = moduleId + "/default";
const featureRoot = "src/features/" + feature;
const composition = featureRoot + "/composition";
export const fileEntry = composition + "/" + file + ".module.ts";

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

export async function firstFileProvider(root: string): Promise<FirstProvider | undefined> {
  const source = await inspectDirectory(join(root, "src"), true);
  if (!source.names.includes("features")) {
    return undefined;
  }
  const selected = await inspectDirectory(join(root, featureRoot), true);
  if (!selected.names.includes("adapters") || selected.names.some(name => name !== "adapters" && name !== "composition")) {
    return undefined;
  }
  const plan = await inspectDirectory(join(root, composition), true);
  const expected = file + ".module.ts";
  if (plan.target !== null && (plan.names.length !== 1 || plan.names[0] !== expected)) {
    return undefined;
  }
  const adapters = await inspectDirectory(join(root, featureRoot, "adapters"));
  if (adapters.names.length !== 1 || adapters.names[0] !== "outbound") {
    return undefined;
  }
  const outbound = join(root, featureRoot, "adapters/outbound");
  const contents = await inspectDirectory(outbound);
  const adapter = "open-file-project-store.ts";
  if (contents.names.length !== 1 || contents.names[0] !== adapter) {
    return undefined;
  }
  const relativePath = featureRoot + "/adapters/outbound/" + adapter;
  const text = await readRegularText(join(outbound, adapter), relativePath);
  return { state: plan.target === null ? "missing-body" : "ready", source: { relativePath, text } };
}

export function fileProviderEdits(): readonly Edit[] {
  const add = (name: string, after: string): Edit => ({ path: composition + "/" + name, before: null, after });
  return [
    add("store-file.contracts.ts", `import type { CapabilitiesOf } from "@get-modular/assembly";

import type { ProjectsContracts } from "../../projects/composition/projects.contracts.ts";

export type StoreFileContracts = ProjectsContracts;
export interface StoreFileCapabilities extends CapabilitiesOf<ProjectsContracts> {}
`),
    add("project-store-file.declaration.ts", `import { declareModule } from "@get-modular/assembly";

import { ProjectStore } from "../../projects/composition/projects.contracts.ts";

export const projectStoreFileDeclaration = declareModule({
  moduleId: "${moduleId}",
  implementationId: "${implementationId}",
  owner: { authority: "example", path: ["store-file"] },
  provides: [ProjectStore.provide()],
  slots: [],
});
`),
    add("store-file.group.ts", `import { group } from "@get-modular/assembly";

import { projectStoreFileModule } from "./project-store-file.module.ts";

export const storeFileGroup = group("store-file", [
  projectStoreFileModule,
]);
`),
  ];
}
