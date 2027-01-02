import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { initStarter } from "../dist/features/authoring/init.js";

const entry = resolve(import.meta.dirname, "../dist/run.js");

async function workspace(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), "gm-cli-public-foundation-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

function invoke(args, cwd) {
  return spawnSync(process.execPath, ["--experimental-import-meta-resolve", entry, ...args], {
    cwd, encoding: "utf8", timeout: 30_000,
  });
}

test("check --foundation reports an honest incomplete result and never loads the project's Foundation", async t => {
  const root = await workspace(t);
  const project = join(root, "starter");
  assert.deepEqual((await initStarter(project, true)).findings, []);
  // A look-alike installed inside the checked project must not be trusted.
  const lookalike = join(project, "node_modules/@agent-teams/engineering-foundation");
  await mkdir(lookalike, { recursive: true });
  await writeFile(join(lookalike, "package.json"), '{"name":"@agent-teams/engineering-foundation","version":"4.5.0"}\n');
  const foundation = invoke(["check", "--project", project, "--foundation", "--json"], root);
  assert.equal(foundation.status, 2, foundation.stderr);
  const report = JSON.parse(foundation.stdout);
  assert.equal(report.status, "incomplete");
  assert.deepEqual(report.issues.find(issue => issue.code.startsWith("foundation.")),
    { code: "foundation.package-missing", subject: "@agent-teams/engineering-foundation" });
  assert.deepEqual(report.data.foundation.skipped,
    ["source-coverage", "export-coverage", "fms.on-disk", "conformance.module-layout"]);
  assert.equal(report.data.coverage.foundation, "incomplete");
});

test("doctor reports a missing declared peer as a failed graph check", async t => {
  const root = await workspace(t);
  const project = join(root, "missing");
  await mkdir(project);
  await writeFile(join(project, "package.json"), JSON.stringify({
    name: "missing-peer-test", version: "1.0.0", type: "module", exports: "./index.mjs",
    peerDependencies: { "@get-modular/core": "0.9.0" },
  }) + "\n");
  await writeFile(join(project, "index.mjs"), "export {};\n");
  const result = invoke(["doctor", "--project", project, "--json"], root);
  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "failed");
  assert.ok(report.issues.some(issue => issue.code === "graph.dependency-missing" && issue.subject === "@get-modular/core"));
});

test("usage failures exit 64 and doctor on a plain project exits 0", async t => {
  const root = await workspace(t);
  const project = join(root, "plain");
  await mkdir(project);
  await writeFile(join(project, "package.json"), JSON.stringify({
    name: "plain-test", version: "1.0.0", type: "module", exports: "./index.mjs",
  }) + "\n");
  await writeFile(join(project, "index.mjs"), "export {};\n");
  const doctor = invoke(["doctor", "--project", project, "--json"], root);
  assert.equal(doctor.status, 0, doctor.stderr);
  assert.equal(JSON.parse(doctor.stdout).status, "ok");
  const usage = invoke(["--unknown-flag", "--json"], root);
  assert.equal(usage.status, 64);
  assert.equal(JSON.parse(usage.stdout).status, "usage");
});
