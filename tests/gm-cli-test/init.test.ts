import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { runCommand } from "../../architecture/tooling/gm-cli-test/command.ts";
import { exclusiveWrite, planCreates } from "../../architecture/tooling/gm-cli-test/features/authoring/create-files.ts";
import { applyStarterCreates } from "../../architecture/tooling/gm-cli-test/features/authoring/edit-files.ts";
import { initStarter, loadStarter } from "../../architecture/tooling/gm-cli-test/features/authoring/init.ts";

const reference = resolve(import.meta.dirname, "../qualification/consumer-fixtures/typescript-starter");
const roster = [
  "README.md", "composition.ts", "diagnose.ts", "document.ts", "index.mjs", "main.ts", "package-lock.json",
  "package.json", "starter.test.ts", "tsconfig.json",
];
const referenceName = (name: string) => name === "package.json" ? "package.json.fixture" : name;
const create = (path: string) => ({ path, before: null, after: path });

async function workspace(t: TestContext): Promise<string> {
  const root = await mkdtemp(join(await realpath(tmpdir()), "gm-cli-init-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

void test("init previews and materializes exactly the qualified starter in new and empty roots", async t => {
  const root = await workspace(t);
  const edits = await Promise.all(roster.map(async path => ({
    path, before: null, after: await readFile(join(reference, referenceName(path)), "utf8"),
  })));

  for (const name of ["new", "empty Ω project"]) {
    const target = join(root, name);
    let original;
    if (name !== "new") {
      await mkdir(target);
      original = await lstat(target, { bigint: true });
    }
    const before = await readdir(root);
    assert.deepEqual(await initStarter(target, false), {
      checks: ["starter-source", "destination"], findings: [], data: { state: "preview", edits },
    });
    assert.deepEqual(await readdir(root), before);

    assert.deepEqual(await initStarter(target, true), {
      checks: ["starter-source", "destination", "files-created"], findings: [], data: { state: "created", edits },
    });
    assert.deepEqual((await readdir(target)).toSorted(), roster);
    if (original !== undefined) {
      const current = await lstat(target, { bigint: true });
      assert.deepEqual([current.dev, current.ino, current.mode], [original.dev, original.ino, original.mode]);
    }
    for (const path of roster) {
      assert.deepEqual(await readFile(join(target, path)), await readFile(join(reference, referenceName(path))));
    }
    const readme = await readFile(join(target, "README.md"), "utf8");
    assert.match(readme, /If you created this directory with `gm init`, the manifest is already named\s+`package\.json`; skip the copy/u);
    assert.match(readme, /If you copied this fixture directory\s+directly/u);
  }
  assert.deepEqual((await readdir(root)).toSorted(), ["empty Ω project", "new"]);
});

void test("init keeps existing starter files and exposes changed and missing files without returning author content", async t => {
  const root = await workspace(t);
  const target = join(root, "starter");
  assert.deepEqual((await initStarter(target, true)).findings, []);
  await writeFile(join(target, "notes.txt"), "private notes");
  assert.deepEqual((await initStarter(target, true)).data, {
    state: "existing", preserved: ["notes.txt"], edits: [],
    files: roster.map(path => ({ path, state: "unchanged" })),
  });

  await writeFile(join(target, "main.ts"), "author-owned edit");
  await rm(join(target, "composition.ts"));
  for (const write of [false, true]) {
    const result = await initStarter(target, write);
    assert.deepEqual(result.findings, [
      { status: "incomplete", issue: { code: "init.destination-occupied", path: "." } },
    ]);
    assert.deepEqual(result.data, {
      state: "existing", preserved: ["notes.txt"], edits: [],
      files: roster.map(path => ({
        path, state: path === "main.ts" ? "different" : path === "composition.ts" ? "missing" : "unchanged",
      })),
    });
  }
  assert.deepEqual((await readdir(target)).toSorted(), [...roster.filter(path => path !== "composition.ts"), "notes.txt"].toSorted());
  assert.equal(await readFile(join(target, "main.ts"), "utf8"), "author-owned edit");
  assert.equal(await readFile(join(target, "notes.txt"), "utf8"), "private notes");
});

void test("init refuses unrelated files, destination and ancestor links, and case aliases", async t => {
  const root = await workspace(t);
  const occupied = join(root, "App");
  await mkdir(occupied);
  await writeFile(join(occupied, "author.txt"), "author-owned file");
  const linked = join(root, "linked");
  await symlink(occupied, linked, "dir");

  const cases = [
    [occupied, "init.destination-occupied"],
    [linked, "create.unsafe-directory"],
    [join(linked, "new"), "create.unsafe-directory"],
    [join(root, "app"), "create.case-collision"],
    [join(root, "missing-parent", "new"), "create.parent-missing"],
  ] as const;
  for (const [target, code] of cases) {
    for (const write of [false, true]) {
      const result = await initStarter(target, write);
      assert.equal(result.findings[0]?.issue.code, code);
    }
  }
  await symlink(join(occupied, "author.txt"), join(occupied, "main.ts"), "file");
  const blocked = await initStarter(occupied, true);
  assert.equal(blocked.findings[0]?.issue.code, "create.unsafe-file");
  assert.deepEqual((await readdir(root)).toSorted(), ["App", "linked"]);
  assert.deepEqual((await readdir(occupied)).toSorted(), ["author.txt", "main.ts"]);
  assert.equal(await readFile(join(occupied, "author.txt"), "utf8"), "author-owned file");
});

void test("starter loader requires every exact source and ignores all files beyond the allowlist", async t => {
  const root = await workspace(t);
  for (const name of roster.map(referenceName)) {
    await writeFile(join(root, name), await readFile(join(reference, name)));
  }
  await mkdir(join(root, "dist"));
  await mkdir(join(root, "node_modules"));
  await writeFile(join(root, "local.ts"), "outside the roster");

  assert.deepEqual(await loadStarter(root), await loadStarter());
  await rm(join(root, "main.ts"));
  await symlink(join(root, "local.ts"), join(root, "main.ts"), "file");
  await assert.rejects(loadStarter(root), { code: "init.starter-source-unreadable", path: "main.ts" });
  await rm(join(root, "main.ts"));
  await assert.rejects(loadStarter(root), { code: "init.starter-source-unreadable", path: "main.ts" });
});

void test("create plan rejects path escapes, collisions and attempted replacements", async t => {
  const root = await workspace(t);
  const target = join(root, "target");
  const cases = [
    [[create("../escape")], "create.unsafe-path"],
    [[create("/absolute")], "create.unsafe-path"],
    [[create("folder\\escape")], "create.unsafe-path"],
    [[create("one"), create("one")], "create.path-collision"],
    [[create("one"), create("one/child")], "create.path-collision"],
    [[create("A/one"), create("a/two")], "create.path-collision"],
    [[create("é/one"), create("e\u0301/two")], "create.path-collision"],
    [[{ ...create("one"), before: "author bytes" }], "create.replacement-not-allowed"],
  ] as const;
  for (const [edits, code] of cases) {
    await assert.rejects(planCreates(target, edits), { code });
  }
  assert.deepEqual(await readdir(root), []);
});

void test("a failed second file leaves the target and its parent unchanged", async t => {
  const root = await workspace(t);
  const target = join(root, "target");
  await mkdir(target);
  const plan = await planCreates(target, [create("first.ts"), create("second.ts")]);
  let written = 0;
  await assert.rejects(applyStarterCreates(target, plan, async (file, contents) => {
    if (written === 1) {
      throw new Error("second write failed");
    }
    await writeFile(file, contents, { flag: "wx" });
    written++;
  }), { code: "create.stage-write-failed", path: "second.ts" });
  assert.equal(written, 1);
  assert.deepEqual(await readdir(root), ["target"]);
  assert.deepEqual(await readdir(target), []);
});

void test("a destination occupied during staging is preserved and staging is removed", async t => {
  const root = await workspace(t);
  const target = join(root, "target");
  const plan = await planCreates(target, [create("first.ts")]);
  await assert.rejects(applyStarterCreates(target, plan, async (file, contents) => {
    await writeFile(file, contents, { flag: "wx" });
    await mkdir(target);
    await writeFile(join(target, "author.ts"), "author-owned file");
  }), { code: "create.destination-changed" });
  assert.deepEqual(await readdir(root), ["target"]);
  assert.deepEqual(await readdir(target), ["author.ts"]);
  assert.equal(await readFile(join(target, "author.ts"), "utf8"), "author-owned file");
});

void test("init uses scoped help, defaults to preview, and rejects unrecognized write options", async t => {
  const root = await workspace(t);
  const inspect = () => Promise.reject(new Error("doctor should not run from init"));
  const help = await runCommand(["init", "--help"], root, inspect);
  assert.equal(help.exitCode, 0);
  assert.match(help.stdout, /gm init <directory>/u);
  assert.doesNotMatch(help.stdout, /gm doctor/u);
  const global = await runCommand(["--help"], root, inspect);
  assert.match(global.stdout, /gm doctor/u);
  assert.match(global.stdout, /gm init/u);

  const preview = await runCommand(["init", "relative"], root, inspect);
  assert.equal(preview.exitCode, 0);
  assert.match(preview.stdout, /create main\.ts/u);
  for (const args of [["init"], ["init", "relative", "--force"], ["init", "relative", "--write", "--write"]]) {
    const refused = await runCommand(args, root, inspect);
    assert.equal(refused.exitCode, 64);
  }
  assert.deepEqual(await readdir(root), []);
});

void test("existing-root publication rolls back owned files and preserves unexpected nested content", async t => {
  const root = await workspace(t);
  const target = join(root, "røot project");
  const folder = "nested space";
  await mkdir(target);
  const original = await lstat(target, { bigint: true });
  const plan = await planCreates(target, [create(folder + "/first.ts"), create(folder + "/second.ts")]);
  await assert.rejects(applyStarterCreates(target, plan, exclusiveWrite, async path => {
    if (path.endsWith("/second.ts")) {
      await writeFile(join(target, folder, "author file.ts"), "author-owned bytes", { flag: "wx" });
    }
  }), { code: "create.destination-changed" });
  const current = await lstat(target, { bigint: true });
  assert.deepEqual([current.dev, current.ino], [original.dev, original.ino]);
  assert.deepEqual(await readdir(target), [folder]);
  assert.deepEqual(await readdir(join(target, folder)), ["author file.ts"]);
  assert.equal(await readFile(join(target, folder, "author file.ts"), "utf8"), "author-owned bytes");
});

void test("rollback keeps a replacement carrying identical bytes under a different file identity", async t => {
  const root = await workspace(t);
  const target = join(root, "target");
  await mkdir(target);
  const plan = await planCreates(target, [create("first.ts"), create("second.ts")]);
  await assert.rejects(applyStarterCreates(target, plan, exclusiveWrite, async path => {
    if (path === "second.ts") {
      const first = join(target, "first.ts");
      await unlink(first);
      await writeFile(first, "first.ts", { flag: "wx" });
      await writeFile(join(target, "second.ts"), "new work", { flag: "wx" });
    }
  }), { code: "create.rollback-incomplete", path: "first.ts" });
  assert.deepEqual((await readdir(target)).toSorted(), ["first.ts", "second.ts"]);
  assert.equal(await readFile(join(target, "first.ts"), "utf8"), "first.ts");
  assert.equal(await readFile(join(target, "second.ts"), "utf8"), "new work");
});

void test("an existing empty root swapped for a junction refuses before any creation", async t => {
  const root = await workspace(t);
  const target = join(root, "target"), moved = join(root, "moved"), witness = join(root, "witness");
  await mkdir(target);
  await mkdir(witness);
  await writeFile(join(witness, "owner.txt"), "outside");
  const plan = await planCreates(target, [create("one.ts")]);
  await rename(target, moved);
  await symlink(witness, target, "junction");
  await assert.rejects(applyStarterCreates(target, plan), { code: "create.unsafe-directory" });
  assert.deepEqual(await readdir(witness), ["owner.txt"]);
  assert.deepEqual(await readdir(moved), []);
  assert.equal(await readFile(join(witness, "owner.txt"), "utf8"), "outside");
});
