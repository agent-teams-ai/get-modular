import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { STARTER_FILES } from "../dist/starter-files.js";
import { initStarter } from "../dist/features/authoring/init.js";

const roster = [
  "README.md", "composition.ts", "diagnose.ts", "document.ts", "index.mjs", "main.ts", "package-lock.json",
  "package.json", "starter.test.ts", "tsconfig.json",
];

async function workspace(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), "gm-cli-public-init-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test("init writes exactly the bundled starter bytes and keeps a preview read-only", async t => {
  const root = await workspace(t);
  const target = join(root, "starter");
  const preview = await initStarter(target, false);
  assert.deepEqual(preview.findings, []);
  assert.equal(preview.data.state, "preview");
  assert.equal(preview.data.edits.length, roster.length);
  await assert.rejects(access(target), { code: "ENOENT" });
  const created = await initStarter(target, true);
  assert.deepEqual(created.findings, []);
  assert.equal(created.data.state, "created");
  assert.deepEqual((await readdir(target)).toSorted(), roster);
  for (const [name, text] of STARTER_FILES) {
    assert.equal(await readFile(join(target, name === "package.json.fixture" ? "package.json" : name), "utf8"), text, name);
  }
  const manifest = JSON.parse(await readFile(join(target, "package.json"), "utf8"));
  assert.deepEqual(manifest.dependencies, {
    "@get-modular/assembly": "0.10.1",
    "@get-modular/core": "0.10.1",
    "@get-modular/resources": "0.3.2",
  });
  assert.deepEqual(manifest.devDependencies, { "@types/node": "24.19.1", typescript: "7.0.2" });
});

test("init preserves an occupied directory and reports changed or missing files", async t => {
  const root = await workspace(t);
  const target = join(root, "starter");
  assert.equal((await initStarter(target, true)).data.state, "created");
  await writeFile(join(target, "notes.txt"), "private notes");
  await writeFile(join(target, "main.ts"), "author-owned edit");
  await rm(join(target, "composition.ts"));
  const result = await initStarter(target, true);
  assert.deepEqual(result.findings.map(finding => finding.issue.code), ["init.destination-occupied"]);
  assert.equal(result.data.state, "existing");
  assert.deepEqual(result.data.preserved, ["notes.txt"]);
  assert.equal(result.data.files.find(file => file.path === "main.ts").state, "different");
  assert.equal(result.data.files.find(file => file.path === "composition.ts").state, "missing");
  assert.equal(await readFile(join(target, "main.ts"), "utf8"), "author-owned edit");
});
