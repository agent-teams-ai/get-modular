import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { testAssemblyTypes } from "../../architecture/tooling/test-assembly-types.mjs";
import { applyEdits } from "../../architecture/tooling/gm-cli-test/features/authoring/edit-files.ts";
import * as migrationRunner from "../../architecture/tooling/codemods/run.mjs";

const workspace = fileURLToPath(new URL("../..", import.meta.url));
const runner = join(workspace, "architecture", "tooling", "codemods", "run.mjs");
const fixture = join(workspace, "tests", "codemods", "0.8-0.9", "canonical");
const automatic = readFileSync(join(fixture, "input.ts.txt"), "utf8");
const migrated = readFileSync(join(fixture, "output.ts.txt"), "utf8");
const manual = automatic.replace("adapter(declaration.implementationId, factory)", "adapter(\"historic-label\", factory)");

function run(command: string, cwd: string, args: readonly string[]) {
  const env = { ...process.env };
  delete env.INIT_CWD;
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", timeout: 60_000 });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  return result;
}

function git(cwd: string, ...args: string[]): string {
  const hooks = join(dirname(cwd), "fixture-hooks");
  mkdirSync(hooks, { recursive: true });
  const result = run("git", cwd, [
    "-c", `core.hooksPath=${hooks}`, "-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid",
    "-c", "commit.gpgsign=false", ...args,
  ]);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function commit(cwd: string, message: string): void {
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", message);
}

function outside(t: TestContext): string {
  const tempBase = process.platform === "win32" && process.env.GITHUB_ACTIONS === "true" && process.env.RUNNER_TEMP
    ? process.env.RUNNER_TEMP : tmpdir();
  const root = mkdtempSync(join(realpathSync(tempBase), "get-modular-scope-migration-"));
  const cwd = join(root, "тест consumer");
  mkdirSync(cwd);
  t.after(() => {rmSync(root, { recursive: true, force: true });});
  git(cwd, "init", "-q");
  return cwd;
}

// Inspect only the newly created synthetic root, never its ancestors.
function missingParentDetail(cwd: string) {
  let actual: string;
  try { actual = realpathSync(cwd); } catch { actual = "unavailable"; }
  const parent = dirname(cwd);
  const segment = basename(cwd);
  const detail = { parent, segment, realpath: actual, codePoints: Array.from(segment, char => char.codePointAt(0)) };
  try {
    const folded = segment.normalize("NFC").toLowerCase();
    const found = readdirSync(parent).some(name => name.normalize("NFC").toLowerCase() === folded);
    return { ...detail, state: found ? "synthetic-child-present" : "synthetic-child-missing" };
  } catch (error) {
    const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "unknown";
    return { ...detail, state: code === "ENOENT" ? "synthetic-root-missing" : code === "EACCES" ? "synthetic-root-inaccessible" : "synthetic-root-unreadable", code };
  }
}

function migration(cwd: string, ...flags: string[]) {
  return run(process.execPath, cwd, [runner, "0.8-0.9", cwd, ...flags]);
}

await test("incomplete migration identifies each preserved backup without overwriting newer changes", async t => {
  const cwd = outside(t);
  const absent = missingParentDetail(join(cwd, "absent"));
  assert.equal(absent.state, "synthetic-child-missing");
  const absentRoot = missingParentDetail(join(cwd, "absent", "child"));
  assert.equal(absentRoot.state, "synthetic-root-missing");
  const paths = ["first file.ts", "второй файл.ts", "third.ts"];
  for (const [index, path] of paths.entries()) writeFileSync(join(cwd, path), `original ${index}`);
  const edits = paths.map((path, index) => ({ path, before: `original ${index}`, after: `migrated ${index}` }));
  let receipt: Awaited<ReturnType<typeof applyEdits>>;
  try {
    receipt = await applyEdits(cwd, edits, async path => {
      if (path === paths[2]) {
        writeFileSync(join(cwd, paths[0]!), "newer first");
        writeFileSync(join(cwd, paths[1]!), "newer second");
        throw new Error("synthetic third write failure");
      }
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "create.parent-missing") {
      throw new Error(`synthetic cwd missing parent: ${JSON.stringify(missingParentDetail(cwd))}`, { cause: error });
    }
    throw error;
  }
  assert.equal(receipt.complete, false);
  assert.equal(receipt.recovery.length, 2);
  assert.ok(receipt.retainedStage);
  const messages: string[] = [];
  const previous = console.error;
  console.error = (...args: unknown[]) => { messages.push(args.map(String).join(" ")); };
  try {
    migrationRunner.reportIncompleteWrite(receipt);
  } finally {
    console.error = previous;
  }
  for (const [index, path] of paths.slice(0, 2).entries()) {
    const backup = receipt.recovery.find(item => item.path === path)?.backup;
    assert.ok(backup);
    assert.equal(readFileSync(backup, "utf8"), `original ${index}`);
    assert.ok(messages.includes(`original path relative to project directory ${JSON.stringify(path)}: backup ${JSON.stringify(backup)}`), messages.join("\n"));
  }
  assert.equal(readFileSync(join(cwd, paths[0]!), "utf8"), "newer first");
  assert.equal(readFileSync(join(cwd, paths[1]!), "utf8"), "newer second");
  assert.equal(readFileSync(join(cwd, paths[2]!), "utf8"), "original 2");
});

await test("syntax and manual work block all 0.8-0.9 writes and the final clean plan is idempotent", t => {
  const cwd = outside(t);
  const autoFile = join(cwd, "auto.ts");
  const manualFile = join(cwd, "manual.ts");
  const brokenFile = join(cwd, "broken.ts");
  writeFileSync(autoFile, automatic);
  writeFileSync(manualFile, manual);
  writeFileSync(brokenFile, "// original prefix\nexport const = ;\n");
  commit(cwd, "unresolved migration");
  for (const flag of ["--check", "--write"]) {
    const result = migration(cwd, flag);
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /broken\.ts:2:\d+: original does not parse \(TS1134\)/u);
    assert.match(result.stdout, /auto\.ts: 1 edit/u);
    assert.match(result.stdout, /manual\.ts:5:\d+ \[preview\]/u);
    assert.match(result.stdout, /historic-label/u);
    assert.equal(git(cwd, "status", "--porcelain"), "");
    assert.equal(readFileSync(autoFile, "utf8"), automatic);
  }

  writeFileSync(brokenFile, "export const fixed = 1;\n");
  commit(cwd, "restore syntax");
  const blocked = migration(cwd, "--write");
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /nothing written/u);
  assert.equal(migration(cwd, "--check").status, 1);
  assert.equal(migration(cwd, "--write", "--allow-dirty").status, 2);
  assert.equal(git(cwd, "status", "--porcelain"), "");

  writeFileSync(manualFile, migrated);
  commit(cwd, "resolve manually owned scope label");
  const preview = migration(cwd, "--dry");
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /1 file would change/u);
  assert.equal(git(cwd, "diff"), "");
  assert.equal(migration(cwd, "--write").status, 0);
  assert.equal(readFileSync(autoFile, "utf8"), migrated);
  assert.equal(git(cwd, "diff", "--name-only").trim(), "auto.ts");
  assert.equal(migration(cwd, "--check").status, 0);
  commit(cwd, "apply previewed migration");
  assert.match(migration(cwd, "--write").stdout, /0 files written/u);
  assert.equal(git(cwd, "status", "--porcelain"), "");
});

await test("the real scope-name getter remains a manual item and a shadowed alias is left untouched", t => {
  const cwd = outside(t);
  const getter = automatic.replace("const declaration = {} as const;",
    'const declaration = { get implementationId() { return "projects/live/scope"; } };');
  const shadowed = automatic.split("\n").slice(0, 4).join("\n")
    + "\nfunction local(adapter: (id: string, make: typeof factory) => typeof factory) {\n"
    + "  return entry<{}>()(declaration, adapter(declaration.implementationId, factory));\n}\n";
  writeFileSync(join(cwd, "getter.ts"), getter);
  writeFileSync(join(cwd, "shadowed.ts"), shadowed);
  commit(cwd, "add accessor and shadowed API fixture");
  const result = migration(cwd, "--check");
  assert.equal(result.status, 1);
  assert.match(result.stdout, /getter\.ts:5:\d+ \[preview\]/u);
  assert.doesNotMatch(result.stdout, /shadowed\.ts/u);
  assert.match(result.stdout, /0 files would change/u);
  assert.equal(migration(cwd, "--write").status, 1);
  assert.equal(git(cwd, "status", "--porcelain"), "");
});

await test("structural typing cannot hide a scope-name getter from manual review", t => {
  const cwd = outside(t);
  const getter = '{ get implementationId() { return "projects/live/scope"; } }';
  const shape = '{ readonly implementationId: string }';
  const annotated = automatic.replace("const declaration = {} as const;", `const declaration: ${shape} = ${getter};`);
  const asserted = automatic.replace("const declaration = {} as const;", `const declaration = (${getter} as ${shape});`);
  writeFileSync(join(cwd, "annotated.ts"), annotated);
  writeFileSync(join(cwd, "asserted.ts"), asserted);
  commit(cwd, "retain scope getters obscured by structural types");
  const result = migration(cwd, "--write");
  assert.equal(result.status, 1, result.stderr);
  for (const path of ["annotated.ts", "asserted.ts"]) {
    assert.ok(result.stdout.includes(`${path}:5:`), result.stdout);
  }
  assert.match(result.stdout, /0 files would change/u);
  assert.equal(git(cwd, "status", "--porcelain"), "");
});

await test("a clean Git status does not allow edits to ignored sources", t => {
  const cwd = outside(t);
  writeFileSync(join(cwd, ".gitignore"), "ignored.ts\n");
  writeFileSync(join(cwd, "tracked.ts"), automatic);
  writeFileSync(join(cwd, "ignored.ts"), automatic);
  commit(cwd, "add tracked and ignored migration inputs");
  assert.equal(git(cwd, "status", "--porcelain"), "");
  const result = migration(cwd, "--write");
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /untracked source: ignored\.ts; nothing written/u);
  assert.equal(readFileSync(join(cwd, "tracked.ts"), "utf8"), automatic);
  assert.equal(readFileSync(join(cwd, "ignored.ts"), "utf8"), automatic);
  assert.equal(git(cwd, "status", "--porcelain"), "");
});

await test("linked source files and directories make scope migration incomplete without writing", t => {
  const cwd = outside(t);
  const parent = dirname(cwd);
  const externalFile = join(parent, "outside.ts");
  const externalDirectory = join(parent, "outside-sources");
  writeFileSync(externalFile, automatic);
  mkdirSync(externalDirectory);
  writeFileSync(join(externalDirectory, "module.ts"), automatic);
  writeFileSync(join(cwd, "tracked.ts"), automatic);
  const link = join(cwd, "linked.ts");
  try {
    symlinkSync(externalFile, link, "file");
  } catch (error) {
    if (process.platform === "win32" && (error as NodeJS.ErrnoException).code === "EPERM") {
      t.skip("creating file symlinks is unavailable");
      return;
    }
    throw error;
  }
  commit(cwd, "add linked source and tracked migration input");
  for (const flag of ["--dry", "--check", "--write"]) {
    const result = migration(cwd, flag);
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /codemod\.unexamined-symlink: linked\.ts/u);
    assert.match(result.stderr, /nothing written/u);
    assert.equal(readFileSync(join(cwd, "tracked.ts"), "utf8"), automatic);
    assert.equal(readFileSync(externalFile, "utf8"), automatic);
    assert.equal(git(cwd, "status", "--porcelain"), "");
  }
  rmSync(link);
  symlinkSync(externalDirectory, join(cwd, "linked-sources"), "junction");
  commit(cwd, "replace file link with source directory link");
  const directory = migration(cwd, "--check");
  assert.equal(directory.status, 2, directory.stderr);
  assert.match(directory.stderr, /codemod\.unexamined-symlink: linked-sources/u);
  assert.equal(readFileSync(join(cwd, "tracked.ts"), "utf8"), automatic);
  assert.equal(git(cwd, "status", "--porcelain"), "");

  rmSync(join(cwd, "linked-sources"));
  symlinkSync(join(parent, "missing"), join(cwd, "unknown-link"), "file");
  commit(cwd, "replace source directory link with dangling link");
  const dangling = migration(cwd, "--check");
  assert.equal(dangling.status, 2, dangling.stderr);
  assert.match(dangling.stderr, /codemod\.unexamined-symlink: unknown-link/u);
  assert.equal(git(cwd, "status", "--porcelain"), "");
});

await test("unrelated file links and excluded dependency trees do not block scope migration", t => {
  const cwd = outside(t);
  const parent = dirname(cwd);
  const notes = join(parent, "notes.md");
  const dependencies = join(parent, "dependencies");
  writeFileSync(notes, "notes\n");
  mkdirSync(dependencies);
  writeFileSync(join(dependencies, "ignored.ts"), automatic);
  writeFileSync(join(cwd, "tracked.ts"), automatic);
  try {
    symlinkSync(notes, join(cwd, "notes.md"), "file");
  } catch (error) {
    if (process.platform === "win32" && (error as NodeJS.ErrnoException).code === "EPERM") {
      t.skip("creating file symlinks is unavailable");
      return;
    }
    throw error;
  }
  symlinkSync(dependencies, join(cwd, "node_modules"), "junction");
  commit(cwd, "add unrelated links");
  const result = migration(cwd, "--check");
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /tracked\.ts: 1 edit/u);
  assert.doesNotMatch(result.stderr, /unexamined-symlink/u);
  assert.equal(git(cwd, "status", "--porcelain"), "");
});

await test("the migrated Projects provider keeps strict types and the real E1.2 lifetime", { timeout: 60_000 }, t => {
  const cwd = outside(t);
  const projects = join(workspace, "tests", "qualification", "consumer-fixtures", "projects-history");
  cpSync(join(projects, "src"), join(cwd, "src"), { recursive: true });
  const rootTests = join(cwd, "tests", "roots");
  mkdirSync(rootTests, { recursive: true });
  for (const name of ["projects-roots.test.ts", "projects-ownership.test.ts", "projects-admission-types.ts"]) {
    cpSync(join(projects, "tests", "roots", name), join(rootTests, name));
  }
  const modulePath = join("src", "features", "store-file", "composition", "project-store-file.module.ts");
  const file = join(cwd, modulePath);
  const modern = readFileSync(file, "utf8");
  const start = "    async (_dependencies, { resources }) => {";
  const end = "    },\n    scoped,\n";
  assert.equal(modern.split(start).length, 2);
  assert.equal(modern.split(end).length, 2);
  const legacy = modern.replace(start, "    scoped(projectStoreFileDeclaration.implementationId, async (_dependencies, { resources }) => {")
    .replace(end, "    }),\n");
  writeFileSync(file, legacy);
  writeFileSync(join(cwd, ".gitignore"), "node_modules\n");
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "scope-migration-test", private: true, type: "module" }));
  writeFileSync(join(cwd, "tsconfig.json"), JSON.stringify({
    compilerOptions: { target: "ES2024", module: "NodeNext", strict: true, noEmit: true, skipLibCheck: false,
      exactOptionalPropertyTypes: true, noUncheckedIndexedAccess: true, allowImportingTsExtensions: true, types: ["node"] },
    include: ["src/**/*.ts", "tests/**/*.ts"],
  }));
  const dependencyRoot = join(cwd, "node_modules");
  mkdirSync(join(dependencyRoot, "@get-modular"), { recursive: true });
  mkdirSync(join(dependencyRoot, "@types"));
  for (const name of ["assembly", "core", "resources", "conformance"]) {
    symlinkSync(join(workspace, "packages", name), join(dependencyRoot, "@get-modular", name), "junction");
  }
  symlinkSync(join(workspace, "node_modules", "@types", "node"), join(dependencyRoot, "@types", "node"), "junction");
  commit(cwd, "retain old Projects scope call");
  assert.equal(migration(cwd, "--check").status, 1);
  const applied = migration(cwd, "--write");
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(readFileSync(file, "utf8"), modern.replace(end, "    }, scoped,\n"));
  assert.equal(git(cwd, "diff", "--name-only").trim(), modulePath.split("\\").join("/"));
  assert.equal(migration(cwd, "--check").status, 0);
  testAssemblyTypes({ directory: cwd, project: join(cwd, "tsconfig.json") });
  const runtime = run(process.execPath, cwd, ["--test", join(rootTests, "projects-roots.test.ts"), join(rootTests, "projects-ownership.test.ts")]);
  assert.equal(runtime.status, 0, runtime.stdout + runtime.stderr);
  assert.match(runtime.stdout, /cancelling a file attempt retains its acquired store until the factory settles/u);
  assert.match(runtime.stdout, /closing two borrowing runs leaves their single external file owner untouched/u);
});
