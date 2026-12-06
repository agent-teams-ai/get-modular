import assert from "node:assert/strict";
import { lstat, readdir, readlink, realpath } from "node:fs/promises";
import { join, posix, relative, sep } from "node:path";
import { digest, readBytes, within } from "./m1-retained-observations.mjs";

export type BuildDependencyEntry =
  | { readonly path: string; readonly kind: "directory" }
  | { readonly path: string; readonly kind: "link"; readonly target: string; readonly resolved: string }
  | { readonly path: string; readonly kind: "file"; readonly bytes: number; readonly mode: number; readonly sha256: string;
    readonly shim?: { readonly text: string; readonly manifestPath: string; readonly manifestText: string } };


type DependencyFile = Extract<BuildDependencyEntry, { readonly kind: "file" }>;
type Entries = ReadonlyMap<string, BuildDependencyEntry>;
const generatedShim = /^(?:node_modules\/\.bin\/|[^/]+\/node_modules\/(?:@[^/]+\/)?[^/]+\/node_modules\/\.bin\/)[^/]+$/u;
const templates = new Set([
  "ee40958ea262fbd8bbdd1d73449e562621a143f15de7786be4fb2aa001c3f8ad",
  "511841a2f64c093bf592f1b44efdf4b2e63a32efeb973faad5a979f70b7bb960",
]);

function object(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, names: readonly string[]): void {
  assert.deepEqual(Object.keys(value).sort(), [...names].sort(), "closed dependency inventory fields");
}
function text(value: unknown): string {
  assert.equal(typeof value, "string"); return String(value);
}
function hash(value: unknown): string {
  const result = text(value); assert.match(result, /^[a-f0-9]{64}$/u); return result;
}
function integer(value: unknown): number {
  assert.ok(typeof value === "number" && Number.isSafeInteger(value) && value >= 0); return value;
}
function localPath(value: unknown): string {
  const path = text(value);
  assert.ok(path.length > 0 && path.length <= 4096 && !posix.isAbsolute(path)
    && path.split("/").every(part => part !== "" && part !== "." && part !== "..")
    && !/[\\\0\r\n]/u.test(path), "bounded relative dependency path");
  return path;
}
function checkedEntries(value: unknown): BuildDependencyEntry[] {
  assert.ok(Array.isArray(value) && value.length > 0 && value.length <= 100000);
  const rows: BuildDependencyEntry[] = value.map((item: unknown) => {
    const row = object(item), path = localPath(row.path);
    if (row.kind === "directory") {
      keys(row, ["path", "kind"]); return { path, kind: "directory" };
    }
    if (row.kind === "link") {
      keys(row, ["path", "kind", "target", "resolved"]);
      return { path, kind: "link", target: text(row.target), resolved: text(row.resolved) };
    }
    assert.equal(row.kind, "file");
    const hasShim = Object.hasOwn(row, "shim");
    keys(row, ["path", "kind", "bytes", "mode", "sha256", ...(hasShim ? ["shim"] : [])]);
    const file: DependencyFile = { path, kind: "file", bytes: integer(row.bytes), mode: integer(row.mode), sha256: hash(row.sha256) };
    assert.ok(file.bytes <= 256 * 1024 * 1024 && file.mode <= 0o777);
    if (!hasShim) return file;
    assert.ok(generatedShim.test(path), "only external pnpm-generated shim candidates carry relocation bytes");
    const shim = object(row.shim);
    keys(shim, ["text", "manifestPath", "manifestText"]);
    return { ...file, shim: { text: text(shim.text), manifestPath: localPath(shim.manifestPath), manifestText: text(shim.manifestText) } };
  });
  const paths = rows.map(row => row.path);
  assert.equal(new Set(paths).size, rows.length, "unique dependency inventory");
  assert.deepEqual(paths, [...paths].sort(), "sorted dependency inventory");
  return rows;
}
function boundRoot(root: string): void {
  assert.ok(posix.isAbsolute(root) && posix.normalize(root) === root && root !== "/"
    && /^[A-Za-z0-9_./@+=-]+$/u.test(root), "literal known dependency root");
}
function shimTarget(body: string, root: string): string {
  boundRoot(root);
  const comments = [...body.matchAll(/^# cmd-shim-target=([^\r\n]*)\n/gmu)];
  assert.equal(comments.length, 1, "one terminal pnpm shim target comment");
  const comment = comments[0];
  assert.ok(comment && body.endsWith(comment[0]), "one terminal pnpm shim target comment");
  const target = text(comment[1]);
  assert.ok(target.startsWith(root + "/") && /^[A-Za-z0-9_./@+=-]+$/u.test(target));
  const relative = localPath(target.slice(root.length + 1));
  assert.equal(posix.join(root, relative), target, "literal bound shim target");
  return relative;
}
function packageDirectory(target: string): string {
  const match = /^([^/]+\/node_modules\/(?:@[^/]+\/)?[^/]+)\//u.exec(target);
  assert.ok(match?.[1], "physical pnpm package bin target");
  return match[1];
}
function fileEntry(entries: Entries, path: string): DependencyFile {
  const entry = entries.get(path);
  assert.ok(entry?.kind === "file", "actual regular dependency target: " + path); return entry;
}
function sameContent(entry: DependencyFile, content: string, limit: number): void {
  const bytes = Buffer.from(content);
  assert.ok(bytes.length <= limit && bytes.toString("utf8") === content, "exact bounded UTF-8 dependency bytes");
  assert.equal(bytes.length, entry.bytes);
  assert.equal(digest(bytes), entry.sha256, "actual raw dependency bytes");
}
// pnpm's external shims address either the physical package or one package
// link. This fixed case is not a general filesystem resolver.
function physicalTarget(target: string, entries: Entries): string {
  const parts = target.split("/");
  for (let index = 1; index < parts.length; index += 1) {
    const prefix = parts.slice(0, index).join("/"), entry = entries.get(prefix);
    if (entry?.kind !== "link") continue;
    assert.match(prefix, /^(?:[^/]+\/)?node_modules\/(?:@[^/]+\/)?[^/]+$/u);
    assert.ok(!posix.isAbsolute(entry.target));
    const resolved = localPath(posix.join(posix.dirname(prefix), entry.target));
    assert.equal(resolved, entry.resolved, "actual package link target");
    const physical = localPath(posix.join(resolved, ...parts.slice(index)));
    for (let end = 1; end < physical.split("/").length; end += 1) {
      assert.notEqual(entries.get(physical.split("/").slice(0, end).join("/"))?.kind, "link", "one recorded package link only");
    }
    fileEntry(entries, physical); return physical;
  }
  fileEntry(entries, target); return target;
}
function qualifyShim(entry: DependencyFile, entries: Entries, root: string): string {
  const shim = entry.shim;
  assert.ok(shim, "retain actual generated shim bytes and manifest");
  assert.equal(entry.mode, 0o755, "pinned generated shim executable mode");
  sameContent(entry, shim.text, 16 * 1024);
  const target = shimTarget(shim.text, root), physical = physicalTarget(target, entries);
  const packageRoot = packageDirectory(physical), manifestPath = packageRoot + "/package.json";
  assert.equal(shim.manifestPath, manifestPath, "bin belongs to its actual manifest");
  sameContent(fileEntry(entries, manifestPath), shim.manifestText, 1024 * 1024);
  const manifest = object(JSON.parse(shim.manifestText));
  const bins: readonly (readonly [string, unknown])[] = typeof manifest.bin === "string"
    ? [[text(manifest.name), manifest.bin]] : Object.entries(object(manifest.bin));
  const selected = bins.filter(([name]) => name.replace(/^@[^/]+\//u, "") === posix.basename(entry.path));
  assert.equal(selected.length, 1, "actual manifest bin mapping");
  const bin = text(selected[0]?.[1]);
  assert.ok(!posix.isAbsolute(bin));
  assert.equal(posix.join(packageRoot, bin), physical, "comment and executable target match actual manifest bin");
  const nodePaths = [packageRoot + "/node_modules", physical.split("/")[0] + "/node_modules", "node_modules"];
  const assigned = nodePaths.map(path => root + "/" + path).join(":");
  const assignments = [...shim.text.matchAll(/^  export NODE_PATH="([^"\r\n]*)"$/gmu)];
  assert.equal(assignments.length, 2, "exactly two pinned NODE_PATH assignments");
  assert.equal(assignments[0]?.[1], assigned, "actual package NODE_PATH mapping");
  assert.equal(assignments[1]?.[1], assigned + ":$NODE_PATH", "actual package NODE_PATH mapping");
  const relativeTarget = posix.relative(posix.dirname(entry.path), target);
  assert.ok(relativeTarget.startsWith("../"), "relative executable shim target");
  const assign = (value: string) => shim.text
    .replace('  export NODE_PATH="' + assigned + '"', '  export NODE_PATH="' + value + '"')
    .replace('  export NODE_PATH="' + assigned + ':$NODE_PATH"', '  export NODE_PATH="' + value + ':$NODE_PATH"');
  const canonical = assign("__PNPM_NODE_PATH__")
    .split("$basedir/" + relativeTarget).join("$basedir/__PNPM_BIN_TARGET__")
    .split("$basedir_win/" + relativeTarget).join("$basedir_win/__PNPM_BIN_TARGET__")
    .replace("# cmd-shim-target=" + root + "/" + target + "\n", "# cmd-shim-target=__PNPM_BIN_TARGET__\n");
  assert.ok(templates.has(digest(canonical)), "exact pnpm 11.20.0 shell template");
  // Equality changes only these three root-bearing locations in memory.
  // Raw text, byte lengths and hashes remain in each retained inventory.
  return assign(nodePaths.map(path => "$dependency/" + path).join(":"))
    .replace("# cmd-shim-target=" + root + "/" + target + "\n", "# cmd-shim-target=$dependency/" + target + "\n");
}
function shimInventory(entries: readonly BuildDependencyEntry[], root: string): Map<string, string> {
  boundRoot(root);
  const index = new Map(entries.map(entry => [entry.path, entry]));
  const shims = entries.filter(entry => generatedShim.test(entry.path));
  if (shims.length > 0) {
    assert.equal(fileEntry(index, "pnpm@11.20.0/node_modules/pnpm/package.json").sha256,
      "0734d7927d0a857f5ea5d803d7f3d388a2742ce2fd36f821388826075e7dc584", "pinned pnpm manifest bytes");
    assert.equal(fileEntry(index, "pnpm@11.20.0/node_modules/pnpm/dist/pnpm.mjs").sha256,
      "d8cac00e9c4f7f02f80dd173cfe9bf70c3a90830f4979842ea5b4753641186f7", "pinned pnpm shim producer bytes");
  }
  return new Map(shims.map(entry => {
    assert.equal(entry.kind, "file");
    return [entry.path, qualifyShim(fileEntry(index, entry.path), index, root)];
  }));
}

/** Ordinary bytes stay exact; only admitted pnpm-generated shim roots relocate. */
export function verifyBuildDependencies(expected: unknown, actual: unknown, expectedRoot: string, actualRoot: string): void {
  assert.ok(Array.isArray(expected) && Array.isArray(actual));
  assert.equal(actual.length, expected.length, "complete original dependency closure in each fresh install");
  const before = checkedEntries(expected), after = checkedEntries(actual);
  assert.deepEqual(after.map(row => row.path), before.map(row => row.path), "complete original dependency closure in each fresh install");
  const beforeShims = shimInventory(before, expectedRoot), afterShims = shimInventory(after, actualRoot);
  for (const [index, entry] of before.entries()) {
    const counterpart = after[index];
    if (!beforeShims.has(entry.path)) assert.deepEqual(counterpart, entry, "ordinary dependency bytes stay exact");
    else assert.equal(afterShims.get(entry.path), beforeShims.get(entry.path), "only three pinned shim locations may relocate");
  }
}

// The existing build-only inventory permits one explicitly source-bound
// workspace link. Root-relative targets let independent installations compare
// exact dependency bytes without confusing their physical locations.
export async function buildDependencies(root: string, repository: string, independentCopies = false): Promise<BuildDependencyEntry[]> {
  const entries: BuildDependencyEntry[] = [], pending = [""];
  let total = 0;
  assert.equal(await realpath(root), root);
  while (pending.length) {
    const suffix = pending.pop();
    assert.ok(suffix !== undefined && suffix.split("/").length <= 64);
    for (const name of (await readdir(join(root, suffix))).sort()) {
      assert.ok(!/[\\\0\r\n]/u.test(name));
      const path = suffix ? `${suffix}/${name}` : name, full = join(root, path);
      const info = await lstat(full);
      if (info.isSymbolicLink()) {
        const target = await realpath(full);
        const local = within(target, root);
        assert.ok(local || (path === "node_modules/@get-modular/core"
          && target === await realpath(join(repository, "packages/core"))), "build dependency link escape");
        entries.push({ path, kind: "link", target: await readlink(full),
          resolved: local ? relative(root, target).split(sep).join("/") : "$source/packages/core" });
      } else if (info.isDirectory()) {
        entries.push({ path, kind: "directory" }); pending.push(path);
      } else {
        assert.ok(info.isFile()); total += info.size;
        if (independentCopies) assert.equal(info.nlink, 1, "independent dependency file copy");
        assert.ok(total <= 2 * 1024 ** 3);
        const bytes: Buffer = await readBytes(full);
        const entry: DependencyFile = { path, kind: "file", bytes: bytes.length, mode: info.mode & 0o777, sha256: digest(bytes) };
        if (generatedShim.test(path)) {
          const text = bytes.toString("utf8");
          assert.deepEqual(Buffer.from(text), bytes, "actual UTF-8 shim bytes");
          const target = await realpath(join(root, shimTarget(text, root)));
          assert.ok(within(target, root));
          const manifestPath = packageDirectory(relative(root, target).split(sep).join("/")) + "/package.json";
          const manifestBytes: Buffer = await readBytes(join(root, manifestPath), 1024 * 1024);
          entries.push({ ...entry, shim: { text, manifestPath, manifestText: manifestBytes.toString("utf8") } });
        } else entries.push(entry);
      }
      assert.ok(entries.length + pending.length <= 100000);
    }
  }
  entries.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  shimInventory(entries, root);
  return entries;
}
