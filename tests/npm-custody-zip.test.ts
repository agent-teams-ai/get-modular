import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { appendFile, chmod, link, lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { extractActionsZip } from "../architecture/tooling/npm-release/custody-zip.ts";
import { limits } from "../architecture/tooling/npm-release/custody-transport.ts";
import type { RecoveryRun } from "./qualification/m3-custody-recovery.ts";

const environment = { PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C", TZ: "UTC" };
// TEST creator only. The production extraction path remains /usr/bin/unzip.
// The calling qualification must independently verify the pinned binary's origin.
function zipCreator(path: string | undefined, expected: string | undefined): string {
  if (path === undefined && expected === undefined) return "/usr/bin/zip";
  if (path === undefined || expected === undefined || !/^[a-f0-9]{64}$/u.test(expected)
    || !isAbsolute(path) || resolve(path) !== path) throw new Error("test.zip-creator-invalid-selection");
  try {
    const entry = lstatSync(path);
    if (!entry.isFile() || entry.isSymbolicLink() || entry.size < 1 || entry.size > 16 * 1024 * 1024
      || (entry.mode & 0o111) === 0 || realpathSync(path) !== path
      || createHash("sha256").update(readFileSync(path)).digest("hex") !== expected) {
      throw new Error("test.zip-creator-unverified");
    }
  } catch {
    throw new Error("test.zip-creator-unverified");
  }
  return path;
}
const selectedZip = () => zipCreator(process.env.GM_TEST_ZIP_PATH, process.env.GM_TEST_ZIP_SHA256);
const creator = selectedZip(); // Invalid explicit selection must fail, never skip.
const supported = process.platform === "linux" && existsSync("/usr/bin/unzip") && existsSync(creator);
const options = { skip: !supported && "fixed Linux system ZIP tools required" };

test("TEST ZIP creator defaults to system path and rejects unverified overrides before execution", async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "gm-zip-creator-")));
  try {
    const candidate = join(root, "zip"), marker = join(root, "executed");
    const bytes = Buffer.from("#!/bin/sh\nprintf x > executed\n");
    await writeFile(candidate, bytes, { mode: 0o700 });
    const hash = createHash("sha256").update(bytes).digest("hex");
    assert.equal(zipCreator(undefined, undefined), "/usr/bin/zip");
    if (process.platform === "win32") {
      // Windows does not preserve the requested POSIX execute mode on this fixture.
      assert.throws(() => zipCreator(candidate, hash), /test\.zip-creator-unverified/u);
    } else {
      assert.equal(zipCreator(candidate, hash), candidate);
      await chmod(candidate, 0o600);
      assert.throws(() => zipCreator(candidate, hash), /test\.zip-creator-unverified/u);
      await chmod(candidate, 0o700);
      assert.equal(zipCreator(candidate, hash), candidate);
    }
    assert.throws(() => zipCreator(candidate, undefined), /test\.zip-creator-invalid-selection/u);
    assert.throws(() => zipCreator(undefined, hash), /test\.zip-creator-invalid-selection/u);
    assert.throws(() => zipCreator("relative-zip", hash), /test\.zip-creator-invalid-selection/u);
    assert.throws(() => zipCreator(join(root, "missing"), hash), /test\.zip-creator-unverified/u);
    assert.throws(() => zipCreator(candidate, "0".repeat(64)), /test\.zip-creator-unverified/u);
    const alias = join(root, "alias");
    try {
      await symlink(candidate, alias);
      assert.throws(() => zipCreator(alias, hash), /test\.zip-creator-unverified/u);
    } catch (error) {
      if (process.platform !== "win32" || !["EPERM", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      t.diagnostic("Windows file symlink privilege unavailable; alias refusal not exercised");
    }
    for (const digest of [undefined, "0".repeat(64)]) {
      const env: NodeJS.ProcessEnv = { ...process.env, GM_TEST_ZIP_PATH: candidate };
      delete env.NODE_TEST_CONTEXT;
      env.NODE_OPTIONS = "";
      if (digest === undefined) delete env.GM_TEST_ZIP_SHA256;
      else env.GM_TEST_ZIP_SHA256 = digest;
      const child = spawnSync(process.execPath, ["--test", fileURLToPath(import.meta.url)], {
        cwd: root, env, encoding: "utf8", timeout: 10_000,
      });
      assert.equal(child.error, undefined);
      assert.notEqual(child.status, 0);
      assert.match(child.stdout + child.stderr, /test\.zip-creator-(?:invalid-selection|unverified)/u);
      await assert.rejects(lstat(marker), { code: "ENOENT" });
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});
interface Fixture { readonly root: string; readonly source: string; readonly archive: string; readonly destination: string;
  readonly metadata: string; readonly names: string }
async function fixture(use: (value: Fixture) => Promise<void>): Promise<void> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "gm-actions-zip-")));
  try {
    const source = join(root, "source"), archive = join(root, "artifact.zip"), destination = join(root, "expanded");
    await mkdir(source); await mkdir(join(source, "nested")); await mkdir(join(source, "empty"));
    await writeFile(join(source, "payload.txt"), "retained fixture\n");
    await writeFile(join(source, "nested/inner.txt"), "inner fixture\n");
    // The standard ZIP utility creates one explicit and one implicit directory.
    execFileSync(selectedZip(), ["-q", archive, "payload.txt", "nested/inner.txt", "empty/"], { cwd: source, env: environment });
    const inspect = (flag: string) => execFileSync("/usr/bin/unzip", ["-Z", flag, archive],
      { cwd: root, env: environment, encoding: "utf8", timeout: 10_000 }).trim();
    await use({ root, source, archive, destination, metadata: inspect("-l"), names: inspect("-1") });
  } finally { await rm(root, { recursive: true, force: true }); }
}
const execute: RecoveryRun = async (_name, executable, args, cwd, env, timeout) =>
  execFileSync(executable, args, { cwd, env, timeout, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }).trim();
function fileLine(metadata: string, change: (line: string) => string): string {
  return metadata.split("\n").map(line => line.endsWith(" payload.txt") ? change(line) : line).join("\n");
}

test("Actions ZIP extraction uses the four captured finite commands and verifies real regular files", options, async () => {
  await fixture(async value => {
    const before = await readFile(value.archive), commands: string[][] = [], names: string[] = [];
    const run: RecoveryRun = async (name, executable, args, cwd, env, timeout) => {
      assert.equal(executable, "/usr/bin/unzip"); assert.equal(cwd, value.root);
      assert.deepEqual(env, environment); assert.ok(timeout === 60_000 || timeout === 600_000);
      names.push(name); commands.push([...args]);
      return execute(name, executable, args, cwd, env, timeout);
    };
    await extractActionsZip(value.archive, value.destination, run);
    assert.deepEqual(commands, [["-Z", "-l", value.archive], ["-Z", "-1", value.archive],
      ["-t", "-q", value.archive], ["-q", value.archive, "-d", value.destination]]);
    assert.equal(new Set(names).size, 4);
    assert.equal(await readFile(join(value.destination, "payload.txt"), "utf8"), "retained fixture\n");
    assert.equal(await readFile(join(value.destination, "nested/inner.txt"), "utf8"), "inner fixture\n");
    assert.ok((await lstat(join(value.destination, "empty"))).isDirectory());
    assert.deepEqual(await readFile(value.archive), before);
  });
});

test("the Windows-origin listing profile retains ordinary file and directory meaning", options, async () => {
  await fixture(async value => {
    // The standard ZIP supplies actual bytes; only this parser input uses the documented FAT attribute spelling.
    const metadata = value.metadata.replace(/^(\S+) +([0-9]+\.[0-9]+) unx /gmu,
      (_line: string, mode: string, version: string) => `${mode.startsWith("d") ? "drwx---" : "-rw-a--"} ${version} fat `);
    const run: RecoveryRun = async (...args) => args[2][0] === "-Z" && args[2][1] === "-l" ? metadata : execute(...args);
    await extractActionsZip(value.archive, value.destination, run);
    assert.equal(await readFile(join(value.destination, "nested/inner.txt"), "utf8"), "inner fixture\n");
  });
});

test("Actions ZIP preserves ordinary spaces in native profile paths and original file modes", options, async () => {
  await fixture(async value => {
    const path = "Code Cache/Local State", bytes = Buffer.from("retained native profile\n");
    await mkdir(join(value.source, "Code Cache"));
    await writeFile(join(value.source, path), bytes); await chmod(join(value.source, path), 0o600);
    execFileSync(selectedZip(), ["-q", value.archive, path], { cwd: value.source, env: environment });
    const before = await readFile(value.archive);
    await extractActionsZip(value.archive, value.destination, execute);
    assert.ok((await readFile(join(value.destination, path))).equals(bytes));
    assert.equal((await lstat(join(value.destination, path))).mode & 0o777, 0o600);
    assert.ok((await readFile(value.archive)).equals(before), "the original ZIP is unchanged");
  });
});

test("metadata refuses unsafe paths, aliases, unsupported types and special modes before CRC or extraction", options, async () => {
  await fixture(async value => {
    const changed: { metadata: string; names: string }[] = [];
    for (const path of ["../outside", "/outside", "a/../outside", "a//file", "a\\file", "AUX.txt", " space name", "space name ",
      "a/ leading", "a/trailing /file", "CON .txt", "COM1  .txt", "dir/NUL .log", "tab\tname", "line\nbreak",
      "trailing.", "non-ascii-é", "a/".repeat(65) + "file"]) {
      changed.push({ metadata: value.metadata.replace("payload.txt", path), names: value.names.replace("payload.txt", path) });
    }
    for (const mode of ["lrwxrwxrwx", "prw-------", "crw-------", "srwxrwxrwx", "-rwsr-xr-x", "-rwxrwxrwt"]) {
      changed.push({ metadata: fileLine(value.metadata, line => line.replace(/^\S+/u, mode)), names: value.names });
    }
    for (const mutate of [
      (line: string) => line.replace(/unx/u, "vms"),
      (line: string) => line.replace(/([bt])([-lxX])/u, "B$2"),
      (line: string) => line.replace(/stor|def[NSFX]/u, "lzma"),
    ]) changed.push({ metadata: fileLine(value.metadata, mutate), names: value.names });
    for (const replacement of ["payload.txt", "PAYLOAD.TXT", "payload.txt/inner.txt"]) {
      changed.push({ metadata: value.metadata.replace("nested/inner.txt", replacement),
        names: value.names.replace("nested/inner.txt", replacement) });
    }
    changed.push({ metadata: value.metadata.replace("payload.txt", "Local State").replace("nested/inner.txt", "local state"),
      names: value.names.replace("payload.txt", "Local State").replace("nested/inner.txt", "local state") });
    changed.push({ metadata: value.metadata, names: value.names.replace("payload.txt", "different.txt") });
    changed.push({ metadata: value.metadata.replace("payload.txt", "NESTED/another.txt"),
      names: value.names.replace("payload.txt", "NESTED/another.txt") });
    changed.push({ metadata: value.metadata.replace("empty/", "empty"), names: value.names.replace("empty/", "empty") });
    changed.push({ metadata: value.metadata.replace(/[0-9]+ bytes uncompressed/u, "99999 bytes uncompressed"), names: value.names });
    changed.push({ metadata: value.metadata + "\nundeclared metadata", names: value.names });
    for (const record of changed) {
      const calls: string[][] = [];
      const run: RecoveryRun = async (_name, _executable, args) => {
        calls.push([...args]); assert.equal(args[0], "-Z", "bad roster must not reach decompression");
        return args[1] === "-l" ? record.metadata : record.names;
      };
      await assert.rejects(extractActionsZip(value.archive, value.destination, run));
      assert.ok(calls.length <= 2);
      await assert.rejects(lstat(value.destination), { code: "ENOENT" });
    }
  });
});

test("entry, individual-member and aggregate-expanded limits reject metadata without decompression", options, async () => {
  await fixture(async value => {
    const count = 9, large = limits.asset - 1;
    const original = value.metadata.split("\n").find(line => line.endsWith(" payload.txt")); assert.ok(original);
    const rows = Array.from({ length: count }, (_unused, index) => original
      .replace(/unx +[0-9]+ +[bt][-lxX] +[0-9]+ +(stor|def[NSFX]) /u, `unx ${large} b- 0 defN `)
      .replace("payload.txt", `large-${index}`));
    const aggregate = [`Archive:  ${value.archive}`, `Zip file size: ${(await lstat(value.archive)).size} bytes, number of entries: ${count}`,
      ...rows, `${count} files, ${large * count} bytes uncompressed, 0 bytes compressed: 100.0%`].join("\n");
    const cases = [
      { metadata: value.metadata.replace("number of entries: 3", "number of entries: 200001"), names: value.names, reason: /custody\.zip-entry-bound/u },
      { metadata: fileLine(value.metadata, line => line.replace(/unx +[0-9]+/u, `unx ${limits.asset}`)),
        names: value.names, reason: /custody\.zip-member-bound/u },
      { metadata: aggregate, names: rows.map((_row, index) => `large-${index}`).join("\n"), reason: /custody\.zip-expanded-bound/u },
    ];
    for (const entry of cases) {
      await assert.rejects(extractActionsZip(value.archive, value.destination, async (_name, _executable, args) => {
        assert.equal(args[0], "-Z", "bounds must reject before decompression");
        return args[1] === "-l" ? entry.metadata : entry.names;
      }), entry.reason);
      await assert.rejects(lstat(value.destination), { code: "ENOENT" });
    }
  });
});

test("real symlink ZIP members and a failed CRC owner cannot create an output tree", options, async () => {
  await fixture(async value => {
    const failedCrc: RecoveryRun = async (...args) => {
      if (args[2][0] === "-t") throw new Error("fixture CRC failure");
      assert.notEqual(args[2][0], "-q", "CRC rejection must precede extraction"); return execute(...args);
    };
    await assert.rejects(extractActionsZip(value.archive, value.destination, failedCrc), /fixture CRC failure/u);
    await assert.rejects(lstat(value.destination), { code: "ENOENT" });
    await symlink("payload.txt", join(value.source, "linked"));
    execFileSync(selectedZip(), ["-q", "-y", value.archive, "linked"], { cwd: value.source, env: environment });
    await assert.rejects(extractActionsZip(value.archive, value.destination, execute), /custody\.zip-regular-mode/u);
    await assert.rejects(lstat(value.destination), { code: "ENOENT" });
  });
});

test("extraction refuses existing or aliased destinations and changed input ZIPs", options, async () => {
  await fixture(async value => {
    let calls = 0;
    const unexpected: RecoveryRun = async () => { calls += 1; throw new Error("unexpected command"); };
    await mkdir(value.destination);
    await assert.rejects(extractActionsZip(value.archive, value.destination, unexpected));
    await rm(value.destination, { recursive: true });
    await symlink(value.source, value.destination);
    await assert.rejects(extractActionsZip(value.archive, value.destination, unexpected));
    await rm(value.destination);
    const alias = join(value.root, "alias"); await symlink(value.source, alias);
    await assert.rejects(extractActionsZip(value.archive, join(alias, "output"), unexpected), /custody\.zip-destination-parent/u);
    const archiveAlias = join(value.root, "alias.zip"); await symlink(value.archive, archiveAlias);
    await assert.rejects(extractActionsZip(archiveAlias, value.destination, unexpected), /custody\.zip-regular-archive/u);
    await assert.rejects(extractActionsZip("relative.zip", value.destination, unexpected), /custody\.zip-absolute-path/u);
    assert.equal(calls, 0);
    const changing: RecoveryRun = async (...args) => {
      const result = await execute(...args);
      if (args[2][0] === "-t") await appendFile(value.archive, "changed");
      return result;
    };
    await assert.rejects(extractActionsZip(value.archive, value.destination, changing), /custody\.zip-archive-changed/u);
    await assert.rejects(lstat(value.destination), { code: "ENOENT" });
  });
});

test("post-extraction proof rejects changed sizes, extra files, missing files, links and special modes", options, async () => {
  await fixture(async value => {
    const mutations: ((root: string) => Promise<unknown>)[] = [
      root => appendFile(join(root, "payload.txt"), "extra"),
      root => writeFile(join(root, "unlisted.txt"), "extra"),
      root => rm(join(root, "payload.txt")),
      root => chmod(join(root, "payload.txt"), 0o4644),
      async root => { await rm(join(root, "payload.txt")); await symlink(join(value.source, "payload.txt"), join(root, "payload.txt")); },
      async root => { await rm(join(root, "payload.txt")); await link(join(value.source, "payload.txt"), join(root, "payload.txt")); },
    ];
    for (const mutate of mutations) {
      const run: RecoveryRun = async (...args) => {
        const result = await execute(...args);
        if (args[2][0] === "-q") await mutate(value.destination);
        return result;
      };
      await assert.rejects(extractActionsZip(value.archive, value.destination, run), /custody\.zip-/u);
      await rm(value.destination, { recursive: true, force: true });
    }
  });
});
