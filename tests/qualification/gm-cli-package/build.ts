import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, statfs, symlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Private TEST artifact only. The caller supplies a previously frozen and trusted tool installation.
const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const qualification = "tests/qualification/gm-cli-foundation";
const cli = "architecture/tooling/gm-cli-test";
const starter = "tests/qualification/consumer-fixtures/typescript-starter";
const starterFiles = ["README.md", "composition.ts", "diagnose.ts", "document.ts", "index.mjs", "main.ts",
  "package-lock.json", "package.json.fixture", "starter.test.ts", "tsconfig.json"] as const;
const stub = `/** @returns {Promise<import("./contracts.ts").Observation>} */
export async function inspectFoundation() {
  return { checks: [], findings: [{ status: "incomplete", issue: { code: "foundation.private-tool-unsupported" } }],
    data: { foundation: { fms: [], cms: "skipped",
      skipped: ["source-coverage", "export-coverage", "fms.on-disk", "conformance.module-layout"] } } };
}
`;
const verifier = `import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = dirname(fileURLToPath(import.meta.url));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
try {
  const receipt = JSON.parse(await readFile(join(root, "receipt.json"), "utf8"));
  if (receipt.archive?.path !== "artifacts/get-modular-private-cli-test-0.0.0-test.0.tgz"
    || hash(await readFile(join(root, receipt.archive.path))) !== receipt.archive.sha256
    || hash(await readFile(join(root, "consumer/package-lock.json"))) !== receipt.consumerLockSha256)
    throw new Error("mismatch");
  process.stdout.write("bundle.integrity-ok\\n");
} catch {
  process.stderr.write("bundle.integrity-mismatch\\n");
  process.exitCode = 2;
}
`;

const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const runtimeDependencies = { "@get-modular/core": "0.9.0", semver: "7.8.5", typescript: "7.0.2" } as const;
const platforms = ["aix-ppc64", "darwin-arm64", "darwin-x64", "freebsd-arm64", "freebsd-x64", "linux-arm",
  "linux-arm64", "linux-loong64", "linux-mips64el", "linux-ppc64", "linux-riscv64", "linux-s390x", "linux-x64",
  "netbsd-arm64", "netbsd-x64", "openbsd-arm64", "openbsd-x64", "sunos-x64", "win32-arm64", "win32-x64"]
  .map(platform => "@typescript/typescript-" + platform);

export function supportsNode(version: string): boolean {
  const parts = /^(24|26)\.(\d+)\.(\d+)$/u.exec(version);
  return !!parts && Number(parts[2]) >= (parts[1] === "24" ? 21 : 10);
}

export function supportsNpm(version: string): boolean {
  const parts = /^11\.(\d+)\.(\d+)$/u.exec(version);
  return !!parts && Number(parts[1]) >= 20;
}

export function runtimeLockEntries(packages: Record<string, Record<string, unknown>>): Record<string, unknown> {
  const typescript = packages["node_modules/typescript"];
  const optional = typescript?.["optionalDependencies"];
  if (!optional || typeof optional !== "object" || Array.isArray(optional)) throw new Error("builder.runtime-lock-unsupported");
  const optionalVersions = optional as Record<string, unknown>;
  if (Object.keys(optionalVersions).sort().join("\n") !== [...platforms].sort().join("\n"))
    throw new Error("builder.runtime-lock-unsupported");
  const entries: Record<string, unknown> = {};
  for (const name of [...Object.keys(runtimeDependencies), ...platforms]) {
    const entry = packages["node_modules/" + name];
    const platform = platforms.includes(name);
    const expected = name in runtimeDependencies
      ? runtimeDependencies[name as keyof typeof runtimeDependencies] : optionalVersions[name];
    const allowed = new Set(["version", "resolved", "integrity", "license", "bin", "engines", "cpu", "os", "dev", "optional",
      ...(name === "typescript" ? ["optionalDependencies"] : [])]);
    if (!entry || Object.keys(entry).some(key => !allowed.has(key)) || entry["version"] !== expected
      || (platform && (expected !== "7.0.2" || entry["optional"] !== true))
      || (!platform && (entry["optional"] !== undefined || entry["os"] !== undefined || entry["cpu"] !== undefined))
      || typeof entry["resolved"] !== "string" || !entry["resolved"].startsWith("https://registry.npmjs.org/")
      || typeof entry["integrity"] !== "string" || !entry["integrity"].startsWith("sha512-"))
      throw new Error("builder.runtime-lock-unsupported");
    if (platform) {
      const [os, cpu] = name.slice("@typescript/typescript-".length).split("-");
      if (JSON.stringify(entry["os"]) !== JSON.stringify([os]) || JSON.stringify(entry["cpu"]) !== JSON.stringify([cpu])
        || entry["bin"] !== undefined) throw new Error("builder.runtime-lock-unsupported");
    } else {
      const bin = name === "semver" ? { semver: "bin/semver.js" } : name === "typescript" ? { tsc: "bin/tsc" } : undefined;
      if (JSON.stringify(entry["bin"]) !== JSON.stringify(bin)) throw new Error("builder.runtime-lock-unsupported");
    }
    const publicEntry = { ...entry };
    delete publicEntry["dev"];
    entries["node_modules/" + name] = publicEntry;
  }
  return entries;
}

async function file(path: string): Promise<Buffer> {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`builder.not-regular-file: ${path}`);
  return await readFile(path);
}

async function sourceTree(path: string): Promise<string[]> {
  const result: string[] = [];
  for (const name of (await readdir(path)).sort()) {
    const child = join(path, name);
    const info = await lstat(child);
    if (info.isSymbolicLink()) throw new Error(`builder.source-link: ${child}`);
    if (info.isDirectory()) result.push(...await sourceTree(child));
    else if (info.isFile() && name.endsWith(".ts")) result.push(child);
  }
  return result;
}

function run(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv): string {
  const result = spawnSync(process.execPath, args, {
    cwd, env, encoding: "utf8", timeout: 120_000, maxBuffer: 4 * 1024 * 1024,
  });
  if (result.error || result.status !== 0 || result.signal) {
    throw new Error(`builder.command-failed: ${args[0]}\n${result.stdout ?? ""}\n${result.stderr ?? ""}`, { cause: result.error });
  }
  return result.stdout;
}

export async function build(tool: string, cache: string, npmCli: string, output: string, minFree: bigint): Promise<void> {
  if (!supportsNode(process.versions.node)) throw new Error("builder.node-unsupported");
  if (minFree < 0n) throw new Error("builder.invalid-disk-guard");
  const toolRoot = await realpath(tool);
  const cacheRoot = await realpath(cache);
  const npm = await realpath(npmCli);
  const outputPath = resolve(output);
  const parent = await realpath(dirname(outputPath));
  if (parent !== dirname(outputPath)) throw new Error("builder.output-parent-link");
  const outputRelative = relative(await realpath(repository), outputPath);
  if (!(outputRelative === ".." || outputRelative.startsWith(".." + sep) || isAbsolute(outputRelative)))
    throw new Error("builder.output-inside-checkout");
  const guard = async () => {
    for (const path of [parent, cacheRoot]) {
      const stat = await statfs(path, { bigint: true });
      if (stat.bavail * stat.bsize < minFree) throw new Error("builder.disk-guard");
    }
  };
  await guard();
  const manifest = await file(join(repository, qualification, "package.json.fixture"));
  const lock = await file(join(repository, qualification, "package-lock.json"));
  if (!manifest.equals(await file(join(toolRoot, "package.json"))) || !lock.equals(await file(join(toolRoot, "package-lock.json"))))
    throw new Error("builder.tool-lock-mismatch");
  const compiler = join(toolRoot, "node_modules/typescript/bin/tsc");
  const typescript = JSON.parse((await file(join(toolRoot, "node_modules/typescript/package.json"))).toString("utf8")) as { version?: unknown };
  if (typescript.version !== "7.0.2") throw new Error("builder.compiler-mismatch");
  await file(compiler);
  await file(npm);
  const npmVersion = run([npm, "--version"], parent, { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" }).trim();
  if (!supportsNpm(npmVersion)) throw new Error("builder.npm-unsupported");
  await mkdir(outputPath); // Refuses any existing directory, including a partial previous attempt.
  const work = await mkdtemp(join(parent, ".gm-cli-builder-TEST-"));
  try {
    const stage = join(work, "source");
    const packed = join(work, "package");
    const inputs = [
      ...await sourceTree(join(repository, cli)),
      join(repository, cli, "foundation-mode.mjs"),
      join(repository, "architecture/tooling/codemods/project.ts"),
      join(repository, "architecture/tooling/codemods/analyze.ts"),
      join(repository, "architecture/tooling/codemods/0.8-0.9/scope-preflight.ts"),
      ...starterFiles.map(name => join(repository, starter, name)),
      join(repository, "tests/tsconfig.native-tooling.json"),
      join(repository, qualification, "package.json.fixture"),
      join(repository, qualification, "package-lock.json"),
      fileURLToPath(import.meta.url),
    ];
    const snapshots = await Promise.all(inputs.map(async path => ({ path, bytes: await file(path) })));
    const packedPrefixes = [join(repository, cli) + "/", join(repository, "architecture/tooling/codemods") + "/"];
    for (const { path, bytes } of snapshots.filter(item => packedPrefixes.some(prefix => item.path.startsWith(prefix)))) {
      const destination = join(stage, relative(repository, path));
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, bytes);
    }
    const shim = join(stage, cli, "foundation-mode.mjs");
    await writeFile(shim, stub);
    await writeFile(join(stage, "package.json"), '{"private":true,"type":"module"}\n');
    await symlink(join(toolRoot, "node_modules"), join(stage, "node_modules"), "dir");
    const native = JSON.parse((await file(join(repository, "tests/tsconfig.native-tooling.json"))).toString("utf8")) as {
      compilerOptions: Record<string, unknown>;
    };
    await writeFile(join(stage, "tsconfig.json"), JSON.stringify({
      compilerOptions: { ...native.compilerOptions, noEmit: false, noEmitOnError: true, allowJs: true, checkJs: false,
        rewriteRelativeImportExtensions: true, rootDir: ".", outDir: packed },
      include: [cli + "/**/*", "architecture/tooling/codemods/**/*.ts"],
    }));
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      !/^npm_config_/iu.test(key) && key !== "NODE_COMPILE_CACHE")), NODE_OPTIONS: "", NODE_PATH: "",
    TMPDIR: work, TEMP: work, TMP: work };
    await guard();
    run([compiler, "-p", join(stage, "tsconfig.json")], stage, env);
    const emittedShim = join(packed, cli, "foundation-mode.mjs");
    await writeFile(emittedShim, stub);
    for (const { path, bytes } of snapshots.filter(item => item.path.startsWith(join(repository, starter) + "/"))) {
      const destination = join(packed, relative(repository, path));
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, bytes);
    }
    const packageRoot = join(work, "dist-package");
    await mkdir(join(packageRoot, "bin"), { recursive: true });
    await cp(packed, join(packageRoot, "dist"), { recursive: true });
    await writeFile(join(packageRoot, "bin/gm-test.mjs"), '#!/usr/bin/env node\nawait import("../dist/architecture/tooling/gm-cli-test/run.js");\n');
    const packageManifest = { name: "@get-modular/private-cli-test", version: "0.0.0-test.0", private: true, type: "module",
      bin: { "gm-test": "bin/gm-test.mjs" }, files: ["bin", "dist"],
      engines: { node: ">=24.21.0 <25 || >=26.10.0 <27" },
      dependencies: runtimeDependencies };
    await writeFile(join(packageRoot, "package.json"), JSON.stringify(packageManifest, null, 2) + "\n");
    const artifacts = join(outputPath, "artifacts");
    const consumer = join(outputPath, "consumer");
    await mkdir(artifacts);
    await mkdir(consumer);
    const userConfig = join(work, "npm-userconfig");
    const globalConfig = join(work, "npm-globalconfig");
    await writeFile(userConfig, "");
    await writeFile(globalConfig, "");
    const npmArgs = ["--ignore-scripts", "--no-audit", "--no-fund", "--userconfig", userConfig, "--globalconfig", globalConfig];
    await guard();
    const report: unknown = JSON.parse(run([npm, "pack", "--pack-destination", artifacts, "--json", ...npmArgs], packageRoot, env));
    if (!Array.isArray(report) || report.length !== 1 || typeof report[0]?.filename !== "string"
      || report[0].filename !== "get-modular-private-cli-test-0.0.0-test.0.tgz") throw new Error("builder.archive-report");
    const archive = join(artifacts, report[0].filename);
    const archiveBytes = await file(archive);
    const consumerManifest = { name: "gm-private-installed-test", version: "0.0.0", private: true, type: "module",
      dependencies: { "@get-modular/private-cli-test": "file:../artifacts/" + report[0].filename } };
    await writeFile(join(consumer, "package.json"), JSON.stringify(consumerManifest, null, 2) + "\n");
    // The checked-in npm lock is the only source of registry URLs and SRI.
    // Fail if this small runtime closure grows rather than resolving a new graph.
    const frozen = JSON.parse(lock.toString("utf8")) as { packages: Record<string, Record<string, unknown>> };
    const entries: Record<string, unknown> = {
      "": { name: consumerManifest.name, version: consumerManifest.version, dependencies: consumerManifest.dependencies },
      "node_modules/@get-modular/private-cli-test": {
        version: packageManifest.version, resolved: consumerManifest.dependencies["@get-modular/private-cli-test"],
        integrity: "sha512-" + createHash("sha512").update(archiveBytes).digest("base64"),
        dependencies: packageManifest.dependencies, bin: packageManifest.bin, engines: packageManifest.engines,
      },
    };
    Object.assign(entries, runtimeLockEntries(frozen.packages));
    await writeFile(join(consumer, "package-lock.json"), JSON.stringify({ name: consumerManifest.name,
      version: consumerManifest.version, lockfileVersion: 3, requires: true, packages: entries }, null, 2) + "\n");
    for (const input of snapshots) {
      if (!input.bytes.equals(await file(input.path))) throw new Error(`builder.input-changed: ${input.path}`);
    }
    const receipt = { version: 1, scope: "private TEST; Foundation unavailable", node: process.version, npm: npmVersion,
      inputs: snapshots.map(({ path, bytes }) => ({ path: relative(repository, path), sha256: digest(bytes) })),
      archive: { path: "artifacts/" + report[0].filename, sha256: digest(archiveBytes) },
      consumerLockSha256: digest(await file(join(consumer, "package-lock.json"))),
      verifierSha256: digest(Buffer.from(verifier)) };
    await writeFile(join(outputPath, "verify.mjs"), verifier, { flag: "wx" });
    await writeFile(join(outputPath, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n", { flag: "wx" });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [tool, cache, npm, output, guard] = process.argv.slice(2);
  if (!tool || !cache || !npm || !output || !guard || !/^\d+$/u.test(guard) || process.argv.length !== 7) {
    process.stderr.write("Usage: node build.ts <trusted-tool-root> <npm-cache> <npm-cli.js> <new-output> <minimum-free-bytes>\n");
    process.exitCode = 64;
  } else {
    try {
      await build(tool, cache, npm, output, BigInt(guard));
    } catch (cause) {
      process.stderr.write((cause instanceof Error ? cause.message : "builder.failed") + "\n");
      process.exitCode = 2;
    }
  }
}
