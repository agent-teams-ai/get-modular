import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { lstat, open, realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { promisify } from "node:util";

/** One complete, materialized index observation; it grants no working-tree authority. */
export type IndexEntry =
  | { readonly kind: "regular" | "intent-to-add"; readonly mode: "100644" | "100755"; readonly oid: string; readonly stage: "0" }
  | { readonly kind: "symlink"; readonly mode: "120000"; readonly oid: string; readonly stage: "0" };

export interface GitIndexSnapshot {
  readonly version: 1;
  readonly repositoryRoot: string;
  readonly headTreeOid: string | null;
  readonly entries: ReadonlyMap<string, IndexEntry>;
}

export interface WorkingTreeProjection {
  readonly path: string;
  readonly sourceOid: string;
  readonly sourceBytes: Buffer;
  readonly projectedBytes: Buffer;
}

export interface WorkspaceVerificationOptions {
  readonly expectedHeadCommit?: string | undefined;
  readonly afterFirstPass?: (() => unknown) | undefined;
  readonly workingTreeProjections?: readonly WorkingTreeProjection[] | undefined;
}

export type WorkingTreeFailure = {
  readonly kind: "unsafe" | "missing" | "symlink" | "non-regular" | "outside" | "changed-during-read";
};
export type WorkingTreeReadResult = WorkingTreeFailure
  | { readonly kind: "regular"; readonly bytes: Buffer; readonly executable: boolean };
export type TrackedFileFailure = WorkingTreeFailure
  | { readonly kind: "untracked" | "invalid-index-entry" | "intent-to-add" | "working-tree-diverged" };
export type TrackedFileReadResult = TrackedFileFailure
  | { readonly kind: "regular"; readonly tracked: true; readonly bytes: Buffer };
export type IndexFileReadResult = TrackedFileFailure
  | { readonly kind: "regular"; readonly tracked: true; readonly oid: string; readonly bytes: Buffer };

export interface IndexReadOptions {
  readonly afterIndexLookup?: ((entry: { readonly oid: string; readonly path: string }) => unknown) | undefined;
}

interface StagedEntry { readonly mode: string; readonly oid: string; readonly stage: string }
interface TreeEntry { readonly mode: string; readonly oid: string; readonly type: string }
interface DiffEntry {
  readonly oldMode: string; readonly newMode: string;
  readonly oldOid: string; readonly newOid: string; readonly status: string;
}

type WorkingTreePath = WorkingTreeFailure | { readonly kind: "regular"; readonly path: string };

function errorCode(error: unknown): unknown {
  return error !== null && (typeof error === "object" || typeof error === "function") && "code" in error
    ? error.code : undefined;
}

const execFileAsync = promisify(execFile);
const NON_PORTABLE_PATH_CHARACTERS = /[<>:"|?*\p{Cc}\p{Cf}\p{Cs}]/u;
const SAFE_RELATIVE_PATH = /^(?![\\/])(?!.*(?:^|[\\/])\.\.(?:[\\/]|$))[^\\]+$/u;
const WINDOWS_DEVICE_NAME =
  /^(?:con|prn|aux|nul|conin\$|conout\$|com(?:[1-9]|[¹²³])|lpt(?:[1-9]|[¹²³]))(?:\.[^/]*)?$/iu;
const GIT_OBJECT_ID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;
const REGULAR_FILE_MODE = /^(?:100644|100755)$/u;
const SYMBOLIC_LINK_MODE = "120000";
const MAX_GIT_OUTPUT_BYTES = 16 * 1024 * 1024;
// Every tracked blob of HEAD is read through one cat-file stream, so this bound is on the whole
// repository, not on one command's text output. It is far above any real repository (about 16 MiB
// tracked today) and exists only to stop a runaway stream.
const MAX_BLOB_BATCH_BYTES = 512 * 1024 * 1024;
const STDERR_TAIL_BYTES = 64 * 1024;
const INDEX_SNAPSHOT_VERSION = 1;
const EMPTY_BLOB_OIDS = new Set([
  "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391",
  "473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813",
]);

// Git must observe only the repository below repositoryRoot: no GIT_DIR,
// GIT_WORK_TREE, GIT_INDEX_FILE, replace refs, or user/system configuration.
function hermeticGitEnvironment(): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!name.startsWith("GIT_")) environment[name] = value;
  }
  // Git special-cases the literal "/dev/null" on every platform, including Windows.
  environment.GIT_CONFIG_GLOBAL = "/dev/null";
  environment.GIT_CONFIG_SYSTEM = "/dev/null";
  environment.GIT_CONFIG_NOSYSTEM = "1";
  environment.LC_ALL = "C";
  return environment;
}

export function safeRepositoryPath(value: unknown): value is string {
  return typeof value === "string"
    && SAFE_RELATIVE_PATH.test(value)
    && !/^[A-Za-z]:[\\/]/u.test(value)
    && !NON_PORTABLE_PATH_CHARACTERS.test(value)
    && value.split("/").every(segment => segment !== ""
      && segment !== "."
      && segment !== ".."
      && !/[. ]$/u.test(segment)
      && !WINDOWS_DEVICE_NAME.test(segment));
}

export function safeRepositoryPathOrDirectory(value: unknown): boolean {
  const path = typeof value === "string" && value.endsWith("/")
    ? value.slice(0, -1)
    : value;
  return safeRepositoryPath(path);
}

async function inspectWorkingTreePath(relativePath: string, repositoryRoot: string): Promise<WorkingTreePath> {
  if (!safeRepositoryPath(relativePath)) return { kind: "unsafe" };
  const parts = relativePath.split("/");
  let current = repositoryRoot;
  let status;
  for (const [index, part] of parts.entries()) {
    current = resolve(current, part);
    try {
      status = await lstat(current);
    } catch (error) {
      if (errorCode(error) === "ENOENT" || errorCode(error) === "ENOTDIR") return { kind: "missing" };
      throw error;
    }
    if (status.isSymbolicLink()) return { kind: "symlink" };
    if (index < parts.length - 1 && !status.isDirectory()) {
      return { kind: "non-regular" };
    }
  }
  if (!status?.isFile()) return { kind: "non-regular" };

  const repositoryRealPath = await realpath(repositoryRoot);
  const fileRealPath = await realpath(current);
  if (fileRealPath !== repositoryRealPath
    && !fileRealPath.startsWith(`${repositoryRealPath}${sep}`)) {
    return { kind: "outside" };
  }
  return { kind: "regular", path: current };
}

export async function readWorkingTreeRegularFile(relativePath: string, repositoryRoot: string): Promise<WorkingTreeReadResult> {
  const before = await inspectWorkingTreePath(relativePath, repositoryRoot);
  if (before.kind !== "regular") return before;

  let handle: FileHandle | undefined;
  try {
    handle = await open(before.path, constants.O_RDONLY | constants.O_NOFOLLOW);
    const status = await handle.stat();
    if (!status.isFile()) return { kind: "non-regular" };
    const bytes = await handle.readFile();
    const finalStatus = await handle.stat();
    if (status.dev !== finalStatus.dev
      || status.ino !== finalStatus.ino
      || status.mode !== finalStatus.mode
      || status.size !== finalStatus.size
      || status.mtimeMs !== finalStatus.mtimeMs
      || status.ctimeMs !== finalStatus.ctimeMs) {
      return { kind: "changed-during-read" };
    }
    const after = await inspectWorkingTreePath(relativePath, repositoryRoot);
    if (after.kind !== "regular") return after;
    return { kind: "regular", bytes, executable: (status.mode & 0o111) !== 0 };
  } catch (error) {
    if (errorCode(error) === "ELOOP" || errorCode(error) === "ENOENT" || errorCode(error) === "ENOTDIR") {
      return { kind: errorCode(error) === "ELOOP" ? "symlink" : "missing" };
    }
    throw error;
  } finally {
    await handle?.close();
  }
}

async function runGit(repositoryRoot: string, args: readonly string[]) {
  return execFileAsync("git", ["--no-replace-objects", "--literal-pathspecs", ...args], {
    cwd: repositoryRoot,
    encoding: null,
    env: hermeticGitEnvironment(),
    maxBuffer: MAX_GIT_OUTPUT_BYTES,
  });
}

async function assertRepositoryToplevel(repositoryRoot: string): Promise<void> {
  const { stdout } = await runGit(repositoryRoot, ["rev-parse", "--show-toplevel"]);
  const toplevel = await realpath(stdout.toString("utf8").replace(/\r?\n$/u, ""));
  if (toplevel !== await realpath(repositoryRoot)) {
    throw new Error(
      `TRACKED_FILE_CUSTODY_FAILED: Git top level ${toplevel} is not the repository root ${repositoryRoot}`,
    );
  }
}

export async function isStartingBaseAncestor(baseCommit: string, repositoryRoot: string): Promise<boolean> {
  if (!GIT_OBJECT_ID.test(baseCommit)) throw new Error("invalid starting Git commit");
  try {
    await runGit(repositoryRoot, ["merge-base", "--is-ancestor", baseCommit, "HEAD"]);
    return true;
  } catch (error) {
    if (errorCode(error) === 1) return false;
    throw error;
  }
}

async function exactIndexEntry(relativePath: string, repositoryRoot: string): Promise<IndexEntry | { readonly kind: "untracked" | "invalid-index-entry" }> {
  try {
    const snapshot = await captureGitIndexSnapshot(repositoryRoot);
    return snapshot.entries.get(relativePath) ?? { kind: "untracked" };
  } catch {
    return { kind: "invalid-index-entry" };
  }
}

function parseStagedIndexEntries(output: Buffer): ReadonlyMap<string, StagedEntry> {
  if (!Buffer.isBuffer(output)) throw new TypeError("Git index snapshot must be bytes");
  const entries = new Map<string, StagedEntry>();
  let offset = 0;
  while (offset < output.length) {
    const terminator = output.indexOf(0, offset);
    if (terminator < 0) throw new Error("invalid unterminated Git index snapshot");
    const record = output.subarray(offset, terminator);
    const tab = record.indexOf(0x09);
    if (tab < 0) throw new Error("invalid Git index snapshot entry");
    const match = /^(\S+) (\S+) (\S+)$/u.exec(record.subarray(0, tab).toString("ascii"));
    if (!match) throw new Error("invalid Git index snapshot header");
    const pathBytes = record.subarray(tab + 1);
    const path = pathBytes.toString("utf8");
    if (!Buffer.from(path, "utf8").equals(pathBytes) || !safeRepositoryPath(path)) {
      throw new Error("Git index snapshot contains an unsafe or non-UTF-8 path");
    }
    const [, mode, oid, stage] = match;
    offset = terminator + 1;
    if (mode === undefined || oid === undefined || stage === undefined
      || !GIT_OBJECT_ID.test(oid) || !/^[0-3]$/u.test(stage)) {
      throw new Error("invalid Git index snapshot identity");
    }
    if (entries.has(path)) throw new Error("duplicate path in Git index snapshot");
    entries.set(path, { mode, oid, stage });
  }
  return entries;
}

function parseMaterializedTree(output: Buffer): ReadonlyMap<string, TreeEntry> {
  if (!Buffer.isBuffer(output)) throw new TypeError("Git tree listing must be bytes");
  const entries = new Map<string, TreeEntry>();
  let offset = 0;
  while (offset < output.length) {
    const terminator = output.indexOf(0, offset);
    if (terminator < 0) throw new Error("invalid unterminated Git tree listing");
    const record = output.subarray(offset, terminator);
    offset = terminator + 1;
    const tab = record.indexOf(0x09);
    if (tab < 0) throw new Error("invalid Git tree listing entry");
    const match = /^(\S+) (\S+) (\S+)$/u.exec(record.subarray(0, tab).toString("ascii"));
    if (!match) throw new Error("invalid Git tree listing header");
    const pathBytes = record.subarray(tab + 1);
    const path = pathBytes.toString("utf8");
    if (!Buffer.from(path, "utf8").equals(pathBytes) || !safeRepositoryPath(path)) {
      throw new Error("Git tree listing contains an unsafe or non-UTF-8 path");
    }
    const [, mode, type, oid] = match;
    if (mode === undefined || type === undefined || oid === undefined
      || !/^[0-7]{6}$/u.test(mode) || !GIT_OBJECT_ID.test(oid) || entries.has(path)) {
      throw new Error("invalid or duplicate Git tree identity");
    }
    entries.set(path, { mode, type, oid });
  }
  return entries;
}

function parseRawIndexDiff(output: Buffer): ReadonlyMap<string, DiffEntry> {
  if (!Buffer.isBuffer(output)) throw new TypeError("Git index diff must be bytes");
  const entries = new Map<string, DiffEntry>();
  let offset = 0;
  while (offset < output.length) {
    const headerEnd = output.indexOf(0, offset);
    if (headerEnd < 0) throw new Error("invalid unterminated Git index diff header");
    const header = output.subarray(offset, headerEnd).toString("ascii");
    const match = /^:(\S+) (\S+) (\S+) (\S+) ([A-Z])$/u.exec(header);
    if (!match) throw new Error("invalid Git index diff header");
    const pathEnd = output.indexOf(0, headerEnd + 1);
    if (pathEnd < 0) throw new Error("invalid unterminated Git index diff path");
    const pathBytes = output.subarray(headerEnd + 1, pathEnd);
    const path = pathBytes.toString("utf8");
    if (!Buffer.from(path, "utf8").equals(pathBytes) || !safeRepositoryPath(path)) {
      throw new Error("Git index diff contains an unsafe or non-UTF-8 path");
    }
    const [, oldMode, newMode, oldOid, newOid, status] = match;
    if (oldMode === undefined || newMode === undefined || oldOid === undefined || newOid === undefined || status === undefined
      || !/^[0-7]{6}$/u.test(oldMode) || !/^[0-7]{6}$/u.test(newMode)
      || !GIT_OBJECT_ID.test(oldOid) || !GIT_OBJECT_ID.test(newOid)
      || entries.has(path)) {
      throw new Error("invalid or duplicate Git index diff identity");
    }
    entries.set(path, { oldMode, newMode, oldOid, newOid, status });
    offset = pathEnd + 1;
  }
  return entries;
}

function materializeIndexEntries(
  stagedEntries: ReadonlyMap<string, StagedEntry>,
  headEntries: ReadonlyMap<string, TreeEntry>,
  diffEntries: ReadonlyMap<string, DiffEntry>,
): ReadonlyMap<string, IndexEntry> {
  const entries = new Map<string, IndexEntry>();
  const unmatchedDiffPaths = new Set(diffEntries.keys());
  for (const [path, entry] of stagedEntries) {
    const { mode, oid, stage } = entry;
    if (stage !== "0") throw new Error("Git index snapshot contains an unmerged entry");
    if (mode !== "100644" && mode !== "100755" && mode !== SYMBOLIC_LINK_MODE) {
      throw new Error("Git index snapshot contains an unsupported file mode");
    }
    const headEntry = headEntries.get(path);
    const diffEntry = diffEntries.get(path);
    const matchesHead = headEntry?.type === "blob"
      && headEntry.mode === entry.mode
      && headEntry.oid === entry.oid;
    const matchesDiff = diffEntry?.status !== "D"
      && diffEntry?.newMode === entry.mode
      && diffEntry?.newOid === entry.oid;
    if (!matchesHead && !matchesDiff) {
      if (mode === SYMBOLIC_LINK_MODE || !EMPTY_BLOB_OIDS.has(oid)) {
        throw new Error("Git index snapshot differs from its HEAD and materialized diff");
      }
      entries.set(path, { kind: "intent-to-add", mode, oid, stage });
      continue;
    }
    if (diffEntry) unmatchedDiffPaths.delete(path);
    entries.set(path, mode === SYMBOLIC_LINK_MODE
      ? { kind: "symlink", mode, oid, stage }
      : { kind: "regular", mode, oid, stage });
  }
  for (const path of unmatchedDiffPaths) {
    if (diffEntries.get(path)?.status !== "D") {
      throw new Error("Git index snapshot omits materialized diff paths");
    }
  }
  return entries;
}

function parseTreeOid(output: Buffer): string {
  const oid = output.toString("ascii").replace(/\r?\n$/u, "");
  if (!GIT_OBJECT_ID.test(oid)) throw new Error("invalid materialized Git tree identity");
  return oid;
}

function parseNulPaths(output: Buffer): string[] {
  if (!Buffer.isBuffer(output)) throw new TypeError("Git path listing must be bytes");
  if (output.length === 0) return [];
  if (output.at(-1) !== 0) throw new Error("invalid unterminated Git path listing");
  const paths = [];
  let offset = 0;
  while (offset < output.length) {
    const terminator = output.indexOf(0, offset);
    const pathBytes = output.subarray(offset, terminator);
    offset = terminator + 1;
    const path = pathBytes.toString("utf8");
    if (!Buffer.from(path, "utf8").equals(pathBytes) || !safeRepositoryPath(path)) {
      throw new Error("Git path listing contains an unsafe or non-UTF-8 path");
    }
    paths.push(path);
  }
  return paths;
}

export async function captureGitIndexSnapshot(repositoryRoot: string): Promise<GitIndexSnapshot> {
  await assertRepositoryToplevel(repositoryRoot);
  let headTreeOid: string | null = null;
  let headTreeBytes: Buffer = Buffer.alloc(0);
  try {
    const { stdout } = await runGit(repositoryRoot, [
      "rev-parse", "--verify", "--quiet", "HEAD^{tree}",
    ]);
    headTreeOid = parseTreeOid(stdout);
    ({ stdout: headTreeBytes } = await runGit(repositoryRoot, [
      "ls-tree", "--full-tree", "-r", "-z", headTreeOid,
    ]));
  } catch (error) {
    if (errorCode(error) !== 1) throw error;
  }
  const { stdout: stagedBytes } = await runGit(repositoryRoot, ["ls-files", "--stage", "-z"]);
  const { stdout: diffBytes } = await runGit(repositoryRoot, [
    "diff", "--cached", "--raw", "--no-abbrev", "--no-renames",
    "--ita-invisible-in-index", "-z",
  ]);
  return Object.freeze({
    version: INDEX_SNAPSHOT_VERSION,
    repositoryRoot,
    headTreeOid,
    entries: materializeIndexEntries(
      parseStagedIndexEntries(stagedBytes),
      parseMaterializedTree(headTreeBytes),
      parseRawIndexDiff(diffBytes),
    ),
  });
}

export function indexSnapshotPaths(snapshot: GitIndexSnapshot): string[] {
  if (snapshot?.version !== INDEX_SNAPSHOT_VERSION || !(snapshot.entries instanceof Map)) {
    throw new TypeError("invalid Git index snapshot");
  }
  return [...snapshot.entries.keys()];
}

export function indexSnapshotSymlinkPaths(snapshot: GitIndexSnapshot): string[] {
  return indexSnapshotPaths(snapshot)
    .filter(path => snapshot.entries.get(path)?.kind === "symlink");
}

export async function assertGitIndexSnapshotCurrent(snapshot: GitIndexSnapshot): Promise<void> {
  const expectedPaths = indexSnapshotPaths(snapshot);
  const current = await captureGitIndexSnapshot(snapshot.repositoryRoot);
  const currentPaths = indexSnapshotPaths(current);
  if (snapshot.headTreeOid !== current.headTreeOid || expectedPaths.length !== currentPaths.length) {
    throw new Error("TRACKED_FILE_CUSTODY_FAILED: Git index changed after snapshot");
  }
  for (const path of expectedPaths) {
    const expected = snapshot.entries.get(path);
    const observed = current.entries.get(path);
    if (expected?.kind !== observed?.kind
      || expected?.mode !== observed?.mode
      || expected?.oid !== observed?.oid
      || expected?.stage !== observed?.stage) {
      throw new Error("TRACKED_FILE_CUSTODY_FAILED: Git index changed after snapshot");
    }
  }
}

async function currentHeadCommit(repositoryRoot: string): Promise<string> {
  const { stdout } = await runGit(repositoryRoot, ["rev-parse", "--verify", "HEAD^{commit}"]);
  const oid = stdout.toString("ascii").replace(/\r?\n$/u, "");
  if (!GIT_OBJECT_ID.test(oid)) throw new Error("invalid HEAD commit identity");
  return oid;
}

export async function assertTrackedWorkspaceMatchesHead(
  repositoryRoot: string,
  { expectedHeadCommit, afterFirstPass, workingTreeProjections = [] }: WorkspaceVerificationOptions = {},
): Promise<void> {
  const initialHeadCommit = await currentHeadCommit(repositoryRoot);
  if (expectedHeadCommit !== undefined && initialHeadCommit !== expectedHeadCommit) {
    throw new Error(
      `TRACKED_FILE_CUSTODY_FAILED: HEAD ${initialHeadCommit} does not match expected commit `
      + expectedHeadCommit,
    );
  }
  const snapshot = await captureGitIndexSnapshot(repositoryRoot);
  if (snapshot.headTreeOid === null) {
    throw new Error("TRACKED_FILE_CUSTODY_FAILED: repository must have a committed HEAD");
  }

  const { stdout: headTreeBytes } = await runGit(repositoryRoot, [
    "ls-tree", "--full-tree", "-r", "-z", snapshot.headTreeOid,
  ]);
  const headEntries = parseMaterializedTree(headTreeBytes);
  const paths = indexSnapshotPaths(snapshot).sort();
  if (paths.length !== headEntries.size) {
    throw new Error("TRACKED_FILE_CUSTODY_FAILED: Git index differs from HEAD");
  }

  const expectedBlobs: string[] = [];
  for (const path of paths) {
    const indexEntry = snapshot.entries.get(path);
    const headEntry = headEntries.get(path);
    if (indexEntry?.kind !== "regular"
      || headEntry?.type !== "blob"
      || indexEntry.mode !== headEntry.mode
      || indexEntry.oid !== headEntry.oid) {
      throw new Error(`TRACKED_FILE_CUSTODY_FAILED: tracked path differs from HEAD: ${path}`);
    }
    expectedBlobs.push(indexEntry.oid);
  }

  const blobBytes = await readBlobBatch(repositoryRoot, expectedBlobs);
  const expectedByPath = new Map(paths.map((path, index) => [path, blobBytes[index]]));
  // A Host may supply a finite, authenticated source-to-working representation.
  // HEAD/index identity, regular-file modes and both read passes remain mandatory.
  const projectedPaths = new Set<string>();
  for (const projection of workingTreeProjections) {
    const original = expectedByPath.get(projection.path);
    if (projectedPaths.has(projection.path) || !Buffer.isBuffer(original)
      || snapshot.entries.get(projection.path)?.oid !== projection.sourceOid
      || !Buffer.isBuffer(projection.sourceBytes) || !original.equals(projection.sourceBytes)
      || !Buffer.isBuffer(projection.projectedBytes)) {
      throw new Error("TRACKED_FILE_CUSTODY_FAILED: invalid source projection");
    }
    projectedPaths.add(projection.path);
    expectedByPath.set(projection.path, Buffer.from(projection.projectedBytes));
  }
  // Windows file stats have no POSIX execute bits. HEAD and index modes
  // must still match above, and both working-tree passes check the exact bytes.
  const checkExecutable = process.platform !== "win32";
  const assertWorkingTreePass = async (orderedPaths: readonly string[]): Promise<void> => {
    for (const path of orderedPaths) {
      const workingTree = await readWorkingTreeRegularFile(path, repositoryRoot);
      const expectedExecutable = snapshot.entries.get(path)?.mode === "100755";
      const expected = expectedByPath.get(path);
      if (workingTree.kind !== "regular"
        || (checkExecutable && workingTree.executable !== expectedExecutable)
        || !Buffer.isBuffer(expected)
        || !workingTree.bytes.equals(expected)) {
        throw new Error(
          `TRACKED_FILE_CUSTODY_FAILED: working-tree bytes or mode differ from HEAD: ${path} `
          + `(${workingTree.kind})`,
        );
      }
    }
  };

  await assertWorkingTreePass(paths);
  await afterFirstPass?.();
  await assertWorkingTreePass([...paths].reverse());
  await assertGitIndexSnapshotCurrent(snapshot);
  if (await currentHeadCommit(repositoryRoot) !== initialHeadCommit) {
    throw new Error("TRACKED_FILE_CUSTODY_FAILED: HEAD changed during verification");
  }
}

export async function untrackedPathsInScope(snapshot: GitIndexSnapshot, pathspecs: readonly string[]): Promise<string[]> {
  const { stdout } = await runGit(snapshot.repositoryRoot, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
    "--",
    ...pathspecs,
  ]);
  return parseNulPaths(stdout);
}

export async function inspectIndexSnapshotFile(
  snapshot: GitIndexSnapshot,
  relativePath: string,
  { afterIndexLookup }: IndexReadOptions = {},
): Promise<IndexFileReadResult> {
  if (!safeRepositoryPath(relativePath)) return { kind: "unsafe" };
  const indexEntry = snapshot?.entries?.get(relativePath);
  if (!indexEntry) {
    const workingTree = await readWorkingTreeRegularFile(relativePath, snapshot.repositoryRoot);
    return workingTree.kind === "regular" ? { kind: "untracked" } : workingTree;
  }
  if (indexEntry.kind !== "regular") return { kind: indexEntry.kind };
  const workingTree = await readWorkingTreeRegularFile(relativePath, snapshot.repositoryRoot);
  if (workingTree.kind !== "regular") return workingTree;
  const { stdout: bytes } = await runGit(snapshot.repositoryRoot, [
    "cat-file",
    "blob",
    indexEntry.oid,
  ]);
  if (!workingTree.bytes.equals(bytes)) return { kind: "working-tree-diverged" };
  await afterIndexLookup?.({ oid: indexEntry.oid, path: relativePath });
  return {
    kind: "regular",
    tracked: true,
    oid: indexEntry.oid,
    bytes,
  };
}

export async function readIndexSnapshotFile(snapshot: GitIndexSnapshot, relativePath: string, label: string, options?: IndexReadOptions): Promise<Buffer> {
  const file = await inspectIndexSnapshotFile(snapshot, relativePath, options);
  if (file.kind !== "regular" || file.tracked !== true) {
    throw new Error(
      `TRACKED_FILE_CUSTODY_FAILED: ${label} must be a regular file from the captured Git index `
      + `whose working-tree bytes match that snapshot and whose path has no symbolic link: `
      + `${relativePath} (${file.kind})`,
    );
  }
  return file.bytes;
}

// Source fact only: this does not admit any working-tree representation.
export async function readIndexSnapshotBlob(snapshot: GitIndexSnapshot, relativePath: string): Promise<Buffer> {
  indexSnapshotPaths(snapshot);
  const entry = snapshot.entries.get(relativePath);
  if (!safeRepositoryPath(relativePath) || entry?.kind !== "regular") {
    throw new Error(`TRACKED_FILE_CUSTODY_FAILED: captured source is not regular: ${relativePath}`);
  }
  const { stdout } = await runGit(snapshot.repositoryRoot, ["cat-file", "blob", entry.oid]);
  return stdout;
}

export async function historicalFileVersions(relativePath: string, repositoryRoot: string): Promise<Buffer[]> {
  if (!safeRepositoryPath(relativePath)) throw new TypeError("unsafe historical file path");
  const { stdout: shallowBytes } = await runGit(repositoryRoot, [
    "rev-parse",
    "--is-shallow-repository",
  ]);
  if (shallowBytes.toString("utf8").trim() !== "false") {
    throw new Error("historical custody requires a complete non-shallow Git history");
  }
  await assertRepositoryToplevel(repositoryRoot);
  try {
    await runGit(repositoryRoot, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
  } catch {
    throw new Error("historical custody requires a committed HEAD; an unborn branch has no history");
  }
  const { stdout: logBytes } = await runGit(repositoryRoot, [
    "log",
    "--full-history",
    "-z",
    "--format=%H",
    "HEAD",
    "--",
    relativePath,
  ]);
  const commits = parseNulPaths(logBytes).filter(commit => GIT_OBJECT_ID.test(commit));
  if (commits.length === 0) {
    throw new Error(`historical custody file has no committed history: ${relativePath}`);
  }
  const oids: string[] = [];
  for (const commit of commits) {
    const { stdout: entryBytes } = await runGit(repositoryRoot, [
      "ls-tree",
      "-z",
      commit,
      "--",
      relativePath,
    ]);
    if (entryBytes.length === 0) continue;
    if (entryBytes.at(-1) !== 0 || entryBytes.indexOf(0) !== entryBytes.length - 1) {
      throw new Error(`historical custody file is not regular at ${commit}: ${relativePath}`);
    }
    const record = entryBytes.subarray(0, -1);
    const tab = record.indexOf(0x09);
    const header = tab < 0 ? "" : record.subarray(0, tab).toString("ascii");
    const match = /^(\S+) (\S+) (\S+)$/u.exec(header);
    const pathBytes = tab < 0 ? Buffer.alloc(0) : record.subarray(tab + 1);
    if (!match || match[1] === undefined || match[3] === undefined
      || !REGULAR_FILE_MODE.test(match[1])
      || match[2] !== "blob"
      || !GIT_OBJECT_ID.test(match[3])
      || !pathBytes.equals(Buffer.from(relativePath, "utf8"))) {
      throw new Error(`historical custody file is not regular at ${commit}: ${relativePath}`);
    }
    oids.push(match[3]);
  }
  return readBlobBatch(repositoryRoot, oids);
}

// One cat-file process for every requested blob; the stream is
// "<oid> blob <size>\n<bytes>\n" per requested object. The stream is read with spawn and no
// execFile maxBuffer: when execFile exceeds maxBuffer it destroys stdout and kills git, and the
// caller sees a truncated stream or a killed child instead of a size error. The explicit bound
// below fails loudly instead. The promise settles only in "close", so the function never returns
// while git is alive (on Windows a live git.exe still holds the working directory).
export async function readBlobBatch(
  repositoryRoot: string,
  oids: readonly string[],
  { maxOutputBytes = MAX_BLOB_BATCH_BYTES }: { readonly maxOutputBytes?: number | undefined } = {},
): Promise<Buffer[]> {
  if (oids.length === 0) return [];
  const child = spawn("git", [
    "--no-replace-objects", "cat-file", "--batch=%(objectname) %(objecttype) %(objectsize)",
  ], {
    cwd: repositoryRoot,
    env: hermeticGitEnvironment(),
    stdio: ["pipe", "pipe", "pipe"],
  });
  const finished = new Promise<Buffer>((resolveOutput, reject) => {
    const chunks: Buffer[] = [];
    let received = 0;
    let overflow: Error | null = null;
    let stdinError: Error | null = null;
    let stderrTail: Buffer = Buffer.alloc(0);
    child.stdout.on("data", (chunk: Buffer) => {
      if (overflow) return;
      received += chunk.length;
      if (received > maxOutputBytes) {
        overflow = new Error(
          `TRACKED_FILE_CUSTODY_FAILED: git cat-file --batch output exceeds the ${maxOutputBytes}-byte limit `
          + `(received at least ${received} bytes for ${oids.length} objects)`,
        );
        child.kill();
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderrTail = Buffer.concat([stderrTail, chunk]).subarray(-STDERR_TAIL_BYTES);
    });
    // A spawn failure leaves no process to wait for.
    child.on("error", reject);
    // EPIPE after an early exit or a kill is reported from "close", after the exit status.
    child.stdin.on("error", error => { stdinError = error; });
    child.on("close", (code, signal) => {
      if (overflow) reject(overflow);
      else if (code !== 0) {
        const detail = stderrTail.toString("utf8").trim();
        reject(new Error(
          `TRACKED_FILE_CUSTODY_FAILED: git cat-file --batch exited with ${code ?? signal}`
          + (detail ? `: ${detail}` : ""),
        ));
      } else if (stdinError) reject(stdinError);
      else resolveOutput(Buffer.concat(chunks));
    });
  });
  child.stdin.end(`${oids.join("\n")}\n`);
  return parseBlobBatchOutput(await finished, oids);
}

export function parseBlobBatchOutput(output: Buffer, oids: readonly string[]): Buffer[] {
  const versions: Buffer[] = [];
  let offset = 0;
  for (const oid of oids) {
    const newline = output.indexOf(0x0a, offset);
    if (newline < 0) {
      throw new Error(
        `TRACKED_FILE_CUSTODY_FAILED: git cat-file batch stream ended before the header of ${oid} `
        + `(${output.length} bytes received, ${versions.length} of ${oids.length} objects read)`,
      );
    }
    const header = /^(\S+) (\S+) ([0-9]+)$/u.exec(output.subarray(offset, newline).toString("ascii"));
    if (!header || header[1] !== oid || header[2] !== "blob") {
      throw new Error(`TRACKED_FILE_CUSTODY_FAILED: custody blob ${oid} is missing or not a blob`);
    }
    const size = Number(header[3]);
    const start = newline + 1;
    if (start + size + 1 > output.length) {
      throw new Error(
        `TRACKED_FILE_CUSTODY_FAILED: git cat-file batch stream is truncated in ${oid}: `
        + `${output.length} bytes received, at least ${start + size + 1} expected `
        + `(${versions.length} of ${oids.length} objects read)`,
      );
    }
    if (output[start + size] !== 0x0a) {
      throw new Error(`TRACKED_FILE_CUSTODY_FAILED: git cat-file batch object ${oid} is not followed by a line feed`);
    }
    versions.push(output.subarray(start, start + size));
    offset = start + size + 1;
  }
  if (offset !== output.length) {
    throw new Error(
      `TRACKED_FILE_CUSTODY_FAILED: git cat-file batch stream has ${output.length - offset} unexpected trailing bytes`,
    );
  }
  return versions;
}

// Navigation reads intentionally observe the working tree so local edits are visible.
// They prove only that the path is a tracked, in-repository regular file.
export async function inspectTrackedWorkingTreeRegularFile(relativePath: string, repositoryRoot: string): Promise<TrackedFileReadResult> {
  const workingTree = await readWorkingTreeRegularFile(relativePath, repositoryRoot);
  if (workingTree.kind !== "regular") return workingTree;
  const indexEntry = await exactIndexEntry(relativePath, repositoryRoot);
  if (indexEntry.kind !== "regular") return { kind: indexEntry.kind };
  return {
    kind: "regular",
    tracked: true,
    bytes: workingTree.bytes,
  };
}

export async function readTrackedWorkingTreeRegularFile(relativePath: string, repositoryRoot: string, label: string): Promise<Buffer> {
  const file = await inspectTrackedWorkingTreeRegularFile(relativePath, repositoryRoot);
  if (file.kind !== "regular" || file.tracked !== true) {
    throw new Error(
      `TRACKED_FILE_CUSTODY_FAILED: ${label} must be a regular tracked file `
      + `with no symbolic-link path: ${relativePath} (${file.kind})`,
    );
  }
  return file.bytes;
}

// Accepted authority reads use the exact blob named by the index, never pathname bytes.
// The callback is a narrow test seam for deterministic replacement-race regression evidence.
export async function inspectAcceptedAuthorityFile(
  relativePath: string,
  repositoryRoot: string,
  { afterIndexLookup }: IndexReadOptions = {},
): Promise<IndexFileReadResult> {
  const workingTree = await readWorkingTreeRegularFile(relativePath, repositoryRoot);
  if (workingTree.kind !== "regular") return workingTree;
  const indexEntry = await exactIndexEntry(relativePath, repositoryRoot);
  if (indexEntry.kind !== "regular") return { kind: indexEntry.kind };
  const { stdout: bytes } = await runGit(repositoryRoot, ["cat-file", "blob", indexEntry.oid]);
  if (!workingTree.bytes.equals(bytes)) return { kind: "working-tree-diverged" };
  await afterIndexLookup?.({ oid: indexEntry.oid, path: relativePath });
  return {
    kind: "regular",
    tracked: true,
    oid: indexEntry.oid,
    bytes,
  };
}

export async function readAcceptedAuthorityFile(relativePath: string, repositoryRoot: string, label: string, options?: IndexReadOptions): Promise<Buffer> {
  const file = await inspectAcceptedAuthorityFile(relativePath, repositoryRoot, options);
  if (file.kind !== "regular" || file.tracked !== true) {
    throw new Error(
      `TRACKED_FILE_CUSTODY_FAILED: ${label} must be a regular tracked index file `
      + `whose working-tree bytes match the index and whose path has no symbolic link: `
      + `${relativePath} (${file.kind})`,
    );
  }
  return file.bytes;
}
