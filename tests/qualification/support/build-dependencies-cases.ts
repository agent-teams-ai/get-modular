import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { posix } from "node:path";
import { verifyBuildDependencies, type BuildDependencyEntry } from "./build-dependencies.ts";

// Exact pnpm 11.20.0 Node shell template, retained as inert test data only.
// The synthetic inventory exercises admission; it is not an installed closure.
const nodeTemplate = [
  "#!/bin/sh",
  "basedir=$(dirname \"$(echo \"$0\" | sed -e 's,\\\\,/,g')\")",
  "basedir_win=\"$basedir\"",
  "exe=\"\"",
  "msys=\"\"",
  "",
  "case `uname -a` in",
  "  *CYGWIN*|*MINGW*|*MSYS*)",
  "    if command -v cygpath > /dev/null 2>&1; then",
  "      basedir_win=`cygpath -w \"$basedir\"`",
  "    fi",
  "    exe=\".exe\"",
  "    msys=\"true\"",
  "  ;;",
  "  *WSL2*)",
  "    if command -v wslpath > /dev/null 2>&1; then",
  "      basedir_win=\"$(wslpath -w \"$basedir\" 2> /dev/null)\"",
  "      if [ $? -ne 0 ] || [ -z \"$basedir_win\" ]; then",
  "        basedir_win=\"$basedir\"",
  "      else",
  "        exe=\".exe\"",
  "      fi",
  "    fi",
  "  ;;",
  "esac",
  "",
  "if [ -z \"$NODE_PATH\" ]; then",
  "  export NODE_PATH=\"__PNPM_NODE_PATH__\"",
  "else",
  "  export NODE_PATH=\"__PNPM_NODE_PATH__:$NODE_PATH\"",
  "fi",
  "if [ -n \"$exe\" ] && [ -x \"$basedir/node.exe\" ]; then",
  "  exec \"$basedir/node.exe\"  \"$basedir_win/__PNPM_BIN_TARGET__\" \"$@\"",
  "elif [ -x \"$basedir/node\" ]; then",
  "  exec \"$basedir/node\"  \"$basedir/__PNPM_BIN_TARGET__\" \"$@\"",
  "elif command -v node >/dev/null 2>&1; then",
  "  exec node  \"$basedir/__PNPM_BIN_TARGET__\" \"$@\"",
  "elif [ -n \"$exe\" ] && command -v node.exe >/dev/null 2>&1; then",
  "  exec node.exe  \"$basedir_win/__PNPM_BIN_TARGET__\" \"$@\"",
  "else",
  "  exec node  \"$basedir/__PNPM_BIN_TARGET__\" \"$@\"",
  "fi",
  "# cmd-shim-target=__PNPM_BIN_TARGET__",
  "",
].join("\n");

const directTemplate = [
  "#!/bin/sh",
  "basedir=$(dirname \"$(echo \"$0\" | sed -e 's,\\\\,/,g')\")",
  "basedir_win=\"$basedir\"",
  "exe=\"\"",
  "msys=\"\"",
  "",
  "case `uname -a` in",
  "  *CYGWIN*|*MINGW*|*MSYS*)",
  "    if command -v cygpath > /dev/null 2>&1; then",
  "      basedir_win=`cygpath -w \"$basedir\"`",
  "    fi",
  "    exe=\".exe\"",
  "    msys=\"true\"",
  "  ;;",
  "  *WSL2*)",
  "    if command -v wslpath > /dev/null 2>&1; then",
  "      basedir_win=\"$(wslpath -w \"$basedir\" 2> /dev/null)\"",
  "      if [ $? -ne 0 ] || [ -z \"$basedir_win\" ]; then",
  "        basedir_win=\"$basedir\"",
  "      else",
  "        exe=\".exe\"",
  "      fi",
  "    fi",
  "  ;;",
  "esac",
  "",
  "if [ -z \"$NODE_PATH\" ]; then",
  "  export NODE_PATH=\"__PNPM_NODE_PATH__\"",
  "else",
  "  export NODE_PATH=\"__PNPM_NODE_PATH__:$NODE_PATH\"",
  "fi",
  "exec \"$basedir/__PNPM_BIN_TARGET__\"   \"$@\"",
  "exit $?",
  "# cmd-shim-target=__PNPM_BIN_TARGET__",
  "",
].join("\n");

const digest = (value: string): string => createHash("sha256").update(value).digest("hex");
const originalRoot = "/original/node_modules/.pnpm", copiedRoot = "/fresh/node_modules/.pnpm";
const targetPackage = "fixture@1.0.0/node_modules/fixture";
const shimPath = "node_modules/.bin/tool";
const vendored = ["dist", "artifacts/exe/dist"].flatMap(path =>
  ["node-gyp", "node-which", "nopt", "semver"].map(name => "pnpm@11.20.0/node_modules/pnpm/" + path + "/node_modules/.bin/" + name));
function fact(path: string, content: string) {
  return { path, kind: "file" as const, bytes: Buffer.byteLength(content), mode: 0o644, sha256: digest(content) };
}
function fixture(root: string, template: "node" | "direct" = "node", linked = true): BuildDependencyEntry[] {
  const filename = template === "node" ? "tool.js" : "tool.exe";
  const manifest = JSON.stringify({ name: "fixture", version: "1.0.0", bin: { tool: "bin/" + filename } }) + "\n";
  const nodePaths = [targetPackage + "/node_modules", "fixture@1.0.0/node_modules", "node_modules"]
    .map(path => root + "/" + path).join(":");
  const target = (linked ? "node_modules/fixture" : targetPackage) + "/bin/" + filename;
  const relativeTarget = posix.relative(posix.dirname(shimPath), target);
  const body = (template === "node" ? nodeTemplate : directTemplate).replaceAll("__PNPM_NODE_PATH__", nodePaths)
    .replaceAll("__PNPM_BIN_TARGET__", relativeTarget)
    .replace("# cmd-shim-target=" + relativeTarget, "# cmd-shim-target=" + root + "/" + target);
  const entries: BuildDependencyEntry[] = [
    fact(targetPackage + "/package.json", manifest), fact(targetPackage + "/bin/" + filename, template === "node" ? "#!/usr/bin/env node\n" : "TEST native file\n"),
    fact(targetPackage + "/bin/other.js", "#!/usr/bin/env node\n"),
    { path: "node_modules/fixture", kind: "link", target: "../" + targetPackage, resolved: targetPackage },
    { ...fact(shimPath, body), mode: 0o755,
      shim: { text: body, manifestPath: targetPackage + "/package.json", manifestText: manifest } },
    { path: "pnpm@11.20.0/node_modules/pnpm/package.json", kind: "file", bytes: 2349, mode: 0o644,
      sha256: "0734d7927d0a857f5ea5d803d7f3d388a2742ce2fd36f821388826075e7dc584" },
    { path: "pnpm@11.20.0/node_modules/pnpm/dist/pnpm.mjs", kind: "file", bytes: 12924957, mode: 0o644,
      sha256: "d8cac00e9c4f7f02f80dd173cfe9bf70c3a90830f4979842ea5b4753641186f7" },
    ...vendored.map(path => fact(path, "vendored /original bytes\n")),
  ];
  return entries.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}
function file(entries: readonly BuildDependencyEntry[], path: string) {
  const entry = entries.find(entry => entry.path === path);
  assert.ok(entry?.kind === "file"); return entry;
}
function rewrite(entries: readonly BuildDependencyEntry[], change: (text: string) => string): void {
  const entry = file(entries, shimPath);
  assert.ok(entry.shim);
  const text = change(entry.shim.text);
  Object.assign(entry, { bytes: Buffer.byteLength(text), sha256: digest(text), shim: { ...entry.shim, text } });
}
function rejects(change: (entries: BuildDependencyEntry[]) => void, reason: RegExp): void {
  const copied = fixture(copiedRoot);
  change(copied);
  assert.throws(() => verifyBuildDependencies(fixture(originalRoot), copied, originalRoot, copiedRoot), reason);
}

export function registerBuildDependencyCases(): void {
  test("M3 admits only the three root-bearing locations of a real-manifest-bound pinned pnpm shim", () => {
    for (const template of ["node", "direct"] as const) for (const linked of [false, true]) {
      const before = fixture(originalRoot, template, linked), after = fixture(copiedRoot, template, linked);
      const raw = structuredClone(after);
      assert.notEqual(file(before, shimPath).sha256, file(after, shimPath).sha256);
      assert.notEqual(file(before, shimPath).bytes, file(after, shimPath).bytes);
      verifyBuildDependencies(before, after, originalRoot, copiedRoot);
      assert.deepEqual(after, raw, "relocation comparison never rewrites retained raw bytes");
      assert.throws(() => verifyBuildDependencies(before, after, originalRoot, "/wrong"));
    }
    rejects(entries => { Object.assign(file(entries, shimPath), { sha256: "0".repeat(64) }); }, /actual raw dependency bytes/u);
    rejects(entries => {
      const entry = file(entries, shimPath);
      Object.assign(entry, { shim: undefined });
    }, /./u);
    rejects(entries => { Object.assign(file(entries, shimPath), { mode: 0o644 }); }, /executable mode/u);
  });

  test("M3 refuses shim executable mutations, extra or nonterminal target comments and changed NODE_PATH", () => {
    for (const change of [
      (body: string) => body.replace('exec node  ', 'exec node --trace-warnings '),
      (body: string) => body + "# unrelated trailer\n",
      (body: string) => body.replace("#!/bin/sh\n", "#!/bin/sh\n# cmd-shim-target=" + copiedRoot + "/node_modules/fixture/bin/tool.js\n"),
      (body: string) => body.replaceAll(copiedRoot + "/fixture@1.0.0/node_modules", "/outside/node_modules"),
      (body: string) => body.replace('  export NODE_PATH="', '  export NODE_PATH="extra:'),
    ]) rejects(entries => rewrite(entries, change), /template|terminal|NODE_PATH/u);
    rejects(entries => rewrite(entries, body => body.replaceAll("bin/tool.js", "bin/other.js")), /actual manifest bin/u);
    rejects(entries => {
      const entry = file(entries, shimPath);
      assert.ok(entry.shim);
      Object.assign(entry, { shim: { ...entry.shim, manifestPath: "pnpm@11.20.0/node_modules/pnpm/package.json" } });
    }, /actual manifest/u);
    rejects(entries => {
      Object.assign(file(entries, "pnpm@11.20.0/node_modules/pnpm/dist/pnpm.mjs"), { sha256: "0".repeat(64) });
    }, /pinned pnpm shim producer bytes/u);
  });

  test("M3 retains byte-exact ordinary packages and all eight vendored pnpm shims", () => {
    for (const path of [targetPackage + "/bin/tool.js", ...vendored]) {
      rejects(entries => { Object.assign(file(entries, path), { sha256: "0".repeat(64) }); }, /ordinary dependency bytes stay exact/u);
    }
    rejects(entries => {
      const ordinary = file(entries, vendored[0]!);
      Object.assign(ordinary, { shim: file(entries, shimPath).shim });
    }, /only external pnpm-generated shim candidates/u);
    rejects(entries => { entries.pop(); }, /complete original dependency closure/u);
    rejects(entries => {
      const link = entries.find(entry => entry.path === "node_modules/fixture");
      assert.ok(link?.kind === "link");
      Object.assign(link, { resolved: "other@1.0.0/node_modules/fixture" });
    }, /actual package link target/u);
  });
}
