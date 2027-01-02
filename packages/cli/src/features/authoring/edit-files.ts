import { chmod, link, lstat, mkdir, mkdtemp, rename, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { Edit } from "../../contracts.js";
import {
  applyNewDirectoryCreates, CreateRefusal, exactName, exclusiveWrite, inspectDirectory, readRegularText, sameIdentity,
  validateCreates, validateEditPaths, type CreatePlan, type Identity, type StageWrite,
} from "./create-files.js";

async function editTarget(root: string, path: string) {
  const parts = path.split("/");
  let parent = root;
  const missing: string[] = [];
  for (const name of parts.slice(0, -1)) {
    const next = join(parent, name);
    if (missing.length || !await exactName(parent, name, path)) {
      missing.push(next);
    } else if (!(await lstat(next)).isDirectory()) {
      throw new CreateRefusal("add.unsafe-directory", path);
    }
    parent = next;
  }

  const name = parts.at(-1)!;
  const output = join(parent, name);
  if (missing.length > 0 || !await exactName(parent, name, path)) {
    return { output, bytes: null, mode: undefined, missing };
  }
  const bytes = await readRegularText(output, path);
  return { output, bytes, mode: (await lstat(output)).mode & 0o777, missing };
}

type Recovery = { readonly path: string; readonly backup: string | null };

export interface EditReceipt {
  readonly complete: boolean;
  readonly applied: readonly string[];
  readonly pending: readonly string[];
  readonly restored: readonly string[];
  readonly recovery: readonly Recovery[];
  readonly retainedStage?: string;
  readonly issue?: { readonly code: string; readonly path: string };
}

async function stageFile(file: string, text: string, mode: number | undefined): Promise<void> {
  await writeFile(file, text, { flag: "wx", mode });
  if (mode !== undefined) {
    await chmod(file, mode);
  }
}

type EmptyRoot = { readonly parent: Identity; readonly target: Identity; readonly write: StageWrite };
type BeforeCommit = (path: string) => Promise<void>;

type DirectoryState = Awaited<ReturnType<typeof inspectDirectory>>;
type OwnedDirectory = { readonly identity: Identity; readonly names: Set<string> };
type StagedEdit = {
  readonly edit: Edit;
  readonly next: string;
  readonly backup: string | null;
};

interface EditRun {
  readonly root: string;
  readonly edits: readonly Edit[];
  readonly beforeCommit: BeforeCommit | undefined;
  readonly empty: EmptyRoot | undefined;
  readonly onStage: ((stage: string) => Promise<void>) | undefined;
  readonly original: DirectoryState;
  readonly owned: Map<string, OwnedDirectory>;
  readonly modes: Map<string, number | undefined>;
}

async function verifyRoot(run: EditRun, path: string): Promise<void> {
  const current = await inspectDirectory(run.root);
  if (!sameIdentity(run.original.parent, current.parent) || !sameIdentity(run.original.target!, current.target!)) {
    throw new CreateRefusal(run.empty === undefined ? "add.project-changed" : "create.destination-changed", path);
  }
}

async function verifyOwned(run: EditRun): Promise<void> {
  for (const [directory, expected] of run.owned) {
    const actual = await inspectDirectory(directory);
    if (!sameIdentity(actual.target!, expected.identity) || actual.names.length !== expected.names.size
      || actual.names.some(name => !expected.names.has(name))) {
      throw new CreateRefusal("create.destination-changed", ".");
    }
  }
}

async function verifyEdit(run: EditRun, edit: Edit) {
  await verifyRoot(run, edit.path);
  for (let directory = dirname(join(run.root, edit.path)); directory !== run.root; directory = dirname(directory)) {
    const recorded = run.owned.get(directory);
    if (recorded !== undefined && !sameIdentity(recorded.identity, (await inspectDirectory(directory)).target!)) {
      throw new CreateRefusal("create.destination-changed", edit.path);
    }
  }
  const target = await editTarget(run.root, edit.path);
  if (target.bytes !== edit.before) {
    throw new CreateRefusal("add.before-changed", edit.path);
  }
  return target;
}

async function prepareEditRun(
  root: string, edits: readonly Edit[], beforeCommit: BeforeCommit | undefined, empty: EmptyRoot | undefined,
  onStage: ((stage: string) => Promise<void>) | undefined,
): Promise<EditRun> {
  if (empty === undefined) {
    validateEditPaths(edits);
  } else {
    validateCreates(edits);
  }
  const original = await inspectDirectory(root);
  const owned = new Map<string, OwnedDirectory>();
  if (empty !== undefined) {
    if (!sameIdentity(empty.parent, original.parent) || !sameIdentity(empty.target, original.target!) || original.names.length !== 0) {
      throw new CreateRefusal("create.destination-changed", ".");
    }
    owned.set(root, { identity: empty.target, names: new Set() });
  }
  const run: EditRun = { root, edits, beforeCommit, empty, onStage, original, owned, modes: new Map() };
  for (const edit of edits) {
    run.modes.set(edit.path, (await verifyEdit(run, edit)).mode);
  }
  return run;
}

async function createStage(run: EditRun): Promise<{ readonly stage: string; readonly stageIdentity: Identity }> {
  const stage = await mkdtemp(join(run.root, run.empty === undefined ? ".gm-add-" : ".gm-init-"));
  const stageIdentity = (await inspectDirectory(stage)).target!;
  if (run.onStage !== undefined) {
    // Publishing the stage lets a caller record it before any file is replaced.
    try {
      await run.onStage(stage);
    } catch {
      await rm(stage, { recursive: true, force: true });
      throw new CreateRefusal("add.stage-record-failed", ".");
    }
  }
  run.owned.get(run.root)?.names.add(basename(stage));
  return { stage, stageIdentity };
}

async function stageOne(run: EditRun, item: StagedEdit): Promise<void> {
  const { edit, next, backup } = item;
  const mode = run.modes.get(edit.path);
  if (run.empty === undefined) {
    await stageFile(next, edit.after, mode);
  } else {
    try {
      await run.empty.write(next, edit.after);
    } catch {
      throw new CreateRefusal("create.stage-write-failed", edit.path);
    }
  }
  if (backup !== null && edit.before !== null) {
    await stageFile(backup, edit.before, mode);
  }
}

interface ApplyState {
  readonly applied: StagedEdit[];
  readonly createdDirectories: { readonly path: string; readonly identity: Identity }[];
  readonly linkedFiles: Map<string, Identity>;
}

async function ensureDirectories(run: EditRun, missing: readonly string[], state: ApplyState): Promise<void> {
  for (const directory of missing) {
    await mkdir(directory);
    const identity = (await inspectDirectory(directory)).target!;
    state.createdDirectories.push({ path: directory, identity });
    if (run.empty !== undefined) {
      run.owned.get(dirname(directory))?.names.add(basename(directory));
      run.owned.set(directory, { identity, names: new Set() });
    }
  }
}

async function applyItem(run: EditRun, item: StagedEdit, state: ApplyState): Promise<void> {
  const { edit, next } = item;
  if (run.beforeCommit !== undefined) {
    await run.beforeCommit(edit.path);
  }
  await verifyOwned(run);
  const { output, missing } = await verifyEdit(run, edit);
  await ensureDirectories(run, missing, state);
  if (edit.before === null) {
    const identity = await lstat(next, { bigint: true });
    if (!identity.isFile()) {
      throw new CreateRefusal("add.staged-file-changed", edit.path);
    }
    await link(next, output);
    state.linkedFiles.set(edit.path, identity);
    run.owned.get(dirname(output))?.names.add(basename(output));
  } else {
    await rename(next, output);
  }
  state.applied.push(item);
}

async function rollbackApplied(
  run: EditRun, state: ApplyState, restored: string[], recovery: Recovery[],
): Promise<void> {
  for (const { edit, backup } of state.applied.toReversed()) {
    try {
      const { output } = await verifyEdit(run, { ...edit, before: edit.after });
      if (backup === null) {
        const identity = state.linkedFiles.get(edit.path);
        const actual = await lstat(output, { bigint: true });
        if (identity === undefined || !actual.isFile() || !sameIdentity(identity, actual)) {
          throw new CreateRefusal("add.applied-file-changed", edit.path);
        }
        await unlink(output);
      } else {
        await rename(backup, output);
      }
      restored.push(edit.path);
    } catch {
      recovery.push({ path: edit.path, backup });
    }
  }
  for (const { path: directory, identity } of state.createdDirectories.toReversed()) {
    try {
      await verifyRoot(run, ".");
      const current = (await inspectDirectory(directory)).target!;
      if (sameIdentity(identity, current)) {
        await rmdir(directory);
      }
    } catch {
      // A directory may now contain author-owned files.
    }
  }
}

async function finishReceipt(
  run: EditRun, receipt: EditReceipt, stage: string, stageIdentity: Identity, recovery: readonly Recovery[],
): Promise<EditReceipt> {
  if (recovery.some(item => item.backup !== null)) {
    return { ...receipt, retainedStage: stage };
  }
  try {
    await verifyRoot(run, ".");
    if (!sameIdentity(stageIdentity, (await inspectDirectory(stage)).target!)) {
      throw new CreateRefusal("add.stage-changed", ".");
    }
    await rm(stage, { recursive: true });
    return receipt;
  } catch {
    return { ...receipt, complete: false, retainedStage: stage,
      issue: receipt.issue ?? { code: "add.stage-retained", path: "." } };
  }
}

/** Requires a project with one writer. Rechecks detect observed drift before replacing files. */
export async function applyEdits(
  root: string,
  edits: readonly Edit[],
  beforeCommit?: BeforeCommit,
  empty?: EmptyRoot,
  onStage?: (stage: string) => Promise<void>,
): Promise<EditReceipt> {
  const run = await prepareEditRun(root, edits, beforeCommit, empty, onStage);
  if (edits.length === 0) {
    return { complete: true, applied: [], pending: [], restored: [], recovery: [] };
  }

  const { stage, stageIdentity } = await createStage(run);
  const staged: StagedEdit[] = edits.map((edit, index) => ({
    edit, next: join(stage, `next-${index}`), backup: edit.before === null ? null : join(stage, `before-${index}`),
  }));
  const state: ApplyState = { applied: [], createdDirectories: [], linkedFiles: new Map() };
  const restored: string[] = [];
  const recovery: Recovery[] = [];
  let path = ".";
  let receipt: EditReceipt;
  try {
    for (const item of staged) {
      path = item.edit.path;
      await stageOne(run, item);
    }
    for (const item of staged) {
      path = item.edit.path;
      await applyItem(run, item, state);
    }
    if (run.empty !== undefined) {
      await verifyRoot(run, ".");
      await verifyOwned(run);
    }
    receipt = { complete: true, applied: state.applied.map(item => item.edit.path), pending: [], restored, recovery };
  } catch (error) {
    await rollbackApplied(run, state, restored, recovery);
    receipt = {
      complete: false, applied: state.applied.map(item => item.edit.path),
      pending: staged.slice(state.applied.length).map(item => item.edit.path), restored, recovery,
      issue: error instanceof CreateRefusal ? { code: error.code, path: error.path } : { code: "add.write-failed", path },
    };
  }
  return finishReceipt(run, receipt, stage, stageIdentity, recovery);
}

export async function applyStarterCreates(
  target: string, plan: CreatePlan, write: StageWrite = exclusiveWrite, beforeCommit?: BeforeCommit,
): Promise<void> {
  if (plan.destination.target === null) {
    await applyNewDirectoryCreates(target, plan, write);
    return;
  }
  if (plan.destination.names.length !== 0) {
    throw new CreateRefusal("create.destination-occupied", ".");
  }
  // Existing empty roots are populated by exclusive links. The root itself is never replaced.
  const result = await applyEdits(target, plan.edits, beforeCommit, {
    parent: plan.destination.parent, target: plan.destination.target, write,
  });
  if (result.recovery.length !== 0) {
    throw new CreateRefusal("create.rollback-incomplete", result.recovery[0]!.path);
  }
  if (!result.complete) {
    throw new CreateRefusal(result.issue?.code ?? "init.write-failed", result.issue?.path ?? ".");
  }
}
