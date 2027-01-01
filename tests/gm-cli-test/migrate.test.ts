import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { pathToFileURL } from "node:url";

const entry = resolve(import.meta.dirname, "../../architecture/tooling/gm-cli-test/run.ts");
const moduleUrl = pathToFileURL(resolve(import.meta.dirname, "../../architecture/tooling/gm-cli-test/features/migration/migrate.ts")).href;
const hooks = join(realpathSync(tmpdir()), "get-modular-migrate-hooks");

const automatic = [
  'import { declareModule, implement } from "@get-modular/assembly";',
  'import { scoped } from "@get-modular/resources";',
  "export const declaration = declareModule({",
  '  moduleId: "synthetic/value", implementationId: "synthetic/value/default",',
  '  owner: { authority: "synthetic", path: ["value"] }, provides: [], slots: [],',
  "});",
  "// USER EDIT: keep the chosen label exactly as written.",
  'export const authoredLabel = "owner choice: caf\u00e9";',
  "export const value = implement<{}>()(declaration, scoped(declaration.implementationId, async () => ({",
  "  instance: { label: authoredLabel }, capabilities: {},",
  "})));",
  "",
].join("\n");
const migrated = automatic.replace(
  "scoped(declaration.implementationId, async () => ({\n  instance: { label: authoredLabel }, capabilities: {},\n}))",
  "async () => ({\n  instance: { label: authoredLabel }, capabilities: {},\n}), scoped",
);
const manual = automatic.replace("declaration.implementationId", '"historic-label"');

function run(cwd: string, args: readonly string[]) {
  return spawnSync(process.execPath, [entry, ...args], { cwd, encoding: "utf8", timeout: 60_000 });
}

function git(cwd: string, ...args: string[]): void {
  mkdirSync(hooks, { recursive: true });
  const result = spawnSync("git", ["-c", `core.hooksPath=${hooks}`, "-c", "user.name=fixture",
    "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
}

const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

function project(t: TestContext): string {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "get-modular-migrate-"));
  t.after(() => { rmSync(root, { recursive: true, force: true }); });
  const cwd = join(root, "synthetic consumer");
  mkdirSync(cwd);
  git(cwd, "init", "-q");
  writeFileSync(join(cwd, "value.ts"), automatic);
  writeFileSync(join(cwd, "unrelated.txt"), "owner note\n");
  writeFileSync(join(cwd, "data.json"), '{"name":"Beta","revision":2}\n');
  return cwd;
}

function commit(cwd: string, message: string): void {
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", message);
}

function list(cwd: string): string[] {
  return readdirSync(cwd).filter(name => name !== ".git").sort();
}

test("preview reports the planned edit without touching the project", async t => {
  const cwd = project(t);
  commit(cwd, "baseline");
  const preview = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--json"]);
  assert.equal(preview.status, 0);
  assert.equal(preview.stderr, "");
  assert.deepEqual(JSON.parse(preview.stdout), {
    version: 1, command: "migrate", status: "ok", checks: ["source-analysis"], issues: [],
    data: { pair: "0.8-0.9", mode: "dry", files: [{ path: "value.ts", edits: 1 }], manual: [], unparsed: [] },
  });
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), automatic);
  assert.deepEqual(list(cwd), ["data.json", "unrelated.txt", "value.ts"]);

  const check = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--check"]);
  assert.equal(check.status, 1);
  assert.match(check.stdout, /1 file would change/u);
  assert.match(check.stdout, /migrate\.drift/u);
});

test("write, zero-diff check and repeat leave the user edit and unrelated files intact", async t => {
  const cwd = project(t);
  commit(cwd, "baseline");
  const write = run(cwd, ["migrate", "0.8-0.9", "--project", "."]);
  assert.equal(write.status, 0, write.stderr);

  const applied = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--write"]);
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), migrated);
  assert.match(readFileSync(join(cwd, "value.ts"), "utf8"), /USER EDIT/u);
  assert.equal(readFileSync(join(cwd, "unrelated.txt"), "utf8"), "owner note\n");
  assert.equal(readFileSync(join(cwd, "data.json"), "utf8"), '{"name":"Beta","revision":2}\n');
  assert.deepEqual(list(cwd), ["data.json", "unrelated.txt", "value.ts"]);

  const clean = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--check"]);
  assert.equal(clean.status, 0);
  assert.match(clean.stdout, /0 files would change/u);

  const repeat = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--write", "--json"]);
  assert.equal(repeat.status, 0, repeat.stderr);
  const repeatData = JSON.parse(repeat.stdout) as { data: { written: string[]; files: unknown[] } };
  assert.deepEqual(repeatData.data.written, []);
  assert.deepEqual(repeatData.data.files, []);
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), migrated);
  assert.deepEqual(list(cwd), ["data.json", "unrelated.txt", "value.ts"]);
});

test("manual work blocks the write before any file changes", async t => {
  const cwd = project(t);
  writeFileSync(join(cwd, "manual.ts"), manual);
  commit(cwd, "mixed baseline");
  const before = new Map(list(cwd).map(name => [name, sha(readFileSync(join(cwd, name), "utf8"))]));
  const write = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--write", "--json"]);
  assert.equal(write.status, 1);
  const report = JSON.parse(write.stdout) as { issues: { code: string; path?: string }[] };
  assert.deepEqual(report.issues.map(issue => issue.code), ["migrate.manual-work"]);
  assert.equal(report.issues[0]?.path, "manual.ts");
  for (const [name, digest] of before) assert.equal(sha(readFileSync(join(cwd, name), "utf8")), digest, name);
  assert.deepEqual(list(cwd), [...before.keys()]);
});

test("a source that does not parse returns incomplete without writing", async t => {
  const cwd = project(t);
  writeFileSync(join(cwd, "broken.ts"), "export const = ;\n");
  commit(cwd, "broken baseline");
  const write = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--write", "--json"]);
  assert.equal(write.status, 2);
  const report = JSON.parse(write.stdout) as { status: string; issues: { code: string; path?: string }[] };
  assert.equal(report.status, "incomplete");
  assert.ok(report.issues.some(issue => issue.code === "migrate.parse-error" && issue.path === "broken.ts"));
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), automatic);
  assert.deepEqual(list(cwd), ["broken.ts", "data.json", "unrelated.txt", "value.ts"]);
});

test("an interrupted write is restored from the journal and readable again", async t => {
  const cwd = project(t);
  writeFileSync(join(cwd, "value2.ts"), automatic.replaceAll("value", "second").replace("authoredLabel", "secondLabel"));
  commit(cwd, "baseline");
  const crash = join(dirname(cwd), "crash.mjs");
  writeFileSync(crash, [
    `import { migrateProject } from ${JSON.stringify(moduleUrl)};`,
    `await migrateProject(${JSON.stringify(cwd)}, { kind: "migrate", pair: "0.8-0.9", directory: ${JSON.stringify(cwd)}, mode: "write" },`,
    `  { beforeCommit: async path => { if (path === "value2.ts") process.kill(process.pid, "SIGKILL"); } });`,
    "",
  ].join("\n"));
  assertCrashed(spawnSync(process.execPath, [crash], { cwd, encoding: "utf8", timeout: 60_000 }));
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), migrated);
  assert.equal(readFileSync(join(cwd, "value2.ts"), "utf8"), automatic.replaceAll("value", "second").replace("authoredLabel", "secondLabel"));
  assert.ok(list(cwd).includes(".gm-migrate"));

  const pending = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--write"]);
  assert.equal(pending.status, 2);
  assert.match(pending.stdout, /migrate.recovery-pending/u);

  const recovered = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--recover", "--json"]);
  assert.equal(recovered.status, 0, recovered.stdout);
  const data = JSON.parse(recovered.stdout) as { data: { restored: string[]; alreadyOriginal: string[]; journal: string } };
  assert.deepEqual(data.data.restored, ["value.ts"]);
  assert.deepEqual(data.data.alreadyOriginal, ["value2.ts"]);
  assert.equal(data.data.journal, "removed");
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), automatic);
  assert.equal(readFileSync(join(cwd, "value2.ts"), "utf8"), automatic.replaceAll("value", "second").replace("authoredLabel", "secondLabel"));
  assert.deepEqual(list(cwd), ["data.json", "unrelated.txt", "value.ts", "value2.ts"]);
  assert.equal(spawnSync("git", ["-C", cwd, "status", "--porcelain"], { encoding: "utf8" }).stdout, "");

  const applied = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--write"]);
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), migrated);
});

test("recovery refuses a newer owner edit and keeps the journal", async t => {
  const cwd = project(t);
  commit(cwd, "baseline");
  const crash = join(dirname(cwd), "crash.mjs");
  writeFileSync(crash, [
    `import { migrateProject } from ${JSON.stringify(moduleUrl)};`,
    `await migrateProject(${JSON.stringify(cwd)}, { kind: "migrate", pair: "0.8-0.9", directory: ${JSON.stringify(cwd)}, mode: "write" },`,
    `  { beforeCommit: async () => process.kill(process.pid, "SIGKILL") });`,
    "",
  ].join("\n"));
  assertCrashed(spawnSync(process.execPath, [crash], { cwd, encoding: "utf8", timeout: 60_000 }));
  writeFileSync(join(cwd, "value.ts"), "export const owner = 1;\n");
  const conflict = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--recover", "--json"]);
  assert.equal(conflict.status, 2);
  const report = JSON.parse(conflict.stdout) as { issues: { code: string; path?: string }[] };
  assert.ok(report.issues.some(issue => issue.code === "migrate.recovery-conflict" && issue.path === "value.ts"));
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), "export const owner = 1;\n");
  assert.ok(list(cwd).includes(".gm-migrate"));

  const none = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--recover"]);
  assert.equal(none.status, 2);
  assert.match(none.stdout, /migrate.recovery-conflict/u);
});

test("recovery without a journal and unsupported arguments stay separate", async t => {
  const cwd = project(t);
  commit(cwd, "baseline");
  const missing = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--recover", "--json"]);
  assert.equal(missing.status, 2);
  assert.deepEqual((JSON.parse(missing.stdout) as { issues: { code: string }[] }).issues.map(issue => issue.code),
    ["migrate.no-journal"]);

  for (const args of [
    ["migrate"], ["migrate", "0.7-0.8"], ["migrate", "0.8-0.9", "--write", "--check"],
    ["migrate", "0.8-0.9", "--allow-dirty"], ["migrate", "0.8-0.9", "--project"],
  ]) {
    const usage = run(cwd, args);
    assert.equal(usage.status, 64, args.join(" "));
  }
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), automatic);
});

test("an untracked or dirty project refuses the write and names the obstacle", async t => {
  const cwd = project(t);
  commit(cwd, "baseline");
  writeFileSync(join(cwd, "unrelated.txt"), "changed\n");
  const dirty = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--write", "--json"]);
  assert.equal(dirty.status, 2);
  assert.deepEqual((JSON.parse(dirty.stdout) as { issues: { code: string }[] }).issues.map(issue => issue.code),
    ["migrate.clean-tree-required"]);

  writeFileSync(join(cwd, "unrelated.txt"), "owner note\n");
  git(cwd, "rm", "--cached", "-q", "value.ts");
  writeFileSync(join(cwd, ".gitignore"), "value.ts\n");
  git(cwd, "add", ".gitignore");
  git(cwd, "commit", "-q", "-m", "ignored source");
  const untracked = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--write", "--json"]);
  assert.equal(untracked.status, 2);
  assert.deepEqual((JSON.parse(untracked.stdout) as { issues: { code: string }[] }).issues.map(issue => issue.code),
    ["migrate.untracked-source"]);
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), automatic);
});

const secondSource = automatic.replaceAll("value", "second").replace("authoredLabel", "secondLabel");

function assertCrashed(result: ReturnType<typeof spawnSync>): void {
  // Windows has no SIGKILL signal report; the non-zero status still means the runner died mid-write.
  assert.ok(result.signal === "SIGKILL" || (result.signal === null && result.status !== 0),
    `expected a forced termination, got signal=${String(result.signal)} status=${String(result.status)} ${String(result.stderr)}`);
}

function crashRunner(cwd: string, body: string): string {
  const path = join(dirname(cwd), "crash.mjs");
  writeFileSync(path, [
    `import { migrateProject } from ${JSON.stringify(moduleUrl)};`,
    `const request = { kind: "migrate", pair: "0.8-0.9", directory: ${JSON.stringify(cwd)}, mode: "write" };`,
    `await migrateProject(${JSON.stringify(cwd)}, request, { beforeCommit: ${body} });`,
    "",
  ].join("\n"));
  return path;
}

test("recovery refuses an unreadable target without replacing its bytes", async t => {
  const cwd = project(t);
  writeFileSync(join(cwd, "value2.ts"), secondSource);
  commit(cwd, "baseline");
  const crash = crashRunner(cwd, 'async path => { if (path === "value2.ts") process.kill(process.pid, "SIGKILL"); }');
  assertCrashed(spawnSync(process.execPath, [crash], { cwd, encoding: "utf8", timeout: 60_000 }));
  writeFileSync(join(cwd, "value.ts"), Buffer.from([0xff, 0xfe, 0x00, 0x01]));
  const conflict = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--recover", "--json"]);
  assert.equal(conflict.status, 2);
  const issues = (JSON.parse(conflict.stdout) as { issues: { code: string; path?: string }[] }).issues;
  assert.ok(issues.some(issue => issue.code === "migrate.recovery-conflict" && issue.path === "value.ts"));
  assert.deepEqual([...readFileSync(join(cwd, "value.ts"))], [0xff, 0xfe, 0x00, 0x01]);
  assert.ok(list(cwd).includes(".gm-migrate"));
});

test("a journal-less recovery directory from an unwritten run is cleaned, not wedged", async t => {
  const cwd = project(t);
  commit(cwd, "baseline");
  mkdirSync(join(cwd, ".gm-migrate"));
  writeFileSync(join(cwd, ".gm-migrate", "before-0"), automatic);
  const write = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--write"]);
  assert.equal(write.status, 2);
  assert.match(write.stdout, /migrate.recovery-pending/u);

  const recovered = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--recover", "--json"]);
  assert.equal(recovered.status, 0, recovered.stdout);
  assert.equal((JSON.parse(recovered.stdout) as { data: { journal: string } }).data.journal, "removed");
  assert.deepEqual(list(cwd), ["data.json", "unrelated.txt", "value.ts"]);
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), automatic);

  const applied = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--write"]);
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), migrated);
});

test("a crash before the first commit still records and removes the write stage", async t => {
  const cwd = project(t);
  commit(cwd, "baseline");
  const crash = crashRunner(cwd, 'async () => process.kill(process.pid, "SIGKILL")');
  assertCrashed(spawnSync(process.execPath, [crash], { cwd, encoding: "utf8", timeout: 60_000 }));
  const entries = list(cwd);
  const stages = entries.filter(name => name.startsWith(".gm-add-"));
  assert.equal(stages.length, 1);
  const journal = JSON.parse(readFileSync(join(cwd, ".gm-migrate", "journal.json"), "utf8")) as { stage?: string };
  assert.equal(journal.stage, stages[0]);
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), automatic);

  const recovered = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--recover", "--json"]);
  assert.equal(recovered.status, 0, recovered.stdout);
  assert.deepEqual((JSON.parse(recovered.stdout) as { data: { alreadyOriginal: string[] } }).data.alreadyOriginal, ["value.ts"]);
  assert.deepEqual(list(cwd), ["data.json", "unrelated.txt", "value.ts"]);
  assert.equal(spawnSync("git", ["-C", cwd, "status", "--porcelain"], { encoding: "utf8" }).stdout, "");
});

test("recovery restores the original file mode", { skip: process.platform === "win32" }, async t => {
  const cwd = project(t);
  writeFileSync(join(cwd, "value2.ts"), secondSource);
  chmodSync(join(cwd, "value.ts"), 0o755);
  commit(cwd, "baseline");
  const crash = crashRunner(cwd, 'async path => { if (path === "value2.ts") process.kill(process.pid, "SIGKILL"); }');
  assertCrashed(spawnSync(process.execPath, [crash], { cwd, encoding: "utf8", timeout: 60_000 }));
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), migrated);
  assert.equal(statSync(join(cwd, "value.ts")).mode & 0o777, 0o755);

  const recovered = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--recover", "--json"]);
  assert.equal(recovered.status, 0, recovered.stdout);
  assert.equal(statSync(join(cwd, "value.ts")).mode & 0o777, 0o755);
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), automatic);
});

test("malformed journals keep their reason instead of being guessed", async t => {
  const cwd = project(t);
  commit(cwd, "baseline");
  const journalDirectory = join(cwd, ".gm-migrate");
  mkdirSync(journalDirectory);
  writeFileSync(join(journalDirectory, "journal.json"), "{ not json");
  const unreadable = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--recover", "--json"]);
  assert.equal(unreadable.status, 2);
  assert.deepEqual((JSON.parse(unreadable.stdout) as { issues: { code: string }[] }).issues.map(issue => issue.code),
    ["migrate.journal-unreadable"]);

  writeFileSync(join(journalDirectory, "journal.json"), JSON.stringify({ version: 9, pair: "0.8-0.9", files: [] }));
  const unsupported = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--recover", "--json"]);
  assert.equal(unsupported.status, 2);
  assert.deepEqual((JSON.parse(unsupported.stdout) as { issues: { code: string }[] }).issues.map(issue => issue.code),
    ["migrate.journal-unsupported"]);

  writeFileSync(join(journalDirectory, "journal.json"), JSON.stringify({ version: 1, pair: "0.7-0.8", files: [] }));
  const pair = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--recover", "--json"]);
  assert.equal(pair.status, 2);
  assert.deepEqual((JSON.parse(pair.stdout) as { issues: { code: string }[] }).issues.map(issue => issue.code),
    ["migrate.journal-pair-mismatch"]);

  writeFileSync(join(journalDirectory, "before-0"), "tampered");
  writeFileSync(join(journalDirectory, "journal.json"), JSON.stringify({
    version: 1, pair: "0.8-0.9",
    files: [{ path: "value.ts", before: sha(automatic), after: sha(migrated), backup: "before-0" }],
  }));
  const tampered = run(cwd, ["migrate", "0.8-0.9", "--project", ".", "--recover", "--json"]);
  assert.equal(tampered.status, 2);
  assert.deepEqual((JSON.parse(tampered.stdout) as { issues: { code: string }[] }).issues.map(issue => issue.code),
    ["migrate.journal-backup-mismatch"]);
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), automatic);
});

test("a commit-time drift rolls back the applied file and keeps the journal", async t => {
  const cwd = project(t);
  writeFileSync(join(cwd, "value2.ts"), secondSource);
  commit(cwd, "baseline");
  const script = join(dirname(cwd), "drift.mjs");
  writeFileSync(script, [
    `import { migrateProject } from ${JSON.stringify(moduleUrl)};`,
    `import { readFileSync, writeFileSync } from "node:fs";`,
    `import { join } from "node:path";`,
    `const dir = ${JSON.stringify(cwd)};`,
    `const observation = await migrateProject(dir, { kind: "migrate", pair: "0.8-0.9", directory: dir, mode: "write" },`,
    `  { beforeCommit: async path => { if (path === "value2.ts") writeFileSync(join(dir, path), readFileSync(join(dir, path), "utf8") + "// owner change\\n"); } });`,
    `process.stdout.write(JSON.stringify(observation));`,
    "",
  ].join("\n"));
  const result = spawnSync(process.execPath, [script], { cwd, encoding: "utf8", timeout: 60_000 });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout) as { findings: { status: string; issue: { code: string } }[] };
  assert.ok(report.findings.some(item => item.status === "incomplete" && item.issue.code === "migrate.write-incomplete"));
  assert.equal(readFileSync(join(cwd, "value.ts"), "utf8"), automatic);
  assert.ok(list(cwd).includes(".gm-migrate"));
  assert.deepEqual(list(cwd).filter(name => name.startsWith(".gm-add-")), []);
});
