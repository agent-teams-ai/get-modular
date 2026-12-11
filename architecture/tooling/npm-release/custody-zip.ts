import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, realpath } from "node:fs/promises";
import { dirname, join, posix, resolve } from "node:path";
import type { RecoveryRun } from "../../../tests/qualification/m3-custody-recovery.ts";
import { limits, safePath } from "./custody-transport.ts";

interface Entry { readonly path: string; readonly type: "file" | "directory"; readonly bytes: number }
const maximumEntries = 200_000;
const environment = Object.freeze({ PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C", TZ: "UTC" });
function decimal(value: string): number {
  assert.match(value, /^(?:0|[1-9][0-9]*)$/u, "custody.zip-integer");
  const number = Number(value); assert.ok(Number.isSafeInteger(number), "custody.zip-integer"); return number;
}
function lines(value: string): string[] {
  assert.ok(Buffer.byteLength(value) <= limits.index && !value.includes("\r"), "custody.zip-roster-bound");
  // The existing captured-command owner returns trimmed stdout; also accept its raw final LF.
  return (value.endsWith("\n") ? value.slice(0, -1) : value).split("\n");
}
function inventory(metadata: string, names: string, archive: string, archiveBytes: number): Map<string, Entry> {
  const listing = lines(metadata), paths = lines(names);
  assert.equal(listing[0], `Archive:  ${archive}`, "custody.zip-listed-archive");
  const header = /^Zip file size: ([0-9]+) bytes, number of entries: ([0-9]+)$/u.exec(listing[1] ?? "");
  assert.ok(header, "custody.zip-header");
  assert.equal(decimal(header[1]!), archiveBytes, "custody.zip-archive-size");
  const count = decimal(header[2]!);
  assert.ok(count > 0 && count <= maximumEntries, "custody.zip-entry-bound");
  assert.equal(listing.length, count + 3, "custody.zip-complete-metadata");
  assert.equal(paths.length, count, "custody.zip-complete-names");
  const entries = new Map<string, Entry>(), folded = new Map<string, string>();
  let expanded = 0, compressed = 0;
  const add = (entry: Entry, implied = false): void => {
    const previous = entries.get(entry.path), alias = folded.get(entry.path.toLowerCase());
    assert.ok(alias === undefined || alias === entry.path, "custody.zip-case-alias");
    if (previous) {
      assert.ok(implied && previous.type === "directory", "custody.zip-duplicate-or-parent-conflict"); return;
    }
    entries.set(entry.path, entry); folded.set(entry.path.toLowerCase(), entry.path);
    assert.ok(entries.size <= maximumEntries, "custody.zip-tree-bound");
  };
  for (let index = 0; index < count; index += 1) {
    // Info-ZIP -Z -l columns, under the fixed C locale. The final single space
    // is intentional: filename whitespace must remain visible to safePath.
    const row = /^(\S+)[ ]+([0-9]+\.[0-9]+)[ ]+(unx|fat)[ ]+([0-9]+)[ ]+([bt][-lxX])[ ]+([0-9]+)[ ]+(stor|def[NSFX])[ ]+[0-9]{2}-[A-Za-z]{3}-[0-9]{2} [0-9]{2}:[0-9]{2} (.+)$/u.exec(listing[index + 2] ?? "");
    assert.ok(row, "custody.zip-regular-metadata");
    const mode = row[1]!, host = row[3]!, storedName = row[8]!;
    assert.match(mode, host === "unx" ? /^[d-](?:[r-][w-][x-]){3}$/u : /^[d-]r[w-][x-][a-][h-][s-]$/u,
      "custody.zip-regular-mode");
    assert.equal(storedName, paths[index], "custody.zip-name-binding");
    const directory = mode.startsWith("d");
    assert.equal(storedName.endsWith("/"), directory, "custody.zip-directory-name");
    const path = safePath(directory ? storedName.slice(0, -1) : storedName);
    assert.ok(path.split("/").length <= 64, "custody.zip-depth-bound");
    const bytes = decimal(row[4]!), packed = decimal(row[6]!);
    assert.ok(bytes < limits.asset && packed < limits.asset, "custody.zip-member-bound");
    if (directory) assert.equal(bytes, 0, "custody.zip-empty-directory");
    if (row[7] === "stor") assert.equal(packed, bytes, "custody.zip-stored-size");
    expanded += bytes; compressed += packed;
    assert.ok(expanded < limits.expanded, "custody.zip-expanded-bound");
    assert.ok(compressed <= archiveBytes, "custody.zip-compressed-bound");
    add({ path, type: directory ? "directory" : "file", bytes });
  }
  const total = /^([0-9]+) files?, ([0-9]+) bytes uncompressed, ([0-9]+) bytes compressed:[ ]+-?[0-9]+\.[0-9]+%$/u.exec(listing.at(-1) ?? "");
  assert.ok(total, "custody.zip-total");
  assert.deepEqual(total.slice(1).map(decimal), [count, expanded, compressed], "custody.zip-total-binding");
  for (const entry of [...entries.values()]) {
    for (let parent = posix.dirname(entry.path); parent !== "."; parent = posix.dirname(parent)) {
      add({ path: parent, type: "directory", bytes: 0 }, true);
    }
  }
  return entries;
}

/** Fixed Actions ZIP transport only; source, run, archive digest and semantic authority stay with callers. */
export async function extractActionsZip(archive: string, destination: string, run: RecoveryRun): Promise<void> {
  assert.equal(process.platform, "linux", "custody.zip-linux-extractor");
  for (const path of [archive, destination]) {
    assert.equal(resolve(path), path, "custody.zip-absolute-path");
    assert.ok(!/[\0\r\n*?\[\]]/u.test(path), "custody.zip-path-characters");
  }
  const before = await lstat(archive);
  assert.ok(before.isFile() && !before.isSymbolicLink() && before.size > 0 && before.size < limits.asset,
    "custody.zip-regular-archive");
  assert.equal(await realpath(archive), archive, "custody.zip-archive-alias");
  assert.equal(await realpath(dirname(destination)), dirname(destination), "custody.zip-destination-parent");
  await assert.rejects(lstat(destination), { code: "ENOENT" });
  const unchanged = async () => {
    const current = await lstat(archive);
    assert.ok(current.isFile() && !current.isSymbolicLink());
    assert.equal(await realpath(archive), archive);
    for (const field of ["dev", "ino", "size", "mtimeMs", "ctimeMs"] as const) {
      assert.equal(current[field], before[field], "custody.zip-archive-changed");
    }
  };
  const prefix = "actions-zip-" + createHash("sha256").update(archive + "\0" + destination).digest("hex");
  const cwd = dirname(archive);
  const metadata = await run(`${prefix}-metadata`, "/usr/bin/unzip", ["-Z", "-l", archive], cwd, environment, 60_000);
  const names = await run(`${prefix}-names`, "/usr/bin/unzip", ["-Z", "-1", archive], cwd, environment, 60_000);
  await unchanged();
  const expected = inventory(metadata, names, archive, before.size);
  await run(`${prefix}-crc`, "/usr/bin/unzip", ["-t", "-q", archive], cwd, environment, 600_000);
  await unchanged();
  await mkdir(destination, { mode: 0o700 });
  assert.equal(await realpath(destination), destination);
  assert.deepEqual(await readdir(destination), []);
  await run(`${prefix}-extract`, "/usr/bin/unzip", ["-q", archive, "-d", destination], cwd, environment, 600_000);
  await unchanged();
  const found: string[] = [], pending = [""];
  let expanded = 0;
  while (pending.length > 0) {
    const parent = pending.pop()!;
    for (const name of await readdir(join(destination, parent))) {
      const path = safePath(parent ? `${parent}/${name}` : name), entry = expected.get(path);
      assert.ok(entry, "custody.zip-unlisted-extraction");
      const target = join(destination, path), actual = await lstat(target);
      assert.ok(!actual.isSymbolicLink() && (actual.mode & 0o7000) === 0, "custody.zip-regular-extraction");
      assert.equal(await realpath(target), target, "custody.zip-extraction-alias");
      found.push(path); assert.ok(found.length <= maximumEntries, "custody.zip-tree-bound");
      if (entry.type === "directory") {
        assert.ok(actual.isDirectory(), "custody.zip-directory-type"); pending.push(path);
      } else {
        assert.ok(actual.isFile() && actual.nlink === 1, "custody.zip-regular-file");
        assert.equal(actual.size, entry.bytes, "custody.zip-extracted-size");
        expanded += actual.size; assert.ok(expanded < limits.expanded, "custody.zip-expanded-bound");
      }
    }
  }
  assert.deepEqual(found.sort(), [...expected.keys()].sort(), "custody.zip-complete-extraction");
}
