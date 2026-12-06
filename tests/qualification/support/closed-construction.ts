import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { chmod, lstat, mkdir, readFile, readlink, realpath, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, isAbsolute, join } from "node:path";
import { provisionedPnpmCli } from "../../../architecture/tooling/runtime/command.ts";
import { buildDependencies, verifyBuildDependencies, type BuildDependencyEntry } from "./build-dependencies.ts";
import { clearConstructionCaches, closedEnvironment, connectionOutcome, installArguments } from "./closed-construction-command.ts";
import { createProductionFixture, succeeds, type CommandObservation, type FileObservation } from "./production-construction.ts";

const digest = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");
const encode = (value: unknown): Buffer => Buffer.from(`${JSON.stringify(value)}\n`);

export interface ConstructionSource extends FileObservation { readonly mode: "100644" | "100755" }
export interface ClosedCommand {
  readonly operation: "install" | "node";
  readonly cwd: string;
  readonly args: readonly string[];
  readonly result: CommandObservation;
  readonly control: unknown;
}
interface Tool { readonly path: string; readonly sha256: string }
export interface ClosedConstructionRoot {
  readonly id: "reference" | "recovery";
  readonly root: string;
  readonly source: string;
  readonly dependencies: string;
  readonly environment: Readonly<Record<string, string>>;
  readonly inventory: { readonly path: string; readonly sha256: string; readonly entries: number };
  readonly commands: readonly ClosedCommand[];
  readonly cacheResets: number;
}
export interface ClosedConstruction {
  readonly platform: "linux";
  readonly sourceSha256: string;
  readonly sourceFiles: number;
  readonly store: string;
  readonly tools: { readonly node: Tool; readonly pnpm: Tool & { readonly version: "11.20.0" }; readonly unshare: Tool; readonly mount: Tool };
  readonly networkBaseline: { readonly namespace: string; readonly port: number; readonly outcome: "connected" };
  readonly installArguments: readonly string[];
  readonly dependencySha256: string;
  readonly dependencyRoot: string;
  readonly dependencyEntries: number;
  readonly roots: readonly ClosedConstructionRoot[];
}

async function verifySource(root: string, source: readonly ConstructionSource[]): Promise<void> {
  for (const expected of source) {
    const path = join(root, expected.path), info = await lstat(path), bytes = await readFile(path);
    assert.ok(info.isFile() && !info.isSymbolicLink(), "regular closed source input");
    assert.equal(bytes.length, expected.bytes);
    assert.equal(digest(bytes), expected.sha256, `closed source bytes: ${expected.path}`);
    assert.equal(Boolean(info.mode & 0o111), expected.mode === "100755", "closed source executable mode");
  }
}

async function copySource(repository: string, destination: string, source: readonly ConstructionSource[]): Promise<void> {
  await verifySource(repository, source);
  for (const entry of source) {
    assert.ok(!isAbsolute(entry.path) && entry.path.split("/").every(part => part && part !== "." && part !== "..")
      && !/[\\\0\r\n]/u.test(entry.path));
    const target = join(destination, entry.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, await readFile(join(repository, entry.path)), { flag: "wx" });
    await chmod(target, entry.mode === "100755" ? 0o755 : 0o644);
  }
  await verifySource(destination, source);
}

interface ClosedOptions {
  readonly repository: string;
  readonly temporary: string;
  readonly output: string;
  readonly source: readonly ConstructionSource[];
  readonly sourceSha256: string;
}

/** Linux-only qualification around the existing finite builder, never a public runner. */
export async function createClosedConstruction(options: ClosedOptions) {
  assert.equal(process.platform, "linux");
  const { repository, temporary, output, source } = options;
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
  const server = createServer(socket => socket.destroy());
  await new Promise<void>((resolveListening, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => { server.off("error", reject); resolveListening(); });
  });
  const dispose = () => new Promise<void>((resolveClosed, reject) => server.close(error => error ? reject(error) : resolveClosed()));
  try {
    const address = server.address();
    assert.ok(address !== null && typeof address === "object");
    const port = address.port;
    assert.equal(await connectionOutcome(port), "connected", "live network positive control");
    const networkBaseline = { namespace: await readlink("/proc/self/ns/net"), port, outcome: "connected" as const };
    const roots: ClosedConstructionRoot[] = [];
    const installedInventories = new Map<string, readonly BuildDependencyEntry[]>();
    async function fixture(id: ClosedConstructionRoot["id"]) {
      const root = join(temporary, id), dependencyRoot = join(root, "dependencies"), sourceRoot = join(root, "source");
      const childPath = join(dependencyRoot, "tests/qualification/support/closed-construction-command.ts");
      await mkdir(root);
      await mkdir(dependencyRoot);
      await mkdir(sourceRoot);
      await writeFile(join(root, "empty.npmrc"), "", { flag: "wx" });
      await clearConstructionCaches(root);
      const environment = closedEnvironment(root, node, pnpm, store);
      const commands: ClosedCommand[] = [];
      function run(operation: ClosedCommand["operation"], cwd: string, args: readonly string[]) {
        if (operation === "node") assert.equal(realpathSync(join(cwd, "node_modules")), join(dependencyRoot, "node_modules"));
        const report = join(output, `namespace-${id}-${commands.length}.json`);
        const result = spawnSync(tools.unshare.path, [
          "--user", "--map-root-user", "--mount", "--net", "--pid", "--fork",
          "--kill-child=SIGKILL", "--mount-proc", "--propagation=private", "--",
          node, childPath, "--closed-construction-child", operation, cwd,
          operation === "install" ? store : dependencyRoot, String(port), report, ...args,
        ], { cwd, env: environment, encoding: "utf8", timeout: 120_000, maxBuffer: 4_000_000, killSignal: "SIGKILL" });
        // Preserve the result before reading the control: a namespace/setup
        // failure must not disappear behind an ENOENT diagnostic.
        const observed: CommandObservation = { status: result.status, signal: result.signal,
          error: result.error?.message ?? null, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
        const resultPath = join(output, `command-${id}-${commands.length}.json`);
        writeFileSync(resultPath,
          encode({ operation, cwd, args, result: observed }), { flag: "wx", mode: 0o600 });
        let control: unknown;
        try { control = JSON.parse(readFileSync(report, "utf8")); }
        catch (cause) {
          throw new Error(`closed construction control unavailable; command=${resultPath}; status=${String(result.status)}; signal=${String(result.signal)}; ${observed.stderr.slice(-2000)}`, { cause });
        }
        assert.ok(typeof control === "object" && control !== null && "environment" in control);
        assert.deepEqual(control.environment, environment, "actual child environment before construction");
        commands.push({ operation, cwd, args: [...args], result: observed, control });
        return result;
      }
      await copySource(repository, dependencyRoot, source);
      const installed = run("install", dependencyRoot, []);
      succeeds(installed);
      await verifySource(dependencyRoot, source); // includes exact frozen lock/config bytes
      const entries = await buildDependencies(await realpath(join(dependencyRoot, "node_modules/.pnpm")), dependencyRoot, true);
      verifyBuildDependencies(expectedDependencies, entries, inputDependencyRoot, join(dependencyRoot, "node_modules/.pnpm"));
      installedInventories.set(id, entries);
      const inventory = { path: `dependencies-${id}.json`, sha256: digest(encode(entries)), entries: entries.length };
      await writeFile(join(output, inventory.path), encode(entries), { flag: "wx", mode: 0o600 });
      let cacheResets = 0;
      const clearCaches = async () => { await clearConstructionCaches(root); cacheResets += 1; };
      await clearCaches();
      const construction = await createProductionFixture(dependencyRoot, sourceRoot, {
        dependencyRoot, run: (cwd, args) => run("node", cwd, args), clearCaches,
      });
      roots.push({ id, root, source: sourceRoot, dependencies: dependencyRoot,
        environment, inventory, commands, get cacheResets() { return cacheResets; } });
      return construction;
    }
    const reference = await fixture("reference"), recovered = await fixture("recovery");
    async function finish(): Promise<ClosedConstruction> {
      for (const root of roots) {
        await verifySource(root.dependencies, source);
        const current = await buildDependencies(await realpath(join(root.dependencies, "node_modules/.pnpm")), root.dependencies, true);
        assert.deepEqual(current, installedInventories.get(root.id), "raw installed dependency bytes unchanged after construction");
      }
      for (const tool of Object.values(tools)) assert.equal(digest(await readFile(tool.path)), tool.sha256, "closed tool unchanged");
      return { platform: "linux", sourceSha256: options.sourceSha256, sourceFiles: source.length,
        store, tools, networkBaseline, installArguments, dependencySha256, dependencyRoot: inputDependencyRoot,
        dependencyEntries: expectedDependencies.length, roots };
    }
    return { reference, recovered, finish, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}
