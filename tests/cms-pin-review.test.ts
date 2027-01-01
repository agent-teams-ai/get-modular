import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { createProcessExecutor } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";
import { compareCmsPins, type CmsPin } from "../architecture/tooling/cms-pin-review.ts";

const documentPath = "docs/architecture/common-assembly.md";
const original = "# Assembly\n\n## Consumer module standard\n\nRead the full document.\n\n```md\n## Not a peer\n```\n\n### Child\nContent.\n\n## Execution\n\nBefore.\n";
const changed = original.replace("Before.", "After.");
const hash = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex");
const helper = resolve(import.meta.dirname, "../architecture/tooling/cms-pin-review.ts");
const executor = createProcessExecutor(createNodeProcessAdapter());
const environment = () => Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
type Commit = (text: string | Uint8Array | null) => Promise<CmsPin>;
type Git = (...args: string[]) => Promise<string>;

async function fixture(run: (root: string, repository: string, commit: Commit, git: Git) => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), "get-modular-cms-test-"));
  const repository = join(root, "source");
  mkdirSync(repository);
  const git: Git = async (...args) => {
    const result = await executor.run({ command: "git", args, cwd: repository, timeoutMs: 30_000, strictUtf8: true });
    assert.equal(result.exitCode, 0, result.stderr); return result.stdout.trim();
  };
  try {
    await git("init", "--quiet");
    await git("config", "user.name", "iliya"); await git("config", "user.email", "iliyazelenkog@gmail.com");
    await git("config", "core.autocrlf", "false");
    mkdirSync(join(repository, "docs/architecture"), { recursive: true });
    const commit: Commit = async text => {
      if (text === null) rmSync(join(repository, documentPath));
      else writeFileSync(join(repository, documentPath), text);
      await git("add", "--all"); await git("commit", "--quiet", "-m", "test: capture CMS bytes");
      return { commit: await git("rev-parse", "HEAD"), ...(text === null ? {} : { sha256: hash(text) }) };
    };
    await run(root, repository, commit, git);
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test("explicit pins produce deterministic retained bytes; whole-document changes still need review", async () => {
  await fixture(async (root, repository, commit) => {
    const from = await commit(original), to = await commit(changed);
    writeFileSync(join(repository, documentPath), "uncommitted substitute");
    const first = join(root, "first"), second = join(root, "second");
    const report = await compareCmsPins({ repository, from, to, output: first });
    await compareCmsPins({ repository, from, to, output: second });
    assert.equal(report.review, "pending");
    assert.equal(report.documentChanged, true);
    assert.equal(report.sectionChanged, false);
    assert.equal(report.from.sha256, hash(original));
    assert.equal(report.to.sha256, hash(changed));
    assert.equal(report.from.sectionSha256, report.to.sectionSha256);
    assert.equal(readFileSync(join(first, "section.diff"), "utf8"), "");
    assert.match(readFileSync(join(first, "document.diff"), "utf8"), /-Before\.\n\+After\./u);
    assert.equal(readFileSync(join(first, "from-document.txt"), "utf8"), original);
    assert.equal(readFileSync(join(first, "to-document.txt"), "utf8"), changed);
    assert.match(readFileSync(join(first, "from-section.txt"), "utf8"), /### Child\nContent\./u);
    for (const file of readdirSync(first)) assert.deepEqual(readFileSync(join(first, file)), readFileSync(join(second, file)));
    assert.equal(readFileSync(join(repository, documentPath), "utf8"), "uncommitted substitute");
    await assert.rejects(() => compareCmsPins({ repository, from, to, output: first }), { code: "EEXIST" });
    assert.equal(readFileSync(join(first, "to-document.txt"), "utf8"), changed);
  });
});

test("wrong full-document digest, abbreviated identity and unavailable documents refuse before output", async () => {
  await fixture(async (root, repository, commit) => {
    const from = await commit(original), to = await commit(changed), missing = await commit(null);
    const output = join(root, "refused");
    const reject = async (candidate: CmsPin, message: RegExp) => {
      await assert.rejects(() => compareCmsPins({ repository, from, to: candidate, output }), message);
      assert.equal(existsSync(output), false);
    };
    await reject({ ...to, sha256: from.sha256! }, /cms.document-digest-mismatch/u);
    await reject({ ...to, sha256: "invalid" }, /cms.digest-format/u);
    await reject({ commit: to.commit.slice(0, 12) }, /cms.full-commit-required/u);
    await reject({ commit: "a".repeat(40) }, /cms.git-failed:cat-file/u);
    await reject(missing, /cms.document-missing-or-not-regular/u);
    await reject(await commit("# Assembly\nNo standard.\n"), /cms.section-missing-or-ambiguous/u);
    await reject(await commit(original + "\n## Consumer module standard\nDuplicate.\n"), /cms.section-missing-or-ambiguous/u);
  });
});

test("Git replacement objects cannot substitute pinned document bytes", async () => {
  await fixture(async (root, repository, commit, git) => {
    const from = await commit(original), to = await commit(changed);
    await git("replace", from.commit, to.commit);
    const report = await compareCmsPins({ repository, from, to, output: join(root, "original-objects") });
    assert.equal(report.from.sha256, hash(original));
    await assert.rejects(() => compareCmsPins({ repository, from: { commit: from.commit, sha256: hash(changed) }, to,
      output: join(root, "substituted") }), /cms.document-digest-mismatch/u);
    assert.equal(existsSync(join(root, "substituted")), false);
    const poison = await commit(original + "Substituted blob.\n");
    const before = await git("rev-parse", `${to.commit}:${documentPath}`);
    const after = await git("rev-parse", `${poison.commit}:${documentPath}`);
    rmSync(join(repository, ".git/objects", before.slice(0, 2), before.slice(2)));
    copyFileSync(join(repository, ".git/objects", after.slice(0, 2), after.slice(2)),
      join(repository, ".git/objects", before.slice(0, 2), before.slice(2)));
    await assert.rejects(() => compareCmsPins({ repository, from, to: { commit: to.commit }, output: join(root, "corrupt-blob") }),
      /cms.document-blob-mismatch/u);
    assert.equal(existsSync(join(root, "corrupt-blob")), false);
  });
});

test("a symlink document and foreign Git repository environment refuse", async () => {
  await fixture(async (root, repository, commit, git) => {
    const from = await commit(original);
    // The helper reads committed trees. Stage a real symlink entry directly,
    // without requiring Windows symlink privileges or following a junction.
    const linkTarget = join(root, "symlink-target.txt");
    writeFileSync(linkTarget, "elsewhere.md");
    const blob = await git("hash-object", "-w", linkTarget);
    await git("update-index", "--add", "--cacheinfo", `120000,${blob},${documentPath}`);
    await git("commit", "--quiet", "-m", "test: reject symlink document");
    assert.match(await git("ls-tree", "HEAD", "--", documentPath), /^120000 blob [a-f0-9]{40}\t/u);
    const to = { commit: await git("rev-parse", "HEAD") };
    await assert.rejects(() => compareCmsPins({ repository, from, to, output: join(root, "symlink") }), /cms.document-missing-or-not-regular/u);
    const result = await executor.run({ command: process.execPath, args: [helper, "--repo", repository, "--from", from.commit,
      "--to", from.commit, "--out", join(root, "foreign")], cwd: root, timeoutMs: 30_000,
      environment: { ...environment(), GIT_DIR: join(repository, ".git") } });
    assert.notEqual(result.exitCode, 0); assert.match(result.stderr, /cms.git-environment:GIT_DIR/u);
    assert.equal(existsSync(join(root, "foreign")), false);
  });
});

test("CLI takes explicit commits and optional expected digests without ambient diff configuration", async () => {
  await fixture(async (root, repository, commit) => {
    const from = await commit(original), to = await commit(changed.replace("Content.", "Reviewed content."));
    const output = join(root, "cli");
    const result = await executor.run({ command: process.execPath, args: [helper, "--repo", repository, "--from", from.commit,
      "--from-sha256", from.sha256!, "--to", to.commit, "--out", output], cwd: root, timeoutMs: 30_000,
      environment: { ...environment(), GIT_CONFIG_COUNT: "invalid", GIT_CONFIG_PARAMETERS: "invalid", GIT_DIFF_OPTS: "--unified=999" } });
    assert.equal(result.exitCode, 0, result.stderr);
    const report = JSON.parse(readFileSync(join(output, "comparison.json"), "utf8")) as { review: string; sectionChanged: boolean; to: { expectedSha256: null } };
    assert.equal(report.review, "pending"); assert.equal(report.sectionChanged, true);
    assert.equal(report.to.expectedSha256, null);
    assert.match(readFileSync(join(output, "section.diff"), "utf8"), /\+Reviewed content\./u);
    const duplicate = await executor.run({ command: process.execPath, args: [helper, "--from", from.commit, "--from", from.commit], cwd: root });
    assert.notEqual(duplicate.exitCode, 0); assert.match(duplicate.stderr, /cms.arguments/u);
  });
});

test("strict UTF8 process capture preserves BOM and CRLF bytes and rejects invalid UTF8", async () => {
  await fixture(async (root, repository, commit) => {
    const bytes = Buffer.from("\uFEFF" + original.replaceAll("\n", "\r\n"));
    const pin = await commit(bytes), output = join(root, "bom");
    const report = await compareCmsPins({ repository, from: pin, to: pin, output });
    assert.equal(report.from.sha256, hash(bytes));
    assert.deepEqual(readFileSync(join(output, "from-document.txt")), bytes);
    assert.equal(report.documentChanged, false);
    const invalid = await commit(Buffer.from([0xff, 0xfe]));
    await assert.rejects(() => compareCmsPins({ repository, from: pin, to: invalid, output: join(root, "invalid") }), { code: "invalid-output" });
    assert.equal(existsSync(join(root, "invalid")), false);
  });
});

test("Projects History binds its CMS links and retained evidence to the reviewed capability-union pin", () => {
  const workspace = resolve(import.meta.dirname, "..");
  const projects = join(workspace, "tests/qualification/consumer-fixtures/projects-history");
  const evidence = "evidence/cms-pin-db4dcbba";
  const readme = readFileSync(join(projects, "README.md"), "utf8");
  assert.ok(readme.includes(
    "/blob/db4dcbbaecfa23d231d199c5c640e11621e21128/docs/architecture/common-assembly.md#consumer-module-standard"));
  assert.ok(readme.includes(
    "/compare/1f16208af765a163af63b6076f3e923ed4aae30e...db4dcbbaecfa23d231d199c5c640e11621e21128"));
  assert.ok(readme.includes(`[cms-comparison]: ${evidence}/comparison.json`));
  assert.ok(readme.includes(`[cms-archive]: ${evidence}/source-evidence.tar.gz`));
  assert.equal(hash(readFileSync(join(projects, evidence, "comparison.json"))),
    "21773ced748556ba0a0f8829b2f778413e804926a85fffcbb72a695ead9b895e");
  const archiveSha256 = "6c9e2b73db86bd23e2816991596a0b8ee9df5a91f0c9d3356a99ee0260f15bc8";
  assert.ok(readme.includes(archiveSha256));
  assert.equal(hash(readFileSync(join(projects, evidence, "source-evidence.tar.gz"))), archiveSha256);
  assert.equal(hash(readFileSync(join(workspace, documentPath))),
    "3b2b25674363859371f102a3a16a2dba7192e4eab5c96343671290b8b0b99096");
});
