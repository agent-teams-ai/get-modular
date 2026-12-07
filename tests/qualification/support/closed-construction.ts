import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, readFile, readlink, realpath, rm, writeFile } from "node:fs/promises";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { provisionedPnpmCli } from "../../../architecture/tooling/runtime/command.ts";
import { verifyStage0HandoffAt, type Stage0Handoff } from "../../../architecture/tooling/build-core.ts";
import { buildDependencies, verifyBuildDependencies, type BuildDependencyEntry } from "./build-dependencies.ts";
import { clearConstructionCaches, closedEnvironment, installArguments, type CommandObservation } from "./closed-construction-command.ts";
import { connectionOutcome, createNetworkControl } from "./closed-construction-network.ts";
import {
  createIsolatedProductionFixture,
  createProductionStageFixture,
  productionFixtureInputs,
  succeeds,
  type IsolatedProductionFixture,
  type ProductionStageExecution,
  type ProductionStageFixture,
} from "./production-construction.ts";
import type { FileObservation } from "./packed-sources.ts";

export interface ConstructionSource extends FileObservation {
  readonly mode: "100644" | "100755";
}
export interface ClosedCommand {
  readonly operation: "install" | "node";
  readonly cwd: string;
  readonly args: readonly string[];
  readonly result: CommandObservation;
  readonly control: unknown;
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
interface Tool {
  readonly path: string;
  readonly sha256: string;
}
export interface ClosedBuild {
  readonly platform: "linux";
  readonly sourceSha256: string;
  readonly sourceFiles: number;
  readonly store: string;
  readonly tools: {
    readonly node: Tool;
    readonly pnpm: Tool & { readonly version: "11.20.0" };
    readonly unshare: Tool;
    readonly mount: Tool;
  };
  readonly networkBaseline: { readonly namespace: string; readonly port: number; readonly outcome: "connected" };
  readonly installArguments: readonly string[];
  readonly dependencySha256: string;
  readonly dependencyRoot: string;
  readonly dependencyEntries: number;
  readonly roots: readonly ClosedConstructionRoot[];
}
export interface ClosedConstruction {
  readonly reference: IsolatedProductionFixture;
  readonly recovered: IsolatedProductionFixture;
  finish(): Promise<ClosedBuild>;
  dispose(): Promise<void>;
}
interface ClosedOptions {
  readonly repository: string;
  readonly temporary: string;
  readonly output: string;
  readonly source: readonly ConstructionSource[];
  readonly sourceSha256: string;
}

const digest = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");
const encode = (value: unknown): Buffer => Buffer.from(JSON.stringify(value) + "\n");

async function verifySource(root: string, source: readonly ConstructionSource[]): Promise<void> {
  for (const expected of source) {
    const path = join(root, expected.path);
    const info = await lstat(path);
    const bytes = await readFile(path);
    assert.ok(info.isFile() && !info.isSymbolicLink(), "regular closed source input");
    assert.equal(bytes.length, expected.bytes);
    assert.equal(digest(bytes), expected.sha256, "closed source bytes: " + expected.path);
    assert.equal(Boolean(info.mode & 0o111), expected.mode === "100755", "closed source executable mode");
  }
}

async function copySource(
  repository: string,
  destination: string,
  source: readonly ConstructionSource[],
): Promise<void> {
  await verifySource(repository, source);
  for (const entry of source) {
    assert.ok(!isAbsolute(entry.path)
      && entry.path.split("/").every(part => part && part !== "." && part !== "..")
      && !/[\\\0\r\n]/u.test(entry.path), "safe relative source path");
    const target = join(destination, entry.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, await readFile(join(repository, entry.path)), { flag: "wx" });
    await chmod(target, entry.mode === "100755" ? 0o755 : 0o644);
  }
  await verifySource(destination, source);
}

/** Two workspaces, each with physically separate stage0 and stage1 source, dependency and cache roots. */
export async function createClosedConstruction(options: ClosedOptions): Promise<ClosedConstruction> {
  assert.equal(process.platform, "linux");
  const { repository, temporary, output, source, sourceSha256 } = options;
  assert.ok(source.length > 0 && source.length <= 4096);
  assert.ok(source.reduce((total, row) => total + row.bytes, 0) <= 128 * 1024 * 1024);

  const node = await realpath(process.execPath);
  const pnpm = provisionedPnpmCli({ PATH: join(repository, "node_modules/.bin") });
  const storeQuery = spawnSync(node, [pnpm, "--pm-on-fail=ignore", "store", "path"], {
    cwd: repository, encoding: "utf8", timeout: 120_000, maxBuffer: 4_000_000,
  });
  succeeds(storeQuery);
  const store = await realpath(storeQuery.stdout.trim());
  const pnpmVersion = spawnSync(node, [pnpm, "--pm-on-fail=ignore", "--version"], {
    cwd: repository, encoding: "utf8", timeout: 120_000, maxBuffer: 4_000_000,
  });
  succeeds(pnpmVersion);
  assert.equal(pnpmVersion.stdout.trim(), "11.20.0");

  const tools = {
    node: { path: node, sha256: digest(await readFile(node)) },
    pnpm: { path: pnpm, sha256: digest(await readFile(pnpm)), version: "11.20.0" as const },
    unshare: { path: "/usr/bin/unshare", sha256: digest(await readFile("/usr/bin/unshare")) },
    mount: { path: "/usr/bin/mount", sha256: digest(await readFile("/usr/bin/mount")) },
  };
  const inputDependencyRoot = await realpath(join(repository, "node_modules/.pnpm"));
  assert.equal(inputDependencyRoot, join(repository, "node_modules/.pnpm"), "own physical installed dependency tree");
  const expectedDependencies = await buildDependencies(inputDependencyRoot, repository);
  const dependencySha256 = digest(encode(expectedDependencies));
  await writeFile(join(output, "dependencies-input.json"), encode(expectedDependencies), { flag: "wx", mode: 0o600 });

  const { port, dispose: disposeNetwork } = await createNetworkControl();
  try {
    assert.equal(await connectionOutcome(port), "connected", "live network positive control");
    const networkBaseline = { namespace: await readlink("/proc/self/ns/net"), port, outcome: "connected" as const };
    const roots: ClosedConstructionRoot[] = [];
    const installedInventories = new Map<string, readonly BuildDependencyEntry[]>();
    const stageSource = source.filter(entry => entry.path !== "packages/core/src/composition/generated/stage1.ts"
      && productionFixtureInputs.some(path => entry.path === path || entry.path.startsWith(path + "/")));

    async function fixture(id: ClosedConstructionRoot["id"]): Promise<IsolatedProductionFixture> {
      const root = join(temporary, id);
      await mkdir(root, { recursive: true });
      const stageRecords: ClosedConstructionStage[] = [];
      const fixtures = new Map<"stage0" | "stage1", ProductionStageFixture>();

      for (const stageId of ["stage0", "stage1"] as const) {
        const stageRoot = join(root, stageId);
        const dependencies = join(stageRoot, "dependencies");
        const sourceRoot = join(stageRoot, "source");
        await mkdir(dependencies, { recursive: true });
        await mkdir(sourceRoot, { recursive: true });
        await writeFile(join(stageRoot, "empty.npmrc"), "", { flag: "wx" });

        let cacheResets = 0;
        const clearCaches = async () => {
          await clearConstructionCaches(stageRoot);
          cacheResets++;
        };
        await clearCaches();
        const environment = closedEnvironment(stageRoot, node, pnpm, store);
        const commands: ClosedCommand[] = [];

        const run = (
          operation: ClosedCommand["operation"],
          cwd: string,
          args: readonly string[],
        ): SpawnSyncReturns<string> => {
          if (operation === "node") {
            assert.equal(realpathSync(join(cwd, "node_modules")), join(dependencies, "node_modules"),
              "stage command uses its own dependency tree");
          }
          const index = commands.length;
          const evidenceName = stageId === "stage1" ? id + "-" + index : id + "-stage0-" + index;
          const report = join(output, "namespace-" + evidenceName + ".json");
          const commandFile = join(output, "command-" + evidenceName + ".json");
          const childPath = join(dependencies, "tests/qualification/support/closed-construction-command.ts");
          const immutableRoot = operation === "install" ? store : dependencies;
          const result = spawnSync(tools.unshare.path, [
            "--user", "--map-root-user", "--mount", "--net", "--pid", "--fork",
            "--kill-child=SIGKILL", "--mount-proc", "--propagation=private", "--",
            node, childPath, "--closed-construction-child", operation, cwd,
            immutableRoot, String(port), report, ...args,
          ], {
            cwd,
            env: environment,
            encoding: "utf8",
            timeout: operation === "install" ? 180_000 : 120_000,
            maxBuffer: 4_000_000,
            killSignal: "SIGKILL",
          });
          const observed: CommandObservation = {
            status: result.status,
            signal: result.signal,
            error: result.error?.message ?? null,
            stdout: result.stdout ?? "",
            stderr: result.stderr ?? "",
          };
          writeFileSync(commandFile, encode({ operation, cwd, args: [...args], result: observed }),
            { flag: "wx", mode: 0o600 });
          let control: unknown;
          try {
            control = JSON.parse(readFileSync(report, "utf8"));
          } catch (cause) {
            throw new Error("closed construction control unavailable; command=" + commandFile
              + "; status=" + String(result.status) + "; signal=" + String(result.signal)
              + "; " + observed.stderr.slice(-2000), { cause });
          }
          assert.ok(typeof control === "object" && control !== null && "environment" in control);
          assert.deepEqual(control.environment, environment, "actual child environment before construction");
          commands.push({ operation, cwd, args: [...args], result: observed, control });
          return result;
        };

        await copySource(repository, dependencies, source);
        const installed = run("install", dependencies, []);
        succeeds(installed);
        await verifySource(dependencies, source);
        const installedRoot = await realpath(join(dependencies, "node_modules/.pnpm"));
        const installedEntries = await buildDependencies(installedRoot, dependencies, true);
        verifyBuildDependencies(expectedDependencies, installedEntries, inputDependencyRoot, installedRoot);
        installedInventories.set(id + ":" + stageId, installedEntries);

        const inventoryPath = stageId === "stage1"
          ? "dependencies-" + id + ".json"
          : "dependencies-" + id + "-stage0.json";
        const encoded = encode(installedEntries);
        writeFileSync(join(output, inventoryPath), encoded, { flag: "wx", mode: 0o600 });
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
          inventory: { path: inventoryPath, sha256: digest(encoded), entries: installedEntries.length },
          commands,
          get cacheResets() { return cacheResets; },
        });
      }

      const stage0 = fixtures.get("stage0");
      const stage1 = fixtures.get("stage1");
      assert.ok(stage0 && stage1);
      const construction = await createIsolatedProductionFixture(stage0, stage1);
      roots.push({
        id,
        root,
        stages: stageRecords,
        get handoff() {
          if (!construction.handoff) throw new Error("construction." + id + ".handoff-missing");
          return construction.handoff;
        },
      });
      return construction;
    }

    // Keep the expensive isolated installs sequential; each stage still has its own full dependency tree.
    const reference = await fixture("reference");
    const recovered = await fixture("recovery");

    async function finish(): Promise<ClosedBuild> {
      for (const root of roots) {
        for (const stage of root.stages) {
          await verifySource(stage.dependencies, source);
          await verifySource(stage.source, stageSource);
          const installedRoot = await realpath(join(stage.dependencies, "node_modules/.pnpm"));
          const installed = await buildDependencies(installedRoot, stage.dependencies, true);
          verifyBuildDependencies(expectedDependencies, installed, inputDependencyRoot, installedRoot);
          const recorded = installedInventories.get(root.id + ":" + stage.id);
          assert.ok(recorded, "retained independent stage inventory exists");
          assert.deepEqual(installed, recorded, "raw installed dependency bytes unchanged after construction");
        }
        if (root.id === "recovery") {
          const stage0 = root.stages.find(stage => stage.id === "stage0");
          const stage1 = root.stages.find(stage => stage.id === "stage1");
          assert.ok(stage0 && stage1);
          await verifyStage0HandoffAt(stage0.source, root.handoff);
          await verifyStage0HandoffAt(stage1.source, root.handoff);
        }
      }
      const current = await buildDependencies(inputDependencyRoot, repository);
      verifyBuildDependencies(expectedDependencies, current, inputDependencyRoot, inputDependencyRoot);
      for (const tool of Object.values(tools)) {
        assert.equal(digest(await readFile(tool.path)), tool.sha256, "closed tool unchanged");
      }
      return {
        platform: "linux",
        sourceSha256,
        sourceFiles: source.length,
        store,
        tools,
        networkBaseline,
        installArguments,
        dependencySha256,
        dependencyRoot: inputDependencyRoot,
        dependencyEntries: expectedDependencies.length,
        roots,
      };
    }

    return {
      reference,
      recovered,
      finish,
      async dispose() {
        await disposeNetwork();
        await rm(temporary, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await disposeNetwork();
    await rm(temporary, { recursive: true, force: true });
    throw error;
  }
}
