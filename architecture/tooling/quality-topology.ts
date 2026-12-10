import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { projectQualitySourceTopology } from "@agent-teams/feature-module-standard/quality-topology";

const profilePath = "architecture/foundation/quality-source-coverage.yaml";
const fmsPath = "architecture/feature-module-standard-profile.json";
const topologyPath = "architecture/foundation/quality-source-topology.json";

/** Bind the public pure FMS projection to the actual consumer input bytes. */
export async function qualityTopologyProjection(root: string): Promise<string> {
  const [profileBytes, fmsBytes] = await Promise.all([
    readFile(resolve(root, profilePath)),
    readFile(resolve(root, fmsPath)),
  ]);
  const profile: unknown = parse(profileBytes.toString("utf8"));
  if (profile === null || typeof profile !== "object" || Array.isArray(profile)
    || !("schemaVersion" in profile) || profile.schemaVersion !== 5
    || !("sourcePolicyPath" in profile)
    || profile.sourcePolicyPath !== "architecture/foundation/source-dependencies.yaml"
    || !("topologyPath" in profile) || profile.topologyPath !== topologyPath) {
    throw new Error("Quality topology generation requires the current v5 profile and owned paths.");
  }
  const projected = projectQualitySourceTopology(
    JSON.parse(fmsBytes.toString("utf8")) as unknown, profile.sourcePolicyPath,
  );
  const derivedFrom = [
    { path: fmsPath, sha256: createHash("sha256").update(fmsBytes).digest("hex") },
    { path: profilePath, sha256: createHash("sha256").update(profileBytes).digest("hex") },
  ].toSorted((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  return `${JSON.stringify({ ...projected, derivedFrom }, null, 2)}\n`;
}

export async function checkQualityTopology(root: string): Promise<void> {
  const expected = await qualityTopologyProjection(root);
  if (await readFile(resolve(root, topologyPath), "utf8") !== expected) {
    throw new Error("Quality topology is stale; run node architecture/tooling/quality-topology.ts --write.");
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 1 || (args[0] !== "--check" && args[0] !== "--write")) {
    throw new Error("Usage: node architecture/tooling/quality-topology.ts (--check|--write)");
  }
  const root = fileURLToPath(new URL("../..", import.meta.url));
  if (args[0] === "--write") {
    await writeFile(resolve(root, topologyPath), await qualityTopologyProjection(root));
  } else {
    await checkQualityTopology(root);
  }
}
