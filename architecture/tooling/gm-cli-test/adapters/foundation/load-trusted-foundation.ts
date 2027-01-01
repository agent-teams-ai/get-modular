import { lstat, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Finding, Issue } from "../../contracts.ts";

const foundation = {
  name: "@agent-teams/engineering-foundation",
  version: "4.5.0",
  integrity: "sha512-YYKADCU4kRMWfnt5ecgrm92PF/GCbWVWVw3I2PGcjxTyxfuaAtRkjxTg5t0i4FmFTU2pQWQH9E2fj6M9W2JJiA==",
  tarball: "https://registry.npmjs.org/@agent-teams/engineering-foundation/-/engineering-foundation-4.5.0.tgz",
  specifier: "@agent-teams/engineering-foundation/source-graph",
  entrypoint: "dist/source-graph.js",
};
const fms = {
  name: "@agent-teams/feature-module-standard",
  version: "0.5.0",
  integrity: "sha512-w+b88xRK0AoQZewPafPq8iawwmcpITgaYMgG0a/xaPChKOqj9wYDUp7FSLM2uDJ/SF27GOxa3hcK43PajgTv1w==",
  tarball: "https://registry.npmjs.org/@agent-teams/feature-module-standard/-/feature-module-standard-0.5.0.tgz",
  specifier: "@agent-teams/feature-module-standard/node",
  entrypoint: "dist/node.js",
};

type PackagePin = typeof foundation;
type GraphModule = Pick<typeof import("@agent-teams/engineering-foundation/source-graph"), "observeSourceGraph">;
type FmsModule = Pick<typeof import("@agent-teams/feature-module-standard/node"),
  "readFeatureProfile" | "checkFeatureModuleOnDisk">;
// The legacy symbol description stays unchanged for reflective callers; the
// brand records metadata and entrypoint checks, not installed-byte integrity.
const metadataCheckedInstallation = Symbol("verified Foundation installation");

export type TrustedFoundationModules = Readonly<{
  [metadataCheckedInstallation]: true;
  foundation: GraphModule;
  fms: FmsModule;
}>;

export type FoundationFailure = Readonly<{ ok: false; finding: Finding }>;
export type FoundationResult<T> = Readonly<{ ok: true; value: T }> | FoundationFailure;

export function foundationIncomplete(issue: Issue): FoundationFailure {
  return { ok: false, finding: { status: "incomplete", issue } };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"));
}

function installedGraphModule(value: unknown): value is GraphModule {
  return record(value) && typeof value["observeSourceGraph"] === "function";
}

function installedFmsModule(value: unknown): value is FmsModule {
  return record(value) && typeof value["readFeatureProfile"] === "function" &&
    typeof value["checkFeatureModuleOnDisk"] === "function";
}

async function metadataCheckedEntry(toolRoot: string, pin: PackagePin): Promise<FoundationResult<string>> {
  const subject = pin.name;
  const packageRoot = join(toolRoot, "node_modules", subject);
  try {
    if (!(await lstat(packageRoot)).isDirectory() || await realpath(packageRoot) !== packageRoot) {
      return foundationIncomplete({ code: "foundation.package-unverified", subject });
    }
  } catch {
    return foundationIncomplete({ code: "foundation.package-missing", subject });
  }

  try {
    const manifest: unknown = await readJson(join(packageRoot, "package.json"));
    if (!record(manifest) || manifest["name"] !== subject || manifest["version"] !== pin.version) {
      return foundationIncomplete({ code: "foundation.package-incompatible", subject });
    }
    const lock: unknown = await readJson(join(toolRoot, "package-lock.json"));
    const packages = record(lock) ? lock["packages"] : undefined;
    const locked = record(packages) ? packages["node_modules/" + subject] : undefined;
    if (!record(locked) || locked["version"] !== pin.version ||
        locked["resolved"] !== pin.tarball || locked["integrity"] !== pin.integrity || Object.hasOwn(locked, "link")) {
      return foundationIncomplete({ code: "foundation.package-unverified", subject });
    }
  } catch {
    return foundationIncomplete({ code: "foundation.package-unverified", subject });
  }

  try {
    const expected = join(packageRoot, pin.entrypoint);
    const resolved = await realpath(fileURLToPath(import.meta.resolve(pin.specifier)));
    if (resolved === expected && (await lstat(resolved)).isFile()) {
      return { ok: true, value: pathToFileURL(resolved).href };
    }
  } catch {
    // The expected public entry is mandatory in the trusted installation.
  }
  return foundationIncomplete({ code: "foundation.entrypoint-unavailable", subject });
}

/** Resolve metadata from the private tool's own trusted, externally protected installation. */
export async function loadTrustedFoundation(): Promise<FoundationResult<TrustedFoundationModules>> {
  const toolRoot = fileURLToPath(new URL("../../../../../", import.meta.url));
  const graphEntry = await metadataCheckedEntry(toolRoot, foundation);
  if (!graphEntry.ok) return graphEntry;
  const fmsEntry = await metadataCheckedEntry(toolRoot, fms);
  if (!fmsEntry.ok) return fmsEntry;

  const graphModule: unknown = await import(graphEntry.value).catch(() => undefined);
  if (!installedGraphModule(graphModule)) {
    return foundationIncomplete({ code: "foundation.entrypoint-unavailable", subject: foundation.name });
  }
  const fmsModule: unknown = await import(fmsEntry.value).catch(() => undefined);
  if (!installedFmsModule(fmsModule)) {
    return foundationIncomplete({ code: "foundation.entrypoint-unavailable", subject: fms.name });
  }
  return { ok: true, value: Object.freeze({ [metadataCheckedInstallation]: true, foundation: graphModule, fms: fmsModule }) };
}
