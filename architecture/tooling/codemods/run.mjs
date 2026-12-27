import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, realpathSync, statSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CodemodProject } from "./project.ts";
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
    + `known: ${Object.keys(CODEMODS).join(", ")}`);
  return 2;
}

function sourceFiles(directory) {
  const entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return entries.flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : sourceFiles(path);
    return entry.isFile() && SOURCE.test(entry.name) ? [path] : [];
  });
}

function dirtyTree(directory) {
  const result = spawnSync("git", ["-C", directory, "status", "--porcelain"], { encoding: "utf8" });
  if (result.status !== 0) return "not a Git work tree (use --allow-dirty to skip this check)";
  return result.stdout.trim() === "" ? undefined : "the Git tree has uncommitted changes (commit or use --allow-dirty)";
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
  if (mode === "write" && !values["allow-dirty"]) {
    const reason = dirtyTree(directory);
    if (reason) { console.error(`refusing to write: ${reason}`); return 2; }
  }

  const tsConfigFilePath = join(directory, "tsconfig.json");
  const project = await CodemodProject.create(sourceFiles(directory).map(path => [path, readFileSync(path, "utf8")]), {
    directory, ...(existsSync(tsConfigFilePath) ? { tsConfigFilePath } : {}),
  });
  try {
    const files = project.files;
    const unparsable = new Set(files.filter(file => file.diagnostics.length > 0));
    for (const file of unparsable) console.error(`skipped, does not parse: ${relative(directory, file.path)}`);

    let changed = 0;
    const findings = [];
    for (const file of files) {
      if (unparsable.has(file)) continue;
      const path = relative(directory, file.path);
      let edits = 0;
      const manual = (message) => { if (name === "0.8-0.9") findings.push(`${path}: ${message}`); };
      for (const transform of CODEMODS[name]) edits += await transform(file, manual) ?? 0;
      if (name !== "0.8-0.9") findings.push(...(await reportAll(file)).map((message) => `${path}: ${message}`));
      if (edits === 0) continue;
      changed += 1;
      console.log(`${path}: ${edits} edit${edits === 1 ? "" : "s"}`);
      if (mode === "write") file.save();
    }
    if (findings.length > 0) console.log(`\nfix by hand:\n${findings.map((line) => `  ${line}`).join("\n")}`);
    console.log(`\n${changed} file${changed === 1 ? "" : "s"} ${mode === "write" ? "written" : "would change"}`
      + (mode === "write" ? "; run your typecheck" : ""));
    if (unparsable.size > 0) return 1;
    return mode === "check" && changed > 0 ? 1 : 0;
  } finally { await project.close(); }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
