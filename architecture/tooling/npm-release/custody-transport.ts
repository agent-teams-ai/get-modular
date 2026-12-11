import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { chmod, lstat, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { join, posix, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { create, extract, Parser } from "tar";

export const limits = { report: 1024 * 1024, attestation: 64 * 1024,
  index: 16 * 1024 * 1024, asset: 1024 ** 3, expanded: 8 * 1024 ** 3 } as const;
export interface Ref { readonly path: string; readonly sha256: string; readonly bytes: number }
export interface Member {
  readonly path: string;
  readonly type: "file" | "directory" | "symlink";
  readonly mode: number;
  readonly bytes: number;
  readonly sha256: string | null;
  readonly target: string | null;
}
export const sha256 = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");
export const encode = (value: unknown): Buffer => Buffer.from(JSON.stringify(value) + "\n");
export function object(value: unknown, keys: readonly string[]): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value), "custody.object");
  const result = value as Record<string, unknown>;
  assert.deepEqual(Object.keys(result), keys, "custody.closed-ordered-fields");
  return result;
}
export function text(value: unknown): string { assert.equal(typeof value, "string"); return String(value); }
export function integer(value: unknown, positive = false): number {
  assert.ok(typeof value === "number" && Number.isSafeInteger(value) && !Object.is(value, -0)
    && value >= (positive ? 1 : 0), "custody.integer");
  return value;
}
export function hash(value: unknown, length = 64): string {
  const result = text(value); assert.match(result, new RegExp(`^[a-f0-9]{${length}}$`, "u")); return result;
}
export function safePath(value: unknown): string {
  const path = text(value);
  assert.ok(path.length > 0 && path.length <= 4096 && /^[\x21-\x7e]+$/u.test(path)
    && !/[\\:<>"|?*]/u.test(path), "custody.path-characters");
  assert.ok(path.split("/").every(part => part !== "" && part !== "." && part !== ".."
    && !/[. ]$/u.test(part) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part)), "custody.relative-path");
  return path;
}
export function ref(value: unknown): Ref {
  const row = object(value, ["path", "sha256", "bytes"]);
  return { path: safePath(row.path), sha256: hash(row.sha256), bytes: integer(row.bytes) };
}
export function parse(bytes: Buffer, maximum: number): unknown {
  assert.ok(bytes.length > 0 && bytes.length <= maximum, "custody.json-bound");
  const decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const value: unknown = JSON.parse(decoded);
  assert.deepEqual(bytes, encode(value), "custody.canonical-json");
  return value;
}
export async function fileRef(root: string, path: string): Promise<Ref> {
  safePath(path);
  const physical = await realpath(root), file = join(physical, path);
  const info = await lstat(file);
  assert.ok(info.isFile() && !info.isSymbolicLink(), "custody.regular-reference");
  assert.equal(await realpath(file), file, "custody.reference-no-link-ancestor");
  assert.ok(info.size < limits.asset, "custody.asset-bound");
  const digest = createHash("sha256");
  for await (const part of createReadStream(file)) digest.update(part as Buffer);
  return { path, sha256: digest.digest("hex"), bytes: info.size };
}
export async function readRef(root: string, expected: Ref, maximum = limits.report): Promise<Buffer> {
  ref(expected);
  assert.ok(expected.bytes <= maximum, "custody.reference-bound");
  const bytes = await readFile(join(root, expected.path));
  assert.deepEqual(await fileRef(root, expected.path), expected, "custody.reference-identity");
  assert.equal(bytes.length, expected.bytes);
  assert.equal(sha256(bytes), expected.sha256, "custody.read-race");
  return bytes;
}
export async function writeJson(root: string, path: string, value: unknown): Promise<Ref> {
  safePath(path);
  await mkdir(join(root, posix.dirname(path)), { recursive: true });
  await writeFile(join(root, path), encode(value), { flag: "wx", mode: 0o600 });
  return fileRef(root, path);
}
export function orderedRefs(value: unknown): Ref[] {
  assert.ok(Array.isArray(value));
  const rows = value.map(ref);
  assert.deepEqual(rows.map(row => row.path), [...new Set(rows.map(row => row.path))].sort(), "custody.sorted-unique-refs");
  return rows;
}

function admittedLink(path: string, target: string): void {
  // Only the complete retained tools and pnpm store may contain links. Bundle,
  // observations and npm archive containers have no executable link namespace.
  assert.ok(path.startsWith("tools/") || path.startsWith("store/"), "custody.link-owner");
  assert.ok(target.length > 0 && /^[\x21-\x7e]+$/u.test(target) && !/[\\:]/u.test(target)
    && !posix.isAbsolute(target), "custody.link-relative");
  const resolved = posix.normalize(posix.join(posix.dirname(path), target));
  safePath(resolved);
  const boundary = path.startsWith("store/") ? "store/" : path.split("/").slice(0, 2).join("/") + "/";
  assert.ok(resolved.startsWith(boundary), "custody.link-stays-in-owned-closure");
}

/** Inspect every streamed member before extraction; no archive chooses a path or executable. */
export async function containerInventory(path: string, allowToolLinks = false): Promise<Member[]> {
  const file = await lstat(path);
  assert.ok(file.isFile() && !file.isSymbolicLink() && file.size < limits.asset, "custody.container-bound");
  const rows: Member[] = [], folded = new Set<string>(), pending: Promise<void>[] = [];
  let expanded = 0;
  const parser = new Parser({ strict: true, onReadEntry(entry) {
    try {
      const name = safePath(entry.type === "Directory" ? entry.path.replace(/\/$/u, "") : entry.path);
      assert.ok(!folded.has(name.toLowerCase()), "custody.duplicate-or-case-alias");
      folded.add(name.toLowerCase());
      assert.ok(folded.size <= 200_000, "custody.member-count-bound");
      assert.ok(entry.type === "File" || entry.type === "Directory" || (allowToolLinks && entry.type === "SymbolicLink"),
        "custody.member-type");
      const mode = integer(entry.mode);
      assert.ok(mode <= 0o777, "custody.member-mode");
      const size = integer(entry.size);
      expanded += size;
      assert.ok(expanded < limits.expanded, "custody.expanded-bound");
      const type = entry.type === "File" ? "file" : entry.type === "Directory" ? "directory" : "symlink";
      const target = type === "symlink" ? text(entry.linkpath) : null;
      if (target !== null) admittedLink(name, target);
      if (type !== "file") assert.equal(size, 0, "custody.non-file-empty");
      const digest = createHash("sha256");
      let seen = 0;
      pending.push(new Promise<void>((accept, reject) => {
        entry.on("data", (bytes: Buffer) => { seen += bytes.length; digest.update(bytes); });
        entry.on("error", reject);
        entry.on("end", () => {
          try {
            assert.equal(seen, size, "custody.member-complete");
            rows.push({ path: name, type, mode, bytes: size, sha256: type === "file" ? digest.digest("hex") : null, target });
            accept();
          } catch (error) { reject(error); }
        });
      }));
      entry.resume();
    } catch (error) { parser.abort(error as Error); }
  } });
  await pipeline(createReadStream(path), parser);
  await Promise.all(pending);
  rows.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  assert.ok(rows.length > 0, "custody.nonempty-container");
  const byPath = new Map(rows.map(row => [row.path, row]));
  for (const row of rows) {
    for (let parent = posix.dirname(row.path); parent !== "."; parent = posix.dirname(parent)) {
      assert.equal(byPath.get(parent)?.type, "directory", "custody.complete-regular-parents");
    }
    if (row.target !== null) {
      const visited = new Set([row.path]);
      let current = row;
      while (current.target !== null) {
        const target = posix.normalize(posix.join(posix.dirname(current.path), current.target));
        assert.ok(!visited.has(target), "custody.link-cycle");
        visited.add(target);
        const next = byPath.get(target);
        assert.ok(next, "custody.link-target-retained");
        current = next;
      }
    }
  }
  return rows;
}

export async function packContainer(root: string, paths: string[], destination: string, allowToolLinks = false): Promise<Member[]> {
  assert.deepEqual(paths, [...new Set(paths)].sort(), "custody.fixed-container-inputs");
  for (const path of paths) safePath(path);
  await assert.rejects(lstat(destination), { code: "ENOENT" });
  await create({ file: destination, cwd: root, gzip: { portable: true }, noMtime: true, strict: true }, paths);
  return containerInventory(destination, allowToolLinks);
}
export async function restoreContainer(path: string, destination: string, expected: readonly Member[], allowToolLinks = false): Promise<void> {
  assert.deepEqual(await containerInventory(path, allowToolLinks), expected, "custody.container-inventory");
  await mkdir(destination, { recursive: false, mode: 0o700 });
  assert.equal(await realpath(destination), resolve(destination));
  assert.deepEqual(await readdir(destination), []);
  await extract({ file: path, cwd: destination, strict: true, preserveOwner: false, noMtime: true,
    preservePaths: false, unlink: false, keep: true });
  // Apply verified regular-file/directory modes explicitly; the ambient umask
  // must not silently alter recovery inputs. Links are never followed by chmod.
  for (const row of [...expected].reverse()) {
    if (row.type !== "symlink") {
      const path = join(destination, row.path), info = await lstat(path);
      assert.ok(!info.isSymbolicLink() && (row.type === "file" ? info.isFile() : info.isDirectory()));
      await chmod(path, row.mode);
    }
  }
  for (const row of expected) {
    const actual = await lstat(join(destination, row.path));
    if (row.type === "file") {
      assert.ok(actual.isFile() && !actual.isSymbolicLink());
      assert.equal(actual.mode & 0o777, row.mode, "custody.restored-mode");
      const value = await fileRef(destination, row.path);
      assert.equal(value.bytes, row.bytes); assert.equal(value.sha256, row.sha256);
    } else if (row.type === "directory") {
      assert.ok(actual.isDirectory() && !actual.isSymbolicLink());
      assert.equal(actual.mode & 0o777, row.mode, "custody.restored-directory-mode");
    }
    else {
      assert.ok(actual.isSymbolicLink());
      const resolved = await realpath(join(destination, row.path));
      assert.equal(resolved, await realpath(join(destination, posix.dirname(row.path), row.target!)), "custody.restored-link");
    }
  }
}
