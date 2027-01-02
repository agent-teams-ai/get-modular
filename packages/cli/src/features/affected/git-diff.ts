import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";

import type { Change, Selection, SelectionInput } from "./facts.js";
import { portablePath } from "./index-facts.js";
import { selectAffected } from "./select.js";

const run = promisify(execFile);
const commitId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;
const outputLimit = 16 * 1024 * 1024;
// An advisory collector may always fall back; cap parsing before allocating field strings.
const changeLimit = 100_000;
const deadlineMs = 30_000;

type GitDiff = SelectionInput["diff"];
export type GitDiffResult =
  | { readonly status: "complete"; readonly diff: GitDiff }
  | { readonly status: "incomplete"; readonly reason: "invalid-commit" | "shallow" | "partial-clone" | "grafts" | "unrelated" | "git-failed" | "invalid-output"; readonly diff: GitDiff };

/**
 * Compares committed trees only; never examines or executes project source.
 * This does not establish that a worktree or independently supplied source facts
 * match either commit. It rejects shallow, partial and unrelated histories.
 */
export async function readCommitDiff(directory: string, base: string, head: string): Promise<GitDiffResult> {
  const incomplete = (reason: Extract<GitDiffResult, { status: "incomplete" }>["reason"]): GitDiffResult =>
    ({ status: "incomplete", reason, diff: { base, head, complete: false, changes: [] } });
  if (!commitId.test(base) || !commitId.test(head) || base.length !== head.length) return incomplete("invalid-commit");
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    SystemRoot: process.env.SystemRoot,
    TMPDIR: process.env.TMPDIR,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    // Git understands this literal on every platform, including Git for Windows.
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_GRAFT_FILE: "/dev/null",
    GIT_NO_LAZY_FETCH: "1",
    GIT_OPTIONAL_LOCKS: "0",
    GIT_TERMINAL_PROMPT: "0",
    LC_ALL: "C",
  };
  const git = async (...args: string[]): Promise<Buffer> => {
    const { stdout } = await run("git", ["--no-pager", "-c", "core.fsmonitor=false", ...args], {
      cwd: directory, env, encoding: "buffer", maxBuffer: outputLimit, timeout: deadlineMs, windowsHide: true,
    });
    return stdout;
  };
  try {
    const shallow = (await git("rev-parse", "--is-shallow-repository")).toString("ascii").trim();
    if (shallow === "true") return incomplete("shallow");
    if (shallow !== "false") return incomplete("git-failed");
    const format = (await git("rev-parse", "--show-object-format=storage")).toString("ascii").trim();
    const length = format === "sha1" ? 40 : format === "sha256" ? 64 : 0;
    if (base.length !== length) return incomplete("invalid-commit");
    // Grafts are not disabled by GIT_NO_REPLACE_OBJECTS and can forge ancestry.
    const commonOutput = new TextDecoder("utf-8", { fatal: true }).decode(await git("rev-parse", "--git-common-dir"));
    if (!commonOutput.endsWith("\n")) return incomplete("invalid-output");
    const commonPath = commonOutput.slice(0, -1).replace(/\r$/u, "");
    if (commonPath === "" || /[\n\0]/u.test(commonPath)) return incomplete("invalid-output");
    try {
      await lstat(resolve(directory, commonPath, "info", "grafts"));
      return incomplete("grafts");
    } catch (error) {
      if (typeof error !== "object" || error === null || !("code" in error) || error.code !== "ENOENT") return incomplete("git-failed");
    }
    // Config is data: a promisor means missing objects might otherwise fetch silently.
    try {
      const config = await git("config", "--get-regexp", "^(extensions\\.partialclone|remote\\..*\\.promisor)$");
      if (config.length > 0) return incomplete("partial-clone");
    } catch (error) {
      if (typeof error !== "object" || error === null || !("code" in error) || error.code !== 1) return incomplete("git-failed");
    }
    if ((await git("cat-file", "-t", base)).toString("ascii").trim() !== "commit" ||
        (await git("cat-file", "-t", head)).toString("ascii").trim() !== "commit") return incomplete("invalid-commit");
    try {
      await git("merge-base", "--is-ancestor", base, head);
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === 1) return incomplete("unrelated");
      return incomplete("git-failed");
    }
    const output = await git("diff", "--name-status", "-z", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-relative",
      "--ignore-submodules=none", base, head, "--");
    if (output.length === 0) return { status: "complete", diff: { base, head, complete: true, changes: [] } };
    if (output[output.length - 1] !== 0) return incomplete("invalid-output");
    let delimiters = 0;
    for (const byte of output) {
      if (byte === 0 && ++delimiters > changeLimit * 2) return incomplete("invalid-output");
    }
    let fields: string[];
    try {
      fields = new TextDecoder("utf-8", { fatal: true }).decode(output).slice(0, -1).split("\0");
    } catch {
      return incomplete("invalid-output");
    }
    if (fields.length % 2 !== 0) return incomplete("invalid-output");
    const changes: Change[] = [];
    const seen = new Set<string>();
    for (let index = 0; index < fields.length; index += 2) {
      const status = fields[index]!;
      const path = fields[index + 1]!;
      if (!portablePath(path) || seen.has(path)) return incomplete("invalid-output");
      seen.add(path);
      const kind = status === "A" ? "added" : status === "D" ? "deleted" : status === "M" || status === "T" ? "modified" : undefined;
      if (kind === undefined) return incomplete("invalid-output");
      changes.push({ kind, path });
    }
    return { status: "complete", diff: { base, head, complete: true, changes } };
  } catch {
    return incomplete("git-failed");
  }
}

/**
 * Advisory only. The caller must bind source facts and any execution worktree to
 * the exact commits independently; a complete tree diff alone cannot prove that.
 */
export async function selectAffectedFromGit(
  directory: string,
  input: Omit<SelectionInput, "diff">,
): Promise<{ readonly selection: Selection; readonly provenance: GitDiffResult }> {
  const provenance = await readCommitDiff(directory, input.base.revision, input.head.revision);
  return { selection: selectAffected({ ...input, diff: provenance.diff }), provenance };
}
