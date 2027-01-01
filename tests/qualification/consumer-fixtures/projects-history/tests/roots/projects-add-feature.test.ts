import { createProjectWriteAuthority } from "../../src/features/projects/composition/write-authority.ts";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

import { assemblyFor } from "@get-modular/assembly";
import type { HistoryCapabilities } from "../../src/features/history/composition/history.contracts.ts";
import type { ProjectsCapabilities } from "../../src/features/projects/composition/projects.contracts.ts";

const fixture = fileURLToPath(new URL("../../", import.meta.url));
const repository = fileURLToPath(new URL("../../../../../../", import.meta.url));
const runFile = promisify(execFile);

async function contents(directory: string): Promise<Readonly<Record<string, string>>> {
  const paths = (await readdir(directory, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  return Object.fromEntries(await Promise.all(paths.map(async (path) => [path.slice(directory.length), await readFile(path, "utf8")] as const)));
}

// A separate root extends the existing one with only a new feature group and root.
const extendedRoot = `import type { Assembly } from "@get-modular/assembly";
import type { HistoryCapabilities } from "../features/history/composition/history.contracts.ts";
import { historyGroup } from "../features/history/composition/history.group.ts";
import { historyModule } from "../features/history/composition/history.module.ts";
import { projectsGroup } from "../features/projects/composition/projects.group.ts";
import { projectSessionInput, projectStoreInput } from "../features/projects/composition/projects.inputs.ts";
import { renameModule } from "../features/projects/composition/rename.module.ts";
export function composeExtended(api: Assembly<HistoryCapabilities>) {
  return api.prepare({ profileId: "test/projects-with-history", modules: [projectsGroup, historyGroup],
    roots: { projects: renameModule, history: historyModule }, inputs: { session: projectSessionInput, store: projectStoreInput } });
}
`;

test("adding the History feature to an existing Projects root preserves its source and store owner", { timeout: 120000 }, async () => {
  // Stay below the installed checkout so Node and TypeScript resolve the same public packages.
  const directory = await mkdtemp(join(fixture, ".add-history-"));
  try {
    const features = join(directory, "src", "features");
    const composition = join(directory, "src", "composition");
    await mkdir(features, { recursive: true });
    await mkdir(composition, { recursive: true });
    await cp(join(fixture, "src/features/projects"), join(features, "projects"), { recursive: true });
    await cp(join(fixture, "src/composition/projects-borrowed.root.ts"), join(composition, "projects-borrowed.root.ts"));
    const before = await contents(join(features, "projects"));
    const oldRoot = await readFile(join(composition, "projects-borrowed.root.ts"), "utf8");
    const config = join(directory, "tsconfig.json");
    const check = async (root: string) => {
      await writeFile(config, JSON.stringify({ extends: join(repository, "tests/tsconfig.native-tooling.json"), files: [root], include: [] }));
      try {
        await runFile(process.execPath, [join(repository, "node_modules/typescript/bin/tsc"), "-p", config, "--noEmit"]);
      } catch (error) {
        if (error && typeof error === "object" && "stdout" in error && typeof error.stdout === "string") {
          throw new Error(`Projects add-feature typecheck failed:\n${error.stdout}`, { cause: error });
        }
        throw error;
      }
    };
    const load = async <T>(relative: string): Promise<T> => import(pathToFileURL(join(directory, relative)).href) as Promise<T>;
    await check("src/composition/projects-borrowed.root.ts");
    const { composeProjectsBorrowed } = await load<typeof import("../../src/composition/projects-borrowed.root.ts")>("src/composition/projects-borrowed.root.ts");
    const { createMemoryProjectStore } = await load<typeof import("../../src/features/projects/composition/store-memory-adapter.ts")>("src/features/projects/composition/store-memory-adapter.ts");
    const { ProjectSession, ProjectStore } = await load<typeof import("../../src/features/projects/composition/projects.contracts.ts")>("src/features/projects/composition/projects.contracts.ts");
    const store = createMemoryProjectStore();
    const session = Object.freeze({ readableProjectIds: ["p1"], writeAuthority: createProjectWriteAuthority(["p1"]).authority });
    const inputs = { session: { [ProjectSession.id]: session }, store: { [ProjectStore.id]: store } };
    const options = { signal: new AbortController().signal };
    const initial = await composeProjectsBorrowed(assemblyFor<ProjectsCapabilities>());
    assert.equal(initial.status, "prepared");
    const beforeRun = await initial.prepared.run({ inputs, signal: options.signal });
    assert.equal(beforeRun.status, "succeeded");
    assert.deepEqual(await beforeRun.roots.projects.renameProject({ projectId: "p1", name: "Beta", expectedRevision: 1 }, options), { kind: "applied", revision: 2 });

    await cp(join(fixture, "src/features/history"), join(features, "history"), { recursive: true });
    await writeFile(join(composition, "projects-extended.root.ts"), extendedRoot);
    await check("src/composition/projects-extended.root.ts");
    assert.deepEqual(await contents(join(features, "projects")), before);
    assert.equal(await readFile(join(composition, "projects-borrowed.root.ts"), "utf8"), oldRoot);
    const { composeExtended } = await load<{ composeExtended: typeof import("../../src/composition/projects-memory.root.ts")["composeProjectsMemory"] }>("src/composition/projects-extended.root.ts");
    const extended = await composeExtended(assemblyFor<HistoryCapabilities>());
    assert.equal(extended.status, "prepared");
    const afterRun = await extended.prepared.run({ inputs, signal: options.signal });
    assert.equal(afterRun.status, "succeeded");
    assert.deepEqual(afterRun.created.map(({ implementationId }) => implementationId), ["example/projects/rename/default", "example/history/tab/default"]);
    assert.deepEqual(await afterRun.roots.history.readHistory({ projectId: "p1" }, options), {
      kind: "found", projectId: "p1", revision: 2,
      entries: [{ projectId: "p1", previousName: "Alpha", name: "Beta", revision: 2 }],
    });
    assert.deepEqual(await afterRun.roots.projects.renameProject({ projectId: "p1", name: "Gamma", expectedRevision: 1 }, options), { kind: "rejected", reason: "revision-conflict" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
