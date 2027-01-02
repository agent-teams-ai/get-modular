import { lstat, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

type Failure = "absent" | "unreadable" | "unresolved";
export interface EntryPoint {
  readonly entry: string;
  readonly moduleUrl: string;
}

type Entry = EntryPoint & { readonly status: "resolved"; readonly directory: string };
type Unresolved = { readonly status: Failure } | { readonly status: "outside-project"; readonly externalPath: string };
type Resolution = Entry | Unresolved;
type Candidate = { readonly status: "found"; readonly directory: string } | Unresolved;

export function within(root: string, path: string): boolean {
  const suffix = relative(root, path);
  return suffix !== ".." && !suffix.startsWith(".." + sep) && !isAbsolute(suffix);
}

export function localPath(root: string, path: string): string {
  return relative(root, path).split(sep).join("/") || ".";
}

export function errorCode(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

const parentFlag = "--experimental-import-meta-resolve";

export function unavailableContext(): string | undefined {
  const nodeOptions = process.env["NODE_OPTIONS"];
  if ((nodeOptions !== undefined && nodeOptions.trim() !== "")
    || process.execArgv.some(argument => argument !== parentFlag)) {
    return "graph.unsupported-loader";
  }
  return process.execArgv.includes(parentFlag) ? undefined : "graph.import-context-unavailable";
}

export function resolveFrom(specifier: string, parent: string | URL): URL {
  return new URL(import.meta.resolve(specifier, parent));
}

export function canonicalModuleUrl(entry: string, resolved?: URL): string {
  const canonical = pathToFileURL(entry);
  if (resolved === undefined) {return canonical.href;}
  // Node loads distinct URL qualifiers as distinct ES module instances even
  // when fileURLToPath projects both URLs to the same on-disk file.
  const href = resolved.href;
  const qualifier = href.search(/[?#]/u);
  return canonical.href + (qualifier < 0 ? "" : href.slice(qualifier));
}

// Check there is an installed candidate within this Host before asking Node
// to select its ESM target. Node alone can search parent workspace directories.
async function probeDirectory(installedTree: string, directory: string, name: string): Promise<Candidate | undefined> {
  const modules = join(directory, "node_modules");
  try {
    const actualModules = await realpath(modules);
    if (actualModules !== modules) {return { status: "outside-project", externalPath: actualModules };}
    const candidate = join(modules, name);
    await lstat(candidate);
    try {
      const physical = await realpath(candidate);
      if (!within(installedTree, physical) || physical === installedTree) {return { status: "outside-project", externalPath: physical };}
      return (await stat(physical)).isDirectory()
        ? { status: "found", directory: physical } : { status: "unreadable" };
    } catch {
      return { status: "unreadable" };
    }
  } catch (error) {
    if (errorCode(error) !== "ENOENT") {return { status: "unreadable" };}
    return undefined;
  }
}

async function installedDirectory(root: string, from: string, name: string): Promise<Candidate> {
  const installedTree = join(root, "node_modules");
  for (let directory = dirname(from); within(root, directory); directory = dirname(directory)) {
    if (directory.split(sep).at(-1) !== "node_modules") {
      const candidate = await probeDirectory(installedTree, directory, name);
      if (candidate !== undefined) {return candidate;}
    }
    if (directory === root) {break;}
  }
  return { status: "absent" };
}

export async function resolveInstalled(root: string, from: EntryPoint, name: string, self?: string): Promise<Resolution> {
  const candidate = self === undefined
    ? await installedDirectory(root, from.entry, name)
    : { status: "found" as const, directory: self };
  if (candidate.status !== "found") {return candidate;}
  const { directory } = candidate;

  try {
    const manifest = join(directory, "package.json");
    if ((await realpath(manifest)) !== manifest || !(await stat(manifest)).isFile()) {
      return { status: "unreadable" };
    }
  } catch {
    return { status: "unreadable" };
  }
  try {
    const resolved = resolveFrom(name, from.moduleUrl);
    const entry = await realpath(fileURLToPath(resolved));
    if (!within(directory, entry) || entry === directory) {return { status: "outside-project", externalPath: entry };}
    if (!(await stat(entry)).isFile()) {return { status: "unreadable" };}
    return { status: "resolved", directory, entry, moduleUrl: canonicalModuleUrl(entry, resolved) };
  } catch (error) {
    const code = errorCode(error);
    if (code === "EISDIR" || code === "EACCES" || code === "EPERM" || code === "ERR_INVALID_PACKAGE_CONFIG") {
      return { status: "unreadable" };
    }
    // A physical candidate was observed. Missing exported files, require-only
    // exports and stale links are not evidence of an absent optional peer.
    return { status: "unresolved" };
  }
}
