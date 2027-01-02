import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { DIAGNOSTIC_CODES, DIAGNOSTIC_FAMILIES, EXIT_CODES, REPORT_VERSION } from "../dist/index.js";

const packageRoot = resolve(import.meta.dirname, "..");
const sourceRoot = join(packageRoot, "src");

async function sources(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sources(path));
    else if (entry.name.endsWith(".ts") && entry.name !== "starter-files.ts" && entry.name !== "catalog.ts") files.push(path);
  }
  return files;
}

test("the catalog is the complete, duplicate-free set of emitted diagnostic codes", async () => {
  assert.equal(REPORT_VERSION, 1);
  assert.deepEqual(EXIT_CODES, { ok: 0, failed: 1, incomplete: 2, usage: 64 });
  assert.deepEqual([...DIAGNOSTIC_FAMILIES], [...DIAGNOSTIC_FAMILIES].sort());
  const all = [];
  for (const family of DIAGNOSTIC_FAMILIES) {
    const codes = DIAGNOSTIC_CODES[family];
    assert.ok(Array.isArray(codes) && codes.length > 0, family);
    assert.deepEqual([...codes], [...codes].sort(), `${family} codes sorted`);
    for (const code of codes) {
      assert.ok(code.startsWith(family + "."), code);
      all.push(code);
    }
  }
  assert.equal(new Set(all).size, all.length, "no duplicate codes");
  const known = new Set(all);
  const emitted = new Set();
  const literal = /"([a-z][a-z0-9-]*\.[a-z0-9][a-z0-9.-]*)"/gu;
  const external = new Set([
    "assembly.prepare.unresolved-binding", "assembly.prepare.core-rejected", "binding.compatibility-mismatch",
    "profile.unreachable-selection",
  ]);
  for (const file of await sources(sourceRoot)) {
    const text = await readFile(file, "utf8");
    for (const line of text.split("\n")) {
      if (!/(?:code:|issue\(|finding\(|refuse\(|CreateRefusal\()/u.test(line)) continue;
      for (const match of line.matchAll(literal)) {
        if (!/\.(?:json|js|ts|mjs|md|yml|yaml)$/u.test(match[1])) emitted.add(match[1]);
      }
    }
  }
  assert.ok(emitted.size > 0, "the source scan must find emitted codes");
  for (const code of emitted) {
    if (external.has(code)) continue;
    assert.ok(known.has(code), `source emits uncatalogued ${code}`);
  }
  for (const family of DIAGNOSTIC_FAMILIES) {
    assert.ok([...emitted].some(code => code.startsWith(family + ".")), `catalog family ${family} has no source emission`);
  }
  const documented = await readFile(join(packageRoot, "docs/diagnostics.md"), "utf8");
  for (const code of all) assert.ok(documented.includes("`" + code + "`"), `diagnostics.md lacks ${code}`);
});

test("emitted report issues use catalogued codes and the documented exit codes", async () => {
  const entry = join(packageRoot, "dist/run.js");
  const usage = spawnSync(process.execPath, [entry, "doctor", "--unsupported", "--json"], { encoding: "utf8" });
  assert.equal(usage.status, 64);
  const report = JSON.parse(usage.stdout);
  assert.equal(report.status, "usage");
  const all = new Set(Object.values(DIAGNOSTIC_CODES).flat());
  for (const issue of report.issues) assert.ok(all.has(issue.code), issue.code);
  const help = spawnSync(process.execPath, [entry, "--help"], { encoding: "utf8" });
  assert.equal(help.status, 0);
  for (const command of ["doctor", "check", "explain", "init", "add", "migrate"]) {
    assert.ok(help.stdout.includes("gm " + command), command);
  }
});
