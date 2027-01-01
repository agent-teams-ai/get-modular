import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, realpathSync, statSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CodemodProject } from "./project.ts";
import { analyzeCodemod } from "./analyze.ts";
import { CreateRefusal, readRegularText } from "../gm-cli-test/features/authoring/create-files.ts";
import { applyEdits } from "../gm-cli-test/features/authoring/edit-files.ts";
import factoryHandle from "./0.2-0.3/factory-handle.ts";
import entries from "./0.4-0.5/entries.mjs";
import prepare from "./0.4-0.5/prepare.mjs";
import isolate from "./0.4-0.5/isolate.mjs";
import typeNames from "./0.4-0.5/type-names.mjs";
import imports from "./0.4-0.5/imports.mjs";
import { reportAll } from "./0.4-0.5/shared.ts";
import scopePreflight from "./0.8-0.9/scope-preflight.ts";

// One entry per breaking minor: `<from>-<to>` runs these transforms in order.
const CODEMODS = { "0.2-0.3": [factoryHandle], "0.4-0.5": [entries, prepare, isolate, typeNames, imports], "0.8-0.9": [scopePreflight] };
// realpathSync.native canonicalizes letter case on case-insensitive volumes but can throw on some Windows ones.
const canonical = (path) => {
  try { return realpathSync.native(path); } catch { return realpathSync(path); }
};
const CHECKOUT = canonical(resolve(dirname(fileURLToPath(import.meta.url)), "../../.."));
const SKIPPED = new Set(["node_modules", "dist", ".git"]);
const SOURCE = /\.(?:ts|tsx|mts|cts|mjs|js|cjs)$/u;

function usage(message) {
  console.error(`${message}\nusage: codemod <from>-<to> <directory> [--dry | --check | --write [--allow-dirty]]\n`
    + `known: ${Object.keys(CODEMODS).join(", ")}\n0.8-0.9 requires a clean Git checkout for writes and refuses --allow-dirty.`);
  return 2;
}

function sourceFiles(directory, strict = false, root = directory) {
  const entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return entries.flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink() && strict && !SKIPPED.has(entry.name)) {
      // A link may conceal a source file or a whole source tree. Do not follow
      // it, but do not report a complete migration while it remains unseen.
      if (SOURCE.test(entry.name)) {
        throw new CreateRefusal("codemod.unexamined-symlink", relative(root, path).split(sep).join("/"));
      }
      let directoryLink;
      try { directoryLink = statSync(path).isDirectory(); } catch { directoryLink = true; }
      if (directoryLink) {
        throw new CreateRefusal("codemod.unexamined-symlink", relative(root, path).split(sep).join("/"));
      }
    }
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : sourceFiles(path, strict, root);
    return entry.isFile() && SOURCE.test(entry.name) ? [path] : [];
  });
}

function dirtyTree(directory, canOverride = true) {
  const result = spawnSync("git", ["-C", directory, "status", "--porcelain"], { encoding: "utf8" });
  const hint = canOverride ? " (use --allow-dirty to skip this check)" : "";
  if (result.status !== 0) return "not a Git work tree" + hint;
  return result.stdout.trim() === "" ? undefined : "the Git tree has uncommitted changes" + hint;
}

export async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: { dry: { type: "boolean" }, check: { type: "boolean" }, write: { type: "boolean" }, "allow-dirty": { type: "boolean" } },
  });
  const [name, target] = positionals;
  const modes = ["dry", "check", "write"].filter((mode) => values[mode]);
  if (modes.length > 1) return usage("choose one of --dry, --check, --write");
  if (!Object.hasOwn(CODEMODS, name ?? "")) return usage(`unknown codemod "${name}"`);
  // `pnpm --dir <checkout> codemod` runs with the checkout as cwd; INIT_CWD is where the user typed the command.
  const requested = target ? resolve(process.env.INIT_CWD ?? process.cwd(), target) : undefined;
  if (!requested || !existsSync(requested) || !statSync(requested).isDirectory()) return usage(`not a directory: ${target}`);
  const directory = canonical(requested); // a symlinked path must not slip past the checkout refusal
  const inside = relative(CHECKOUT, directory);
  if (inside === "" || (inside !== ".." && !inside.startsWith(`..${sep}`) && !isAbsolute(inside))) {
    return usage(`refusing to run inside the Get Modular checkout itself: ${directory}`);
  }
  const mode = modes[0] ?? "dry";
  const strict = name === "0.8-0.9";
  if (strict && values["allow-dirty"]) return usage("0.8-0.9 requires the ordinary clean Git write guard");
  if (mode === "write" && !values["allow-dirty"]) {
    const reason = dirtyTree(directory, !strict);
    if (reason) { console.error(`refusing to write: ${reason}`); return 2; }
  }

  let analysis;
  try {
    analysis = await inspect(directory, name, strict);
  } catch (error) {
    if (!strict) throw error;
    const issue = error instanceof CreateRefusal ? ` (${error.code}: ${error.path})` : "";
    console.error(`could not complete migration analysis${issue}; nothing written`);
    if (error instanceof CreateRefusal && error.code === "codemod.unexamined-symlink") {
      console.error("migrate linked sources separately, or use a checkout with regular source files and directories");
    }
    return 2;
  }

  printAnalysis(analysis, strict);
  if (strict) return applyStrict(directory, mode, analysis);

  if (mode === "write") for (const { file } of analysis.changes) file.save();
  printSummary(analysis.changes.length, mode === "write");
  if (analysis.unparsed.length > 0) return 1;
  return mode === "check" && analysis.changes.length > 0 ? 1 : 0;
}


async function inspect(directory, name, strict) {
  const tsConfigFilePath = join(directory, "tsconfig.json");
  const sources = [];
  for (const path of sourceFiles(directory, strict)) {
    sources.push([path, strict ? await readRegularText(path, relative(directory, path)) : readFileSync(path, "utf8")]);
  }
  const project = await CodemodProject.create(sources, {
    directory, ...(existsSync(tsConfigFilePath) ? { tsConfigFilePath } : {}),
  });
  try {
    return await analyzeCodemod(project.files, directory, CODEMODS[name], strict ? undefined : reportAll);
  } finally {
    await project.close();
  }
}

function printAnalysis(analysis, strict) {
  const invalidPaths = new Set();
  for (const { path, phase, line, column, code } of analysis.unparsed) {
    if (strict) console.error(`${path}:${line}:${column}: ${phase} does not parse (TS${code})`);
    else if (!invalidPaths.has(path)) console.error(`skipped, does not parse: ${path}`);
    invalidPaths.add(path);
  }
  for (const { edit, count } of analysis.changes) {
    console.log(`${edit.path}: ${count} edit${count === 1 ? "" : "s"}`);
  }
  if (analysis.manual.length > 0) {
    console.log("\nfix by hand:");
    for (const { path, message, preview } of analysis.manual) {
      if (preview === undefined) console.log(`  ${path}: ${message}`);
      else {
        console.log(`  ${path}:${preview.line}:${preview.column} [preview]: ${preview.message}`);
        console.log(`    ${JSON.stringify(preview.text)}`);
      }
    }
  }
}

function printSummary(changed, wrote) {
  console.log(`\n${changed} file${changed === 1 ? "" : "s"} ${wrote ? "written; run your typecheck" : "would change"}`);
}

export function reportIncompleteWrite(receipt) {
  console.error(`migration write incomplete: ${receipt.issue?.code ?? "unknown"}`);
  if (receipt.retainedStage !== undefined) console.error(`recovery files: ${JSON.stringify(receipt.retainedStage)}`);
  for (const { path, backup } of receipt.recovery) {
    if (backup !== null) console.error(`original path relative to project directory ${JSON.stringify(path)}: backup ${JSON.stringify(backup)}`);
  }
}

async function applyStrict(directory, mode, analysis) {
  const { changes, manual, unparsed } = analysis;
  if (unparsed.length > 0 || (mode === "write" && manual.length > 0)) {
    printSummary(changes.length, false);
    console.error("migration blocked; nothing written");
    return unparsed.length > 0 ? 2 : 1;
  }
  if (mode !== "write") {
    printSummary(changes.length, false);
    return mode === "check" && (changes.length > 0 || manual.length > 0) ? 1 : 0;
  }
  const reason = dirtyTree(directory, false);
  if (reason) {
    console.error(`refusing to write: ${reason}`);
    return 2;
  }

  // Ignored sources can be read and previewed, but a clean status does not
  // make their original bytes recoverable from Git after an applied write.
  const edits = changes.map(({ edit }) => edit);
  if (edits.length > 0) {
    const files = spawnSync("git", ["-C", directory, "ls-files", "--cached", "-z", "--", "."], { encoding: "utf8" });
    if (files.status !== 0) {
      console.error("refusing to write: could not verify tracked source files");
      return 2;
    }
    const tracked = new Set(files.stdout.split("\0"));
    const untracked = edits.find(({ path }) => !tracked.has(path));
    if (untracked !== undefined) {
      console.error(`refusing to write untracked source: ${untracked.path}; nothing written`);
      return 2;
    }
  }

  try {
    const receipt = await applyEdits(directory, edits);
    if (!receipt.complete) {
      reportIncompleteWrite(receipt);
      return 2;
    }
  } catch (error) {
    const issue = error instanceof CreateRefusal ? ` (${error.code}: ${error.path})` : "";
    console.error(`migration write refused${issue}`);
    return 2;
  }
  printSummary(changes.length, true);
  return 0;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
