import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { runCommand } from "../../architecture/tooling/gm-cli-test/command.ts";

const project = resolve(import.meta.dirname, "../qualification/consumer-fixtures/projects-history");
const fileFeature = "src/features/store-file";
const composition = fileFeature + "/composition";
const adapter = "src/features/projects/adapters/outbound/store-file/open-file-project-store.ts";
const moduleFile = composition + "/project-store-file.module.ts";
const memory = "src/composition/projects-memory.root.ts";
const fileRoot = "src/composition/projects-file.root.ts";
const generated = ["store-file.contracts.ts", "project-store-file.declaration.ts", "store-file.group.ts"];
const add = ["add", "module", "store-file/project-store-file", "--provides", "example/projects/store",
  "--module-id", "example/projects/store-file", "--implementation-id", "example/projects/store-file/default"];

async function projectFor(t: TestContext) {
  const root = await mkdtemp(join(await realpath(tmpdir()), "gm-projects-first-file-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(join(project, "src"), join(root, "src"), {
    recursive: true, filter: input => input !== join(project, fileFeature) && input !== join(project, fileRoot),
  });
  return root;
}

const inspect = () => Promise.reject(new Error("add must not use manifest inspection"));
const execute = (root: string, ...args: string[]) => runCommand([...add, ...args], root, inspect);

async function author(root: string, edit = (text: string) => text) {
  const source = await readFile(join(project, moduleFile), "utf8");
  const body = "// Author owns acquisition, cleanup and business behavior.\n" + edit(source);
  await mkdir(join(root, composition), { recursive: true });
  await writeFile(join(root, moduleFile), body, { flag: "wx" });
  return body;
}

void test("the first File provider only proposes the three mechanical files and then has no drift", async t => {
  const root = await projectFor(t);
  const memoryBefore = await readFile(join(root, memory));
  const adapterBefore = await readFile(join(root, adapter));
  const initial = await execute(root);
  assert.equal(initial.exitCode, 2);
  assert.match(initial.stdout, /Write is unavailable.*scoped factory with acquisition and cleanup/u);
  for (const file of generated) {
    assert.ok(initial.stdout.includes(file));
  }
  assert.equal((await execute(root, "--write")).exitCode, 2);
  await assert.rejects(readdir(join(root, fileFeature)), { code: "ENOENT" });

  const body = await author(root);
  const before = await execute(root, "--json");
  assert.equal(before.exitCode, 0);
  const preview = JSON.parse(before.stdout);
  assert.deepEqual(preview.data.edits.map((edit: { path: string }) => edit.path),
    generated.map(name => composition + "/" + name));
  assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
  assert.equal((await execute(root, "--check")).exitCode, 1);
  assert.equal((await execute(root, "--write")).exitCode, 0);
  assert.equal((await execute(root, "--check")).exitCode, 0);
  assert.deepEqual(JSON.parse((await execute(root, "--json")).stdout).data.edits, []);
  assert.equal(await readFile(join(root, moduleFile), "utf8"), body);
  for (const name of generated) {
    const path = join(composition, name);
    assert.deepEqual(await readFile(join(root, path)), await readFile(join(project, path)));
  }
  assert.deepEqual(await readFile(join(root, memory)), memoryBefore);
  assert.deepEqual(await readFile(join(root, adapter)), adapterBefore);
  await assert.rejects(readFile(join(root, fileRoot)), { code: "ENOENT" });
});

void test("unscoped or partial handwritten File starts are retained without mechanical writes", async t => {
  const root = await projectFor(t);
  const body = await author(root, text => text.replace("    scoped,", "    undefined,"));
  const illegal = await execute(root, "--write");
  assert.equal(illegal.exitCode, 2);
  assert.match(illegal.stdout, /add\.manual-module/u);
  assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
  assert.equal(await readFile(join(root, moduleFile), "utf8"), body);

  const file = join(root, moduleFile);
  const noCleanup = (await readFile(join(project, moduleFile), "utf8")).replace("        cleanup: (store) => store.close(),\n", "");
  await writeFile(file, noCleanup);
  const refused = await execute(root, "--write");
  assert.equal(refused.exitCode, 2);
  assert.match(refused.stdout, /add\.manual-module/u);
  assert.equal(await readFile(file, "utf8"), noCleanup);

  const partial = join(root, composition, "store-file.contracts.ts");
  await writeFile(partial, "// existing author-owned file\n", { flag: "wx" });
  assert.equal((await execute(root, "--write")).exitCode, 2);
  assert.deepEqual((await readdir(join(root, composition))).toSorted(), ["project-store-file.module.ts", "store-file.contracts.ts"]);
  assert.equal(await readFile(partial, "utf8"), "// existing author-owned file\n");
});

void test("the File provider must bind through the Projects-owned adapter", async t => {
  const root = await projectFor(t);
  const body = await author(root);
  const bridge = join(root, "src/features/projects/composition/store-file-adapter.ts");
  await writeFile(bridge, "export function openFileProjectStore() { throw new Error('mock'); }\n");
  const result = await execute(root, "--write");
  assert.equal(result.exitCode, 2);
  assert.match(result.stdout, /add\.manual-module/u);
  assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
  assert.equal(await readFile(join(root, moduleFile), "utf8"), body);
});
