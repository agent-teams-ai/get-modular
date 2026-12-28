import { readFile, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, join, resolve } from "node:path";
import type { Finding, JsonValue, Observation } from "./contracts.ts";
import { localPath, resolveFrom, resolveInstalled, unavailableContext, within } from "./node-esm.ts";

type Manifest = Readonly<Record<string, unknown>>;
type Declaration = { readonly name: string; readonly range: string; readonly peer: boolean; readonly optional: boolean };
type Importer = {
  readonly directory: string;
  readonly entry: string;
  readonly name: string;
  readonly manifest: Manifest;
  readonly chain: readonly string[];
};

export const graphCheck = "installed-dependency-graph";
const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/iu;
const numericPin = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u;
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
      if (!packageName.test(name) || typeof range !== "string") return undefined;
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

function withGraph(findings: readonly Finding[], edges: readonly JsonValue[], observed = true): Observation {
  return {
    checks: observed ? ["project-manifest", graphCheck] : ["project-manifest"],
    findings,
    data: {
      scope: observed ? ["project-manifest", graphCheck] : ["project-manifest"],
      conditions: "node-esm-default",
      rangeVerification: "exact-numeric-version-pairs",
      complete: !findings.some(item => item.status === "incomplete"),
      edges,
    },
  };
}

async function hostEntry(root: string, manifest: Manifest, name: string): Promise<string | undefined> {
  try {
    let candidate: string;
    const exports = manifest["exports"];
    if (typeof exports === "string" || object(exports)) {
      candidate = resolveFrom(name, join(root, "package.json"));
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
    return (await stat(entry)).isFile() ? entry : undefined;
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

export async function inspectGraph(project: string, manifest: Manifest): Promise<Observation> {
  const entries = declarations(manifest);
  if (entries === undefined) return withGraph([issue("incomplete", "graph.invalid-declarations", "package.json")], [], false);
  if (entries.length === 0) return withGraph([], []);

  const unavailable = unavailableContext();
  if (unavailable) return withGraph([issue("incomplete", unavailable, "package.json")], [], false);
  const name = manifest["name"];
  const root = await realpath(project).catch(() => undefined);
  if (root === undefined || typeof name !== "string" || !packageName.test(name)) {
    return withGraph([issue("incomplete", "graph.host-entry-unknown", "package.json")], [], false);
  }
  const entry = await hostEntry(root, manifest, name);
  if (entry === undefined) return withGraph([issue("incomplete", "graph.host-entry-unknown", "package.json")], [], false);

  const findings: Finding[] = [];
  const edges: JsonValue[] = [];
  const primaryRequired = new Set(entries.filter(item => !item.optional).map(item => item.name));
  const queue: Importer[] = [{ directory: root, entry, name, manifest, chain: [] }];
  const visited = new Set<string>([root + "\0" + entry]);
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
      const target = await resolveInstalled(root, importer.entry, declared.name, self);
      if (target.status !== "resolved") {
        edges.push({ ...edge, resolution: target.status });
        if (target.status === "absent") {
          if (!optional) findings.push(issue("failed", "graph.dependency-missing", from, declared.name, { range, chain }));
        } else {
          findings.push(issue("incomplete", "graph.dependency-" + target.status, from, declared.name, { range, chain }));
        }
        continue;
      }
      const targetManifest = await installedManifest(target.directory);
      const physical = localPath(root, target.directory);
      const exportedEntry = localPath(root, target.entry);
      const installedName = targetManifest?.["name"];
      const version = targetManifest?.["version"];
      if (targetManifest === undefined || typeof installedName !== "string" || !packageName.test(installedName)
        || typeof version !== "string" || !versionsOnly.test(version)) {
        edges.push({ ...edge, resolution: "unreadable", physical, entry: exportedEntry });
        findings.push(issue("incomplete", "graph.manifest-unreadable", from, declared.name, { range, chain }));
        continue;
      }

      edges.push({ ...edge, resolution: "resolved", physical, entry: exportedEntry, installedName, version });
      if (installedName !== declared.name) {
        findings.push(issue("incomplete", "graph.package-name-mismatch", from, declared.name, { range, chain, installedName }));
        continue;
      }
      // This check belongs to the incoming edge, even if the target's body was
      // visited previously through another importer.
      if (numericPin.test(declared.range) && numericPin.test(version) && declared.range !== version) {
        findings.push(issue("failed", "graph.exact-pin-mismatch", from, declared.name, { range, chain, version }));
      }
      const context = target.directory + "\0" + target.entry;
      if (!visited.has(context)) {
        visited.add(context);
        queue.push({ directory: target.directory, entry: target.entry, name: installedName, manifest: targetManifest, chain });
      }
    }
  }
  return withGraph(findings, edges);
}
