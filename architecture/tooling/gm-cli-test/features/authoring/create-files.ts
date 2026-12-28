import { Buffer } from "node:buffer";
import { lstat, mkdir, mkdtemp, open, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, parse, sep } from "node:path";
import type { Edit } from "../../contracts.ts";

type Identity = { readonly dev: bigint; readonly ino: bigint };
type Destination = {
  readonly parent: Identity;
  readonly target: Identity | null;
  readonly names: readonly string[];
};
type FileState = "unchanged" | "different" | "missing";
export type CreatePlan = {
  readonly destination: Destination;
  readonly edits: readonly Edit[];
  readonly files: readonly { readonly path: string; readonly state: FileState }[];
  readonly preserved: readonly string[];
};

export class CreateRefusal extends Error {
  readonly code: string;
  readonly path: string;
  constructor(code: string, path: string) {
    super(code);
    this.code = code;
    this.path = path;
  }
}

const folded = (name: string) => name.normalize("NFC").toLowerCase();
const sameIdentity = (a: Identity, b: Identity) => a.dev === b.dev && a.ino === b.ino;
const refuse = (code: string, path: string): never => { throw new CreateRefusal(code, path); };

export async function exactName(directory: string, name: string, path: string): Promise<boolean> {
  const aliases = (await readdir(directory)).filter(item => folded(item) === folded(name));
  if (aliases.some(alias => alias !== name)) {
    refuse("create.case-collision", path);
  }
  return aliases.length > 0;
}

async function plainDirectory(path: string, label: string): Promise<Identity> {
  const entry = await lstat(path, { bigint: true });
  if (!entry.isDirectory()) {
    refuse("create.unsafe-directory", label);
  }
  return entry;
}

export async function inspectDirectory(target: string, allowMissing = false): Promise<Destination> {
  const { root } = parse(target);
  if (!isAbsolute(target) || normalize(target) !== target || root === target) {
    refuse("create.invalid-root", ".");
  }
  const segments = target.slice(root.length).split(sep);
  let prefix = root;
  let parent = await plainDirectory(root, ".");
  for (const [index, segment] of segments.entries()) {
    const leaf = index === segments.length - 1;
    const next = join(prefix, segment);
    if (!(await exactName(prefix, segment, "."))) {
      if (allowMissing && leaf) {
        return { parent, target: null, names: [] };
      }
      refuse("create.parent-missing", ".");
    }
    const identity = await plainDirectory(next, ".");
    if (leaf) {
      return { parent, target: identity, names: (await readdir(next)).toSorted() };
    }
    parent = identity;
    prefix = next;
  }
  return refuse("create.invalid-root", ".");
}

export async function readRegularText(file: string, label: string): Promise<string> {
  const entry = await lstat(file, { bigint: true });
  if (!entry.isFile()) {
    refuse("create.unsafe-file", label);
  }
  const handle = await open(file, "r");
  try {
    const current = await handle.stat({ bigint: true });
    if (!current.isFile() || !sameIdentity(entry, current)) {
      refuse("create.file-changed", label);
    }
    const bytes = await handle.readFile();
    const text = bytes.toString("utf8");
    if (!Buffer.from(text, "utf8").equals(bytes)) {
      refuse("create.invalid-text", label);
    }
    return text;
  } finally {
    await handle.close();
  }
}

export function validateEditPaths(edits: readonly Edit[]): void {
  const prefixes = new Map<string, { readonly path: string; readonly leaf: boolean }>();
  for (const edit of edits) {
    const segments = edit.path.split("/");
    for (const [index, segment] of segments.entries()) {
      if (segment === "" || segment === "." || segment === ".." || /[<>:"\\|?*]/u.test(segment)
        || segment.split("").some(char => char.charCodeAt(0) < 32) || /[ .]$/u.test(segment)
        || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(segment)) {
        refuse("create.unsafe-path", edit.path);
      }
      const path = segments.slice(0, index + 1).join("/");
      const key = folded(path);
      const leaf = index === segments.length - 1;
      const known = prefixes.get(key);
      if (known !== undefined && (known.path !== path || known.leaf !== leaf || leaf)) {
        refuse("create.path-collision", edit.path);
      }
      prefixes.set(key, { path, leaf });
    }
  }
}

function validateCreates(edits: readonly Edit[]): void {
  validateEditPaths(edits);
  for (const edit of edits) {
    if (edit.before !== null) {
      refuse("create.replacement-not-allowed", edit.path);
    }
  }
}

async function existingState(target: string, edit: Edit): Promise<FileState> {
  let directory = target;
  const segments = edit.path.split("/");
  for (const [index, segment] of segments.entries()) {
    if (!(await exactName(directory, segment, edit.path))) {
      return "missing";
    }
    const name = join(directory, segment);
    if (index === segments.length - 1) {
      return (await readRegularText(name, edit.path)) === edit.after ? "unchanged" : "different";
    }
    await plainDirectory(name, edit.path);
    directory = name;
  }
  return "missing";
}

export async function planCreates(target: string, expected: readonly Edit[]): Promise<CreatePlan> {
  validateCreates(expected);
  const destination = await inspectDirectory(target, true);
  if (destination.names.length === 0) {
    return { destination, edits: expected, files: [], preserved: [] };
  }
  const files = await Promise.all(expected.map(async edit => ({ path: edit.path, state: await existingState(target, edit) })));
  const expectedRoots = new Set(expected.map(edit => edit.path.split("/")[0]));
  const preserved = destination.names.filter(name => !expectedRoots.has(name));
  return { destination, edits: [], files, preserved };
}

type StageWrite = (path: string, text: string) => Promise<void>;
const exclusiveWrite: StageWrite = (path, text) => writeFile(path, text, { flag: "wx" });

/** Materialize only new files for one writer. No claim is made against hostile concurrent path swaps. */
export async function applyCreates(target: string, plan: CreatePlan, write: StageWrite = exclusiveWrite): Promise<void> {
  validateCreates(plan.edits);
  if (plan.destination.names.length > 0) {
    refuse("create.destination-occupied", ".");
  }
  if (plan.edits.length === 0) {
    return;
  }
  const parent = dirname(target);
  const recheck = async () => {
    const current = await inspectDirectory(target, true);
    const previous = plan.destination;
    const sameTarget = previous.target === null ? current.target === null
      : current.target !== null && sameIdentity(previous.target, current.target);
    if (!sameIdentity(current.parent, previous.parent) || !sameTarget || current.names.length > 0) {
      refuse("create.destination-changed", ".");
    }
  };

  await recheck();
  const stage = await mkdtemp(join(parent, ".gm-init-"));
  const identity = await plainDirectory(stage, ".");
  let committed = false;
  try {
    for (const { path, after } of plan.edits) {
      const file = join(stage, ...path.split("/"));
      await mkdir(dirname(file), { recursive: true });
      try {
        await write(file, after);
      } catch {
        refuse("create.stage-write-failed", path);
      }
    }
    await recheck();
    await rename(stage, target);
    committed = true;
  } finally {
    if (!committed && sameIdentity(await plainDirectory(stage, "."), identity)) {
      await rm(stage, { recursive: true });
    }
  }
}
