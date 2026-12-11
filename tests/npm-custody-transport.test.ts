import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, readlink, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { gzipSync } from "node:zlib";
import { create, Header, Pax } from "tar";
import {
  containerInventory, encode, fileRef, limits, object, orderedRefs, packContainer, parse,
  readRef, restoreContainer, safePath, writeJson, type Member,
} from "../architecture/tooling/npm-release/custody-transport.ts";

const digest = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const directory = (path: string, mode = 0o755): Member => ({ path, type: "directory", mode, bytes: 0, sha256: null, target: null });
const regular = (path: string, contents: Buffer, mode = 0o644): Member =>
  ({ path, type: "file", mode, bytes: contents.length, sha256: digest(contents), target: null });
async function temporary(t: TestContext): Promise<string> {
  const path = await realpath(await mkdtemp(join(tmpdir(), "gm-custody-transport-TEST-")));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}
type TarRow = {
  readonly path: string;
  readonly bytes?: Buffer;
  readonly type?: "File" | "Directory" | "SymbolicLink" | "Link" | "FIFO" | "NextFileHasLongLinkpath";
  readonly mode?: number;
  readonly target?: string;
  readonly extended?: { readonly path?: string; readonly linkpath?: string };
  readonly globalExtended?: { readonly linkpath: string };
};
// The existing tar package writes the headers; malformed cases do not share the
// transport's admission or inventory implementation as their oracle.
function archive(rows: readonly TarRow[]): Buffer {
  const chunks: Buffer[] = [];
  for (const row of rows) {
    if (row.extended) chunks.push(new Pax(row.extended).encode());
    if (row.globalExtended) chunks.push(new Pax(row.globalExtended, true).encode());
    const bytes = row.bytes ?? Buffer.alloc(0), header = Buffer.alloc(512);
    new Header({ path: row.path, type: row.type ?? "File", mode: row.mode ?? 0o644,
      uid: 0, gid: 0, mtime: new Date(0), size: bytes.length,
      ...(row.target === undefined ? {} : { linkpath: row.target }) }).encode(header);
    chunks.push(header, bytes, Buffer.alloc((512 - bytes.length % 512) % 512));
  }
  return gzipSync(Buffer.concat([...chunks, Buffer.alloc(1024)]));
}

test("custody JSON is complete, canonical, bounded and closed before use", () => {
  const value = { path: "evidence/report.json", sha256: "a".repeat(64), bytes: 7 };
  assert.deepEqual(parse(encode(value), limits.report), value);
  assert.deepEqual(object(value, ["path", "sha256", "bytes"]), value);
  for (const bytes of [Buffer.from('{"path":"incomplete'), Buffer.from("{}"), Buffer.from("{}\nextra"),
    Buffer.from('{"a":1,"a":1}\n'), Buffer.from("{ \"a\":1}\n"), Buffer.from([0xff, 0x0a]),
    Buffer.from([0xef, 0xbb, 0xbf, 0x7b, 0x7d, 0x0a]), Buffer.alloc(0)]) {
    assert.throws(() => parse(bytes, limits.report));
  }
  assert.throws(() => parse(Buffer.from("{}\n"), 2), /custody.json-bound/u);
  assert.throws(() => object({ ...value, extra: true }, ["path", "sha256", "bytes"]), /custody.closed-ordered-fields/u);
  assert.throws(() => object({ sha256: value.sha256, path: value.path, bytes: value.bytes }, ["path", "sha256", "bytes"]), /custody.closed-ordered-fields/u);
  assert.deepEqual(orderedRefs([value]), [value]);
  assert.throws(() => orderedRefs([value, value]), /custody.sorted-unique-refs/u);
  assert.throws(() => orderedRefs([{ ...value, path: "z.json" }, value]), /custody.sorted-unique-refs/u);
  for (const path of ["two words", "electron/sessionData/Local State", "electron/sessionData/Code Cache/index"])
    assert.equal(safePath(path), path, "preserve internal ASCII spaces without normalization");
  for (const path of ["", "/absolute", "../outside", "nested/../alias", "nested//alias", "./alias",
    "C:/absolute", "nested\\alias", "NUL.txt", "ending.", " two words", "two words ",
    "nested/ leading", "nested/trailing /file", "CON .txt", "COM1  .txt", "nested/NUL .log",
    "tab\tname", "line\nbreak", "null\0name", "non-ascii-é"]) assert.throws(() => safePath(path), path);
});

test("custody references bind regular bytes and reject wrong identities and incomplete JSON", async t => {
  const root = await temporary(t);
  const value = { kind: "fixture", complete: true };
  const expectedBytes = Buffer.from('{"kind":"fixture","complete":true}\n');
  const expected = { path: "report.json", sha256: digest(expectedBytes), bytes: expectedBytes.length };
  assert.deepEqual(await writeJson(root, "report.json", value), expected);
  assert.deepEqual(await fileRef(root, "report.json"), expected);
  assert.deepEqual(await readRef(root, expected), expectedBytes);
  const spaced = { ...expected, path: "Code Cache/Local State" };
  assert.deepEqual(await writeJson(root, spaced.path, value), spaced);
  assert.deepEqual(await fileRef(root, spaced.path), spaced);
  assert.ok((await readRef(root, spaced)).equals(expectedBytes));
  await assert.rejects(readRef(root, { ...expected, sha256: "0".repeat(64) }), /custody.reference-identity/u);
  await assert.rejects(readRef(root, { ...expected, bytes: expected.bytes + 1 }), /custody.reference-identity/u);
  await assert.rejects(readRef(root, expected, expected.bytes - 1), /custody.reference-bound/u);
  await assert.rejects(readRef(root, { ...expected, bytes: 1 }, expected.bytes - 1), /custody.reference-bound/u,
    "the actual file must fit the read bound even when its claimed size does");
  await assert.rejects(writeJson(root, "report.json", value), { code: "EEXIST" });
  await writeFile(join(root, "report.json"), '{"kind":"fixture"');
  const incomplete = await fileRef(root, "report.json");
  assert.throws(() => parse(Buffer.from('{"kind":"fixture"'), limits.report));
  await assert.rejects(readRef(root, expected), /custody.reference-identity/u);
  assert.throws(() => parse(encode({ ...value, extra: 1 }).subarray(0, -2), limits.report));
  assert.notEqual(incomplete.sha256, expected.sha256);
});

test("standard tar and custody packing preserve original bytes, modes and internal npm and npx links", {
  skip: process.platform === "win32" ? "POSIX mode and symlink proof for the canonical Linux recovery profile" : false,
}, async t => {
  const root = await temporary(t), source = join(root, "source");
  const contents = Buffer.from([0, 1, 127, 128, 255, 10]);
  const executable = Buffer.from("#!/usr/bin/env node\nvoid 0;\n");
  const directories = [directory("payload", 0o770), directory("payload/Code Cache", 0o700), directory("tools"), directory("tools/node"),
    directory("tools/node/bin"), directory("tools/node/lib"), directory("tools/node/lib/node_modules"),
    directory("tools/node/lib/node_modules/npm"), directory("tools/node/lib/node_modules/npm/bin")];
  for (const row of directories) {
    await mkdir(join(source, row.path), { recursive: true });
    await chmod(join(source, row.path), row.mode);
  }
  for (const [path, bytes, mode] of [
    ["payload/binary", contents, 0o660],
    ["payload/Code Cache/Local State", contents, 0o600],
    ["tools/node/bin/node", executable, 0o755],
    ["tools/node/lib/node_modules/npm/bin/npm-cli.js", executable, 0o755],
    ["tools/node/lib/node_modules/npm/bin/npx-cli.js", executable, 0o755],
  ] as const) {
    await writeFile(join(source, path), bytes);
    await chmod(join(source, path), mode);
  }
  const expected: Member[] = [...directories, regular("payload/binary", contents, 0o660),
    regular("payload/Code Cache/Local State", contents, 0o600),
    regular("tools/node/bin/node", executable, 0o755),
    regular("tools/node/lib/node_modules/npm/bin/npm-cli.js", executable, 0o755),
    regular("tools/node/lib/node_modules/npm/bin/npx-cli.js", executable, 0o755)];
  for (const name of ["npm", "npx"]) {
    const path = `tools/node/bin/${name}`, target = `../lib/node_modules/npm/bin/${name}-cli.js`;
    await symlink(target, join(source, path));
    const mode = (await lstat(join(source, path))).mode & 0o777;
    expected.push({ path, type: "symlink", mode, bytes: 0, sha256: null, target });
  }
  expected.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const standard = join(root, "standard.tgz");
  await create({ file: standard, cwd: source, gzip: true, noMtime: true, strict: true }, ["payload", "tools"]);
  assert.deepEqual(await containerInventory(standard, true), expected);
  await assert.rejects(containerInventory(standard), /custody.member-type/u);
  await t.test("restore original modes and internal links", async () => {
    const restored = join(root, "restored");
    await restoreContainer(standard, restored, expected, true);
    for (const row of expected.filter(row => row.type !== "symlink")) {
      assert.equal((await lstat(join(restored, row.path))).mode & 0o777, row.mode, row.path);
    }
    assert.deepEqual(await readFile(join(restored, "payload/binary")), contents);
    assert.deepEqual(await readFile(join(restored, "payload/Code Cache/Local State")), contents);
    for (const row of expected.filter(row => row.type === "symlink")) {
      assert.deepEqual(await readFile(join(restored, row.path)), executable);
      assert.equal(await readlink(join(restored, row.path)), row.target);
    }
  });
  await t.test("pack original modes and use only fixed unique inputs", async () => {
    const retained = join(root, "retained.tgz");
    assert.deepEqual(await packContainer(source, ["payload", "tools"], retained, true), expected);
    await assert.rejects(packContainer(source, ["payload", "tools"], retained, true));
    await assert.rejects(packContainer(source, ["tools", "payload"], join(root, "unsorted.tgz"), true), /custody.fixed-container-inputs/u);
    await assert.rejects(lstat(join(root, "unsorted.tgz")), { code: "ENOENT" });
  });
});

test("extended tar member paths preserve admitted names and original bytes", async t => {
  const root = await temporary(t), bytes = Buffer.from("retained\n"), path = join(root, "extended.tgz");
  await writeFile(path, archive([
    { path: "payload", type: "Directory", mode: 0o755 },
    { path: "placeholder", bytes, extended: { path: "payload/Local State" } },
  ]));
  assert.deepEqual(await containerInventory(path), [directory("payload"), regular("payload/Local State", bytes)]);
});

test("ordinary link headers are admitted while extended link metadata refuses extraction", async t => {
  const root = await temporary(t), bytes = Buffer.from("retained\n");
  const base: TarRow[] = [{ path: "tools", type: "Directory", mode: 0o755 },
    { path: "tools/node", type: "Directory", mode: 0o755 }, { path: "tools/node/value", bytes }];
  const link: TarRow = { path: "tools/node/link", type: "SymbolicLink", mode: 0o777, target: "value" };
  const expected: Member[] = [directory("tools"), directory("tools/node"),
    { path: link.path, type: "symlink", mode: 0o777, bytes: 0, sha256: null, target: "value" },
    regular("tools/node/value", bytes)];
  const ordinary = join(root, "ordinary.tgz");
  await writeFile(ordinary, archive([...base, link]));
  assert.deepEqual(await containerInventory(ordinary, true), expected);
  // Even matching metadata is outside the finite recovery profile. A Windows
  // ReadEntry could normalize a different raw spelling to the same link target.
  for (const target of ["value", ".\\value"]) {
    const variants: readonly (readonly [string, readonly TarRow[]])[] = [
      ["pax", [{ ...link, extended: { linkpath: target } }]],
      ["global-pax", [{ ...link, globalExtended: { linkpath: target } }]],
      ["gnu", [{ path: "././@LongLink", type: "NextFileHasLongLinkpath", bytes: Buffer.from(target + "\0") }, link]],
    ];
    for (const [format, rows] of variants) await t.test(`${format} ${target === "value" ? "matching" : "backslash"}`, async () => {
      const path = join(root, `${format}-${target === "value" ? "matching" : "backslash"}.tgz`), destination = path + "-output";
      await writeFile(path, archive([...base, ...rows]));
      await assert.rejects(containerInventory(path, true), /custody.extended-link-metadata/u);
      await assert.rejects(restoreContainer(path, destination, expected, true), /custody.extended-link-metadata/u);
      await assert.rejects(lstat(destination), { code: "ENOENT" });
    });
  }
});

test("invalid container inventories refuse extraction before creating a destination", async t => {
  const root = await temporary(t), bytes = Buffer.from("retained\n");
  const file: TarRow = { path: "payload/value", bytes };
  const base: TarRow[] = [{ path: "payload", type: "Directory", mode: 0o755 }, file];
  const expected = [directory("payload"), regular("payload/value", bytes)];
  const tools: TarRow[] = [{ path: "tools", type: "Directory" }, { path: "tools/node", type: "Directory" },
    { path: "tools/node/value", bytes }];
  const variants: readonly (readonly [string, readonly TarRow[]])[] = [
    ["dot alias", [...base, { path: "payload/./alias", bytes }]],
    ["parent alias", [...base, { path: "payload/../alias", bytes }]],
    ["absolute path", [...base, { path: "/absolute", bytes }]],
    ["backslash alias", [...base, { path: "payload\\alias", bytes }]],
    ["extended backslash alias", [...base, { path: "payload/alias", bytes, extended: { path: "payload\\alias" } }]],
    ["leading space", [...base, { path: "payload/ value", bytes }]],
    ["trailing space", [...base, { path: "payload/value ", bytes }]],
    ["space before traversal", [...base, { path: "payload/ .. /escape", bytes }]],
    ["reserved spaced device", [...base, { path: "payload/CON .txt", bytes }]],
    ["duplicate", [...base, file]],
    ["case alias", [...base, { path: "payload/VALUE", bytes }]],
    ["case alias with spaces", [...base, { path: "payload/Local State", bytes }, { path: "payload/local state", bytes }]],
    ["hard link", [...base, { path: "payload/hard", type: "Link", target: "payload/value" }]],
    ["fifo", [...base, { path: "payload/fifo", type: "FIFO" }]],
    ["missing parent", [file]],
    ["file parent", [...base, { path: "payload/value/child", bytes }]],
    ["special mode", [{ path: "payload", type: "Directory" }, { ...file, mode: 0o4755 }]],
    ["unowned link", [...base, { path: "payload/link", type: "SymbolicLink", target: "value" }]],
    ["escaping tool link", [...tools, { path: "tools/node/link", type: "SymbolicLink", target: "../../outside" }]],
    ["backslash tool link", [...tools, { path: "tools/node/link", type: "SymbolicLink", target: ".\\value" }]],
    ["missing tool target", [...tools, { path: "tools/node/link", type: "SymbolicLink", target: "absent" }]],
    ["cyclic tool links", [...tools, { path: "tools/node/a", type: "SymbolicLink", target: "b" },
      { path: "tools/node/b", type: "SymbolicLink", target: "a" }]],
  ];
  for (const [index, [label, rows]] of variants.entries()) {
    await t.test(label, async () => {
      const path = join(root, `invalid-${index}.tgz`), destination = join(root, `destination-${index}`);
      await writeFile(path, archive(rows));
      await assert.rejects(containerInventory(path, true), label);
      await assert.rejects(restoreContainer(path, destination, expected, true), label);
      await assert.rejects(lstat(destination), { code: "ENOENT" }, label);
    });
  }
});

test("wrong inventories and damaged containers leave no extracted files", async t => {
  const root = await temporary(t), bytes = Buffer.from("retained\n");
  const expected = [directory("payload"), regular("payload/value", bytes)];
  const original = archive([{ path: "payload", type: "Directory", mode: 0o755 }, { path: "payload/value", bytes }]);
  const path = join(root, "valid.tgz");
  await writeFile(path, original);
  for (const [index, mutation] of [
    [expected[0]!, { ...expected[1]!, sha256: "0".repeat(64) }],
    [expected[0]!, { ...expected[1]!, bytes: bytes.length + 1 }],
    [expected[0]!, { ...expected[1]!, mode: 0o755 }],
    [expected[0]!],
    [...expected, regular("extra", bytes)],
  ].entries()) {
    const destination = join(root, `identity-${index}`);
    await assert.rejects(restoreContainer(path, destination, mutation), /custody.container-inventory/u);
    await assert.rejects(lstat(destination), { code: "ENOENT" });
  }
  for (const [label, contents] of [["truncated gzip", original.subarray(0, original.length - 8)],
    ["not tar", gzipSync(Buffer.from("not a tar archive"))]] as const) {
    const malformed = join(root, label.replaceAll(" ", "-") + ".tgz"), destination = malformed + "-output";
    await writeFile(malformed, contents);
    await assert.rejects(restoreContainer(malformed, destination, expected));
    await assert.rejects(lstat(destination), { code: "ENOENT" });
  }
});

test("regular-file references refuse symlink files and ancestors", {
  skip: process.platform === "win32" ? "symlink privileges are not a Windows custody profile guarantee" : false,
}, async t => {
  const root = await temporary(t), file = join(root, "real", "report.json");
  await mkdir(dirname(file));
  await writeFile(file, "{}\n");
  await symlink("real/report.json", join(root, "linked.json"));
  await symlink("real", join(root, "alias"));
  await assert.rejects(fileRef(root, "linked.json"), /custody.regular-reference/u);
  await assert.rejects(fileRef(root, "alias/report.json"), /custody.reference-no-link-ancestor/u);
});
