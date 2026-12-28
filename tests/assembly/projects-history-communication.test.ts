import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { observeSourceGraph } from "@agent-teams/engineering-foundation/source-graph";
import { checkModuleLayout, type LayoutImport } from "@get-modular/conformance";
import { createProcessExecutor } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";
import { linkProjectsWorkspacePackages } from "./projects-workspace-packages.ts";

const repository = resolve(import.meta.dirname, "../..");
const fixture = join(repository, "tests/qualification/consumer-fixtures/projects-history");
const observed = join(fixture, "variants/observed");
const executor = createProcessExecutor(createNodeProcessAdapter());

const baseFeatures = ["history", "projects", "store-file", "store-memory"];
// The borrowed provider is used exclusively by the base borrowed root.
const borrowedDeclaration = "src/features/projects/composition/project-store-input.declaration.ts";
const replacements = [
  "src/composition/projects-state-file.root.ts",
  "src/composition/projects-state-memory.root.ts",
  "src/features/history/composition/history.contracts.ts",
  "src/features/history/composition/history.declaration.ts",
  "src/features/history/composition/history.module.ts",
  "src/features/projects/composition/projects.contracts.ts",
  "src/features/projects/composition/projects.inputs.ts",
  "src/features/projects/composition/rename.declaration.ts",
  "src/features/projects/composition/rename.module.ts",
] as const;
const overlays = [
  ...replacements,
  "src/features/projects/composition/project-errors.declaration.ts",
  "src/features/projects/composition/project-view.declaration.ts",
  "src/features/projects/contracts/project-projection.ts",
  "src/features/projects/contracts/project-tab.ts",
  "src/features/projects-overview/composition/projects-overview.contracts.ts",
  "src/features/projects-overview/composition/projects-overview.declaration.ts",
  "src/features/projects-overview/composition/projects-overview.group.ts",
  "src/features/projects-overview/composition/projects-overview.module.ts",
  "src/features/projects-screen/composition/projects-screen.contracts.ts",
  "src/features/projects-screen/composition/projects-screen.declaration.ts",
  "src/features/projects-screen/composition/projects-screen.group.ts",
  "src/features/projects-screen/composition/projects-screen.module.ts",
  "tests/history-admission-types.ts",
  "tests/projects-history-e2e.test.ts",
  "tests/projects-state.test.ts",
  "tests/projects-tabs.test.ts",
] as const;

async function sourcePaths(root: string, folder: string): Promise<string[]> {
  const directory = join(root, folder);
  return (await readdir(directory, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1).replaceAll("\\", "/"))
    .sort();
}

async function copySelection(root: string, paths: readonly string[], destination: string, suffix = ""): Promise<void> {
  for (const path of paths) {
    const target = join(destination, path);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(join(root, path + suffix), target);
  }
}

async function runNode(args: readonly string[], cwd: string): Promise<string> {
  const environment = Object.fromEntries(Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[0] !== "NODE_TEST_CONTEXT" && entry[1] !== undefined,
  ));
  const result = await executor.run({
    command: process.execPath, args, cwd, environment: { ...environment, NODE_PATH: "", NODE_OPTIONS: "" },
    timeoutMs: 180_000, maxCaptureBytesTotal: 2 * 1024 * 1024,
  });
  assert.equal(result.signal, null);
  assert.equal(result.exitCode, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

test("observed Projects materializes one checked layout and exercises both real roots", { timeout: 360_000 }, async (context) => {
  const root = await mkdtemp(join(tmpdir(), "gm-projects-observed-TEST-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const base = (await Promise.all(baseFeatures.map((feature) => sourcePaths(fixture, "src/features/" + feature))))
    .flat().filter((path) => path !== borrowedDeclaration);
  for (const file of replacements) {
    if (file.startsWith("src/features/")) assert.ok(base.includes(file), `missing base replacement: ${file}`);
  }
  await copySelection(fixture, [...base.filter((path) => !overlays.some((overlay) => overlay === path)), "p7-fixture.ts"], root);
  // Overlay templates are partial trees. Their relative imports resolve in the assembled TEST.
  await copySelection(observed, overlays, root, ".fixture");
  const files = [...new Set([...base, ...overlays.filter((path) => path.startsWith("src/"))])].sort();
  assert.deepEqual(await sourcePaths(root, "src"), files);

  const graph = await observeSourceGraph({ consumerRoot: root, roots: ["src"] });
  assert.deepEqual(graph.files, files);
  assert.deepEqual(graph.parseFailures, []);
  assert.deepEqual(graph.unresolved, []);
  assert.deepEqual(graph.unresolvedRuntimeReferences, []);
  const imports: LayoutImport[] = graph.edges.map(({ from, to, mode }) => ({
    from, to, mode: mode === "type-only" ? "type" : "value",
  }));
  const exports = graph.runtimeExports.filter(({ path }) => path.includes("/application/use-cases/"));
  assert.ok(exports.every(({ status }) => status === "complete"));
  const useCaseExports = Object.fromEntries(exports.map(({ path, exports }) => [path, exports]));
  assert.deepEqual(checkModuleLayout({ files, imports, useCaseExports }), {
    violations: [], moduleCount: 6, featureCount: 6,
    modulesPerFeature: {
      "src/features/history": 1,
      "src/features/projects": 1,
      "src/features/projects-overview": 1,
      "src/features/projects-screen": 1,
      "src/features/store-file": 1,
      "src/features/store-memory": 1,
    },
  });

  await writeFile(join(root, "package.json"), '{"private":true,"type":"module"}\n');
  await linkProjectsWorkspacePackages(root, ["assembly", "conformance", "core", "observation", "resources"]);
  const nodeTypes = join(root, "node_modules", "@types");
  await mkdir(nodeTypes, { recursive: true });
  await symlink(await realpath(join(repository, "node_modules", "@types", "node")), join(nodeTypes, "node"), "junction");
  await writeFile(join(root, "tsconfig.json"), JSON.stringify({
    extends: join(repository, "tests/tsconfig.native-tooling.json"),
    files: [...files, ...overlays.filter((path) => path.startsWith("tests/"))],
  }));
  await runNode([
    join(repository, "architecture/tooling/test-assembly-types.mjs"), "--projects", join(root, "tsconfig.json"),
  ], root);
  const report = await runNode(["--test", "--test-reporter=tap", "tests/projects-state.test.ts", "tests/projects-tabs.test.ts", "tests/projects-history-e2e.test.ts"], root);
  assert.match(report, /^# pass [1-9]\d*$/mu);
  for (const outcome of ["fail", "cancelled", "skipped", "todo"]) {
    assert.match(report, new RegExp(`^# ${outcome} 0$`, "mu"));
  }
  context.diagnostic(report);
});
