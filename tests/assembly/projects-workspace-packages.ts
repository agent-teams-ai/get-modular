import { mkdir, symlink } from "node:fs/promises";
import { join, resolve } from "node:path";

const workspace = resolve(import.meta.dirname, "../..");

export async function linkProjectsWorkspacePackages(root: string, libraries: readonly string[]): Promise<void> {
  // Give the temporary checkout its own package scope. Windows can put it on a different volume.
  const packages = join(root, "node_modules", "@get-modular");
  await mkdir(packages, { recursive: true });
  for (const library of libraries) {
    await symlink(join(workspace, "packages", library), join(packages, library), "junction");
  }
}
