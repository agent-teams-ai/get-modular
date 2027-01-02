import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// This materializes a synthetic TEST input; it does not generate a File implementation.
const own = dirname(fileURLToPath(import.meta.url));
const fixture = join(own, "projects-input");
const project = "tests/qualification/consumer-fixtures/projects-history/src";
const omitted = new Set(["composition/projects-file.root.ts", "composition/open-projects.ts"]);
const sha256 = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
const sha512 = (value: Uint8Array) => "sha512-" + createHash("sha512").update(value).digest("base64");
const replacement = (text: string, before: string, after: string) => {
  if (text.split(before).length !== 2) throw new Error("projects-input.unexpected-source");
  return text.replace(before, after);
};
async function regular(path: string): Promise<Buffer> {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error("projects-input.non-regular-file");
  return readFile(path);
}
async function walk(root: string, path = ""): Promise<string[]> {
  const found: string[] = [];
  for (const name of (await readdir(join(root, path))).sort()) {
    const rel = path ? `${path}/${name}` : name;
    if (rel === "features/store-file" || omitted.has(rel)) continue;
    const info = await lstat(join(root, rel));
    if (info.isSymbolicLink()) throw new Error("projects-input.source-link");
    if (info.isDirectory()) found.push(...await walk(root, rel));
    else if (info.isFile()) found.push(rel);
    else throw new Error("projects-input.non-regular-source");
  }
  return found;
}
async function assertSourceDirectories(repo: string): Promise<void> {
  let current = repo;
  let rel = "";
  for (const component of project.split("/")) {
    rel = rel ? `${rel}/${component}` : component;
    current = join(current, component);
    const info = await lstat(current);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(`projects-input.source-ancestor-link:${rel}`);
  }
}
async function build(repository: string, expectedHead: string, archives: string, destination: string): Promise<void> {
  if (!/^[a-f0-9]{40}$/u.test(expectedHead)) throw new Error("projects-input.expected-head-invalid");
  const builderBytes = await regular(fileURLToPath(import.meta.url));
  const repo = await realpath(repository), archiveRoot = await realpath(archives), output = resolve(destination);
  if (!isAbsolute(destination) || await realpath(dirname(output)) !== dirname(output)) throw new Error("projects-input.invalid-output");
  const inside = relative(repo, output);
  if (!(inside === ".." || inside.startsWith(".." + sep) || isAbsolute(inside))) throw new Error("projects-input.output-inside-repository");
  const gitBytes = (...args: string[]): Buffer => execFileSync("git", ["-C", repo, ...args], { maxBuffer: 64 * 1024 * 1024 });
  const git = (...args: string[]) => gitBytes(...args).toString("utf8").trim();
  const head = git("rev-parse", "HEAD");
  if (head !== expectedHead) throw new Error("projects-input.head-mismatch");
  await assertSourceDirectories(repo);
  if (git("status", "--porcelain", "--untracked-files=all", "--", project) !== "") throw new Error("projects-input.dirty-source");
  const sourceRoot = join(repo, project);
  const sourcePaths = await walk(sourceRoot);
  const tracked = git("ls-files", "-z", "--", project).split("\0").filter(Boolean)
    .map(path => path.slice(project.length + 1))
    .filter(path => !path.startsWith("features/store-file/") && !omitted.has(path)).sort();
  if (JSON.stringify(sourcePaths) !== JSON.stringify(tracked)) throw new Error("projects-input.untracked-or-ignored-source");
  const source = await Promise.all(sourcePaths.map(async path => ({ path, bytes: await regular(join(sourceRoot, path)) })));
  const blobByPath = new Map<string, string>();
  for (const entry of git("ls-tree", "-r", "-z", "--full-tree", head, "--", project).split("\0").filter(Boolean)) {
    const [meta, path] = entry.split("\t");
    const [mode, type, object] = (meta ?? "").split(" ");
    if (!path || type !== "blob" || !object || mode === undefined) throw new Error(`projects-input.unexpected-tree-entry:${path ?? entry}`);
    blobByPath.set(path, object);
  }
  function gitBlob(path: string): Buffer {
    const object = blobByPath.get(`${project}/${path}`);
    if (!object) throw new Error(`projects-input.missing-blob:${path}`);
    return gitBytes("cat-file", "blob", object);
  }
  for (const item of source) if (!gitBlob(item.path).equals(item.bytes)) throw new Error(`projects-input.git-blob-mismatch:${item.path}`);
  const baselineFiles = ["package-lock.json", "package.json.fixture", "memory.test.ts.fixture", "projects-client.ts.fixture", "tsconfig.json", "README.md", "cohort.json"] as const;
  const baseline = await Promise.all(baselineFiles.map(async path => ({ path, bytes: await regular(join(fixture, path)) })));
  const lock = JSON.parse(baseline.find(x => x.path === "package-lock.json")!.bytes.toString("utf8")) as { packages: Record<string, { version?: string; resolved?: string; integrity?: string }> };
  const cohort = JSON.parse(baseline.find(x => x.path === "cohort.json")!.bytes.toString("utf8")) as {
    version: number; provenance: string; sources?: Record<string, { commit?: string; tree?: string }>;
    archives: Record<string, { file: string; version: string; sha256: string; integrity: string }>;
  };
  const sourceCommit = cohort.sources?.["get-modular"]?.commit, sourceTree = cohort.sources?.["get-modular"]?.tree;
  if (cohort.version !== 1 || cohort.provenance !== "source-commit-verified"
    || !/^[a-f0-9]{40}$/u.test(sourceCommit ?? "") || !/^[a-f0-9]{40}$/u.test(sourceTree ?? "")
    || Object.keys(cohort.archives).sort().join(",") !== "assembly,conformance,core,resources")
    throw new Error("projects-input.cohort-invalid");
  const archivesInput = [];
  for (const name of ["assembly", "conformance", "core", "resources"]) {
    const item = lock.packages[`node_modules/@get-modular/${name}`];
    const match = /^file:archives\/(get-modular-[a-z]+-[0-9.]+\.tgz)$/u.exec(item?.resolved ?? "");
    const pin = cohort.archives[name];
    if (!match || !item?.integrity || !pin || match[1] !== pin.file || item.version !== pin.version || item.integrity !== pin.integrity)
      throw new Error(`projects-input.cohort-mismatch:${name}`);
    const bytes = await regular(join(archiveRoot, match[1]!));
    if (sha512(bytes) !== pin.integrity || sha256(bytes) !== pin.sha256) throw new Error(`projects-input.cohort-mismatch:${name}`);
    archivesInput.push({ name: match[1]!, bytes });
  }
  await mkdir(output); // Preserve any previous or partial result.
  const written: { path: string; sha256: string }[] = [];
  async function emit(path: string, bytes: Uint8Array): Promise<void> {
    await mkdir(dirname(join(output, path)), { recursive: true });
    await writeFile(join(output, path), bytes, { flag: "wx" });
    written.push({ path, sha256: sha256(bytes) });
  }
  for (const item of source) {
    let contents = item.bytes.toString("utf8");
    if (item.path === "features/projects/adapters/outbound/store-memory/create-memory-project-store.ts") {
      contents = replacement(contents, 'projectId: "p1", name: "Alpha", revision: 1, history: Object.freeze([]),',
        'projectId: "p1", name: "Alpha", revision: 3, history: Object.freeze([]),');
    }
    if (item.path === "features/projects/composition/store-file-adapter.ts") {
      contents = replacement(contents, "export { openFileProjectStore }", "export { openFileProjectStore, createFileProjectStoreAt, openExistingFileProjectStore }");
    }
    await emit(`src/${item.path}`, Buffer.from(contents));
  }
  for (const item of baseline) {
    const path = item.path === "package.json.fixture" ? "package.json" :
      item.path === "memory.test.ts.fixture" || item.path === "projects-client.ts.fixture" ? `tests/${item.path.slice(0, -".fixture".length)}` : item.path;
    await emit(path, item.bytes);
  }
  for (const item of archivesInput) await emit(`archives/${item.name}`, item.bytes);
  await assertSourceDirectories(repo);
  for (const item of source) {
    if (!(await regular(join(sourceRoot, item.path))).equals(item.bytes) || !gitBlob(item.path).equals(item.bytes))
      throw new Error(`projects-input.source-changed:${item.path}`);
  }
  for (const item of archivesInput) if (!(await regular(join(archiveRoot, item.name))).equals(item.bytes)) throw new Error("projects-input.archive-changed");
  if (!(await regular(fileURLToPath(import.meta.url))).equals(builderBytes)) throw new Error("projects-input.builder-changed");
  if (git("rev-parse", "HEAD") !== head || git("status", "--porcelain", "--untracked-files=all", "--", project) !== "")
    throw new Error("projects-input.repository-changed");
  for (const item of baseline) if (!(await regular(join(fixture, item.path))).equals(item.bytes)) throw new Error("projects-input.fixture-changed");
  const receipt = { kind: "synthetic-projects-author-input", version: 1, projectSourceCommit: head,
    packageCohortProvenance: cohort.provenance,
    packageCohortSource: { "get-modular": { commit: sourceCommit!, tree: sourceTree! } },
    scope: "locked TEST archives attributable to the recorded source commit; no release or installed-package qualification claimed",
    builderSha256: sha256(builderBytes),
    fixtureInputs: baseline.map(item => ({ path: item.path, sha256: sha256(item.bytes) })),
    sourceInputs: source.map(item => ({ path: `${project}/${item.path}`, sha256: sha256(item.bytes) })),
    outputs: written.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0) };
  await writeFile(join(output, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n", { flag: "wx" });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [repository, expectedHead, archives, output] = process.argv.slice(2);
  if (!repository || !expectedHead || !archives || !output || process.argv.length !== 6) {
    process.stderr.write("Usage: node projects-input.ts <repository> <expected-full-sha> <locked-archive-directory> <new-absolute-output>\n"); process.exitCode = 64;
  } else {
    try { await build(repository, expectedHead, archives, output); }
    catch (error) { process.stderr.write((error instanceof Error ? error.message : "projects-input.failed") + "\n"); process.exitCode = 2; }
  }
}
