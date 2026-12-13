import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const fields = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;
type Manifest = Record<string, unknown> & Partial<Record<typeof fields[number], Record<string, string>>>;

/** pnpm resolves workspace entries concurrently; completion order is not archive authority. */
async function beforePacking(manifest: Manifest, directory: string): Promise<Manifest> {
  const source = JSON.parse(await readFile(join(directory, "package.json"), "utf8")) as Manifest;
  const packed = { ...manifest };
  for (const field of fields) {
    const dependencies = manifest[field];
    if (dependencies === undefined) continue;
    // Keep ordinary/catalog entries before workspace entries, as in the published
    // cohort; stabilize each group without changing pnpm's resolved names or values.
    const workspace = (name: string) => Number(source[field]?.[name]?.startsWith("workspace:") ?? false);
    const names = Object.keys(dependencies).sort((a, b) => workspace(a) - workspace(b) || (a < b ? -1 : a > b ? 1 : 0));
    packed[field] = Object.fromEntries(names.map(name => [name, dependencies[name]!]));
  }
  return packed;
}

export const hooks = { beforePacking };

/** The release preparer and real-package regression use this same pnpm boundary. */
export function packArguments(directory: string, destination: string): string[] {
  return ["--pm-on-fail=ignore", `--config.pnpmfile=${fileURLToPath(import.meta.url)}`, "--dir", directory,
    "pack", "--pack-destination", destination];
}
