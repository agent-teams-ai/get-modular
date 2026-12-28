import { chmod, link, lstat, mkdir, mkdtemp, rename, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Edit } from "../../contracts.ts";
import { CreateRefusal, exactName, inspectDirectory, readRegularText, validateEditPaths } from "./create-files.ts";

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

/** Requires a project with one writer. Rechecks detect observed drift before replacing files. */
export async function applyEdits(
  root: string,
  edits: readonly Edit[],
  beforeCommit?: (path: string) => Promise<void>,
): Promise<EditReceipt> {
  validateEditPaths(edits);
  const original = (await inspectDirectory(root)).target!;
  const verify = async ({ path, before }: Edit) => {
    const current = (await inspectDirectory(root)).target!;
    if (original.dev !== current.dev || original.ino !== current.ino) {
      throw new CreateRefusal("add.project-changed", path);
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

  const stage = await mkdtemp(join(root, ".gm-add-"));
  const staged = edits.map((edit, index) => ({
    edit, next: join(stage, `next-${index}`), backup: edit.before === null ? null : join(stage, `before-${index}`),
  }));
  const applied: typeof staged = [];
  const createdDirectories: string[] = [];
  const restored: string[] = [];
  const recovery: Recovery[] = [];
  let path = ".";
  let receipt: EditReceipt;
  try {
    for (const { edit, next, backup } of staged) {
      path = edit.path;
      const mode = modes.get(path);
      await stageFile(next, edit.after, mode);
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
      const { output, missing } = await verify(edit);
      for (const directory of missing) {
        await mkdir(directory);
        createdDirectories.push(directory);
      }
      if (edit.before === null) {
        await link(next, output);
      } else {
        await rename(next, output);
      }
      applied.push(item);
    }
    receipt = { complete: true, applied: applied.map(item => item.edit.path), pending: [], restored, recovery };
  } catch (error) {
    for (const { edit, backup } of applied.toReversed()) {
      try {
        const { output } = await verify({ ...edit, before: edit.after });
        if (backup === null) {
          await unlink(output);
        } else {
          await rename(backup, output);
        }
        restored.push(edit.path);
      } catch {
        recovery.push({ path: edit.path, backup });
      }
    }
    for (const directory of createdDirectories.toReversed()) {
      try {
        await rmdir(directory);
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
    await rm(stage, { recursive: true });
    return receipt;
  } catch {
    return { ...receipt, complete: false, retainedStage: stage,
      issue: receipt.issue ?? { code: "add.stage-retained", path: "." } };
  }
}
