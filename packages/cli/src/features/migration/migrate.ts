import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { chmod, lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { analyzeCodemod } from "../../codemods/analyze.js";
import type { CodemodFile } from "../../codemods/project.js";
import { CodemodProject } from "../../codemods/project.js";
import scopePreflight from "../../codemods/0.8-0.9/scope-preflight.js";
import type { Edit, Finding, Issue, JsonValue, Observation } from "../../contracts.js";
import { CreateRefusal, readRegularText } from "../authoring/create-files.js";
import { applyEdits } from "../authoring/edit-files.js";
import type { MigrateRequest, MigrationPair } from "./migrate-request.js";

type Transform = (file: CodemodFile, manual: (message: string, preview?: ManualPreview) => void) => Promise<number | void>;
type ManualPreview = { readonly line: number; readonly column: number; readonly text: string; readonly message: string };
type ManualItem = { readonly path: string; readonly message: string; readonly preview?: ManualPreview };
type ParseProblem = { readonly path: string; readonly line: number; readonly column: number; readonly code: number };

// One entry per breaking minor whose source rewrite is qualified for the
// installed command. Only a proven, same-declaration prewrapped factory moves.
const MIGRATIONS: Readonly<Record<MigrationPair, readonly Transform[]>> = {
  "0.8-0.9": [scopePreflight],
};
const SKIPPED = new Set(["node_modules", "dist", ".git", ".gm-migrate"]);
const SOURCE = /\.(?:ts|tsx|mts|cts|mjs|js|cjs)$/u;
const JOURNAL_DIRECTORY = ".gm-migrate";
const JOURNAL_VERSION = 1;

export type MigrateHooks = { readonly beforeCommit?: (path: string) => Promise<void> };

type JournalEntry = {
  readonly path: string;
  readonly before: string;
  readonly after: string;
  readonly backup: string;
  readonly mode?: number;
};
type Journal = {
  readonly version: number;
  readonly pair: string;
  readonly files: readonly JournalEntry[];
  readonly stage?: string;
};

const digest = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const canonical = (path: string): string => {
  try { return realpathSync.native(path); } catch { return realpathSync(path); }
};

function sourceFiles(directory: string, root: string): string[] {
  const entries = readdirSync(directory, { withFileTypes: true }).toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return entries.flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink() && !SKIPPED.has(entry.name)) {
      // A link may conceal source files. Refuse instead of reporting a complete migration.
      let directoryLink: boolean;
      try { directoryLink = statSync(path).isDirectory(); } catch { directoryLink = true; }
      if (directoryLink || SOURCE.test(entry.name)) {
        throw new CreateRefusal("migrate.unexamined-symlink", relative(root, path).split(sep).join("/"));
      }
    }
    if (entry.isDirectory()) { return SKIPPED.has(entry.name) ? [] : sourceFiles(path, root); }
    return entry.isFile() && SOURCE.test(entry.name) ? [path] : [];
  });
}

function gitOutput(directory: string, args: readonly string[]): string | undefined {
  const result = spawnSync("git", ["-C", directory, ...args], { encoding: "utf8" });
  return result.status === 0 ? result.stdout : undefined;
}

function finding(status: Finding["status"], code: string, extra: { readonly path?: string; readonly subject?: string;
  readonly details?: Readonly<Record<string, JsonValue>> } = {}): Finding {
  return { status, issue: { code, ...extra } };
}

function report(findings: readonly Finding[], data: JsonValue, checks: readonly string[]): Observation {
  return { checks, findings, data };
}

async function inspect(directory: string, pair: MigrationPair) {
  const sources: [string, string][] = [];
  for (const path of sourceFiles(directory, directory)) {
    sources.push([path, await readRegularText(path, relative(directory, path).split(sep).join("/"))]);
  }
  const tsConfigFilePath = join(directory, "tsconfig.json");
  const project = await CodemodProject.create(sources, {
    directory, ...(existsSync(tsConfigFilePath) ? { tsConfigFilePath } : {}),
  });
  try {
    return await analyzeCodemod(project.files, directory, MIGRATIONS[pair]);
  } finally {
    await project.close();
  }
}

const journalDirectory = (directory: string) => join(directory, JOURNAL_DIRECTORY);
const journalFile = (directory: string) => join(journalDirectory(directory), "journal.json");

async function exists(path: string): Promise<boolean> {
  try { await lstat(path); return true; } catch { return false; }
}

function manualFindings(manual: readonly ManualItem[]): Finding[] {
  return manual.map(({ path, message, preview }) => finding("failed", "migrate.manual-work", {
    path,
    details: {
      message,
      ...(preview === undefined ? {} : { line: preview.line, column: preview.column, text: preview.text }),
    },
  }));
}

function parseFindings(unparsed: readonly ParseProblem[]): Finding[] {
  return unparsed.map(({ path, line, column, code }) => finding("incomplete", "migrate.parse-error", {
    path, details: { line, column, code },
  }));
}

function plannedData(pair: MigrationPair, mode: MigrateRequest["mode"], analysis: {
  readonly changes: readonly { readonly edit: Edit; readonly count: number }[];
  readonly manual: readonly ManualItem[];
  readonly unparsed: readonly ParseProblem[];
}): { readonly [key: string]: JsonValue } {
  return {
    pair, mode,
    files: analysis.changes.map(({ edit, count }) => ({ path: edit.path, edits: count })),
    manual: analysis.manual.map(({ path, message, preview }) => ({
      path, message,
      ...(preview === undefined ? {} : { line: preview.line, column: preview.column, text: preview.text }),
    })),
    unparsed: analysis.unparsed.map(({ path, line, column, code }) => ({ path, line, column, code })),
  };
}

function refusalIssue(error: unknown, fallback: string, path: string): Issue {
  return error instanceof CreateRefusal ? { code: error.code, path: error.path } : { code: fallback, path };
}

interface PreparedWrite {
  readonly edits: readonly Edit[];
}

async function prepareWrite(
  directory: string, request: MigrateRequest, analysis: { readonly changes: readonly { readonly edit: Edit }[] },
  base: { readonly [key: string]: JsonValue }, checks: readonly string[],
): Promise<PreparedWrite | Observation> {
  if (await exists(journalDirectory(directory))) {
    return report([finding("incomplete", "migrate.recovery-pending", { path: JOURNAL_DIRECTORY })], base, checks);
  }
  if (analysis.changes.length === 0) {
    return report([], { ...base, written: [], unchanged: [] }, [...checks, "source-write"]);
  }
  const status = gitOutput(directory, ["status", "--porcelain"]);
  if (status === undefined) {
    return report([finding("incomplete", "migrate.git-unavailable", { path: "." })], base, checks);
  }
  if (status.trim() !== "") {
    return report([finding("incomplete", "migrate.clean-tree-required", { path: "." })], base, checks);
  }
  const edits = analysis.changes.map(({ edit }) => edit);
  const tracked = gitOutput(directory, ["ls-files", "--cached", "-z", "--", "."]);
  if (tracked === undefined) {
    return report([finding("incomplete", "migrate.tracked-files-unavailable", { path: "." })], base, checks);
  }
  const known = new Set(tracked.split("\0"));
  const untracked = edits.find(({ path }) => !known.has(path));
  if (untracked !== undefined) {
    return report([finding("incomplete", "migrate.untracked-source", { path: untracked.path })], base, checks);
  }
  return { edits };
}

async function recordJournal(
  directory: string, request: MigrateRequest, edits: readonly Edit[], base: { readonly [key: string]: JsonValue },
  checks: readonly string[],
): Promise<Observation | undefined> {
  const stage = journalDirectory(directory);
  try {
    await mkdir(stage);
    const entries: JournalEntry[] = [];
    for (const [index, edit] of edits.entries()) {
      const backup = `before-${String(index)}`;
      const target = join(directory, ...edit.path.split("/"));
      const original = await readRegularText(target, edit.path);
      if (original !== edit.before) {
        throw new CreateRefusal("migrate.before-changed", edit.path);
      }
      await writeFile(join(stage, backup), edit.before, { flag: "wx" });
      entries.push({ path: edit.path, before: digest(edit.before), after: digest(edit.after), backup,
        mode: (await lstat(target)).mode & 0o777 });
    }
    const journal: Journal = { version: JOURNAL_VERSION, pair: request.pair, files: entries };
    await writeFile(journalFile(directory), JSON.stringify(journal, null, 2) + "\n", { flag: "wx" });
  } catch (error) {
    const issue = refusalIssue(error, "migrate.journal-failed", JOURNAL_DIRECTORY);
    await rm(stage, { recursive: true, force: true });
    return report([{ status: "incomplete", issue }], base, checks);
  }
  return undefined;
}

/** Writes only after a complete, conflict-free plan; keeps original bytes for recovery. */
export async function migrateProject(
  requested: string, request: MigrateRequest, hooks: MigrateHooks = {},
): Promise<Observation> {
  const directory = canonical(resolve(requested));
  const checks = ["source-analysis"];
  if (!existsSync(directory) || !statSync(directory).isDirectory()) {
    return report([finding("incomplete", "migrate.project-missing", { path: "." })], { pair: request.pair, mode: request.mode }, checks);
  }
  if (request.mode === "recover") {
    return recover(directory, request);
  }

  let analysis: Awaited<ReturnType<typeof inspect>>;
  try {
    analysis = await inspect(directory, request.pair);
  } catch (error) {
    return report([{ status: "incomplete", issue: refusalIssue(error, "migrate.analysis-failed", ".") }],
      { pair: request.pair, mode: request.mode }, checks);
  }

  const base = plannedData(request.pair, request.mode, analysis);
  const findings: Finding[] = [...parseFindings(analysis.unparsed), ...manualFindings(analysis.manual)];
  if (findings.length > 0) {return report(findings, base, checks);}
  if (request.mode === "dry") {return report([], base, checks);}
  if (request.mode === "check") {
    return report(analysis.changes.length > 0 ? [finding("failed", "migrate.drift", { details: { files: analysis.changes.length } })] : [], base, checks);
  }

  const prepared = await prepareWrite(directory, request, analysis, base, checks);
  if ("checks" in prepared) {return prepared;}
  const journalFailure = await recordJournal(directory, request, prepared.edits, base, checks);
  if (journalFailure !== undefined) {return journalFailure;}

  let written: readonly string[] = [];
  try {
    const receipt = await applyEdits(directory, prepared.edits, hooks.beforeCommit, undefined,
      async staged => { await recordStage(directory, basename(staged)); });
    written = receipt.applied;
    if (!receipt.complete) {
      return report([finding("incomplete", "migrate.write-incomplete", {
        path: JOURNAL_DIRECTORY,
        details: {
          applied: receipt.applied, pending: receipt.pending, restored: receipt.restored,
          recovery: receipt.recovery.map(({ path, backup }) => ({ path, backup })),
        },
      })], { ...base, written, journal: JOURNAL_DIRECTORY }, [...checks, "source-write"]);
    }
  } catch (error) {
    return report([{ status: "incomplete", issue: refusalIssue(error, "migrate.write-failed", ".") }],
      { ...base, written, journal: JOURNAL_DIRECTORY }, [...checks, "source-write"]);
  }
  await rm(journalDirectory(directory), { recursive: true, force: true });
  return report([], { ...base, written, unchanged: [] }, [...checks, "source-write"]);
}

const JOINED_JOURNAL = `${JOURNAL_DIRECTORY}/journal.json`;

function safeRelative(path: unknown): path is string {
  return typeof path === "string" && path !== "" && !path.includes("\\") && !isAbsolute(path)
    && path.split("/").every(segment => segment !== "" && segment !== "." && segment !== "..");
}

type JournalRead = { readonly kind: "ok"; readonly journal: Journal } | { readonly kind: "unsupported" | "unreadable" };

function validJournalEntry(value: unknown): boolean {
  if (typeof value !== "object" || value === null) {return false;}
  const entry = value as Record<string, unknown>;
  return safeRelative(entry["path"]) && typeof entry["before"] === "string" && typeof entry["after"] === "string"
    && typeof entry["backup"] === "string" && safeRelative(entry["backup"])
    && (entry["mode"] === undefined || Number.isInteger(entry["mode"]));
}

async function readJournal(directory: string): Promise<JournalRead> {
  try {
    const parsed = JSON.parse(await readFile(journalFile(directory), "utf8")) as Partial<Journal>;
    if (parsed.version !== JOURNAL_VERSION || typeof parsed.pair !== "string" || !Array.isArray(parsed.files)
      || parsed.files.some(file => !validJournalEntry(file))) {
      return { kind: "unsupported" };
    }
    return { kind: "ok", journal: parsed as Journal };
  } catch {
    return { kind: "unreadable" };
  }
}

interface RecoveryRun {
  readonly directory: string;
  readonly stage: string;
  readonly restored: string[];
  readonly alreadyOriginal: string[];
  readonly findings: Finding[];
}

async function recoverEntry(run: RecoveryRun, entry: JournalEntry): Promise<void> {
  const { directory, stage, restored, alreadyOriginal, findings } = run;
  const target = join(directory, ...entry.path.split("/"));
  const original = await readBackup(join(stage, entry.backup));
  if (original === undefined || digest(original) !== entry.before) {
    findings.push(finding("incomplete", "migrate.journal-backup-mismatch", { path: entry.path }));
    return;
  }
  const state = await readTarget(target);
  if (state.kind === "missing") {
    findings.push(finding("incomplete", "migrate.recovery-target-missing", { path: entry.path }));
    return;
  }
  if (state.kind === "unreadable") {
    findings.push(finding("incomplete", "migrate.recovery-conflict", { path: entry.path,
      details: { reason: "target-unreadable" } }));
    return;
  }
  if (digest(state.text) !== entry.before && digest(state.text) !== entry.after) {
    findings.push(finding("incomplete", "migrate.recovery-conflict", { path: entry.path,
      details: { reason: "newer-owner-content" } }));
    return;
  }
  if (state.text === original) {
    alreadyOriginal.push(entry.path);
    return;
  }
  try {
    const staged = join(stage, `restore-${randomUUID()}`);
    await writeFile(staged, original, { flag: "wx", ...(entry.mode === undefined ? {} : { mode: entry.mode }) });
    if (entry.mode !== undefined) {await chmod(staged, entry.mode);}
    await rename(staged, target);
    const reread = await readTarget(target);
    if (reread.kind !== "text" || reread.text !== original) {
      findings.push(finding("incomplete", "migrate.recovery-unreadable", { path: entry.path }));
      return;
    }
  } catch {
    findings.push(finding("incomplete", "migrate.recovery-failed", { path: entry.path }));
    return;
  }
  restored.push(entry.path);
}

/** Restores the recorded originals after an interrupted write; never invents missing bytes. */
async function recover(directory: string, request: MigrateRequest): Promise<Observation> {
  const checks = ["recovery-journal"];
  const empty = { pair: request.pair, mode: request.mode } as { readonly [key: string]: JsonValue };
  const stage = journalDirectory(directory);
  if (!await exists(journalFile(directory))) {
    if (await exists(stage)) {
      // The journal is written before any source file is replaced, so a
      // journal-less directory holds only backups of a run that never wrote.
      await rm(stage, { recursive: true, force: true });
      return report([], { ...empty, restored: [], alreadyOriginal: [], journal: "removed" }, checks);
    }
    return report([finding("incomplete", "migrate.no-journal", { path: JOURNAL_DIRECTORY })], empty, checks);
  }
  const read = await readJournal(directory);
  if (read.kind !== "ok") {
    return report([finding("incomplete", read.kind === "unreadable" ? "migrate.journal-unreadable" : "migrate.journal-unsupported",
      { path: read.kind === "unreadable" ? JOURNAL_DIRECTORY : JOINED_JOURNAL })], empty, checks);
  }
  const { journal } = read;
  if (journal.pair !== request.pair) {
    return report([finding("incomplete", "migrate.journal-pair-mismatch", { path: JOURNAL_DIRECTORY,
      details: { recorded: journal.pair } })], empty, checks);
  }

  const run: RecoveryRun = { directory, stage, restored: [], alreadyOriginal: [], findings: [] };
  for (const entry of journal.files) {
    await recoverEntry(run, entry);
  }
  const { restored, alreadyOriginal, findings } = run;
  if (findings.length > 0) {
    return report(findings, { ...empty, restored, alreadyOriginal }, checks);
  }
  await rm(stage, { recursive: true, force: true });
  if (journal.stage !== undefined && /^\.gm-add-[A-Za-z0-9_-]+$/u.test(journal.stage)) {
    await rm(join(directory, journal.stage), { recursive: true, force: true });
  }
  return report([], { ...empty, restored, alreadyOriginal, journal: "removed" }, checks);
}

type TargetState = { readonly kind: "missing" } | { readonly kind: "unreadable" } | { readonly kind: "text"; readonly text: string };

async function readTarget(target: string): Promise<TargetState> {
  let info;
  try {
    info = await lstat(target);
  } catch (error) {
    const code = error instanceof Error && "code" in error ? (error as { code?: unknown }).code : undefined;
    return code === "ENOENT" ? { kind: "missing" } : { kind: "unreadable" };
  }
  if (!info.isFile() || info.isSymbolicLink()) { return { kind: "unreadable" }; }
  try {
    return { kind: "text", text: await readRegularText(target, "recovery target") };
  } catch {
    return { kind: "unreadable" };
  }
}

async function recordStage(directory: string, stage: string): Promise<void> {
  if (!/^\.gm-add-[A-Za-z0-9_-]+$/u.test(stage) || !existsSync(join(directory, stage))) {
    throw new CreateRefusal("migrate.stage-missing", stage);
  }
  const current = JSON.parse(await readFile(journalFile(directory), "utf8")) as Journal;
  const next = `${journalFile(directory)}.${randomUUID()}`;
  await writeFile(next, JSON.stringify({ ...current, stage }, null, 2) + "\n", { flag: "wx" });
  await rename(next, journalFile(directory));
}

async function readBackup(path: string): Promise<string | undefined> {
  try {
    return await readRegularText(path, "journal backup");
  } catch {
    return undefined;
  }
}

function displayText(value: JsonValue | undefined): string {
  if (typeof value === "string") {return value;}
  if (typeof value === "number" || typeof value === "boolean") {return String(value);}
  return value === undefined || value === null ? "" : JSON.stringify(value);
}

function formatRecordList(lines: string[], manual: readonly Readonly<Record<string, JsonValue>>[]): void {
  if (manual.length === 0) {return;}
  lines.push("", "fix by hand:");
  for (const item of manual) {
    lines.push(`  ${displayText(item["path"])}: ${displayText(item["message"])}`);
    if (item["text"] !== undefined) {lines.push(`    ${JSON.stringify(item["text"])}`);}
  }
}

function formatModeLine(observation: Observation, mode: string, count: string): string {
  if (mode === "write") {
    return observation.findings.length === 0 ? `${count} written; run your typecheck` : "nothing written";
  }
  if (mode === "recover") {return observation.findings.length === 0 ? "recovery complete" : "recovery incomplete";}
  return `${count} would change`;
}

export function formatMigrate(observation: Observation): string {
  const data = observation.data !== undefined && typeof observation.data === "object" && !Array.isArray(observation.data)
    ? observation.data as Readonly<Record<string, JsonValue>> : {};
  const lines: string[] = [];
  const files = Array.isArray(data["files"]) ? data["files"] as readonly Readonly<Record<string, JsonValue>>[] : [];
  for (const file of files) {
    lines.push(`${displayText(file["path"])}: ${displayText(file["edits"])} edit${file["edits"] === 1 ? "" : "s"}`);
  }
  const manual = Array.isArray(data["manual"]) ? data["manual"] as readonly Readonly<Record<string, JsonValue>>[] : [];
  formatRecordList(lines, manual);
  const restored = Array.isArray(data["restored"]) ? data["restored"] as readonly JsonValue[] : [];
  if (restored.length > 0) {lines.push(`restored: ${restored.map(displayText).join(", ")}`);}
  const mode = displayText(data["mode"]);
  const count = String(files.length) + " file" + (files.length === 1 ? "" : "s");
  lines.push("", formatModeLine(observation, mode, count));
  for (const item of observation.findings) {
    lines.push(`${item.issue.code}${item.issue.path === undefined ? "" : " " + item.issue.path}`);
  }
  if (observation.findings.length > 0 && mode === "write") {
    lines.push("migration blocked or incomplete; the reported state is unchanged");
  }
  return lines.join("\n") + "\n";
}
