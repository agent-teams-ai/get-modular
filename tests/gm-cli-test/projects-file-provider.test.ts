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

void test("a possible parameterized export gets an unqualified manual hint without changing files", async t => {
  const root = await projectFor(t);
  const body = await author(root, () => [
    'export function makeProjectStoreFileModule(directory: string, mode: "create" | "open") {',
    "  throw new Error(directory + mode);",
    "}",
    'throw new Error("project JS must not run");',
    "",
  ].join("\n"));
  const adapterBefore = await readFile(join(root, adapter));
  const entries = await readdir(join(root, composition));

  for (const mode of [[], ["--write"], ["--write"]]) {
    const result = await execute(root, ...mode, "--json");
    assert.equal(result.exitCode, 2, result.stdout);
    const report = JSON.parse(result.stdout);
    assert.equal(report.issues.length, 1);
    assert.equal(report.issues[0].code, "add.possible-parameterized-export");
    assert.equal(report.issues[0].path, moduleFile);
    const { start, end } = report.issues[0].details as { start: number; end: number };
    assert.match(body.slice(start, end), /^export function makeProjectStoreFileModule/u);
    assert.match(report.data.messages.join("\n"), /may need a manual group and composition/u);
    assert.match(report.data.messages.join("\n"), /behavior and resource ownership were not checked/u);
    assert.deepEqual(await readdir(join(root, composition)), entries);
    assert.equal(await readFile(join(root, moduleFile), "utf8"), body);
    assert.deepEqual(await readFile(join(root, adapter)), adapterBefore);
  }
});

void test("an unrelated same-name export keeps the previous unresolved-export diagnostic", async t => {
  const root = await projectFor(t);
  const body = await author(root, () => "export const makeProjectStoreFileModule = 42;\n");
  const result = await execute(root, "--write", "--json");
  assert.equal(result.exitCode, 2);
  assert.equal(JSON.parse(result.stdout).issues[0].code, "authoring.unresolved-export");
  assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
  assert.equal(await readFile(join(root, moduleFile), "utf8"), body);
});

void test("missing contract remains the primary diagnostic for a parameterized export", async t => {
  const root = await projectFor(t);
  const body = await author(root, () => "export function makeProjectStoreFileModule(directory: string) { return directory; }\n");
  const path = join(root, "src/features/projects/composition/projects.contracts.ts");
  const contracts = await readFile(path, "utf8");
  const changed = contracts.replace('id: "example/projects/store"', 'id: "example/projects/other-store"');
  assert.notEqual(changed, contracts);
  await writeFile(path, changed);
  const result = await execute(root, "--write", "--json");
  assert.equal(result.exitCode, 2);
  assert.equal(JSON.parse(result.stdout).issues[0].code, "add.contract-id-not-found");
  assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
  assert.equal(await readFile(join(root, moduleFile), "utf8"), body);
  assert.equal(await readFile(path, "utf8"), changed);
});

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

void test("a File provider whose cleanup does not close the acquired owner is refused", async t => {
  const root = await projectFor(t);
  const body = await author(root, text => text.replace("cleanup: (store) => store.close(),", "cleanup: (_store) => {},"));
  const result = await execute(root, "--write");
  assert.equal(result.exitCode, 2);
  assert.match(result.stdout, /add\.manual-module/u);
  assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
  assert.equal(await readFile(join(root, moduleFile), "utf8"), body);
});

void test("a File provider must await or return its asynchronous cleanup", async t => {
  const root = await projectFor(t);
  const body = await author(root, text => text.replace(
    "cleanup: (store) => store.close(),", "cleanup: async (store) => { store.close(); },",
  ));
  const result = await execute(root, "--write");
  assert.equal(result.exitCode, 2);
  assert.match(result.stdout, /add\.manual-module/u);
  assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
  assert.equal(await readFile(join(root, moduleFile), "utf8"), body);
});

void test("the File provider must acquire through the owner with its acquisition signal", async t => {
  for (const [name, replacement] of [
    ["no acquisition", "setup: ({ signal }) => { throw new Error(String(signal)); },"],
    ["unreturned acquisition", "setup: ({ signal }) => { openFileProjectStore(seed, signal, files); },"],
    ["wrong signal", "setup: ({ signal }) => openFileProjectStore(seed, undefined, files),"],
  ] as const) {
    await t.test(name, async child => {
      const root = await projectFor(child);
      const original = await readFile(join(project, moduleFile), "utf8");
      const changed = original.replace("setup: ({ signal }) => openFileProjectStore(seed, signal, files),", replacement);
      assert.notEqual(changed, original);
      await author(root, () => changed);
      const result = await execute(root, "--write");
      assert.equal(result.exitCode, 2);
      assert.match(result.stdout, /add\.manual-module/u);
      assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
      assert.equal(await readFile(join(root, moduleFile), "utf8"), "// Author owns acquisition, cleanup and business behavior.\n" + changed);
    });
  }
});

void test("the supported scoped File shape accepts local aliases and direct block callbacks", async t => {
  const root = await projectFor(t);
  await author(root, text => text
    .replace("async (_dependencies, { resources }) => {", "async (_dependencies, { resources: lifetime }) => {")
    .replace("await resources.setup({", "await lifetime.setup({")
    .replace("setup: ({ signal }) => openFileProjectStore(seed, signal, files),", "setup: ({ signal: cancel }) => { return openFileProjectStore(seed, cancel, files); },")
    .replace("cleanup: (store) => store.close(),", "cleanup: async (owner) => { await owner.close(); },"));
  assert.equal((await execute(root, "--write")).exitCode, 0);
  assert.equal((await execute(root, "--check")).exitCode, 0);
});

void test("a scoped acquisition hidden in an uncalled helper does not qualify the factory", async t => {
  const root = await projectFor(t);
  const body = await author(root, text => text.replace(
    "      const owned = await resources.setup({\n",
    "      async function unused() {\n      const owned = await resources.setup({\n",
  ).replace("      const port = observe(owned.port);", "      return owned;\n      }\n      const owned = await openFileProjectStore(seed, new AbortController().signal, files);\n      const port = observe(owned.port);"));
  const result = await execute(root, "--write");
  assert.equal(result.exitCode, 2);
  assert.match(result.stdout, /add\.manual-module/u);
  assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
  assert.equal(await readFile(join(root, moduleFile), "utf8"), body);
});

void test("a branch before acquisition is outside the supported File factory shape", async t => {
  const root = await projectFor(t);
  const body = await author(root, text => text.replace(
    "      const owned = await resources.setup({",
    "      if (true) throw new Error('acquisition is unreachable');\n      const owned = await resources.setup({",
  ));
  const result = await execute(root, "--write");
  assert.equal(result.exitCode, 2);
  assert.match(result.stdout, /add\.manual-module/u);
  assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
  assert.equal(await readFile(join(root, moduleFile), "utf8"), body);
});

void test("an additional unscoped File acquisition is not accepted as the supported factory", async t => {
  const root = await projectFor(t);
  const body = await author(root, text => text.replace(
    "      const port = observe(owned.port);",
    "      const extra = await openFileProjectStore(seed, new AbortController().signal, files);\n      void extra;\n      const port = observe(owned.port);",
  ));
  const result = await execute(root, "--write");
  assert.equal(result.exitCode, 2);
  assert.match(result.stdout, /add\.manual-module/u);
  assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
  assert.equal(await readFile(join(root, moduleFile), "utf8"), body);
});

void test("an aliased second File acquisition is not accepted as the supported factory", async t => {
  const root = await projectFor(t);
  const body = await author(root, text => text.replace(
    "      const port = observe(owned.port);",
    "      const otherOpen = openFileProjectStore;\n      const extra = await otherOpen(seed, new AbortController().signal, files);\n      void extra;\n      const port = observe(owned.port);",
  ));
  const result = await execute(root, "--write");
  assert.equal(result.exitCode, 2);
  assert.match(result.stdout, /add\.manual-module/u);
  assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
  assert.equal(await readFile(join(root, moduleFile), "utf8"), body);
});

void test("an obviously empty File capability is refused", async t => {
  const variants = [
    ["local cast", (text: string) => text.replace("const port = observe(owned.port);", "const port = {} as ProjectStorePort;").replace("instance: { read: port.read }", "instance: {}")],
    ["local aliases", (text: string) => text.replace("const port = observe(owned.port);", "const empty = {} as ProjectStorePort; const alias = empty; const port = alias;").replace("instance: { read: port.read }", "instance: {}")],
    ["inline cast", (text: string) => text.replace("[ProjectStore.id]: port", "[ProjectStore.id]: {} as ProjectStorePort")],
  ] as const;
  for (const [name, edit] of variants) {
    await t.test(name, async child => {
      const root = await projectFor(child);
      const body = await author(root, edit);
      const preview = await execute(root, "--json");
      const write = await execute(root, "--write", "--json");
      child.diagnostic(`preview exit=${preview.exitCode}; write exit=${write.exitCode}`);
      assert.equal(preview.exitCode, 2);
      assert.equal(write.exitCode, 2);
      assert.match(preview.stdout, /add\.manual-module/u);
      assert.match(write.stdout, /add\.manual-module/u);
      assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
      assert.equal(await readFile(join(root, moduleFile), "utf8"), body);
    });
  }
});

void test("the File provider accepts a local alias of its acquired port", async t => {
  const root = await projectFor(t);
  await author(root, text => text.replace(
    "const port = observe(owned.port);", "const acquired = owned.port; const port = observe(acquired);",
  ));
  assert.equal((await execute(root, "--write")).exitCode, 0);
  assert.equal((await execute(root, "--check")).exitCode, 0);
});


async function refusesUnsupported(t: TestContext, edit: (text: string) => string) {
  const root = await projectFor(t);
  const body = await author(root, edit);
  const preview = await execute(root, "--json");
  const write = await execute(root, "--write", "--json");
  assert.equal(preview.exitCode, 2);
  assert.equal(write.exitCode, 2);
  assert.match(preview.stdout, /add\.manual-module/u);
  assert.match(write.stdout, /add\.manual-module/u);
  assert.match(preview.stdout, /Complete the declaration, contracts map and group manually/u);
  assert.match(write.stdout, /Complete the declaration, contracts map and group manually/u);
  assert.deepEqual(await readdir(join(root, composition)), ["project-store-file.module.ts"]);
  assert.equal(await readFile(join(root, moduleFile), "utf8"), body);
}

void test("unknown File wiring shapes require manual completion", async t => {
  const variants = [
    ["original empty port and property read", (text: string) => text.replace("const port = observe(owned.port);", "const port = {} as ProjectStorePort;")],
    ["unknown wrapper around empty port", (text: string) => text.replace("const port = observe(owned.port);", "const port = observe({} as ProjectStorePort);")],
    ["correct but unknown wrapper", (text: string) => text.replace("const port = observe(owned.port);", "const port = ((_ignored: unknown) => owned.port)({});")],
    ["reassignment", (text: string) => text.replace("const port = observe(owned.port);", "let port = {} as ProjectStorePort; port = owned.port;")],
    ["object mutation", (text: string) => text.replace("const port = observe(owned.port);", "const port = {} as ProjectStorePort; Object.assign(port, owned.port);")],
    ["alias escape", (text: string) => text.replace("const port = observe(owned.port);", "const port = owned.port; const alias = port; const mutate = (_value: ProjectStorePort) => {}; mutate(alias);")],
    ["shadowed port", (text: string) => text.replace("const port = observe(owned.port);", "const port = owned.port; function other() { const port = {} as ProjectStorePort; return port; } void other;")],
    ["shadowed observer", (text: string) => text.replace("const port = observe(owned.port);", "const observe = owned.port; const port = observe(owned.port);")],
    ["shadowed descriptor", (text: string) => text.replace("const port = observe(owned.port);", "const ProjectStore = owned.port; const port = ProjectStore;")],
    ["extra return effect", (text: string) => text.replace("capabilities: { [ProjectStore.id]: port }", "capabilities: { [ProjectStore.id]: port }, extra: Object.assign(port, {})")],
    ["external factory does not capture the wrapper identity", (text: string) => {
      const start = text.indexOf("    async (_dependencies, { resources }) => {");
      const end = text.indexOf("\n    scoped,", start);
      assert.ok(start >= 0 && end > start);
      const factory = text.slice(start, end).trim().replace(/,$/u, "");
      return text.slice(0, start).replace("export function makeProjectStoreFileModule(",
        `const seed = defaultSeed; const files = undefined; const observe = (_store: ProjectStorePort) => ({} as ProjectStorePort);\nconst externalFactory = ${factory};\nexport function makeProjectStoreFileModule(`)
        + "    externalFactory," + text.slice(end);
    }],
    ["non-identity default", (text: string) => text.replace("= (store) => store,", "= (_store) => ({} as ProjectStorePort),")],
    ["async identity default", (text: string) => text.replace("= (store) => store,", "= async (store) => store,")],
    ["generic async identity default", (text: string) => text.replace("= (store) => store,", "= async <T>(store: T) => store,")],
    ["later default reassigns observer", (text: string) => text.replace("= (store) => store,", "= (store) => store,\n  reset: unknown = (observe = (_store) => ({} as ProjectStorePort)),")],
    ["unknown call in a later default", (text: string) => text.replace("= (store) => store,", "= (store) => store,\n  reset: unknown = unknownDefault(),")],
    ["injected observer argument", (text: string) => text.replace("makeProjectStoreFileModule();", "makeProjectStoreFileModule(undefined, undefined, (_store) => ({} as ProjectStorePort));")],
  ] as const;
  for (const [name, edit] of variants) await t.test(name, child => refusesUnsupported(child, edit));
});

void test("direct acquired port and descriptor import alias remain supported", async t => {
  const root = await projectFor(t);
  await author(root, text => text
    .replace("{ ProjectStore }", "{ ProjectStore as StoreContract }")
    .replace("const port = observe(owned.port);", "const port = owned.port;")
    .replace("[ProjectStore.id]", "[StoreContract.id]"));
  assert.equal((await execute(root, "--write")).exitCode, 0);
  assert.equal((await execute(root, "--check")).exitCode, 0);
});

void test("a literal default after the identity observer remains supported", async t => {
  const root = await projectFor(t);
  await author(root, text => text.replace("= (store) => store,", "= (store) => store,\n  retries: number = 3,"));
  assert.equal((await execute(root, "--write")).exitCode, 0);
  assert.equal((await execute(root, "--check")).exitCode, 0);
});
