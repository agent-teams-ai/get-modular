import { chmod, link, lstat, mkdir, mkdtemp, rename, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { Edit } from "../../contracts.ts";
import {
  applyNewDirectoryCreates, CreateRefusal, exactName, exclusiveWrite, inspectDirectory, readRegularText, sameIdentity,
  validateCreates, validateEditPaths, type CreatePlan, type Identity, type StageWrite,
} from "./create-files.ts";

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

/** Requires a project with one writer. Rechecks detect observed drift before replacing files. */
export async function applyEdits(
  root: string,
  edits: readonly Edit[],
  beforeCommit?: BeforeCommit,
  empty?: EmptyRoot,
  onStage?: (stage: string) => Promise<void>,
): Promise<EditReceipt> {
  if (empty === undefined) {
    validateEditPaths(edits);
  } else {
    validateCreates(edits);
  }
  const original = await inspectDirectory(root);
  const owned = new Map<string, { readonly identity: Identity; readonly names: Set<string> }>();
  if (empty !== undefined) {
    if (!sameIdentity(empty.parent, original.parent) || !sameIdentity(empty.target, original.target!) || original.names.length !== 0) {
      throw new CreateRefusal("create.destination-changed", ".");
    }
    owned.set(root, { identity: empty.target, names: new Set() });
  }
  const verifyRoot = async (path: string) => {
    const current = await inspectDirectory(root);
    if (!sameIdentity(original.parent, current.parent) || !sameIdentity(original.target!, current.target!)) {
      throw new CreateRefusal(empty === undefined ? "add.project-changed" : "create.destination-changed", path);
    }
  };
  const verifyOwned = async () => {
    for (const [directory, expected] of owned) {
      const actual = await inspectDirectory(directory);
      if (!sameIdentity(actual.target!, expected.identity) || actual.names.length !== expected.names.size
        || actual.names.some(name => !expected.names.has(name))) {
        throw new CreateRefusal("create.destination-changed", ".");
      }
    }
  };
  const verify = async ({ path, before }: Edit) => {
    await verifyRoot(path);
    for (let directory = dirname(join(root, path)); directory !== root; directory = dirname(directory)) {
      const recorded = owned.get(directory);
      if (recorded !== undefined && !sameIdentity(recorded.identity, (await inspectDirectory(directory)).target!)) {
        throw new CreateRefusal("create.destination-changed", path);
      }
    }
    const target = await editTarget(root, path);
    if (target.bytes !== before) {
      throw new CreateRefusal("add.before-changed", path);
    }
    return target;
  };
  const modes = new Map<string, number | undefined>();
  for (const edit of edits) {
    modes.set(edit.path, (await verify(edit)).mode);
  }
  if (edits.length === 0) {
    return { complete: true, applied: [], pending: [], restored: [], recovery: [] };
  }

  const stage = await mkdtemp(join(root, empty === undefined ? ".gm-add-" : ".gm-init-"));
  const stageIdentity = (await inspectDirectory(stage)).target!;
  if (onStage !== undefined) {
    // Publishing the stage lets a caller record it before any file is replaced.
    try {
      await onStage(stage);
    } catch {
      await rm(stage, { recursive: true, force: true });
      throw new CreateRefusal("add.stage-record-failed", ".");
    }
  }
  owned.get(root)?.names.add(basename(stage));
  const staged = edits.map((edit, index) => ({
    edit, next: join(stage, `next-${index}`), backup: edit.before === null ? null : join(stage, `before-${index}`),
  }));
  const applied: typeof staged = [];
  const createdDirectories: { readonly path: string; readonly identity: Identity }[] = [];
  const linkedFiles = new Map<string, Identity>();
  const restored: string[] = [];
  const recovery: Recovery[] = [];
  let path = ".";
  let receipt: EditReceipt;
  try {
    for (const { edit, next, backup } of staged) {
      path = edit.path;
      const mode = modes.get(path);
      if (empty === undefined) {
        await stageFile(next, edit.after, mode);
      } else {
        try {
          await empty.write(next, edit.after);
        } catch {
          throw new CreateRefusal("create.stage-write-failed", path);
        }
      }
      if (backup !== null && edit.before !== null) {
        await stageFile(backup, edit.before, mode);
      }
    }
    for (const item of staged) {
      const { edit, next } = item;
      path = edit.path;
      if (beforeCommit !== undefined) {
        await beforeCommit(path);
      }
      await verifyOwned();
      const { output, missing } = await verify(edit);
      for (const directory of missing) {
        await mkdir(directory);
        const identity = (await inspectDirectory(directory)).target!;
        createdDirectories.push({ path: directory, identity });
        if (empty !== undefined) {
          owned.get(dirname(directory))?.names.add(basename(directory));
          owned.set(directory, { identity, names: new Set() });
        }
      }
      if (edit.before === null) {
        const identity = await lstat(next, { bigint: true });
        if (!identity.isFile()) {
          throw new CreateRefusal("add.staged-file-changed", path);
        }
        await link(next, output);
        linkedFiles.set(path, identity);
        owned.get(dirname(output))?.names.add(basename(output));
      } else {
        await rename(next, output);
      }
      applied.push(item);
    }
    if (empty !== undefined) {
      await verifyRoot(".");
      await verifyOwned();
    }
    receipt = { complete: true, applied: applied.map(item => item.edit.path), pending: [], restored, recovery };
  } catch (error) {
    for (const { edit, backup } of applied.toReversed()) {
      try {
        const { output } = await verify({ ...edit, before: edit.after });
        if (backup === null) {
          const identity = linkedFiles.get(edit.path);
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
    for (const { path: directory, identity } of createdDirectories.toReversed()) {
      try {
        await verifyRoot(".");
        const current = (await inspectDirectory(directory)).target!;
        if (sameIdentity(identity, current)) {
          await rmdir(directory);
        }
      } catch {
        // A directory may now contain author-owned files.
      }
    }
    receipt = {
      complete: false, applied: applied.map(item => item.edit.path),
      pending: staged.slice(applied.length).map(item => item.edit.path), restored, recovery,
      issue: error instanceof CreateRefusal ? { code: error.code, path: error.path } : { code: "add.write-failed", path },
    };
  }
  if (recovery.some(item => item.backup !== null)) {
    return { ...receipt, retainedStage: stage };
  }
  try {
    await verifyRoot(".");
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
