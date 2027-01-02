import { pinnedPnpmCli } from "../../../tests/qualification/support/pinned-pnpm.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function run(command, args, cwd) {
  const env = { ...process.env };
  if (command === process.execPath && args.includes("--test")) delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(command, args, { cwd, encoding: "utf8", env });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, `${command}: ${result.stderr}\n${result.stdout}`);
  return result.stdout.trim();
}

test("the public archive installs one root-only ESM package with the gm binary", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "cli-pack-"));
  try {
    const filename = run(process.execPath,
      [await pinnedPnpmCli(resolve(packageRoot, "../..")), "--pm-on-fail=ignore", "pack", "--pack-destination", temporary], packageRoot)
      .split(/\r?\n/u).at(-1);
    assert.match(filename, /get-modular-cli-0\.1\.0\.tgz$/u);
    const archive = resolve(temporary, filename);
    const entries = run("tar", ["-tzf", archive], temporary).split(/\r?\n/u).map(entry => entry.replace(/^package\//u, ""));
    assert.deepEqual(entries.filter(entry => !entry.startsWith("dist/")).sort(),
      ["CHANGELOG.md", "LICENSE", "README.md", "docs/diagnostics.md", "package.json"]);
    assert.ok(entries.includes("dist/run.js") && entries.includes("dist/index.js") && entries.includes("dist/index.d.ts"));
    assert.ok(entries.every(entry => !entry.startsWith("dist/") || /\.(?:js|d\.ts)$/u.test(entry)), entries.join(", "));
    assert.ok(entries.every(entry => !entry.includes("starter-files.ts")));

    const manifest = JSON.parse(await readFile(join(packageRoot, "package.json"), "utf8"));
    assert.deepEqual(manifest.bin, { gm: "./dist/run.js" });
    assert.deepEqual(manifest.dependencies, {
      "@get-modular/core": "workspace:^",
      semver: "catalog:",
      typescript: "catalog:",
    });
    assert.equal(manifest.private, undefined);
    assert.deepEqual(manifest.publishConfig, { access: "public", registry: "https://registry.npmjs.org/" });
    assert.deepEqual(Object.keys(manifest.exports), ["."]);
    for (const field of ["optionalDependencies", "devDependencies", "peerDependencies"]) {
      assert.equal(manifest[field], undefined, field);
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
