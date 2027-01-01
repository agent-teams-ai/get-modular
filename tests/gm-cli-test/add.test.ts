import assert from "node:assert/strict";
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import test, { type TestContext } from "node:test";
import { parseAdd, type AddRequest } from "../../architecture/tooling/gm-cli-test/features/authoring/add-request.ts";
import { addToProject } from "../../architecture/tooling/gm-cli-test/features/authoring/add.ts";
import { applyEdits } from "../../architecture/tooling/gm-cli-test/features/authoring/edit-files.ts";
import { initStarter } from "../../architecture/tooling/gm-cli-test/features/authoring/init.ts";
import { fileModule, projectsAuthoringFixture, projectsGroupRequest, projectsMapRequest } from "./projects-authoring-fixture.ts";

const projects = resolve(import.meta.dirname, "../qualification/consumer-fixtures/projects-history");
const lesson = ["feature", "projects", "--namespace", "tutorial", "--first-module", "rename"];
const location = "src/features/projects";
const chosen = [
  "module", "store-file/project-store-file", "--provides", "example/projects/store",
  "--module-id", "example/projects/store-file", "--implementation-id", "example/projects/store-file/default",
];
function request(...args: string[]): AddRequest {
  const parsed = parseAdd(args);
  assert.equal(parsed.kind, "add");
  return parsed;
}

async function workspace(t: TestContext) {
  const root = await mkdtemp(join(await realpath(tmpdir()), "gm-cli-add-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function put(root: string, path: string, text: string) {
  const file = join(root, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
}

void test("add options require explicit compatible selections and one mode", () => {
  assert.deepEqual(parseAdd(["feature", "projects"]), { kind: "usage", command: "add", code: "usage.add-invalid-selection" });
  assert.deepEqual(parseAdd([...lesson, "--check", "--write"]), { kind: "usage", command: "add", code: "usage.add-mode-conflict" });
  assert.deepEqual(parseAdd(["module", "projects/rename", "--provides", "tutorial/projects/rename", "--module-id", "tutorial/projects/rename"]),
    { kind: "usage", command: "add", code: "usage.add-invalid-id-pair" });
  assert.equal(parseAdd(["--help"]).kind, "help");
});

void test("tutorial preview is read-only, writes its exact files and preserves local text on repeat", async t => {
  const root = await workspace(t);
  const project = join(root, "app");
  assert.deepEqual((await initStarter(project, true)).findings, []);
  const composition = await readFile(join(project, "composition.ts"));
  const explanation = await addToProject(project, request("feature", "projects", "--namespace", "tutorial", "--write"));
  assert.equal(explanation.data?.edits.length, 0);
  assert.match(explanation.data?.messages[0] ?? "", /private helper/u);
  const preview = await addToProject(project, request(...lesson));
  assert.deepEqual(preview.findings, []);
  assert.equal(preview.data?.moduleId, "tutorial/projects/rename");
  assert.equal(preview.data?.implementationId, "tutorial/projects/rename/default");
  assert.equal(preview.data?.edits.length, 6);
  await assert.rejects(lstat(join(project, location)), { code: "ENOENT" });
  const authored = await addToProject(project, request(...lesson, "--write"));
  assert.deepEqual(authored.findings, []);
  assert.deepEqual(authored.data?.applied, preview.data?.edits.map(edit => edit.path));
  assert.deepEqual(await readFile(join(project, "composition.ts")), composition);
  for (const { path, after } of preview.data?.edits ?? []) {
    assert.equal(await readFile(join(project, path), "utf8"), after);
  }

  const entry = `${location}/composition/rename.module.ts`;
  const local = "// author comment 😀\r\n" + (await readFile(join(project, entry), "utf8")).replaceAll("\n", "\r\n");
  await put(project, entry, local);
  const again = await addToProject(project, request(...lesson, "--write"));
  assert.deepEqual(again.findings, []);
  assert.deepEqual(again.data?.edits, []);
  const check = await addToProject(project, request("module", "projects/rename", "--provides", "tutorial/projects/rename", "--check"));
  assert.deepEqual(check.findings, []);
  assert.deepEqual(check.data?.edits, []);
  assert.equal(await readFile(join(project, entry), "utf8"), local);
});

void test("tutorial bindings stay distinct from helpers, generated types and TypeScript keywords", async t => {
  for (const [first, descriptor] of [
    ["capabilities-of", "CapabilitiesOfDescriptor"],
    ["projects-capabilities", "ProjectsCapabilitiesDescriptor"],
    ["projects-contracts", "ProjectsContractsDescriptor"],
    ["class", "Class"],
    ["await", "Await"],
    ["default", "Default"],
    ["type", "Type"],
  ] as const) {
    await t.test(first, async st => {
      const root = await workspace(st);
      const args = ["feature", "projects", "--namespace", "tutorial", "--first-module", first];
      const result = await addToProject(root, request(...args, "--write"));
      assert.deepEqual(result.findings, []);
      assert.equal(result.data?.moduleId, "tutorial/projects/" + first);
      const contract = await readFile(join(root, location, "composition/projects.contracts.ts"), "utf8");
      assert.ok(contract.includes("export const " + descriptor + " = defineContract"));
      const module = await readFile(join(root, location, "composition", first + ".module.ts"), "utf8");
      assert.ok(module.includes("import { " + descriptor + ", type ProjectsCapabilities }"));
      const repeat = await addToProject(root, request(...args, "--check"));
      assert.deepEqual(repeat.findings, []);
      assert.deepEqual(repeat.data?.edits, []);
    });
  }
});

void test("preview and write both reject nonportable tutorial paths before creating files", async t => {
  const root = await workspace(t);
  for (const [feature, first, path] of [
    ["con", "rename", "src/features/con/contracts/rename.ts"],
    ["projects", "lpt1", "src/features/projects/contracts/lpt1.ts"],
  ] as const) {
    const args = ["feature", feature, "--namespace", "tutorial", "--first-module", first];
    for (const options of [[], ["--check"], ["--write"]]) {
      const result = await addToProject(root, request(...args, ...options));
      assert.deepEqual(result.findings, [
        { status: "incomplete", issue: { code: "create.unsafe-path", path, details: { start: 0, end: 0 } } },
      ]);
    }
  }
  assert.deepEqual(await readdir(root), []);
});

void test("authored Projects module uses the accepted map and group planner and preserves authored bytes", async t => {
  const root = await workspace(t);
  const { draft, originals } = await projectsAuthoringFixture(projects);
  const comment = "// retained 😀\r\n";
  for (const { relativePath, text } of draft) {
    const retained = relativePath === projectsGroupRequest.path ? comment + text.replaceAll("\n", "\r\n") : text;
    await put(root, relativePath, retained);
  }
  const entry = await readFile(join(root, fileModule));
  const preview = await addToProject(root, request(...chosen, "--check"));
  assert.deepEqual(preview.findings, [{ status: "failed", issue: { code: "add.changes-required" } }]);
  assert.deepEqual(preview.data?.edits.map(edit => edit.path), [projectsMapRequest.path, projectsGroupRequest.path]);
  assert.equal(preview.data?.edits[0]?.after, originals.get(projectsMapRequest.path));
  assert.equal(preview.data?.edits[1]?.after, comment + originals.get(projectsGroupRequest.path)?.replaceAll("\n", "\r\n"));
  const result = await addToProject(root, request(...chosen, "--write"));
  assert.deepEqual(result.findings, []);
  assert.deepEqual(result.data?.applied, [projectsMapRequest.path, projectsGroupRequest.path]);
  assert.deepEqual(await readFile(join(root, fileModule)), entry);
  const repeat = await addToProject(root, request(...chosen, "--check"));
  assert.deepEqual(repeat.findings, []);
  assert.deepEqual(repeat.data?.edits, []);
  const unknown = (await readFile(join(root, projectsGroupRequest.path), "utf8")).replace("[\r\n", "[...externallyChosen,\r\n");
  await put(root, projectsGroupRequest.path, unknown);
  const refused = await addToProject(root, request(...chosen, "--write"));
  assert.equal(refused.findings[0]?.issue.code, "authoring.manual-group-member");
  const range = refused.findings[0]?.issue.details;
  assert.equal(typeof range?.start, "number");
  assert.equal(unknown.slice(Number(range?.start), Number(range?.end)), "...externallyChosen");
  assert.equal(await readFile(join(root, projectsGroupRequest.path), "utf8"), unknown);
});

void test("authoring refuses wrapper control flow or a constructor shadowed by wrapper parameters", async t => {
  const { draft } = await projectsAuthoringFixture(projects);
  const entry = draft.find(source => source.relativePath === fileModule);
  assert.ok(entry);

  for (const [label, original, replacement] of [
    ["conditional return", "  return implement<", "  if (files === undefined) return undefined;\n  return implement<"],
    ["shadowed constructor", "  seed: ProjectSnapshot = defaultSeed,", "  implement = undefined,\n  seed: ProjectSnapshot = defaultSeed,"],
  ] as const) {
    await t.test(label, async st => {
      const root = await workspace(st);
      const altered = entry.text.replace(original, replacement);
      assert.notEqual(altered, entry.text);
      for (const { relativePath, text } of draft) {
        await put(root, relativePath, relativePath === fileModule ? altered : text);
      }
      const result = await addToProject(root, request(...chosen, "--write"));
      assert.equal(result.findings[0]?.issue.code, "add.manual-module");
      for (const { relativePath, text } of draft) {
        assert.equal(await readFile(join(root, relativePath), "utf8"), relativePath === fileModule ? altered : text);
      }
    });
  }
});

void test("existing capability without an implementation refuses write, and other claims reject collisions", async t => {
  const root = await workspace(t);
  const feature = await addToProject(root, request(...lesson, "--write"));
  assert.deepEqual(feature.findings, []);
  const missing = await addToProject(root, request("module", "projects/other", "--provides", "tutorial/projects/rename", "--write"));
  assert.equal(missing.findings[0]?.issue.code, "add.authored-module-required");
  assert.equal(missing.data?.edits.length, 0);
  assert.match(missing.data?.messages.join(" ") ?? "", /real factory/u);
  const renamed = "src/features/copied/composition/copied.contracts.ts";
  const original = await readFile(join(root, location, "composition/projects.contracts.ts"), "utf8");
  await put(root, renamed, original);
  const collision = await addToProject(root, request(...lesson, "--write"));
  assert.equal(collision.findings[0]?.issue.code, "add.contract-id-collision");
  assert.equal(await readFile(join(root, renamed), "utf8"), original);
});

void test("edit preflight refuses a changed second file, a colliding new file or a linked directory", async t => {
  const root = await workspace(t);
  await put(root, "one.ts", "original");
  await put(root, "two.ts", "edited");
  const preferred = [{ path: "one.ts", before: "original", after: "changed" }, { path: "two.ts", before: "original", after: "changed" }];
  await assert.rejects(applyEdits(root, preferred), { code: "add.before-changed", path: "two.ts" });
  await assert.rejects(applyEdits(root, [{ path: "two.ts", before: null, after: "new" }]), { code: "add.before-changed", path: "two.ts" });
  await mkdir(join(root, "witness"));
  await symlink(join(root, "witness"), join(root, "linked"), "dir");
  await assert.rejects(applyEdits(root, [{ path: "linked/new.ts", before: null, after: "new" }]), { code: "add.unsafe-directory" });
  const linked = await addToProject(join(root, "linked"), request(...lesson, "--write"));
  assert.equal(linked.findings[0]?.issue.code, "create.unsafe-directory");
  assert.deepEqual(await readdir(join(root, "witness")), []);
  assert.equal(await readFile(join(root, "one.ts"), "utf8"), "original");
  assert.equal(await readFile(join(root, "two.ts"), "utf8"), "edited");
});

void test("failure on the second replacement restores the first, and a newer author edit leaves a backup", async t => {
  const root = await workspace(t);
  const one = "one.ts";
  const two = "two.ts";
  await put(root, one, "first");
  await chmod(join(root, one), 0o770);
  const originalMode = (await lstat(join(root, one))).mode & 0o777;
  if (process.platform !== "win32") {
    assert.equal(originalMode, 0o770);
  }
  await put(root, two, "second");
  const edits = [{ path: one, before: "first", after: "first proposal" }, { path: two, before: "second", after: "second proposal" }];
  const failure = await applyEdits(root, edits, async path => {
    if (path === two) throw new Error("second write unavailable");
  });
  assert.deepEqual(failure, { complete: false, applied: [one], pending: [two], restored: [one], recovery: [],
    issue: { code: "add.write-failed", path: two } });
  assert.deepEqual((await readdir(root)).toSorted(), [one, two]);
  assert.equal(await readFile(join(root, one), "utf8"), "first");
  assert.equal((await lstat(join(root, one))).mode & 0o777, originalMode);
  assert.equal(await readFile(join(root, two), "utf8"), "second");

  const drift = await applyEdits(root, edits, async path => {
    if (path === two) {
      await put(root, one, "new author edit");
      await put(root, two, "incoming edit");
    }
  });
  assert.equal(drift.issue?.code, "add.before-changed");
  assert.deepEqual(drift.restored, []);
  assert.equal(drift.recovery[0]?.path, one);
  const backup = drift.recovery[0]?.backup;
  assert.ok(backup);
  assert.equal(await readFile(backup, "utf8"), "first");
  assert.equal((await lstat(backup)).mode & 0o777, originalMode);
  assert.equal(await readFile(join(root, one), "utf8"), "new author edit");
  assert.equal(await readFile(join(root, two), "utf8"), "incoming edit");
});
