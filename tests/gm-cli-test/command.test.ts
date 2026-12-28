import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import process from "node:process";
import test from "node:test";
import { createProcessExecutor } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";
import { runCommand } from "../../architecture/tooling/gm-cli-test/command.ts";

const entry = resolve(import.meta.dirname, "../../architecture/tooling/gm-cli-test/run.ts");
const executor = createProcessExecutor(createNodeProcessAdapter());

async function run(cwd: string, ...args: string[]) {
  const result = await executor.run({
    command: process.execPath,
    args: [entry, ...args],
    cwd,
    timeoutMs: 15_000,
    maxCaptureBytesTotal: 64 * 1024,
    strictUtf8: true,
  });
  assert.equal(result.signal, null);
  assert.equal(result.stderr, "");
  return result;
}

function json(stdout: string): unknown {
  assert.equal(stdout.split("\n").length, 2);
  assert.equal(stdout.at(-1), "\n");
  return JSON.parse(stdout);
}

async function fixture(testContext: { after(fn: () => Promise<void>): void }): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "get-modular-cli-test-"));
  testContext.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test("doctor reads the selected manifest as data and reports exactly the check it performed", async t => {
  const root = await fixture(t);
  const selected = join(root, "selected owner");
  const sibling = join(root, "neighbor");
  await mkdir(selected);
  await mkdir(sibling);
  const manifest = '{"name":"private-input","main":"poison.mjs","scripts":{"test":"echo source-only-secret"}}\n';
  const lock = '{ "preserve": "these bytes" }\n';
  const poison = 'throw new Error("must not execute the project");\n';
  await writeFile(join(root, "package.json"), "intentionally invalid root");
  await writeFile(join(sibling, "package.json"), "intentionally invalid neighbor");
  await writeFile(join(selected, "package.json"), manifest);
  await writeFile(join(selected, "package-lock.json"), lock);
  await writeFile(join(selected, "poison.mjs"), poison);

  const text = await run(root, "doctor", "--project", "selected owner");
  assert.equal(text.exitCode, 0);
  assert.equal(text.stdout, "Review installed dependencies separately.\nChecked: project-manifest\n");

  const expected = {
    version: 1, command: "doctor", status: "ok",
    checks: ["project-manifest"], issues: [], data: { scope: ["project-manifest"] },
  };
  for (const current of [
    await run(root, "doctor", "--json", "--project", "selected owner"),
    await run(root, "doctor", "--project", selected, "--json"),
    await run(selected, "doctor", "--json"),
  ]) {
    assert.equal(current.exitCode, 0);
    assert.deepEqual(json(current.stdout), expected);
  }
  assert.deepEqual((await readdir(selected)).sort(), ["package-lock.json", "package.json", "poison.mjs"]);
  assert.equal(await readFile(join(selected, "package.json"), "utf8"), manifest);
  assert.equal(await readFile(join(selected, "package-lock.json"), "utf8"), lock);
  assert.equal(await readFile(join(selected, "poison.mjs"), "utf8"), poison);
});

test("help and usage stay ahead of any project read and expose only implemented operations", async t => {
  const root = await fixture(t);
  const unknown = await run(root, "unknown-command-secret", "--json");
  assert.equal(unknown.exitCode, 64);
  assert.deepEqual(json(unknown.stdout), {
    version: 1, command: null, status: "usage", checks: [],
    issues: [{ code: "usage.unknown-command" }],
  });

  const help = await run(root, "doctor", "--project", "absent", "--help", "--json");
  assert.equal(help.exitCode, 0);
  assert.deepEqual(json(help.stdout), {
    version: 1, command: "help", status: "ok", checks: [], issues: [],
    data: { usage: "Usage: gm doctor [--project <dir>] [--json] [--help]", commands: ["doctor"] },
  });

  const uncalled = async () => assert.fail("argument handling attempted to read the project");
  for (const args of [
    ["doctor", "--project", "--json"],
    ["doctor", "--project", ""],
    ["doctor", "--json", "--json"],
    ["doctor", "--help", "--not-supported"],
    ["--project", "absent"],
    ["--json"],
  ]) {
    const result = await runCommand(args, root, uncalled);
    assert.equal(result.exitCode, 64);
  }
  assert.equal((await runCommand(["--help"], root, uncalled)).exitCode, 0);
  assert.deepEqual(await readdir(root), []);
});

test("missing, invalid and unreadable manifests have separate outcomes without raw errors", async t => {
  const root = await fixture(t);
  const path = join(root, "package.json");
  const missing = await run(root, "doctor", "--json");
  assert.equal(missing.exitCode, 1);
  assert.deepEqual(json(missing.stdout), {
    version: 1, command: "doctor", status: "failed", checks: ["project-manifest"],
    issues: [{ code: "manifest.missing", path: "package.json" }],
  });

  await writeFile(path, "source-only-secret");
  const invalid = await run(root, "doctor", "--json");
  assert.equal(invalid.exitCode, 1);
  assert.deepEqual(json(invalid.stdout), {
    version: 1, command: "doctor", status: "failed", checks: ["project-manifest"],
    issues: [{ code: "manifest.invalid-json", path: "package.json" }],
  });
  const invalidText = await run(root, "doctor");
  assert.equal(invalidText.exitCode, 1);
  assert.equal(invalidText.stdout, "Fix package.json in the selected project and retry.\nmanifest.invalid-json package.json\n");
  await writeFile(path, "[]");
  const shape = await run(root, "doctor");
  assert.equal(shape.exitCode, 1);
  assert.match(shape.stdout, /manifest\.not-object package\.json/u);

  await rm(path);
  await mkdir(path);
  const unreadable = await run(root, "doctor", "--json");
  assert.equal(unreadable.exitCode, 2);
  assert.deepEqual(json(unreadable.stdout), {
    version: 1, command: "doctor", status: "incomplete", checks: [],
    issues: [{ code: "manifest.unreadable", path: "package.json" }],
  });
});

test("incomplete outranks a proven violation and preserves both in code order", async t => {
  const root = await fixture(t);
  const visited: string[] = [];
  const result = await runCommand(["doctor", "--project", "selected", "--json"], root, async project => {
    visited.push(project);
    return {
      checks: ["a-check"],
      findings: [
        { status: "failed", issue: { code: "b.violation", path: "package.json", details: { actual: 0 } } },
        { status: "incomplete", issue: { code: "a.coverage", subject: "scope" } },
      ],
    };
  });
  assert.equal(result.exitCode, 2);
  assert.deepEqual(visited, [join(root, "selected")]);
  assert.ok(visited.every(isAbsolute));
  assert.deepEqual(json(result.stdout), {
    version: 1, command: "doctor", status: "incomplete", checks: ["a-check"],
    issues: [
      { code: "a.coverage", subject: "scope" },
      { code: "b.violation", path: "package.json", details: { actual: 0 } },
    ],
  });
});
