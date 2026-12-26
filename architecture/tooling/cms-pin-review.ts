import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createProcessExecutor } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";

const documentPath = "docs/architecture/common-assembly.md";
const anchor = "consumer-module-standard";
const sha = /^[a-f0-9]{40}$/u;
const digest = /^[a-f0-9]{64}$/u;
const executor = createProcessExecutor(createNodeProcessAdapter());

export interface CmsPin {
  readonly commit: string;
  readonly sha256?: string;
}
export interface CmsComparison {
  readonly repository: string;
  readonly from: CmsPin;
  readonly to: CmsPin;
  readonly output: string;
}
interface CapturedPin {
  readonly commit: string;
  readonly gitBlob: string;
  readonly sha256: string;
  readonly expectedSha256: string | null;
  readonly sectionSha256: string;
}

function hash(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function git(repository: string, args: readonly string[], difference = false): Promise<Buffer> {
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES"]) {
    assert.equal(process.env[name], undefined, `cms.git-environment:${name}`);
  }
  const environment = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[1] !== undefined && !["GIT_CONFIG_PARAMETERS", "GIT_DIFF_OPTS"].includes(entry[0])));
  const result = await executor.run({ command: "git", args: ["--no-replace-objects", "--literal-pathspecs", ...args],
    cwd: repository, timeoutMs: 30_000, strictUtf8: true,
    environment: { ...environment, GIT_CONFIG_COUNT: "0", GIT_ATTR_NOSYSTEM: "1",
      GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null" },
  });
  assert(result.signal === null && (result.exitCode === 0 || difference && result.exitCode === 1),
    `cms.git-failed:${args[0]}`);
  // strictUtf8 rejects invalid sequences; the qualified decoder preserves BOM.
  return Buffer.from(result.stdout, "utf8");
}

/** The fixed CMS heading and the next peer heading delimit a fenced-code-aware excerpt. */
function section(bytes: Buffer): Buffer {
  const text = bytes.toString("utf8");
  assert(Buffer.from(text).equals(bytes), "cms.document-utf8");
  const lines = text.split(/(?<=\n)/u);
  let fence: string | undefined;
  let start = -1;
  let end = lines.length;
  let occurrences = 0;
  for (const [index, line] of lines.entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
    if (marker) {
      if (fence === undefined) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length && new RegExp(`^ {0,3}${marker}\\s*$`, "u").test(line)) fence = undefined;
      continue;
    }
    if (fence !== undefined) continue;
    if (line.replace(/\r?\n$/u, "") === "## Consumer module standard") {
      occurrences++;
      if (start === -1) start = index;
    } else if (start !== -1 && end === lines.length && /^#{1,2} /u.test(line)) end = index;
  }
  assert(start !== -1 && occurrences === 1, "cms.section-missing-or-ambiguous");
  return Buffer.from(lines.slice(start, end).join(""));
}

async function capture(repository: string, pin: CmsPin) {
  assert(sha.test(pin.commit), "cms.full-commit-required");
  if (pin.sha256 !== undefined) assert(digest.test(pin.sha256), "cms.digest-format");
  assert.equal((await git(repository, ["cat-file", "-t", pin.commit])).toString().trim(), "commit", "cms.commit-required");
  const row = (await git(repository, ["ls-tree", "-z", pin.commit, "--", documentPath])).toString("utf8");
  const entry = /^100644 blob ([a-f0-9]{40})\tdocs\/architecture\/common-assembly\.md\0$/u.exec(row);
  assert(entry, "cms.document-missing-or-not-regular");
  const bytes = await git(repository, ["cat-file", "blob", entry[1]!]);
  assert.equal(createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),
    entry[1], "cms.document-blob-mismatch");
  const actual = hash(bytes);
  if (pin.sha256 !== undefined) assert.equal(actual, pin.sha256, "cms.document-digest-mismatch");
  const excerpt = section(bytes);
  const identity: CapturedPin = { commit: pin.commit, gitBlob: entry[1]!, sha256: actual,
    expectedSha256: pin.sha256 ?? null, sectionSha256: hash(excerpt) };
  return { identity, bytes, excerpt };
}

async function difference(directory: string, before: string, after: string): Promise<Buffer> {
  return git(directory, ["-c", "core.quotePath=false", "diff", "--no-index", "--no-ext-diff", "--no-textconv",
    "--no-color", "--no-renames", "--full-index", "--text", "--diff-algorithm=myers", "--no-indent-heuristic", "--unified=3",
    "--src-prefix=a/", "--dst-prefix=b/", "--", before, after], true);
}

/** Prepare review inputs only. Neither consumer files nor Git refs are modified. */
export async function compareCmsPins(options: CmsComparison) {
  const from = await capture(options.repository, options.from);
  const to = await capture(options.repository, options.to);
  const temporary = mkdtempSync(join(tmpdir(), "get-modular-cms-review-"));
  try {
    const files: Record<string, Buffer> = {
      "from-document.txt": from.bytes, "to-document.txt": to.bytes,
      "from-section.txt": from.excerpt, "to-section.txt": to.excerpt,
    };
    for (const [name, bytes] of Object.entries(files)) writeFileSync(join(temporary, name), bytes, { flag: "wx" });
    files["document.diff"] = await difference(temporary, "from-document.txt", "to-document.txt");
    files["section.diff"] = await difference(temporary, "from-section.txt", "to-section.txt");
    const report = {
      kind: "cms-pin-comparison", review: "pending", repository: "agent-teams-ai/get-modular",
      path: documentPath, anchor, from: from.identity, to: to.identity,
      documentChanged: !from.bytes.equals(to.bytes), sectionChanged: !from.excerpt.equals(to.excerpt),
      files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, { sha256: hash(bytes), bytes: bytes.length }])),
    } as const;
    // Refuse reuse before touching existing evidence. Write the report last.
    mkdirSync(options.output);
    for (const [name, bytes] of Object.entries(files)) writeFileSync(join(options.output, name), bytes, { flag: "wx" });
    writeFileSync(join(options.output, "comparison.json"), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
    return report;
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}

async function main(args: readonly string[]): Promise<void> {
  const values = new Map<string, string>();
  const allowed = ["--repo", "--from", "--to", "--from-sha256", "--to-sha256", "--out"];
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index]!;
    const value = args[index + 1];
    assert(allowed.includes(key) && !values.has(key) && value !== undefined && !value.startsWith("--"), "cms.arguments");
    values.set(key, value);
  }
  const required = (name: string) => { const value = values.get(name); assert(value, `cms.argument-required:${name}`); return value; };
  const pin = (name: "from" | "to"): CmsPin => {
    const expected = values.get(`--${name}-sha256`);
    return { commit: required(`--${name}`), ...(expected === undefined ? {} : { sha256: expected }) };
  };
  const report = await compareCmsPins({ repository: resolve(required("--repo")), from: pin("from"), to: pin("to"), output: resolve(required("--out")) });
  process.stdout.write(JSON.stringify({ review: report.review, documentChanged: report.documentChanged,
    sectionChanged: report.sectionChanged, from: report.from, to: report.to }, null, 2) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main(process.argv.slice(2));
