import { lstat, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import type { FeatureProfile } from "@agent-teams/feature-module-standard/node";
import type { SourceGraph } from "@agent-teams/engineering-foundation/source-graph";
import {
  foundationIncomplete,
  type FoundationResult,
  type TrustedFoundationModules,
} from "./load-trusted-foundation.ts";

const profilePath = "architecture/feature-module-standard.json";

export interface FoundationReadRequest {
  readonly projectRoot: string;
  readonly productionRoots?: readonly string[];
  readonly signal?: AbortSignal;
}

function normalizedRoot(path: string): boolean {
  return !path.includes("\\") && !path.includes("\0") && !/^[A-Za-z]:/u.test(path) &&
    !path.split("/").some(part => part === "" || part === "." || part === "..");
}

function inside(root: string, path: string): boolean {
  const relation = relative(root, path);
  return relation !== "" && relation !== ".." && !relation.startsWith(".." + sep) && !isAbsolute(relation);
}

async function projectDirectory(path: string): Promise<string | undefined> {
  if (!isAbsolute(path)) return undefined;
  try {
    const target = await realpath(path);
    return (await stat(target)).isDirectory() ? target : undefined;
  } catch {
    return undefined;
  }
}

async function rootsAreContained(root: string, paths: readonly string[]): Promise<boolean> {
  if (paths.length === 0 || paths.some(path => !normalizedRoot(path)) || new Set(paths).size !== paths.length) {
    return false;
  }
  try {
    for (const path of paths) {
      const target = await realpath(join(root, path));
      if (!inside(root, target) || !(await stat(target)).isDirectory()) return false;
    }
  } catch {
    return false;
  }
  return true;
}

interface ObservedFoundationProject {
  readonly projectRoot: string;
  readonly profile: FeatureProfile;
  readonly productionRoots: readonly string[];
  readonly graph: SourceGraph;
}

/** Decode the selected profile once and retain it with the observed graph. */
export async function observeFoundationProject(
  request: FoundationReadRequest,
  trusted: TrustedFoundationModules,
): Promise<FoundationResult<ObservedFoundationProject>> {
  const root = await projectDirectory(request.projectRoot);
  if (root === undefined) return foundationIncomplete({ code: "foundation.project-unavailable" });
  if (request.productionRoots !== undefined && !await rootsAreContained(root, request.productionRoots)) {
    return foundationIncomplete({ code: "foundation.production-root-invalid" });
  }

  const path = join(root, profilePath);
  try {
    if (!(await lstat(path)).isFile() || await realpath(path) !== path) {
      return foundationIncomplete({ code: "foundation.profile-uncontained", path: profilePath });
    }
  } catch {
    return foundationIncomplete({ code: "foundation.profile-unavailable", path: profilePath });
  }
  const profile = await trusted.fms.readFeatureProfile(root).catch(() => undefined);
  if (profile === undefined) return foundationIncomplete({ code: "foundation.profile-invalid", path: profilePath });

  const registered = new Set(profile.modules.map(({ sourceRoot }) => sourceRoot));
  const productionRoots = request.productionRoots ?? [...registered].sort();
  if (request.productionRoots === undefined && !await rootsAreContained(root, productionRoots)) {
    return foundationIncomplete({ code: "foundation.production-root-invalid", path: profilePath });
  }
  if (registered.size !== productionRoots.length || productionRoots.some(path => !registered.has(path))) {
    return foundationIncomplete({ code: "foundation.production-root-mismatch", path: profilePath });
  }

  try {
    const graph = await trusted.foundation.observeSourceGraph({
      consumerRoot: root,
      roots: productionRoots,
      ...(request.signal === undefined ? {} : { signal: request.signal }),
    });
    return { ok: true, value: { projectRoot: root, graph, profile, productionRoots } };
  } catch {
    return foundationIncomplete({ code: "foundation.source-unavailable" });
  }
}

/** Read the selected production roots as TypeScript and JavaScript source data. */
export async function readFoundationSource(
  request: FoundationReadRequest,
  trusted: TrustedFoundationModules,
): Promise<FoundationResult<SourceGraph>> {
  const result = await observeFoundationProject(request, trusted);
  return result.ok ? { ok: true, value: result.value.graph } : result;
}
