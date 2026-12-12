import assert from "node:assert/strict";
import { chmod, lstat, mkdir, open, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { readPackageArchive } from "../../../tests/qualification/support/package-archive.mjs";
import { verifyM3PublishedManifest, type M3PackageCatalog } from "../../../tests/qualification/support/m3-published-manifest.ts";
import type { ArchiveMember } from "./current-archives.ts";
import { list, record, text, type ReleasePackage } from "./policy.ts";

export interface RetainedCoreInput {
  readonly bytes: Uint8Array;
  readonly expected: Readonly<ReleasePackage>;
  readonly inventory: readonly ArchiveMember[];
  /** An absent directory below an existing, canonical parent; normally packages/core/dist. */
  readonly distDirectory: string;
  /** An existing, canonical release directory; the archive filename is taken from expected. */
  readonly releaseDirectory: string;
  readonly source?: {
    readonly retainedCommit: string;
    readonly expectedCommit: string;
    readonly manifest: Uint8Array;
    readonly catalog: M3PackageCatalog;
  };
}

async function canonicalDirectory(path: string): Promise<void> {
  assert(isAbsolute(path) && resolve(path) === path, "release.retained-core-output-path");
  assert.equal(await realpath(path), path, "release.retained-core-output-alias");
  assert((await lstat(path)).isDirectory(), "release.retained-core-output-directory");
}

async function absent(path: string): Promise<void> {
  try { await lstat(path); }
  catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") { return; }
    throw error;
  }
  assert.fail("release.retained-core-output-exists");
}

/**
 * Materialize an already qualified archive for the existing release preparer.
 * The caller owns semantic qualification, source admission and custody. This
 * helper only checks the supplied bindings, stages packed dist bytes and copies
 * the original compressed bytes; it never builds, packs or executes Core.
 */
export async function prepareRetainedCore(input: RetainedCoreInput): Promise<ReleasePackage> {
  const bytes = Buffer.from(input.bytes);
  const expected = { ...input.expected };
  assert.equal(expected.name, "@get-modular/core", "release.retained-core-package");
  assert.match(expected.version, /^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u, "release.retained-core-version");
  assert.equal(expected.file, `get-modular-core-${expected.version}.tgz`, "release.retained-core-filename");
  const archive = readPackageArchive(bytes, { sha256: expected.sha256, integrity: expected.integrity });
  assert(archive, "release.retained-core-reader");
  assert.deepEqual(archive.inventory, input.inventory, "release.retained-core-inventory");
  assert(input.inventory.every(member => member.mode === 0o644), "release.retained-core-member-mode");
  const manifestBytes: unknown = archive.files.get("package.json");
  assert(Buffer.isBuffer(manifestBytes), "release.retained-core-manifest");
  const manifest = record(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(manifestBytes)) as unknown);
  assert.deepEqual([manifest["name"], manifest["version"]], [expected.name, expected.version], "release.retained-core-package");
  assert.equal(manifest["type"], "module", "release.retained-core-module");
  assert.notEqual(manifest["private"], true, "release.retained-core-private");
  assert.deepEqual(manifest["exports"], {
    ".": { import: { types: "./dist/index.d.ts", default: "./dist/index.js" }, default: "./dist/index.js" },
  }, "release.retained-core-public-root");
  for (const field of ["scripts", "main", "module", "types", "typings", "typesVersions", "browser", "dependencies",
    "optionalDependencies", "peerDependencies", "bundledDependencies", "bundleDependencies"]) {
    assert(!Object.hasOwn(manifest, field), "release.retained-core-manifest-field");
  }
  const files = list(manifest["files"]).map(text);
  assert(files.every(path => path === "CHANGELOG.md" || /^dist\/.+\.(?:js|d\.ts)$/u.test(path)),
    "release.retained-core-public-files");
  assert.deepEqual(input.inventory.map(member => member.path), [...files, "LICENSE", "README.md", "package.json"].sort(),
    "release.retained-core-public-inventory");
  assert(archive.files.has("dist/index.js") && archive.files.has("dist/index.d.ts"), "release.retained-core-missing-root");
  if (input.source) {
    assert.match(input.source.expectedCommit, /^[a-f0-9]{40}$/u, "release.retained-core-source");
    assert.equal(input.source.retainedCommit, input.source.expectedCommit, "release.retained-core-source-mismatch");
    verifyM3PublishedManifest(manifestBytes, input.source.manifest, input.source.catalog);
  }
  // Capture paths and selected files before yielding: mutable caller inputs cannot
  // redirect a later write or substitute bytes after the binding checks above.
  const distDirectory = input.distDirectory;
  const releaseDirectory = input.releaseDirectory;
  assert(isAbsolute(distDirectory) && resolve(distDirectory) === distDirectory, "release.retained-core-output-path");
  const members = input.inventory.filter(member => member.path.startsWith("dist/")).map(member => {
    const content: unknown = archive.files.get(member.path);
    assert(Buffer.isBuffer(content), "release.retained-core-member");
    return { path: member.path.slice("dist/".length), content };
  });
  const archivePath = join(releaseDirectory, expected.file);
  await canonicalDirectory(dirname(distDirectory));
  await canonicalDirectory(releaseDirectory);
  await absent(distDirectory);
  await absent(archivePath);
  await mkdir(distDirectory, { mode: 0o755 });
  let archiveCreated = false;
  try {
    for (const member of members) {
      const path = join(distDirectory, member.path);
      await mkdir(dirname(path), { recursive: true, mode: 0o755 });
      await writeFile(path, member.content, { flag: "wx", mode: 0o644 });
      await chmod(path, 0o644);
    }
    const output = await open(archivePath, "wx", 0o644);
    archiveCreated = true;
    try { await output.writeFile(bytes); }
    finally { await output.close(); }
    return expected;
  } catch (error) {
    if (archiveCreated) { await rm(archivePath, { force: true }); }
    await rm(distDirectory, { recursive: true, force: true });
    throw error;
  }
}
