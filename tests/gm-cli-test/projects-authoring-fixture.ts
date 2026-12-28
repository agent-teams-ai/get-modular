import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { Edit, SourceFile } from "../../architecture/tooling/gm-cli-test/contracts.ts";
import { planFeatureMap } from "../../architecture/tooling/gm-cli-test/features/authoring/feature-map.ts";
import { planGroupMembership } from "../../architecture/tooling/gm-cli-test/features/authoring/group.ts";

const projectsContracts = "src/features/projects/composition/projects.contracts.ts";
const fileContracts = "src/features/store-file/composition/store-file.contracts.ts";
const fileGroup = "src/features/store-file/composition/store-file.group.ts";
export const fileModule = "src/features/store-file/composition/project-store-file.module.ts";

const sourcePaths = [
  projectsContracts,
  "src/features/projects/composition/projects.group.ts",
  "src/features/projects/composition/rename.module.ts",
  "src/features/history/composition/history.group.ts",
  "src/features/history/composition/history.module.ts",
  "src/features/store-memory/composition/store-memory.group.ts",
  "src/features/store-memory/composition/project-store-memory.module.ts",
  fileContracts, fileGroup, fileModule,
  "src/features/store-file/composition/project-store-file.declaration.ts",
  "src/composition/projects-memory.root.ts",
  "src/composition/projects-file.root.ts",
] as const;

export const projectsMapRequest = {
  kind: "add", path: fileContracts, contracts: "StoreFileContracts", capabilities: "StoreFileCapabilities",
  source: { path: projectsContracts, exportName: "ProjectsContracts", kind: "union" },
} as const;

export const projectsGroupRequest = {
  kind: "add", path: fileGroup, group: "storeFileGroup",
  entry: { path: fileModule, exportName: "projectStoreFileModule" },
} as const;

/** Use M2's existing handwritten complete map and group as independent expectations. */
export async function projectsAuthoringFixture(root: string) {
  const reference = await Promise.all(sourcePaths.map(async relativePath => ({
    relativePath, text: await readFile(join(root, relativePath), "utf8"),
  })));
  const originals = new Map<string, string>(reference.map(({ relativePath, text }) => [relativePath, text]));
  const draft: readonly SourceFile[] = reference.map(({ relativePath, text }) => {
    let edited: string;
    switch (relativePath) {
      case fileContracts:
        edited = text.replace("StoreFileContracts = ProjectsContracts;", "StoreFileContracts = never;")
          .replace("StoreFileCapabilities extends CapabilitiesOf<ProjectsContracts> {}", "StoreFileCapabilities {}");
        break;
      case fileGroup:
        edited = text.replace("  projectStoreFileModule,\n", "");
        break;
      case fileModule:
        edited = text.replace("  async (_dependencies, { resources }) => {",
          "  // The local author owns this factory body and its formatting.\n  async  (_dependencies, { resources })  => {");
        break;
      default:
        return { relativePath, text };
    }
    assert.notEqual(edited, text, relativePath);
    return { relativePath, text: edited };
  });
  return { draft, originals };
}

function applyPreview(draft: readonly SourceFile[], edits: readonly Edit[]): readonly SourceFile[] {
  return draft.map(source => {
    const edit = edits.find(candidate => candidate.path === source.relativePath);
    if (!edit) return source;
    assert.equal(edit.before, source.text);
    return { relativePath: source.relativePath, text: edit.after };
  });
}

export async function qualifyProjectsAuthoring(root: string) {
  const { draft, originals } = await projectsAuthoringFixture(root);
  const map = await planFeatureMap(draft, projectsMapRequest);
  assert.deepEqual([map.complete, map.diagnostics, map.edits.map(edit => edit.path)], [true, [], [fileContracts]]);
  const withMap = applyPreview(draft, map.edits);
  const group = await planGroupMembership(withMap, projectsGroupRequest);
  assert.deepEqual([group.complete, group.diagnostics, group.edits.map(edit => edit.path)], [true, [], [fileGroup]]);
  const edits = [...map.edits, ...group.edits];
  const updated = applyPreview(draft, edits);
  for (const { relativePath, text } of updated) {
    const authored = relativePath === fileModule ? draft.find(source => source.relativePath === fileModule)?.text
      : originals.get(relativePath);
    assert.equal(text, authored, relativePath);
  }
  const noChange = { complete: true, diagnostics: [], edits: [] };
  assert.deepEqual(await planFeatureMap(updated, projectsMapRequest), noChange);
  assert.deepEqual(await planGroupMembership(updated, projectsGroupRequest), noChange);
  return { draft, edits, updated };
}
