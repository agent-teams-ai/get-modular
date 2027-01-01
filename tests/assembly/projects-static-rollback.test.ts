import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import test from "node:test";
import { resolveNpmCli } from "../qualification/support/npm-cli.mjs";
import { assertInstalledModuleURL, installedModulesURL } from "../qualification/consumer-fixtures/projects-history/variants/static-rollback/paths.mjs";

const repository = resolve(import.meta.dirname, "../..");
const projects = join(repository, "tests/qualification/consumer-fixtures/projects-history");
const variant = join(projects, "variants/static-rollback");
const cache = process.env.GM_PROJECTS_ROLLBACK_NPM_CACHE;
const integrity = {
  old: {
    version: "0.8.0",
    core: "sha512-c2zLxvmvSAZPtHXbURkT4LNydqVY2YGRbcoF58hc2tvNe/JzH/6cVZbpO3XEQZXJ2z4W3eBPK9vpN8U9wmXMMQ==",
    assembly: "sha512-UJjGxv+sXY6BzKXm+ffGAFC9gBK1CehDKQwz24LeLthUdhKT6WkZCjRPj8/Gr8XbFVx83pxdhxNtAXAdN/G5DQ==",
  },
  new: {
    version: "0.9.0",
    core: "sha512-h2vQBCjA8qq9cg0NutO7+Yr5XCeV+8g7FV9x2NuCKasqwkazJVqZ5naw0PcywqUmxkCXenrygXCHIlkyFCN7pA==",
    assembly: "sha512-LFjMMV6NdCcH4VqWymINdGtPYXLhsDEByyoplhkIhoxnKDgoLNDdG1LhWvMO96foEbWkF3dOrFg0UKl0OtraFg==",
  },
} as const;
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

// npm ci reads these locked tarballs directly by integrity; registry metadata and
// unrelated cache content are not needed. Bound memory and verify before copying.
async function copyPinnedTarballs(source: string, destination: string): Promise<void> {
  const root = await realpath(source);
  for (const cohort of [integrity.old, integrity.new]) {
    for (const name of ["core", "assembly"] as const) {
      const expected = Buffer.from(cohort[name].slice("sha512-".length), "base64");
      const digest = expected.toString("hex");
      const suffix = join("_cacache", "content-v2", "sha512", digest.slice(0, 2), digest.slice(2, 4), digest.slice(4));
      const input = join(root, suffix);
      let target: string;
      try {
        const entry = await lstat(input);
        if (!entry.isFile()) throw new Error("test.pinned-cache-unsafe");
        target = await realpath(input);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("test.pinned-cache-missing", { cause: error });
        throw error;
      }
      const inside = relative(root, target);
      if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) throw new Error("test.pinned-cache-unsafe");
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of createReadStream(target)) {
        const part = Buffer.from(chunk);
        bytes += part.length;
        if (bytes > 8 * 1024 * 1024) throw new Error("test.pinned-cache-too-large");
        chunks.push(part);
      }
      const archive = Buffer.concat(chunks);
      if (!createHash("sha512").update(archive).digest().equals(expected)) throw new Error("test.pinned-cache-integrity");
      const output = join(destination, suffix);
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, archive, { flag: "wx" });
    }
  }
}

test("installed package containment uses portable file URLs", () => {
  assert.equal(installedModulesURL("C:\\test space\\old", true), "file:///C:/test%20space/old/node_modules/");
  assert.equal(installedModulesURL("/tmp/test space/old", false), "file:///tmp/test%20space/old/node_modules/");
  assert.doesNotThrow(() => assertInstalledModuleURL("C:\\test space\\old", "file:///C:/test%20space/old/node_modules/pkg/index.js", true));
  assert.doesNotThrow(() => assertInstalledModuleURL("/tmp/test space/old", "file:///tmp/test%20space/old/node_modules/pkg/index.js", false));
  assert.throws(() => assertInstalledModuleURL("C:\\test space\\old", "file:///C:/test%20space/old/node_modules-other/pkg/index.js", true),
    /test\.package-outside-installation/u);
  assert.throws(() => assertInstalledModuleURL("/tmp/test space/old", "file:///tmp/test%20space/old/node_modules-other/pkg/index.js", false),
    /test\.package-outside-installation/u);
  assert.throws(() => assertInstalledModuleURL("/tmp/test space/old", "file:///tmp/unrelated/pkg/index.js", false),
    /test\.package-outside-installation/u);
});

function run(args: readonly string[], cwd: string, npmCache: string): string {
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_PATH: "", NODE_OPTIONS: "", npm_config_cache: npmCache };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, args, { cwd, env, encoding: "utf8", timeout: 120_000, maxBuffer: 4 * 1024 * 1024 });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

test("installed static Projects switch 0.8 to 0.9 and back with one borrowed file owner", {
  skip: cache === undefined && "Set GM_PROJECTS_ROLLBACK_NPM_CACHE to a cache containing both pinned cohorts",
  timeout: 300_000,
}, async context => {
  assert.ok(cache);
  const root = await mkdtemp(join(tmpdir(), "gm-static-rollback-TEST-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const ownedCache = join(root, "npm-cache");
  await copyPinnedTarballs(resolve(cache), ownedCache);
  const npm = await resolveNpmCli();
  for (const label of ["old", "new"] as const) {
    const subject = join(root, "cohorts", label);
    await mkdir(subject, { recursive: true });
    const manifest = await readFile(join(variant, label, "package.json.fixture"));
    const lock = await readFile(join(variant, label, "package-lock.json"));
    const parsed = JSON.parse(lock.toString("utf8"));
    for (const name of ["core", "assembly"] as const) {
      const entry = parsed.packages[`node_modules/@get-modular/${name}`];
      assert.equal(entry.version, integrity[label].version);
      assert.equal(entry.integrity, integrity[label][name]);
    }
    await writeFile(join(subject, "package.json"), manifest);
    await writeFile(join(subject, "package-lock.json"), lock);
  }
  await cp(join(projects, "src"), join(root, "projects-src"), { recursive: true });
  for (const name of ["authority.mjs", "host.mjs", "paths.mjs", "run.mjs"]) await cp(join(variant, name), join(root, name));
  const output = run([join(root, "run.mjs"), npm], root, ownedCache);
  const report = JSON.parse(output.trim());
  assert.equal(report.writes, 1);
  assert.equal(report.ownerStillReadable, true);
  assert.equal(report.incompatibleWrites, 0);
  context.diagnostic(JSON.stringify({ oldLock: hash(await readFile(join(root, "cohorts/old/package-lock.json"))),
    newLock: hash(await readFile(join(root, "cohorts/new/package-lock.json"))), confirmed: report.confirmedSha256,
    processes: report.processes }));
});
