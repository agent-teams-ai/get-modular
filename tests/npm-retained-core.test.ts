import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { Header } from "tar";
import { archiveHashes } from "../architecture/tooling/npm-release/policy.ts";
import { prepareRetainedCore, type RetainedCoreInput } from "../architecture/tooling/npm-release/retained-core.ts";
import { readPackageArchive } from "./qualification/support/package-archive.mjs";

const sourceCommit = "a".repeat(40);
const sourceManifest = {
  name: "@get-modular/core", version: "0.8.0", type: "module",
  exports: { ".": { import: { types: "./dist/index.d.ts", default: "./dist/index.js" }, default: "./dist/index.js" } },
  files: ["dist/index.js", "dist/index.d.ts", "dist/nested/member.js", "CHANGELOG.md"],
  devDependencies: { typescript: "catalog:", unchanged: "1.0.0" },
};
const publishedManifest = { ...sourceManifest, devDependencies: { typescript: "7.0.2", unchanged: "1.0.0" } };
const encode = (value: unknown): Buffer => Buffer.from(JSON.stringify(value, null, 2));

interface Member { readonly path: string; readonly content: Buffer; readonly mode?: number; readonly link?: string }
function member(path: string, content: string | Buffer): Member { return { path, content: Buffer.from(content) }; }
function fixtureMembers(manifest: unknown = publishedManifest): Member[] {
  return [member("package.json", encode(manifest)), member("README.md", "Retained fixture\n"),
    member("LICENSE", "Fixture license\n"), member("CHANGELOG.md", "Fixture history\n"),
    member("dist/index.js", "throw new Error('retained Core must never execute while staging');\n"),
    member("dist/index.d.ts", "export declare const retained: true;\n"),
    member("dist/nested/member.js", "export const retained = true;\n")];
}
function pack(members = fixtureMembers()): Buffer {
  const records = members.flatMap(entry => {
    const header = new Header({ path: `package/${entry.path}`, type: entry.link ? "SymbolicLink" : "File",
      linkpath: entry.link ?? "", mode: entry.mode ?? 0o644, uid: 0, gid: 0, size: entry.content.length, mtime: new Date(0) });
    const block = Buffer.alloc(512); header.encode(block);
    return [block, entry.content, Buffer.alloc((512 - entry.content.length % 512) % 512)];
  });
  const bytes = gzipSync(Buffer.concat([...records, Buffer.alloc(1024)]));
  bytes[9] = 255; // Preserve this valid original container header, not a fresh gzip/pack result.
  return bytes;
}
function options(root: string, bytes = pack()): RetainedCoreInput {
  const identity = archiveHashes(bytes);
  const archive = readPackageArchive(bytes, identity); assert(archive);
  const inventory = archive.inventory.map(row => {
    const { path, size, mode, sha256 } = row;
    assert(typeof path === "string" && typeof size === "number" && typeof mode === "number");
    return { path, size, mode, sha256 };
  });
  return { bytes, expected: { name: "@get-modular/core", version: "0.8.0", file: "get-modular-core-0.8.0.tgz", ...identity },
    inventory, distDirectory: join(root, "core", "dist"), releaseDirectory: join(root, "release"),
    source: { retainedCommit: sourceCommit, expectedCommit: sourceCommit, manifest: encode(sourceManifest), catalog: { typescript: "7.0.2" } } };
}
async function temporary(run: (root: string) => Promise<void>): Promise<void> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "retained-core-TEST-")));
  try {
    await mkdir(join(root, "core")); await mkdir(join(root, "release"));
    await run(root);
  } finally { await rm(root, { recursive: true, force: true }); }
}
async function untouched(input: RetainedCoreInput): Promise<void> {
  await assert.rejects(lstat(input.distDirectory), { code: "ENOENT" });
  await assert.rejects(lstat(join(input.releaseDirectory, input.expected.file)), { code: "ENOENT" });
}

test("retained Core 0.8 stages only packed dist and keeps the exact supplied archive bytes", async () => {
  await temporary(async root => {
    const input = options(root);
    const sourceBytes = encode(sourceManifest);
    await writeFile(join(root, "core", "package.json"), sourceBytes);
    const selected = await prepareRetainedCore(input);
    assert.deepEqual(selected, input.expected);
    assert.deepEqual(await readFile(join(input.releaseDirectory, selected.file)), input.bytes);
    for (const entry of fixtureMembers().filter(row => row.path.startsWith("dist/"))) {
      const target = join(root, "core", entry.path);
      assert.deepEqual(await readFile(target), entry.content);
      if (process.platform !== "win32") { assert.equal((await lstat(target)).mode & 0o777, 0o644); }
    }
    assert.deepEqual(await readFile(join(root, "core", "package.json")), sourceBytes);
    await assert.rejects(lstat(join(root, "core", "LICENSE")), { code: "ENOENT" });
    await assert.rejects(lstat(join(root, "core", "dist", "package.json")), { code: "ENOENT" });
  });
});

test("wrong digest, SRI, package, version and inventory fail before any staging effects", async () => {
  await temporary(async root => {
    const input = options(root);
    const cases: RetainedCoreInput[] = [
      { ...input, expected: { ...input.expected, sha256: "f".repeat(64) } },
      { ...input, expected: { ...input.expected, integrity: archiveHashes(Buffer.from("other")).integrity } },
      { ...input, expected: { ...input.expected, name: "@get-modular/assembly" } },
      { ...input, expected: { ...input.expected, version: "0.9.0", file: "get-modular-core-0.9.0.tgz" } },
      { ...input, expected: { ...input.expected, file: "../archive.tgz" } },
      { ...input, inventory: input.inventory.slice(1) },
      { ...input, inventory: input.inventory.map((row, index) => index === 0 ? { ...row, mode: 0o755 } : row) },
      { ...input, inventory: input.inventory.map((row, index) => index === 0 ? { ...row, sha256: "f".repeat(64) } : row) },
    ];
    for (const candidate of cases) {
      await assert.rejects(prepareRetainedCore(candidate)); await untouched(candidate);
    }
  });
});

test("correctly pinned archives still require the public Core package and complete literal inventory", async () => {
  await temporary(async root => {
    for (const manifest of [
      { ...publishedManifest, name: "@get-modular/assembly" },
      { ...publishedManifest, version: "0.9.0" },
      { ...publishedManifest, private: true },
      { ...publishedManifest, scripts: { install: "unexpected" } },
      { ...publishedManifest, files: publishedManifest.files.slice(1) },
    ]) {
      const candidate = options(root, pack(fixtureMembers(manifest)));
      await assert.rejects(prepareRetainedCore(candidate), /release\.retained-core-/u); await untouched(candidate);
    }
    const executable = options(root, pack(fixtureMembers().map((entry, index) => index === 0 ? { ...entry, mode: 0o755 } : entry)));
    await assert.rejects(prepareRetainedCore(executable), /release\.retained-core-member-mode/u); await untouched(executable);
  });
});

test("archive traversal and symlink headers are rejected even with correct compressed-byte pins", async () => {
  await temporary(async root => {
    const input = options(root);
    for (const extra of [member("../escape.js", "escape"),
      { path: "dist/link.js", content: Buffer.alloc(0), link: "../../escape.js" }]) {
      const bytes = pack([...fixtureMembers(), extra]);
      const candidate = { ...input, bytes, expected: { ...input.expected, ...archiveHashes(bytes) } };
      await assert.rejects(prepareRetainedCore(candidate), { code: "archive.invalid" }); await untouched(candidate);
    }
    await assert.rejects(lstat(join(root, "escape.js")), { code: "ENOENT" });
  });
});

test("source binding refuses a changed commit, source manifest or unresolved catalog carrier", async () => {
  await temporary(async root => {
    const input = options(root); assert(input.source);
    const cases = [
      { ...input, source: { ...input.source, retainedCommit: "b".repeat(40) } },
      { ...input, source: { ...input.source, manifest: encode({ ...sourceManifest, description: "changed source" }) } },
      options(root, pack(fixtureMembers(sourceManifest))),
    ];
    for (const candidate of cases) {
      await assert.rejects(prepareRetainedCore(candidate)); await untouched(candidate);
    }
  });
});

test("existing release files and built dist cannot be overwritten", async () => {
  await temporary(async root => {
    const input = options(root);
    const archivePath = join(input.releaseDirectory, input.expected.file);
    await writeFile(archivePath, "previous release");
    await assert.rejects(prepareRetainedCore(input), /release\.retained-core-output-exists/u);
    assert.equal(await readFile(archivePath, "utf8"), "previous release");
    await assert.rejects(lstat(input.distDirectory), { code: "ENOENT" });
    await rm(archivePath);
    await mkdir(input.distDirectory); await writeFile(join(input.distDirectory, "keep"), "previous build");
    await assert.rejects(prepareRetainedCore(input), /release\.retained-core-output-exists/u);
    assert.equal(await readFile(join(input.distDirectory, "keep"), "utf8"), "previous build");
    await assert.rejects(lstat(archivePath), { code: "ENOENT" });
  });
});

test("destination aliases and pre-existing archive symlinks cannot redirect writes", async () => {
  await temporary(async root => {
    const input = options(root);
    const alias = join(root, "alias");
    await symlink(join(root, "core"), alias, "junction");
    await assert.rejects(prepareRetainedCore({ ...input, distDirectory: join(alias, "dist") }),
      /release\.retained-core-output-alias/u);
    await untouched(input);
    const target = join(root, "keep.tgz"); await writeFile(target, "keep");
    const archivePath = join(input.releaseDirectory, input.expected.file);
    // Windows file symlinks require privileges; directory junctions above cover path alias rejection there.
    if (process.platform !== "win32") {
      await symlink(target, archivePath);
      await assert.rejects(prepareRetainedCore(input), /release\.retained-core-output-exists/u);
      assert.equal(await readFile(target, "utf8"), "keep");
      await assert.rejects(lstat(input.distDirectory), { code: "ENOENT" });
    }
  });
});
