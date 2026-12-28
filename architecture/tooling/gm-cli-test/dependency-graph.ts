import { readFile, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isPackageName, type Finding, type JsonValue, type Observation, type SharedIdentity } from "./contracts.ts";
import { checkIdentities, checkRange, type IdentityEdge } from "./dependency-checks.ts";
import { canonicalModuleUrl, localPath, resolveFrom, resolveInstalled, unavailableContext, within, type EntryPoint } from "./node-esm.ts";

type Manifest = Readonly<Record<string, unknown>>;
type Declaration = { readonly name: string; readonly range: string; readonly peer: boolean; readonly optional: boolean };
type Importer = EntryPoint & {
  readonly directory: string;
  readonly name: string;
  readonly manifest: Manifest;
  readonly chain: readonly string[];
};

export const graphCheck = "installed-dependency-graph";
const versionsOnly = /^[a-zA-Z0-9.^~*<>=| +\-]{1,96}$/u;

export function object(value: unknown): value is Manifest {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function declarations(manifest: Manifest): Declaration[] | undefined {
  const result: Declaration[] = [];
  const optional = manifest["optionalDependencies"];
  const peerMeta = manifest["peerDependenciesMeta"];
  if (peerMeta !== undefined && !object(peerMeta)) return undefined;
  for (const section of ["dependencies", "optionalDependencies", "peerDependencies"] as const) {
    const entries = manifest[section];
    if (entries === undefined) continue;
    if (!object(entries)) return undefined;
    for (const [name, range] of Object.entries(entries)) {
      if (!isPackageName(name) || typeof range !== "string") return undefined;
      if (section === "dependencies" && object(optional) && Object.hasOwn(optional, name)) continue;
      const metadata = object(peerMeta) ? peerMeta[name] : undefined;
      const peer = section === "peerDependencies";
      result.push({
        name, range, peer,
        optional: section === "optionalDependencies" || (peer && object(metadata) && metadata["optional"] === true),
      });
    }
  }
  return result;
}

function safeRange(range: string): string {
  if (versionsOnly.test(range)) return range;
  const protocol = /^(file|link|workspace|npm):/u.exec(range)?.[1];
  return protocol === undefined ? "<external>" : protocol + ":<redacted>";
}

function issue(status: Finding["status"], code: string, path: string, subject?: string, details?: Readonly<Record<string, JsonValue>>): Finding {
  return {
    status, issue: { code, path, ...(subject === undefined ? {} : { subject }), ...(details === undefined ? {} : { details }) },
  };
}

function withGraph(findings: readonly Finding[], edges: readonly JsonValue[], observed = true, assessedIdentity = false): Observation {
  const checks = observed ? ["project-manifest", graphCheck] : ["project-manifest"];
  if (observed && assessedIdentity) checks.push("shared-package-identity");
  return {
    checks,
    findings,
    data: {
      scope: checks,
      conditions: "node-esm-default",
      rangeVerification: "semver",
      complete: !findings.some(item => item.status === "incomplete"),
      edges,
    },
  };
}

async function hostEntry(root: string, manifest: Manifest, name: string): Promise<EntryPoint | undefined> {
  try {
    let candidate: string;
    let resolved: URL | undefined;
    const exports = manifest["exports"];
    if (typeof exports === "string" || object(exports)) {
      resolved = resolveFrom(name, pathToFileURL(join(root, "package.json")));
      candidate = fileURLToPath(resolved);
    } else {
      const main = manifest["main"] ?? "index.js";
      if (typeof main !== "string" || isAbsolute(main)) return undefined;
      candidate = resolve(root, main);
    }
    if (!within(root, candidate)) return undefined;
    const entry = await realpath(candidate);
    if (!within(root, entry)) return undefined;
    const extension = extname(entry);
    if (extension !== ".mjs" && !(extension === ".js" && manifest["type"] === "module")) return undefined;
    return (await stat(entry)).isFile() ? { entry, moduleUrl: canonicalModuleUrl(entry, resolved) } : undefined;
  } catch {
    return undefined;
  }
}

async function installedManifest(directory: string): Promise<Manifest | undefined> {
  const manifestPath = join(directory, "package.json");
  try {
    if ((await realpath(manifestPath)) !== manifestPath) return undefined;
    const value: unknown = JSON.parse(await readFile(manifestPath, "utf8"));
    return object(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export async function inspectGraph(project: string, manifest: Manifest, identities: readonly SharedIdentity[]): Promise<Observation> {
  const entries = declarations(manifest);
  if (entries === undefined) return withGraph([issue("incomplete", "graph.invalid-declarations", "package.json")], [], false);
  if (entries.length === 0) return withGraph(checkIdentities(identities, []), [], true, identities.length > 0);

  const unavailable = unavailableContext();
  if (unavailable) return withGraph([issue("incomplete", unavailable, "package.json")], [], false);
  const name = manifest["name"];
  const root = await realpath(project).catch(() => undefined);
  if (root === undefined || typeof name !== "string" || !isPackageName(name)) {
    return withGraph([issue("incomplete", "graph.host-entry-unknown", "package.json")], [], false);
  }
  const start = await hostEntry(root, manifest, name);
  if (start === undefined) return withGraph([issue("incomplete", "graph.host-entry-unknown", "package.json")], [], false);

  const findings: Finding[] = [];
  const edges: JsonValue[] = [];
  const resolvedEdges: IdentityEdge[] = [];
  const instances = new Map<string, number>();
  const externalPaths = new Map<string, string>();
  const primaryRequired = new Set(entries.filter(item => !item.optional).map(item => item.name));
  const queue: Importer[] = [{ directory: root, ...start, name, manifest, chain: [] }];
  const visited = new Set<string>([start.moduleUrl]);
  for (const importer of queue) {
    const from = localPath(root, join(importer.directory, "package.json"));
    const incoming = declarations(importer.manifest);
    if (incoming === undefined) {
      findings.push(issue("incomplete", "graph.invalid-declarations", from));
      continue;
    }
    const neededHere = new Set(incoming.filter(item => !item.optional).map(item => item.name));
    for (const declared of incoming) {
      const optional = declared.optional && !neededHere.has(declared.name) && !primaryRequired.has(declared.name);
      const chain = [...importer.chain, declared.name];
      const range = safeRange(declared.range);
      const edge = { importer: importer.name, from, name: declared.name, range, peer: declared.peer, optional, chain };
      const self = importer.name === declared.name && importer.manifest["exports"] != null
        ? importer.directory : undefined;
      const target = await resolveInstalled(root, importer, declared.name, self);
      if (target.status !== "resolved") {
        let external: string | undefined;
        if (target.status === "outside-project") {
          external = externalPaths.get(target.externalPath) ?? `external-${externalPaths.size + 1}`;
          externalPaths.set(target.externalPath, external);
        }
        const externalLocation = external === undefined ? {} : { external };
        edges.push({ ...edge, resolution: target.status, ...externalLocation });
        if (target.status === "absent") {
          if (!optional) findings.push(issue("failed", "graph.dependency-missing", from, declared.name, { range, chain }));
        } else {
          findings.push(issue("incomplete", "graph.dependency-" + target.status, from, declared.name, { range, chain, ...externalLocation }));
        }
        continue;
      }
      const targetManifest = await installedManifest(target.directory);
      const physical = localPath(root, target.directory);
      const exportedEntry = localPath(root, target.entry);
      const installedName = targetManifest?.["name"];
      const version = targetManifest?.["version"];
      if (targetManifest === undefined || !isPackageName(installedName)
        || typeof version !== "string" || !versionsOnly.test(version)) {
        edges.push({ ...edge, resolution: "unreadable", physical, entry: exportedEntry });
        findings.push(issue("incomplete", "graph.manifest-unreadable", from, declared.name, { range, chain }));
        continue;
      }

      if (installedName !== declared.name) {
        edges.push({ ...edge, resolution: "resolved", physical, entry: exportedEntry, installedName, version, rangeCheck: "unknown" });
        findings.push(issue("incomplete", "graph.package-name-mismatch", from, declared.name, { range, chain, installedName }));
        continue;
      }
      const rangeCheck = checkRange(version, declared.range);
      const instance = instances.get(target.moduleUrl) ?? instances.size + 1;
      instances.set(target.moduleUrl, instance);
      edges.push({ ...edge, resolution: "resolved", physical, entry: exportedEntry, installedName, version, rangeCheck, instance });
      const kind = declared.peer ? "peer" : "dependency";
      const details = { importer: importer.name, range, chain, version, kind } as const;
      resolvedEdges.push({ ...details, from, name: declared.name, physical, entry: exportedEntry, instance });

      // Each incoming edge is checked before deduplication. Traversing the
      // target from another importer proves nothing about this requirement.
      if (rangeCheck === "mismatch") {
        findings.push(issue("failed", "graph.range-mismatch", from, declared.name, details));
      } else if (rangeCheck === "unknown") {
        findings.push(issue("incomplete", "graph.range-unverified", from, declared.name, details));
      }
      if (!visited.has(target.moduleUrl)) {
        visited.add(target.moduleUrl);
        queue.push({ directory: target.directory, entry: target.entry, moduleUrl: target.moduleUrl, name: installedName, manifest: targetManifest, chain });
      }
    }
  }
  return withGraph([...findings, ...checkIdentities(identities, resolvedEdges)], edges, true, identities.length > 0);
}
