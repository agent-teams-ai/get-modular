import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export type M3PackageCatalog = Readonly<Record<string, string>>;
const digest = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
function record(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value),
    "M3 package metadata must be an object");
  return value as Record<string, unknown>;
}
function decode(bytes: Uint8Array): string {
  assert.ok(bytes.byteLength <= 1024 * 1024, "bounded M3 package metadata");
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/** Loaded only by an executing pack/replay owner; the transport collector needs no YAML runtime. */
export async function readM3PackageCatalog(bytes: Uint8Array): Promise<M3PackageCatalog> {
  const { parseDocument } = await import("yaml");
  const document = parseDocument(decode(bytes), { uniqueKeys: true });
  assert.deepEqual(document.errors, [], "valid authenticated workspace metadata");
  const workspace = record(document.toJS({ maxAliasCount: 0 }) as unknown);
  const catalog = record(workspace["catalog"]);
  for (const value of Object.values(catalog)) {
    assert.ok(typeof value === "string" && value.length > 0 && value.length <= 1024
      && !value.startsWith("catalog:"), "literal workspace catalog entries required");
  }
  return Object.freeze({ ...catalog }) as M3PackageCatalog;
}

/**
 * Read-only oracle for the actual pinned pnpm pack output. It never writes a
 * manifest, chooses a version or packs an archive. Only the current default
 * catalog transform is admitted; all other metadata and byte ordering stay exact.
 */
export function verifyM3PublishedManifest(
  publishedBytes: Uint8Array, sourceBytes: Uint8Array, catalog: M3PackageCatalog,
): { sourceSha256: string; publishedSha256: string } {
  const source = record(JSON.parse(decode(sourceBytes)) as unknown);
  const expected = { ...source };
  if (Object.hasOwn(source, "devDependencies")) {
    const dependencies = record(source["devDependencies"]);
    expected["devDependencies"] = Object.fromEntries(Object.entries(dependencies).map(([name, input]) => {
      assert.equal(typeof input, "string", "string authored development dependency");
      if (input === "catalog:") {
        assert.ok(Object.hasOwn(catalog, name), "authored default catalog entry must exist");
        const selected = catalog[name];
        assert.ok(typeof selected === "string" && selected.length > 0, "literal selected catalog value required");
        return [name, selected];
      }
      assert.ok(!(input as string).startsWith("catalog:"), "named catalogs are outside this finite carrier");
      return [name, input];
    }));
  }
  assert.deepEqual(Buffer.from(publishedBytes), Buffer.from(JSON.stringify(expected, null, 2)),
    "published manifest differs from exact pinned pnpm catalog transformation");
  return { sourceSha256: digest(sourceBytes), publishedSha256: digest(publishedBytes) };
}
