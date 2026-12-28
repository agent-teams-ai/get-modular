import { lstat, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

type Failure = "absent" | "unreadable" | "outside-project" | "unresolved";
type Entry = { readonly status: "resolved"; readonly directory: string; readonly entry: string };
type Unresolved = { readonly status: Failure };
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
  if (process.env["NODE_OPTIONS"]?.trim() || process.execArgv.some(argument => argument !== parentFlag)) {
    return "graph.unsupported-loader";
  }
  return process.execArgv.includes(parentFlag) ? undefined : "graph.import-context-unavailable";
}

export function resolveFrom(specifier: string, parent: string): string {
  return fileURLToPath(import.meta.resolve(specifier, pathToFileURL(parent)));
}

// Check there is an installed candidate within this Host before asking Node
// to select its ESM target. Node alone can search parent workspace directories.
async function installedDirectory(root: string, from: string, name: string): Promise<Candidate> {
  const installedTree = join(root, "node_modules");
  for (let directory = dirname(from); within(root, directory); directory = dirname(directory)) {
    if (directory.split(sep).at(-1) !== "node_modules") {
      const modules = join(directory, "node_modules");
      try {
        if ((await realpath(modules)) !== modules) return { status: "outside-project" };
        const candidate = join(modules, name);
        await lstat(candidate);
        try {
          const physical = await realpath(candidate);
          if (!within(installedTree, physical) || physical === installedTree) return { status: "outside-project" };
          return (await stat(physical)).isDirectory()
            ? { status: "found", directory: physical } : { status: "unreadable" };
        } catch {
          return { status: "unreadable" };
        }
      } catch (error) {
        if (errorCode(error) !== "ENOENT") return { status: "unreadable" };
      }
    }
    if (directory === root) break;
  }
  return { status: "absent" };
}

export async function resolveInstalled(root: string, from: string, name: string, self?: string): Promise<Resolution> {
  const candidate = self === undefined
    ? await installedDirectory(root, from, name)
    : { status: "found" as const, directory: self };
  if (candidate.status !== "found") return candidate;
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
    const entry = await realpath(resolveFrom(name, from));
    if (!within(directory, entry) || entry === directory) return { status: "outside-project" };
    if (!(await stat(entry)).isFile()) return { status: "unreadable" };
    return { status: "resolved", directory, entry };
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
