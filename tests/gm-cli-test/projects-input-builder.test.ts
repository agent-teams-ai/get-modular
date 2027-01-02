import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, appendFile, cp, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";


const sourceBuilder = resolve(import.meta.dirname, "../qualification/gm-cli-package/projects-input.ts");
const sourceFixture = resolve(import.meta.dirname, "../qualification/gm-cli-package/projects-input");
const project = "tests/qualification/consumer-fixtures/projects-history/src";
const seedFile = "features/projects/adapters/outbound/store-memory/create-memory-project-store.ts";
const bridgeFile = "features/projects/composition/store-file-adapter.ts";
const names = ["assembly", "conformance", "core", "resources"] as const;
const digest = (value: Uint8Array, algorithm: "sha256" | "sha512") => createHash(algorithm).update(value).digest(algorithm === "sha256" ? "hex" : "base64");

function isolatedGitEnv(template: string, hooks: string, incoming: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  // Synthetic Git only: ignore inherited repository redirects, config and templates.
  const env = Object.fromEntries(Object.entries(incoming).filter(([key]) => !/^GIT_/iu.test(key)));
  const name = incoming.TEST_FIXTURE_GIT_NAME ?? "Fixture";
  const email = incoming.TEST_FIXTURE_GIT_EMAIL ?? "fixture@example.invalid";
  const gitconfig = join(template, "empty.gitconfig");
  return { ...env, NODE_OPTIONS: "", NODE_PATH: "", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: gitconfig,
    GIT_CONFIG_SYSTEM: gitconfig, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: hooks,
    GIT_TEMPLATE_DIR: template, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email };
}
function git(cwd: string, env: NodeJS.ProcessEnv, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, env, encoding: "utf8", timeout: 30_000 });
  assert.equal(result.status, 0, result.stderr); assert.equal(result.signal, null); return result.stdout.trim();
}
function invoke(tool: string, repo: string, head: string, archives: string, out: string, env: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, [tool, repo, head, archives, out], { encoding: "utf8", timeout: 30_000, env });
}
async function tree(root: string, base = ""): Promise<readonly { path: string; sha256: string }[]> {
  const rows: { path: string; sha256: string }[] = [];
  for (const entry of (await readdir(join(root, base), { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const path = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) rows.push(...await tree(root, path));
    else { assert.ok(entry.isFile()); rows.push({ path, sha256: digest(await readFile(join(root, path)), "sha256") }); }
  }
  return rows;
}
async function absent(path: string) { await assert.rejects(access(path), { code: "ENOENT" }); }
async function write(path: string, text: string) { await mkdir(resolve(path, ".."), { recursive: true }); await writeFile(path, text); }

async function makeRepository(root: string, env: NodeJS.ProcessEnv, name = "repository", badSeed = false) {
  const repo = join(root, name);
  await mkdir(repo); git(repo, env, "init", "-q");
  await write(join(repo, project, seedFile), badSeed ? "// no supported seed\n" : 'projectId: "p1", name: "Alpha", revision: 1, history: Object.freeze([]),\n');
  await write(join(repo, project, bridgeFile), 'export { openFileProjectStore } from "../adapter.ts";\n');
  for (const role of ["AUTHOR", "COMMITTER"] as const) {
    assert.ok(git(repo, env, "var", `GIT_${role}_IDENT`).startsWith(`${env[`GIT_${role}_NAME`]} <${env[`GIT_${role}_EMAIL`]}> `));
  }
  git(repo, env, "add", project); git(repo, env, "commit", "-qm", "test: synthetic fixture");
  return { repo, head: git(repo, env, "rev-parse", "HEAD") };
}

// Tiny inert bytes exercise the cohort gate; these are not package archives and are never installed.
async function prepareTool(root: string) {
  const toolRoot = join(root, "tool"), fixture = join(toolRoot, "projects-input"), archives = join(root, "archives");
  await mkdir(toolRoot); await cp(sourceBuilder, join(toolRoot, "projects-input.ts"));
  await cp(sourceFixture, fixture, { recursive: true }); await mkdir(archives);
  const lockPath = join(fixture, "package-lock.json");
  const lock = JSON.parse(await readFile(lockPath, "utf8")) as { packages: Record<string, { version: string; resolved: string; integrity: string }> };
  const cohort: { version: number; provenance: string; sources: Record<string, { commit: string; tree: string }>; archives: Record<string, { file: string; version: string; sha256: string; integrity: string }> } =
    { version: 1, provenance: "source-commit-verified", sources: { "get-modular": { commit: "1".repeat(40), tree: "2".repeat(40) } }, archives: {} };
  for (const name of names) {
    const entry = lock.packages[`node_modules/@get-modular/${name}`]!;
    const file = entry.resolved.replace("file:archives/", ""); const bytes = Buffer.from(`inert TEST ${name}\n`);
    await writeFile(join(archives, file), bytes); entry.integrity = `sha512-${digest(bytes, "sha512")}`;
    cohort.archives[name] = { file, version: entry.version, sha256: digest(bytes, "sha256"), integrity: entry.integrity };
  }
  await writeFile(lockPath, JSON.stringify(lock, null, 2) + "\n");
  await writeFile(join(fixture, "cohort.json"), JSON.stringify(cohort, null, 2) + "\n");
  return { tool: join(toolRoot, "projects-input.ts"), fixture, archives };
}

void test("Projects input builder rejects substituted inputs and keeps partial outputs unaccepted", { timeout: 120_000 }, async t => {
  const root = await realpath(await mkdtemp(join(await realpath(tmpdir()), "gm-projects-input-TEST-")));
  try {
    const template = join(root, "empty-template"), hooks = join(root, "empty-hooks");
    await mkdir(template); await mkdir(hooks); await writeFile(join(template, "empty.gitconfig"), "");
    const env = isolatedGitEnv(template, hooks);
    const { tool, fixture, archives } = await prepareTool(root);
    const { repo, head } = await makeRepository(root, env);
    await t.test("deterministic output and an existing destination", async () => {
      const a = join(root, "a"), b = join(root, "b");
      for (const out of [a, b]) { const r = invoke(tool, repo, head, archives, out, env); assert.equal(r.status, 0, r.stderr); }
      assert.deepEqual(await tree(a), await tree(b));
      const existing = join(root, "existing"); await mkdir(existing); await writeFile(join(existing, "sentinel"), "keep");
      const r = invoke(tool, repo, head, archives, existing, env); assert.equal(r.status, 2); assert.match(r.stderr, /EEXIST/u);
      assert.equal(await readFile(join(existing, "sentinel"), "utf8"), "keep"); await absent(join(existing, "receipt.json"));
    });
    await t.test("wrong full HEAD refuses before output", async () => {
      const out = join(root, "wrong-head"); const r = invoke(tool, repo, "0".repeat(40), archives, out, env);
      assert.equal(r.status, 2); assert.match(r.stderr, /^projects-input\.head-mismatch\s*$/u); await absent(out);
    });
    await t.test("hidden changed tracked blob refuses despite clean status", async () => {
      const rel = `${project}/${seedFile}`; git(repo, env, "update-index", "--assume-unchanged", rel);
      try {
        await appendFile(join(repo, rel), "// changed\n"); assert.equal(git(repo, env, "status", "--porcelain", "--", project), "");
        const out = join(root, "hidden"); const r = invoke(tool, repo, head, archives, out, env);
        assert.equal(r.status, 2); assert.match(r.stderr, /projects-input\.git-blob-mismatch/u); await absent(out);
      } finally { git(repo, env, "update-index", "--no-assume-unchanged", rel); git(repo, env, "restore", "--", rel); }
      assert.equal(git(repo, env, "status", "--porcelain", "--", project), "");
    });
    await t.test("matched forged lock and archive cannot replace the fixed cohort", async () => {
      const file = "get-modular-assembly-0.9.0.tgz", archive = join(archives, file), lockPath = join(fixture, "package-lock.json");
      const originalArchive = await readFile(archive), originalLock = await readFile(lockPath);
      try {
        const forged = Buffer.concat([originalArchive, Buffer.from("altered")]); await writeFile(archive, forged);
        const lock = JSON.parse(originalLock.toString("utf8")) as { packages: Record<string, { integrity: string }> };
        lock.packages["node_modules/@get-modular/assembly"]!.integrity = `sha512-${digest(forged, "sha512")}`;
        await writeFile(lockPath, JSON.stringify(lock, null, 2) + "\n");
        const out = join(root, "forged"); const r = invoke(tool, repo, head, archives, out, env);
        assert.equal(r.status, 2); assert.match(r.stderr, /^projects-input\.cohort-mismatch:assembly\s*$/u); await absent(out);
      } finally { await writeFile(archive, originalArchive); await writeFile(lockPath, originalLock); }
    });
    await t.test("cohort without a verified source commit refuses before output", async () => {
      const cohortPath = join(fixture, "cohort.json"), originalCohort = await readFile(cohortPath);
      try {
        const cohort = JSON.parse(originalCohort.toString("utf8")) as { provenance: string };
        cohort.provenance = "unverified"; await writeFile(cohortPath, JSON.stringify(cohort, null, 2) + "\n");
        const out = join(root, "unverified"); const r = invoke(tool, repo, head, archives, out, env);
        assert.equal(r.status, 2); assert.match(r.stderr, /^projects-input\.cohort-invalid\s*$/u); await absent(out);
      } finally { await writeFile(cohortPath, originalCohort); }
    });
    await t.test("failure after destination creation never writes a receipt", async () => {
      const invalid = await makeRepository(root, env, "bad-seed", true); const out = join(root, "partial");
      const r = invoke(tool, invalid.repo, invalid.head, archives, out, env); assert.equal(r.status, 2);
      assert.match(r.stderr, /^projects-input\.unexpected-source\s*$/u); await access(out); await absent(join(out, "receipt.json"));
    });
    await t.test("poisoned Git redirects, config and hooks do not escape the fixture", async () => {
      const victim = join(root, "victim"), poisonHooks = join(root, "poison-hooks"), poisonTemplate = join(root, "poison-template");
      await mkdir(victim); await mkdir(poisonHooks); await mkdir(join(poisonTemplate, "hooks"), { recursive: true });
      git(victim, env, "init", "-q");
      await writeFile(join(victim, "sentinel"), "keep");
      const hook = '#!/bin/sh\nprintf poisoned > "$POISON_MARKER"\n';
      await writeFile(join(poisonHooks, "pre-commit"), hook, { mode: 0o755 });
      await writeFile(join(poisonTemplate, "hooks", "pre-commit"), hook, { mode: 0o755 });
      const config = join(root, "poison.gitconfig"), marker = join(root, "hook-ran"), index = join(root, "poison-index");
      await writeFile(config, `[core]\n\thooksPath = ${poisonHooks}\n`);
      const before = await tree(victim);
      const poisoned = { ...process.env, POISON_MARKER: marker, GIT_DIR: join(victim, ".git"), GIT_WORK_TREE: victim,
        GIT_INDEX_FILE: index, GIT_OBJECT_DIRECTORY: join(victim, ".git", "objects"),
        GIT_ALTERNATE_OBJECT_DIRECTORIES: join(victim, ".git", "objects"), GIT_TEMPLATE_DIR: poisonTemplate,
        GIT_CONFIG_GLOBAL: config, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: poisonHooks };
      const isolated = isolatedGitEnv(template, hooks, poisoned);
      const other = await makeRepository(root, isolated, "poisoned-repository");
      const out = join(root, "poisoned-output"), r = invoke(tool, other.repo, other.head, archives, out, isolated);
      assert.equal(r.status, 0, r.stderr); await access(join(out, "receipt.json"));
      await absent(marker); await absent(index); assert.deepEqual(await tree(victim), before);
      assert.equal(await readFile(join(victim, "sentinel"), "utf8"), "keep");
      assert.equal(await readFile(join(poisonHooks, "pre-commit"), "utf8"), hook);
      assert.equal(await readFile(join(poisonTemplate, "hooks", "pre-commit"), "utf8"), hook);
    });
    await t.test("symlinked source ancestor refuses before output", async () => {
      const parent = join(repo, "tests/qualification"), real = join(repo, "tests/qualification-real");
      await rename(parent, real); await symlink(real, parent, process.platform === "win32" ? "junction" : "dir");
      const out = join(root, "link"); const r = invoke(tool, repo, head, archives, out, env);
      assert.equal(r.status, 2); assert.match(r.stderr, /^projects-input\.source-ancestor-link:tests\/qualification\s*$/u); await absent(out);
    });
  } finally { await rm(root, { recursive: true, force: true }); }
});
