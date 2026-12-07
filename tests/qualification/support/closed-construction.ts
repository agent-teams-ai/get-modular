import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyStage0HandoffAt } from "../../../architecture/tooling/build-core.ts";
import { buildDependencies, verifyBuildDependencies } from "./build-dependencies.ts";
import {
  clearConstructionCaches,
  closedEnvironment,
  createNetworkControl,
  type NetworkControl,
} from "./closed-environment.ts";
import {
  copySource,
  createIsolatedProductionFixture,
  createProductionStageFixture,
  succeeds,
  type IsolatedProductionFixture,
  type ProductionStageExecution,
  type ProductionStageFixture,
  type Stage0Handoff,
} from "./production-construction.ts";
import type { ConstructionSource } from "./source-archive.ts";

export interface ClosedCommand {
  readonly operation: "install" | "node";
  readonly cwd: string;
  readonly args: readonly string[];
  readonly result: {
    readonly status: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly error: string | null;
    readonly stdout: string;
    readonly stderr: string;
  };
  readonly control: {
    readonly pid: number;
    readonly networkNamespace: string;
    readonly readOnlyRoot: string;
    readonly readOnlyErrno: number;
    readonly networkDenied: boolean;
    readonly environment: Readonly<Record<string, string>>;
  };
}
export interface ClosedConstructionStage {
  readonly id: "stage0" | "stage1";
  readonly root: string;
  readonly source: string;
  readonly dependencies: string;
  readonly environment: Readonly<Record<string, string>>;
  readonly inventory: { readonly path: string; readonly sha256: string; readonly entries: number };
  readonly commands: readonly ClosedCommand[];
  readonly cacheResets: number;
}
export interface ClosedConstructionRoot {
  readonly id: "reference" | "recovery";
  readonly root: string;
  readonly stages: readonly ClosedConstructionStage[];
  readonly handoff: Stage0Handoff;
}
export interface ClosedConstruction {
  readonly temporary: string;
  readonly dependencyRoot: string;
  readonly dependencySha256: string;
  readonly dependencyEntries: readonly unknown[];
  readonly sourceSha256: string;
  readonly network: NetworkControl;
  readonly roots: readonly ClosedConstructionRoot[];
  dispose(): Promise<void>;
}
type Spawn = ReturnType<typeof spawnSync>;

function observation(result: Spawn): ClosedCommand["result"] {
  return {
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    stdout: result.stdout?.toString("utf8") ?? "",
    stderr: result.stderr?.toString("utf8") ?? "",
  };
}
function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export async function createClosedConstruction(input: {
  readonly repository: string;
  readonly temporary: string;
  readonly output: string;
  readonly source: readonly ConstructionSource[];
  readonly sourceSha256: string;
}): Promise<ClosedConstruction> {
  const { repository, temporary, output, source, sourceSha256 } = input;
  const node = process.execPath;
  const pnpm = process.env.PNPM_HOME
    ? join(process.env.PNPM_HOME, "pnpm")
    : process.env.npm_execpath ?? "pnpm";
  const store = await realpath(join(repository, "node_modules/.pnpm-store"));
  const dependencyRoot = await realpath(join(repository, "node_modules/.pnpm"));
  const dependencyEntries = await buildDependencies(repository, await buildDependencies(repository, []));
  const network = await createNetworkControl(temporary);
  const roots: ClosedConstructionRoot[] = [];
  const installedInventories = new Map<string, readonly unknown[]>();
  const stageFixtures = new Map<string, IsolatedProductionFixture>();

  async function fixture(id: "reference" | "recovery"): Promise<IsolatedProductionFixture> {
    const root = join(temporary, id);
    await mkdir(root, { recursive: true });
    const stageRecords: ClosedConstructionStage[] = [];
    const fixtures = new Map<string, ProductionStageFixture>();
    for (const stageId of ["stage0", "stage1"] as const) {
      const stageRoot = join(root, stageId);
      const dependencies = join(stageRoot, "dependencies");
      const sourceRoot = join(stageRoot, "source");
      await mkdir(dependencies, { recursive: true });
      await mkdir(sourceRoot, { recursive: true });
      const userConfig = join(stageRoot, "empty.npmrc");
      await writeFile(userConfig, "", { flag: "wx" });
      let cacheResets = 0;
      const clearCaches = async () => {
        await clearConstructionCaches(stageRoot);
        cacheResets++;
      };
      await clearCaches();
      const environment = closedEnvironment(stageRoot, node, pnpm, store);
      const commands: ClosedCommand[] = [];
      const run = (operation: "install" | "node", cwd: string, args: readonly string[]) => {
        if (operation === "node") {
          assert.equal(realpathSync(join(cwd, "node_modules")), join(dependencies, "node_modules"),
            "stage command uses its own dependency tree");
        }
        const index = commands.length;
        const report = join(output, `namespace-${id}-${stageId}-${index}.json`);
        const commandFile = join(output, `command-${id}-${stageId}-${index}.json`);
        const childPath = join(dependencies, "tests/qualification/support/closed-construction-command.ts");
        const immutableRoot = operation === "install" ? store : dependencies;
        const result = spawnSync(node, [
          childPath,
          operation,
          immutableRoot,
          report,
          process.platform === "win32" ? "windows" : "linux",
          ...args,
        ], {
          cwd,
          encoding: "utf8",
          timeout: operation === "install" ? 180_000 : 120_000,
          maxBuffer: 8 * 1024 * 1024,
          env: { ...process.env, ...environment },
        });
        let control: ClosedCommand["control"] | undefined;
        try {
          control = JSON.parse(readFileSync(report, "utf8"));
        } catch (error) {
          assert.fail(`missing closed command control ${id}/${stageId}/${index}: ${String(error)}`);
        }
        assert.equal(control?.pid, 1, "child command runs as namespace PID 1");
        assert.notEqual(control?.networkNamespace, network.namespace, "child has an independent network namespace");
        assert.equal(control?.readOnlyRoot, immutableRoot, "exact immutable root is reported");
        assert.equal(control?.readOnlyErrno, 30, "immutable root rejects writes with EROFS");
        assert.equal(control?.networkDenied, true, "child network is denied");
        assert.deepEqual(control?.environment, environment, "isolated stage environment is exact");
        const observed = observation(result);
        writeFileSync(commandFile, JSON.stringify({ operation, cwd, args, result: observed, control }) + "\n",
          { flag: "wx", mode: 0o600 });
        commands.push({ operation, cwd, args, result: observed, control: control! });
        return result;
      };

      await copySource(repository, dependencies, source);
      const installed = run("install", dependencies, []);
      succeeds(installed);
      await verifySource(dependencies, source);
      const installedEntries = await buildDependencies(dependencies, await buildDependencies(dependencies, []), true);
      verifyBuildDependencies(dependencyEntries, installedEntries, dependencies, { independentCopies: true });
      installedInventories.set(`${id}:${stageId}`, installedEntries);
      const inventoryPath = `dependencies-${id}-${stageId}.json`;
      const encoded = JSON.stringify(installedEntries);
      writeFileSync(join(output, inventoryPath), encoded + "\n", { flag: "wx", mode: 0o600 });
      await clearCaches();
      const execution: ProductionStageExecution = {
        dependencyRoot: dependencies,
        cacheRoot: join(stageRoot, "cache"),
        run: (cwd, args) => run("node", cwd, args),
        clearCaches,
      };
      const stageFixture = await createProductionStageFixture(dependencies, sourceRoot, execution, stageId);
      fixtures.set(stageId, stageFixture);
      stageRecords.push({
        id: stageId,
        root: stageRoot,
        source: sourceRoot,
        dependencies,
        environment,
        inventory: { path: inventoryPath, sha256: sha256(encoded), entries: installedEntries.length },
        commands,
        get cacheResets() { return cacheResets; },
      });
    }
    const stage0 = fixtures.get("stage0");
    const stage1 = fixtures.get("stage1");
    assert.ok(stage0 && stage1);
    const construction = await createIsolatedProductionFixture(stage0, stage1);
    stageFixtures.set(id, construction);
    roots.push({
      id,
      root,
      stages: stageRecords,
      get handoff() {
        if (!construction.handoff) throw new Error(`construction.${id}.handoff-missing`);
        return construction.handoff;
      },
    });
    return construction;
  }

  try {
    const [reference, recovery] = await Promise.all([
      fixture("reference"),
      fixture("recovery"),
    ]);
    return {
      temporary,
      dependencyRoot,
      dependencySha256: sha256(JSON.stringify(dependencyEntries)),
      dependencyEntries,
      sourceSha256,
      network,
      roots,
      async dispose() {
        await network.dispose();
        await rm(temporary, { recursive: true, force: true });
      },
      async finish() {
        // Keep the full stage handoff evidence after the reference workspace is
        // intentionally cleaned to prove the second build starts cold.
        for (const root of roots) {
          for (const stage of root.stages) {
            await verifySource(stage.dependencies, source);
            await verifySource(stage.source, source);
            const installed = await buildDependencies(stage.dependencies, await buildDependencies(stage.dependencies, []), true);
            verifyBuildDependencies(dependencyEntries, installed, stage.dependencies, { independentCopies: true });
            assert.deepEqual(installed, installedInventories.get(`${root.id}:${stage.id}`));
          }
          if (root.id === "recovery") {
            const stage0 = root.stages.find(stage => stage.id === "stage0")!;
            const stage1 = root.stages.find(stage => stage.id === "stage1")!;
            await verifyStage0HandoffAt(stage0.source, root.handoff);
            await verifyStage0HandoffAt(stage1.source, root.handoff);
          }
        }
        const current = await buildDependencies(repository, await buildDependencies(repository, []));
        verifyBuildDependencies(dependencyEntries, current, repository);
        return {
          roots,
          sourceSha256,
          dependencySha256: sha256(JSON.stringify(dependencyEntries)),
          dependencyEntries,
        };
      },
    } as ClosedConstruction & { finish(): Promise<unknown> };
  } catch (error) {
    await network.dispose();
    await rm(temporary, { recursive: true, force: true });
    throw error;
  }
}
