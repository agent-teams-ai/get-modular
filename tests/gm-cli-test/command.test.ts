import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import process from "node:process";
import test from "node:test";
import { createProcessExecutor } from "node-or-bun";
import { createNodeProcessAdapter } from "node-or-bun/node";
import { compileComposition, type CompositionProfile, type ModuleDeclaration } from "@get-modular/core";
import { runCommand } from "../../architecture/tooling/gm-cli-test/command.ts";
import type { ReviewedCms } from "../../architecture/tooling/gm-cli-test/cms-check.ts";
import { inspectCheck } from "../../architecture/tooling/gm-cli-test/doctor.ts";
import { resolveNpmCli } from "../qualification/support/npm-cli.mjs";
import { pinnedPnpmCli } from "../qualification/support/pinned-pnpm.ts";

const entry = resolve(import.meta.dirname, "../../architecture/tooling/gm-cli-test/run.ts");
const executor = createProcessExecutor(createNodeProcessAdapter());

async function run(cwd: string, ...args: string[]) {
  return runWithFlags(cwd, [], ...args);
}

async function runWithFlags(cwd: string, flags: readonly string[], ...args: string[]) {
  const result = await executor.run({
    command: process.execPath,
    args: [...flags, entry, ...args],
    cwd,
    timeoutMs: 15_000,
    maxCaptureBytesTotal: 64 * 1024,
    strictUtf8: true,
  });
  assert.equal(result.signal, null);
  assert.equal(result.stderr, "");
  return result;
}

function json(stdout: string): unknown {
  assert.equal(stdout.split("\n").length, 2);
  assert.equal(stdout.at(-1), "\n");
  return JSON.parse(stdout);
}

async function fixture(testContext: { after(fn: () => Promise<void>): void }): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "get-modular-cli-test-"));
  testContext.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test("doctor reads the selected manifest as data and reports exactly the check it performed", async t => {
  const root = await fixture(t);
  const selected = join(root, "selected owner");
  const sibling = join(root, "neighbor");
  await mkdir(selected);
  await mkdir(sibling);
  const manifest = '{"name":"private-input","main":"poison.mjs","scripts":{"test":"echo source-only-secret"}}\n';
  const lock = '{ "preserve": "these bytes" }\n';
  const poison = 'throw new Error("must not execute the project");\n';
  await writeFile(join(root, "package.json"), "intentionally invalid root");
  await writeFile(join(sibling, "package.json"), "intentionally invalid neighbor");
  await writeFile(join(selected, "package.json"), manifest);
  await writeFile(join(selected, "package-lock.json"), lock);
  await writeFile(join(selected, "poison.mjs"), poison);

  const text = await run(root, "doctor", "--project", "selected owner");
  assert.equal(text.exitCode, 0);
  assert.equal(text.stdout, "Review installed dependencies separately.\nChecked: project-manifest\n");

  const expected = {
    version: 1, command: "doctor", status: "ok",
    checks: ["project-manifest"], issues: [], data: { scope: ["project-manifest"] },
  };
  for (const current of [
    await run(root, "doctor", "--json", "--project", "selected owner"),
    await run(root, "doctor", "--project", selected, "--json"),
    await run(selected, "doctor", "--json"),
  ]) {
    assert.equal(current.exitCode, 0);
    assert.deepEqual(json(current.stdout), expected);
  }
  assert.deepEqual((await readdir(selected)).sort(), ["package-lock.json", "package.json", "poison.mjs"]);
  assert.equal(await readFile(join(selected, "package.json"), "utf8"), manifest);
  assert.equal(await readFile(join(selected, "package-lock.json"), "utf8"), lock);
  assert.equal(await readFile(join(selected, "poison.mjs"), "utf8"), poison);
});

test("help and usage stay ahead of any project read and expose only implemented operations", async t => {
  const root = await fixture(t);
  const unknown = await run(root, "unknown-command-secret", "--json");
  assert.equal(unknown.exitCode, 64);
  assert.deepEqual(json(unknown.stdout), {
    version: 1, command: null, status: "usage", checks: [],
    issues: [{ code: "usage.unknown-command" }],
  });

  const help = await run(root, "doctor", "--project", "absent", "--help", "--json");
  assert.equal(help.exitCode, 0);
  assert.deepEqual(json(help.stdout), {
    version: 1, command: "help", status: "ok", checks: [], issues: [],
    data: { usage: "Usage: gm doctor [--project <dir>] [--shared-identity <package>:<importer-a>:<importer-b>] [--json] [--help]", commands: ["doctor"] },
  });

  const checkHelp = await run(root, "check", "--project", "absent", "--help", "--json");
  assert.equal(checkHelp.exitCode, 0);
  assert.deepEqual(json(checkHelp.stdout), {
    version: 1, command: "help", status: "ok", checks: [], issues: [],
    data: {
      usage: "Usage: gm check [--project <dir>] [--shared-identity <package>:<importer-a>:<importer-b>] [--cms-profile <relative path> --cms-format ef-host-v1] [--foundation] [--snapshot <file>] [--json] [--help]",
      commands: ["check"],
    },
  });

  const all = await run(root, "--help", "--json");
  assert.equal(all.exitCode, 0);
  const { data: allData } = json(all.stdout) as { data: { commands: string[]; usage: string; limits: Record<string, number> } };
  assert.deepEqual(allData.commands, ["doctor", "explain", "init", "check", "add", "migrate"]);
  assert.match(allData.usage, /Usage: gm explain/u);
  assert.match(allData.usage, /Usage: gm init/u);
  assert.match(allData.usage, /Usage: gm add module/u);
  assert.deepEqual(allData.limits, { snapshotBytes: 16_384 });

  const uncalled = async () => assert.fail("argument handling attempted to read the project");
  for (const args of [
    ["doctor", "--project", "--json"],
    ["doctor", "--project", ""],
    ["doctor", "--json", "--json"],
    ["doctor", "--help", "--not-supported"],
    ["doctor", "--shared-identity", "@get-modular/resources:same:same"],
    ["doctor", "--shared-identity", "@get-modular/resources:only-one"],
    ["--project", "absent"],
    ["--json"],
  ]) {
    const result = await runCommand(args, root, uncalled);
    assert.equal(result.exitCode, 64);
  }
  assert.equal((await runCommand(["--help"], root, uncalled)).exitCode, 0);
  assert.deepEqual(await readdir(root), []);
});

test("check combines one snapshot check with installation and Foundation without losing findings", async t => {
  const root = await fixture(t);
  const calls: string[] = [];
  const base = async () => ({
    checks: ["installation-check"],
    findings: [{ status: "failed" as const, issue: { code: "graph.range-mismatch", path: "package.json" } }],
    inspection: { installation: "failed" as const, cms: "not-requested" as const },
  });
  const foundation = async () => {
    calls.push("foundation");
    return { checks: ["foundation-check"], findings: [{ status: "incomplete" as const, issue: { code: "foundation.alias-unknown", path: "src/a.ts" } }] };
  };
  const snapshot = async (path: string) => {
    calls.push(path);
    return { checks: ["snapshot-byte-budget", "snapshot-v1-shape", "composition-replay"], findings: [],
      data: { assurance: "self-consistency", origin: "unknown", runtime: "unobserved" } };
  };
  const result = await runCommand(["check", "--project", "app", "--foundation", "--snapshot", "plan.json", "--json"],
    root, base, undefined, foundation, snapshot);
  assert.equal(result.exitCode, 2);
  const output = json(result.stdout) as { status: string; issues: { code: string; path?: string }[]; data: { coverage: Record<string, string> } };
  assert.equal(output.status, "incomplete");
  assert.deepEqual(output.issues, [
    { code: "foundation.alias-unknown", path: "src/a.ts" }, { code: "graph.range-mismatch", path: "package.json" },
  ]);
  assert.deepEqual(output.data.coverage, { installation: "failed", cms: "not-requested", foundation: "incomplete", snapshot: "ok" });
  assert.deepEqual(calls.sort(), ["foundation", join(root, "plan.json")].sort());
  const never = async () => assert.fail("invalid options must not read the project");
  for (const args of [["check", "--snapshot"], ["check", "--snapshot", ""], ["doctor", "--snapshot", "plan.json"],
    ["check", "--snapshot", "plan.json", "--snapshot", "other.json"]]) {
    assert.equal((await runCommand(args, root, never)).exitCode, 64);
  }
});

test("combined coverage preserves an incomplete scope beside every other result", async t => {
  const root = await fixture(t);
  const base = (installation: "ok" | "failed" | "incomplete") => async () => ({
    checks: installation === "incomplete" ? [] : ["installation-check"],
    findings: installation === "failed"
      ? [{ status: "failed" as const, issue: { code: "graph.range-mismatch", path: "package.json" } }]
      : installation === "incomplete"
        ? [{ status: "incomplete" as const, issue: { code: "manifest.unreadable", path: "package.json" } }]
        : [],
    inspection: { installation, cms: "not-requested" as const },
  });
  const foundation = (status: "ok" | "incomplete") => async () => ({
    checks: ["foundation-check"],
    findings: status === "incomplete"
      ? [{ status: "incomplete" as const, issue: { code: "foundation.alias-unknown", path: "src/a.ts" } }]
      : [],
  });
  const snapshot = (status: "ok" | "incomplete") => async () => ({
    checks: status === "incomplete"
      ? ["snapshot-byte-budget"] : ["snapshot-byte-budget", "snapshot-v1-shape", "composition-replay"],
    findings: status === "incomplete"
      ? [{ status: "incomplete" as const, issue: { code: "snapshot.byte-limit", details: { limit: 16_384 } } }]
      : [],
    ...(status === "incomplete" ? {} : {
      data: { assurance: "self-consistency", origin: "unknown", runtime: "unobserved" },
    }),
  });
  const scenarios = [
    { name: "failed installation, incomplete Foundation", installation: "failed" as const, foundation: "incomplete" as const,
      snapshot: "ok" as const, coverage: { installation: "failed", cms: "not-requested", foundation: "incomplete", snapshot: "ok" },
      issues: ["foundation.alias-unknown", "graph.range-mismatch"] },
    { name: "incomplete installation, completed other scopes", installation: "incomplete" as const, foundation: "ok" as const,
      snapshot: "ok" as const, coverage: { installation: "incomplete", cms: "not-requested", foundation: "ok", snapshot: "ok" },
      issues: ["manifest.unreadable"] },
    { name: "incomplete snapshot, earlier failure retained", installation: "failed" as const, foundation: "ok" as const,
      snapshot: "incomplete" as const, coverage: { installation: "failed", cms: "not-requested", foundation: "ok", snapshot: "incomplete" },
      issues: ["graph.range-mismatch", "snapshot.byte-limit"] },
  ];
  for (const scenario of scenarios) {
    const result = await runCommand(["check", "--project", "app", "--foundation", "--snapshot", "plan.json", "--json"],
      root, base(scenario.installation), undefined, foundation(scenario.foundation), snapshot(scenario.snapshot));
    assert.equal(result.exitCode, 2, scenario.name);
    const output = json(result.stdout) as { status: string; issues: { code: string }[]; data: { coverage: Record<string, string> } };
    assert.equal(output.status, "incomplete", scenario.name);
    assert.deepEqual(output.issues.map(issue => issue.code), scenario.issues, scenario.name);
    assert.deepEqual(output.data.coverage, scenario.coverage, scenario.name);
  }
  const unavailable = await runCommand(["check", "--project", "app", "--foundation", "--snapshot", "plan.json", "--json"],
    root, base("ok"));
  assert.equal(unavailable.exitCode, 2);
  const missing = json(unavailable.stdout) as { issues: { code: string }[]; data: { coverage: Record<string, string> } };
  assert.deepEqual(missing.data.coverage, { installation: "ok", cms: "not-requested", foundation: "incomplete", snapshot: "incomplete" });
  assert.deepEqual(missing.issues.map(issue => issue.code), ["foundation.unavailable", "snapshot.unavailable"]);
});

test("check verifies an actual snapshot without claiming its build or runtime", async t => {
  const root = await fixture(t);
  const declarations: readonly ModuleDeclaration[] = [{
    kind: "get-modular.module-declaration", schemaVersion: 1, moduleId: "example/check/root", implementationId: "example/check/root/default",
    owner: { authority: "example", path: ["check"] }, provides: [], slots: [],
  }];
  const profile: CompositionProfile = {
    kind: "get-modular.composition-profile", schemaVersion: 1, profileId: "example/check/profile",
    roots: ["example/check/root"], selections: [{ moduleId: "example/check/root", implementationId: "example/check/root/default" }], bindings: [],
  };
  const compiled = await compileComposition({ declarations, profile });
  assert.ok("plan" in compiled);
  const envelope = { version: 1, kind: "composition-snapshot", buildId: `sha256:${"1".repeat(64)}`,
    packages: { "@get-modular/core": "0.9.0" }, declarations, plan: compiled.plan, digest: compiled.digest };
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "check-snapshot" }));
  await writeFile(join(root, "plan.json"), JSON.stringify(envelope));
  const accepted = await run(root, "check", "--snapshot", "plan.json", "--json");
  assert.equal(accepted.exitCode, 0, accepted.stdout);
  const result = json(accepted.stdout) as { checks: string[]; data: { snapshot: unknown; coverage: Record<string, string> } };
  assert.ok(result.checks.includes("composition-replay"));
  assert.deepEqual(result.data.snapshot, { assurance: "self-consistency", origin: "unknown", runtime: "unobserved" });
  assert.equal(result.data.coverage.snapshot, "ok");
  const text = await run(root, "check", "--snapshot", "plan.json");
  assert.match(text.stdout, /current-build origin and runtime remain unverified/u);
  await writeFile(join(root, "plan.json"), JSON.stringify({ ...envelope, digest: `gm-plan:v1:sha-256:${"0".repeat(64)}` }));
  const mismatch = await run(root, "check", "--snapshot", "plan.json", "--json");
  assert.equal(mismatch.exitCode, 1, mismatch.stdout);
  assert.deepEqual((json(mismatch.stdout) as { issues: unknown[] }).issues, [
    { code: "snapshot.plan-mismatch", details: { coordinate: "digest" } },
  ]);
  await writeFile(join(root, "package.json"), "not json");
  await writeFile(join(root, "plan.json"), "not json");
  const partial = await run(root, "check", "--snapshot", "plan.json", "--json");
  assert.equal(partial.exitCode, 2, partial.stdout);
  assert.deepEqual((json(partial.stdout) as { issues: unknown[] }).issues, [
    { code: "manifest.invalid-json", path: "package.json" }, { code: "snapshot.invalid-json" },
  ]);
});

test("missing, invalid and unreadable manifests have separate outcomes without raw errors", async t => {
  const root = await fixture(t);
  const path = join(root, "package.json");
  const missing = await run(root, "doctor", "--json");
  assert.equal(missing.exitCode, 1);
  assert.deepEqual(json(missing.stdout), {
    version: 1, command: "doctor", status: "failed", checks: ["project-manifest"],
    issues: [{ code: "manifest.missing", path: "package.json" }],
  });

  await writeFile(path, "source-only-secret");
  const invalid = await run(root, "doctor", "--json");
  assert.equal(invalid.exitCode, 1);
  assert.deepEqual(json(invalid.stdout), {
    version: 1, command: "doctor", status: "failed", checks: ["project-manifest"],
    issues: [{ code: "manifest.invalid-json", path: "package.json" }],
  });
  const invalidText = await run(root, "doctor");
  assert.equal(invalidText.exitCode, 1);
  assert.equal(invalidText.stdout, "Fix package.json in the selected project and retry.\nmanifest.invalid-json package.json\n");
  await writeFile(path, "[]");
  const shape = await run(root, "doctor");
  assert.equal(shape.exitCode, 1);
  assert.match(shape.stdout, /manifest\.not-object package\.json/u);

  await rm(path);
  await mkdir(path);
  const unreadable = await run(root, "doctor", "--json");
  assert.equal(unreadable.exitCode, 2);
  assert.deepEqual(json(unreadable.stdout), {
    version: 1, command: "doctor", status: "incomplete", checks: [],
    issues: [{ code: "manifest.unreadable", path: "package.json" }],
  });
});

test("incomplete outranks a proven violation and preserves both in code order", async t => {
  const root = await fixture(t);
  const visited: string[] = [];
  const result = await runCommand(["doctor", "--project", "selected", "--json"], root, async project => {
    visited.push(project);
    return {
      checks: ["a-check"],
      findings: [
        { status: "failed", issue: { code: "b.violation", path: "package.json", details: { actual: 0 } } },
        { status: "incomplete", issue: { code: "a.coverage", subject: "scope" } },
      ],
    };
  });
  assert.equal(result.exitCode, 2);
  assert.deepEqual(visited, [join(root, "selected")]);
  assert.ok(visited.every(isAbsolute));
  assert.deepEqual(json(result.stdout), {
    version: 1, command: "doctor", status: "incomplete", checks: ["a-check"],
    issues: [
      { code: "a.coverage", subject: "scope" },
      { code: "b.violation", path: "package.json", details: { actual: 0 } },
    ],
  });
});

const resolverFlag = "--experimental-import-meta-resolve";
const packageVersion = "1.0.0";
const packages = {
  left: "gm-dx-left", right: "gm-dx-right", common: "gm-dx-common", leaf: "gm-dx-leaf",
  cycleA: "gm-dx-cycle-a", cycleB: "gm-dx-cycle-b", optional: "gm-dx-optional", neighbor: "gm-dx-neighbor",
} as const;
type FixturePackage = typeof packages[keyof typeof packages];
type Manager = "npm" | "pnpm";

async function tool(cwd: string, cli: string, ...args: string[]): Promise<string> {
  const result = await executor.run({
    command: process.execPath, args: [cli, ...args], cwd,
    timeoutMs: 45_000, maxCaptureBytesTotal: 128 * 1024, strictUtf8: true,
  });
  assert.equal(result.signal, null);
  assert.equal(result.exitCode, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

async function packageArchives(root: string, npm: string): Promise<(name: FixturePackage) => string> {
  const archives = join(root, "archives");
  await mkdir(archives);
  const archive = (name: FixturePackage) => "file:" + join(archives, `${name}-${packageVersion}.tgz`);
  const definitions = [
    [packages.left, { [packages.common]: archive(packages.common) }],
    [packages.right, { [packages.common]: archive(packages.common) }],
    [packages.common, { [packages.leaf]: archive(packages.leaf) }],
    [packages.leaf, {}],
    [packages.cycleA, { [packages.cycleB]: archive(packages.cycleB) }],
    [packages.cycleB, { [packages.cycleA]: archive(packages.cycleA) }],
    [packages.neighbor, {}],
    [packages.optional, {}],
  ] as const;
  for (const [name, dependencies] of definitions) {
    const source = join(root, name);
    await mkdir(source);
    await writeFile(join(source, "package.json"), JSON.stringify({
      name, version: packageVersion, type: "module", dependencies,
      exports: { ".": { import: "./import.mjs", require: "./require.cjs" } },
      ...(name === packages.left ? {
        peerDependencies: { [packages.optional]: packageVersion },
        peerDependenciesMeta: { [packages.optional]: { optional: true } },
      } : {}),
    }));
    for (const file of ["import.mjs", "require.cjs"]) {
      await writeFile(join(source, file), 'throw new Error("fixture module must never execute");\n');
    }
    await tool(source, npm, "pack", "--ignore-scripts", "--offline", "--pack-destination", archives);
  }
  return archive;
}

async function installHost(root: string, name: string, dependencies: Readonly<Record<string, string>>,
  manager: Manager, cli: string, optionalDependencies: Readonly<Record<string, string>> = {}): Promise<string> {
  const project = join(root, name);
  await mkdir(project);
  await writeFile(join(project, "package.json"), JSON.stringify({
    name, private: true, type: "module", main: "./host.mjs", dependencies, optionalDependencies,
  }));
  await writeFile(join(project, "host.mjs"), 'throw new Error("selected Host must never execute");\n');
  const cache = join(root, name + "-cache");
  const flags = ["--offline", "--ignore-scripts", ...(manager === "npm"
    ? ["--no-fund", "--no-audit", "--cache", cache]
    : ["--config.auto-install-peers=false", "--store-dir", cache])];
  await tool(project, cli, "install", ...flags);
  await rm(join(project, "node_modules"), { recursive: true, force: true });
  if (manager === "npm") await tool(project, cli, "ci", ...flags);
  else await tool(project, cli, "install", "--frozen-lockfile", ...flags);
  return project;
}

type Edge = {
  readonly importer: string; readonly from: string; readonly name: string;
  readonly range: string; readonly peer: boolean; readonly optional: boolean;
  readonly chain: readonly string[]; readonly resolution: string;
  readonly physical?: string; readonly entry?: string; readonly instance?: number;
  readonly version?: string; readonly rangeCheck?: string; readonly external?: string;
};

type GraphReport = {
  readonly status: string;
  readonly checks: readonly string[];
  readonly issues: readonly { readonly code: string; readonly subject?: string; readonly path?: string; readonly details?: unknown }[];
  readonly data: { readonly complete: boolean; readonly edges: readonly Edge[] };
};

async function graph(root: string, selected: string, code: number, flags = [resolverFlag], options: readonly string[] = []): Promise<GraphReport> {
  const result = await runWithFlags(root, flags, "doctor", "--project", selected, ...options, "--json");
  assert.equal(result.exitCode, code, result.stdout);
  assert.ok(!result.stdout.includes(root), "report contains absolute fixture path");
  return json(result.stdout) as GraphReport;
}

test("the installed Node ESM graph retains each incoming edge on npm and pnpm", { timeout: 180_000 }, async t => {
  const root = await fixture(t);
  const npm = await resolveNpmCli();
  const pnpm = await pinnedPnpmCli(resolve(import.meta.dirname, "../.."));
  const archive = await packageArchives(root, npm);
  for (const name of Object.values(packages)) {
    const bytes = await readFile(archive(name).slice("file:".length));
    t.diagnostic(`${name} archive SHA-256 ${createHash("sha256").update(bytes).digest("hex")}`);
  }

  for (const [manager, cli] of [["npm", npm], ["pnpm", pnpm]] as const) {
    await t.test(manager, async () => {
      const lane = join(root, manager);
      await mkdir(lane);
      const selected = await installHost(lane, "host-a", {
        [packages.left]: archive(packages.left), [packages.right]: archive(packages.right),
        [packages.cycleA]: archive(packages.cycleA),
      }, manager, cli);
      const neighbor = await installHost(lane, "host-b", { [packages.neighbor]: archive(packages.neighbor) }, manager, cli);
      const hostPath = join(selected, "package.json");
      const lockPath = join(selected, manager === "npm" ? "package-lock.json" : "pnpm-lock.yaml");
      const source = await readFile(hostPath, "utf8");
      const lock = await readFile(lockPath, "utf8");

      const noResolver = await graph(lane, "host-a", 2, []);
      assert.deepEqual(noResolver.issues, [{ code: "graph.import-context-unavailable", path: "package.json" }]);
      const nonstandard = await graph(lane, "host-a", 2, [resolverFlag, "--conditions=gm-test-condition"]);
      assert.deepEqual(nonstandard.issues, [{ code: "graph.unsupported-loader", path: "package.json" }]);
      const unknown = join(lane, "opaque-host");
      await mkdir(unknown);
      await writeFile(join(unknown, "package.json"), JSON.stringify({ name: "opaque-host", dependencies: { [packages.left]: packageVersion } }));
      const unqualifiedHost = await graph(lane, "opaque-host", 2);
      assert.deepEqual(unqualifiedHost.issues, [{ code: "graph.host-entry-unknown", path: "package.json" }]);
      assert.deepEqual(unqualifiedHost.data.edges, []);

      const first = await graph(lane, "host-a", 0);
      assert.equal(first.status, "ok");
      assert.equal(first.data.complete, true);
      assert.deepEqual(first.checks, ["project-manifest", "installed-dependency-graph"]);
      assert.deepEqual(first.issues, []);
      const bare = await runWithFlags(lane, [resolverFlag], "check", "--project", "host-a", "--json");
      assert.equal(bare.exitCode, 0);
      assert.deepEqual(json(bare.stdout), {
        ...first, command: "check",
        data: { installation: first.data, cms: { review: "not-requested", enforcementExecuted: false } },
      });
      const edges = first.data.edges;
      const firstEdges = edges.filter(edge => edge.importer === "host-a").map(edge => edge.name);
      assert.deepEqual(firstEdges, [packages.left, packages.right, packages.cycleA]);
      assert.ok(!edges.some(edge => edge.name === packages.neighbor));
      assert.ok(edges.filter(edge => edge.resolution === "resolved").every(edge => edge.entry?.endsWith("/import.mjs")));
      assert.deepEqual(edges.filter(edge => edge.name === packages.common).map(edge => edge.importer),
        [packages.left, packages.right]);
      assert.deepEqual(edges.filter(edge => edge.name === packages.leaf).map(edge => edge.chain),
        [[packages.left, packages.common, packages.leaf]]);
      assert.deepEqual(edges.filter(edge => edge.name === packages.cycleA).map(edge => edge.chain),
        [[packages.cycleA], [packages.cycleA, packages.cycleB, packages.cycleA]]);
      assert.equal(edges.filter(edge => edge.name === packages.cycleB).length, 1);
      assert.deepEqual(edges.filter(edge => edge.name === packages.optional).map(({ peer, optional, resolution }) =>
        [peer, optional, resolution]), [[true, true, "absent"]]);
      assert.equal(await readFile(hostPath, "utf8"), source);
      assert.equal(await readFile(lockPath, "utf8"), lock);
      assert.deepEqual(await graph(lane, "host-a", 0), first);

      const secondImporter = edges.find(edge => edge.importer === packages.right && edge.name === packages.common);
      assert.ok(secondImporter);
      const rightManifestPath = join(selected, secondImporter.from);
      const original = await readFile(rightManifestPath, "utf8");
      const manifest = JSON.parse(original) as { dependencies: Record<string, string> };
      assert.equal(manifest.dependencies[packages.common], archive(packages.common));
      manifest.dependencies[packages.common] = "^2.0.0 || >=3.0.0 <4.0.0";
      await writeFile(rightManifestPath, JSON.stringify(manifest));
      const mismatch = await graph(lane, "host-a", 1);
      assert.equal(mismatch.status, "failed");
      assert.deepEqual(mismatch.issues.map(({ code, subject, path }) => ({ code, subject, path })), [{
        code: "graph.range-mismatch", subject: packages.common, path: secondImporter.from,
      }]);
      assert.deepEqual(mismatch.data.edges.filter(edge => edge.name === packages.common).map(edge => [edge.importer, edge.range]),
        [[packages.left, "file:<redacted>"], [packages.right, "^2.0.0 || >=3.0.0 <4.0.0"]]);
      assert.equal(mismatch.data.edges.filter(edge => edge.name === packages.leaf).length, 1);
      await writeFile(rightManifestPath, original);

      const optional = edges.find(edge => edge.name === packages.optional);
      assert.ok(optional);
      const unreadable = join(selected, dirname(optional.from), "node_modules", packages.optional, "package.json");
      await mkdir(unreadable, { recursive: true });
      const failedRead = await graph(lane, "host-a", 2);
      assert.equal(failedRead.data.complete, false);
      assert.deepEqual(failedRead.issues.map(({ code, subject }) => ({ code, subject })),
        [{ code: "graph.dependency-unreadable", subject: packages.optional }]);
      assert.deepEqual(failedRead.data.edges.filter(edge => edge.name === packages.optional).map(edge => edge.resolution), ["unreadable"]);
      assert.equal(await readFile(hostPath, "utf8"), source);
      assert.equal(await readFile(lockPath, "utf8"), lock);
      await symlink(await realpath(join(neighbor, "node_modules", packages.neighbor)),
        join(selected, "node_modules", packages.neighbor), "junction");
      const outsideManifest = JSON.parse(source) as { dependencies: Record<string, string> };
      outsideManifest.dependencies[packages.neighbor] = packageVersion;
      await writeFile(hostPath, JSON.stringify(outsideManifest));
      const outside = await graph(lane, "host-a", 2);
      assert.ok(outside.issues.some(item => item.code === "graph.dependency-outside-project" && item.subject === packages.neighbor));
      assert.equal(outside.data.edges.find(edge => edge.name === packages.neighbor)?.external, "external-1");
      await writeFile(hostPath, source);

      const presentPath = await installHost(lane, "host-present", { [packages.left]: archive(packages.left) },
        manager, cli, { [packages.optional]: archive(packages.optional) });
      const present = await graph(lane, "host-present", 0);
      const peer = present.data.edges.find(edge => edge.peer && edge.name === packages.optional);
      assert.equal(peer?.optional, true);
      assert.equal(peer?.resolution, "resolved");
      assert.ok(peer.physical);
      const peerManifestPath = join(presentPath, peer.physical, "package.json");
      const installed = JSON.parse(await readFile(peerManifestPath, "utf8")) as { version: string };
      installed.version = "2.0.0";
      await writeFile(peerManifestPath, JSON.stringify(installed));
      const wrongPeer = await graph(lane, "host-present", 1);
      assert.deepEqual(wrongPeer.issues.map(({ code, subject }) => ({ code, subject })),
        [{ code: "graph.range-mismatch", subject: packages.optional }]);
    });
  }
});

const resources = "@get-modular/resources";
const leftSdk = "gm-dx-scope-left";
const rightSdk = "gm-dx-scope-right";
const conflictingSdk = "gm-dx-scope-conflict";
const rejectedPeerRange = "^0.4.0";
const sharedScope = ["--shared-identity", `${resources}:${leftSdk}:${rightSdk}`];

async function identityArchives(root: string, npm: string, pnpm: string) {
  const destination = join(root, "scope-archives");
  const resourcesRoot = resolve(import.meta.dirname, "../../packages/resources");
  await mkdir(destination);
  const manifest = JSON.parse(await readFile(join(resourcesRoot, "package.json"), "utf8")) as { name: string; version: string };
  assert.equal(manifest.name, resources);
  const archive = (file: string) => "file:" + join(destination, file);
  await tool(resourcesRoot, pnpm, "--pm-on-fail=ignore", "pack", "--pack-destination", destination);
  const resourcesArchive = archive(`get-modular-resources-${manifest.version}.tgz`);
  const sdkArchives: Record<string, string> = {};
  for (const [name, range] of [[leftSdk, "^0.3.0 || >=1.1.0 <1.5.0"], [rightSdk, ">=0.3.0 <0.4.0"], [conflictingSdk, rejectedPeerRange]] as const) {
    const source = join(root, name);
    await mkdir(source);
    await writeFile(join(source, "package.json"), JSON.stringify({
      name, version: packageVersion, type: "module",
      exports: { ".": { import: "./runtime.mjs" } },
      peerDependencies: { [resources]: range },
    }));
    await writeFile(join(source, "runtime.mjs"), [
      'import { createScope, scoped } from "@get-modular/resources";',
      'export const open = () => createScope({ name: "sdk-owned" });',
      "export const accept = scoped.validateRunScope;",
      "",
    ].join("\n"));
    await tool(source, npm, "pack", "--ignore-scripts", "--offline", "--pack-destination", destination);
    sdkArchives[name] = archive(`${name}-${packageVersion}.tgz`);
  }
  const { [conflictingSdk]: conflictingArchive, ...compatible } = sdkArchives;
  assert.ok(conflictingArchive);
  return {
    version: manifest.version, dependencies: { ...compatible, [resources]: resourcesArchive },
    resourcesArchive, conflictingArchive,
  };
}

async function observeIdentity(project: string, shared: boolean): Promise<string> {
  await writeFile(join(project, "identity-witness.mjs"), [
    'import assert from "node:assert/strict";',
    `import { open } from "${leftSdk}";`,
    `import { accept } from "${rightSdk}";`,
    "const scope = open();",
    "try {",
    '  if (process.argv[2] === "shared") {',
    "    assert.equal(accept(scope.resources), scope.resources);",
    '    console.log("shared-resource-scope:accepted");',
    "  } else {",
    '    assert.throws(() => accept(scope.resources), { code: "resources.scoped.invalid-run-scope" });',
    '    console.log("foreign-resource-scope:refused");',
    "  }",
    "} finally {",
    "  assert.equal((await scope.control.close()).complete, true);",
    "}",
    "",
  ].join("\n"));
  const result = await executor.run({
    command: process.execPath, args: ["identity-witness.mjs", shared ? "shared" : "split"], cwd: project,
    timeoutMs: 15_000, maxCaptureBytesTotal: 64 * 1024, strictUtf8: true,
  });
  assert.equal(result.signal, null);
  assert.equal(result.exitCode, 0, result.stderr);
  return result.stdout.trim();
}

test("shared resource identity is required only on the declared installed SDK boundary", { timeout: 180_000 }, async t => {
  const root = await fixture(t);
  const npm = await resolveNpmCli();
  const pnpm = await pinnedPnpmCli(resolve(import.meta.dirname, "../.."));
  const cohort = await identityArchives(root, npm, pnpm);
  const archiveBytes = await readFile(cohort.resourcesArchive.slice("file:".length));
  t.diagnostic(`packed Resources ${cohort.version} SHA-256 ${createHash("sha256").update(archiveBytes).digest("hex")}`);

  for (const [manager, cli] of [["npm", npm], ["pnpm", pnpm]] as const) {
    await t.test(manager, async ct => {
      const project = await installHost(root, `identity-${manager}`, cohort.dependencies, manager, cli);
      const lockPath = join(project, manager === "npm" ? "package-lock.json" : "pnpm-lock.yaml");
      const lock = await readFile(lockPath, "utf8");
      const manifest = await readFile(join(project, "package.json"), "utf8");
      const selected = `identity-${manager}`;

      const bare = await runWithFlags(root, [resolverFlag], "check", "--project", selected, "--json");
      assert.equal(bare.exitCode, 0, bare.stdout);
      const bareReport = json(bare.stdout) as CheckReport;
      assert.deepEqual(bareReport.checks, ["project-manifest", "installed-dependency-graph"]);
      assert.deepEqual(bareReport.issues, []);
      assert.deepEqual(bareReport.data.cms, { review: "not-requested", enforcementExecuted: false });
      await assert.rejects(realpath(join(project, "node_modules/@agent-teams/engineering-foundation")), { code: "ENOENT" });

      const joined = await graph(root, selected, 0, [resolverFlag], sharedScope);
      assert.deepEqual(joined.issues, []);
      assert.ok(joined.checks.includes("shared-package-identity"));
      const peers = joined.data.edges.filter(edge => edge.name === resources && edge.peer);
      assert.equal(peers.length, 2);
      assert.deepEqual(peers.map(edge => edge.rangeCheck), ["satisfied", "satisfied"]);
      assert.equal(peers[0]?.physical, peers[1]?.physical, "two resolver links must name one physical package");
      assert.equal(peers[0]?.instance, peers[1]?.instance, "two resolver links must name one ESM instance");
      const accepted = await observeIdentity(project, true);
      assert.equal(accepted, "shared-resource-scope:accepted");
      ct.diagnostic(accepted);

      const right = peers.find(edge => edge.importer === rightSdk);
      assert.ok(right?.physical);
      const originalDirectory = join(project, right.physical);
      const duplicateDirectory = join(project, dirname(right.from), "node_modules", resources);
      await mkdir(dirname(duplicateDirectory), { recursive: true });
      await cp(originalDirectory, duplicateDirectory, { recursive: true, errorOnExist: true, force: false });
      assert.notEqual(await realpath(originalDirectory), await realpath(duplicateDirectory));
      assert.deepEqual(await readFile(join(originalDirectory, "dist", "index.js")),
        await readFile(join(duplicateDirectory, "dist", "index.js")));

      const unconstrained = await graph(root, selected, 0);
      assert.deepEqual(unconstrained.issues, []);
      const split = await graph(root, selected, 1, [resolverFlag], sharedScope);
      assert.equal(split.status, "failed");
      assert.equal(split.issues.length, 1);
      assert.equal(split.issues[0]?.code, "graph.shared-identity-diverged");
      assert.equal(split.issues[0]?.subject, resources);
      assert.ok(JSON.stringify(split.issues[0]?.details).includes(leftSdk));
      assert.ok(JSON.stringify(split.issues[0]?.details).includes(rightSdk));
      const separatePeers = split.data.edges.filter(edge => edge.name === resources && edge.peer);
      assert.deepEqual(separatePeers.map(edge => edge.version), [cohort.version, cohort.version]);
      assert.notEqual(separatePeers[0]?.physical, separatePeers[1]?.physical);
      assert.notEqual(separatePeers[0]?.instance, separatePeers[1]?.instance);
      const rejected = await observeIdentity(project, false);
      assert.equal(rejected, "foreign-resource-scope:refused");
      ct.diagnostic(rejected);

      const text = await runWithFlags(root, [resolverFlag], "doctor", "--project", selected, ...sharedScope);
      assert.equal(text.exitCode, 1);
      assert.ok(!text.stdout.includes(root));
      for (const descriptor of [resources, "graph.shared-identity-diverged", leftSdk, rightSdk,
        separatePeers[0]?.physical, separatePeers[1]?.physical]) {
        assert.ok(descriptor && text.stdout.includes(descriptor), text.stdout);
      }
      const unknown = await graph(root, selected, 2, [resolverFlag],
        ["--shared-identity", `${resources}:${leftSdk}:absent-api`]);
      assert.deepEqual(unknown.issues.map(item => item.code), ["graph.shared-identity-participant-unknown"]);

      const sdkPath = join(project, right.from);
      const sdkBytes = await readFile(sdkPath, "utf8");
      const sdkManifest = JSON.parse(sdkBytes) as { peerDependencies: Record<string, string> };
      const peerRange = ">=0.4.0 <0.5.0";
      sdkManifest.peerDependencies[resources] = peerRange;
      await writeFile(sdkPath, JSON.stringify(sdkManifest));
      const wrongPeer = await graph(root, selected, 1);
      assert.equal(wrongPeer.issues[0]?.code, "graph.range-mismatch");
      assert.deepEqual(wrongPeer.issues[0]?.details, {
        importer: rightSdk, range: peerRange, version: cohort.version, kind: "peer", chain: [rightSdk, resources],
      });
      const wrongText = await runWithFlags(root, [resolverFlag], "doctor", "--project", selected);
      assert.equal(wrongText.exitCode, 1);
      for (const expected of ["graph.range-mismatch", rightSdk, peerRange]) assert.ok(wrongText.stdout.includes(expected));
      await writeFile(sdkPath, sdkBytes);
      assert.equal(await readFile(lockPath, "utf8"), lock);
      assert.equal(await readFile(join(project, "package.json"), "utf8"), manifest);

      const refused = join(root, `strict-peer-${manager}`);
      await mkdir(refused);
      await writeFile(join(refused, "package.json"), JSON.stringify({
        name: `strict-peer-${manager}`, private: true,
        dependencies: { [resources]: cohort.resourcesArchive, [conflictingSdk]: cohort.conflictingArchive },
      }));
      const result = await executor.run({
        command: process.execPath,
        args: [cli, "install", "--offline", "--ignore-scripts",
          ...(manager === "npm" ? ["--no-audit", "--no-fund", "--cache", join(refused, "cache"), "--strict-peer-deps"]
            : ["--strict-peer-dependencies", "--config.auto-install-peers=false", "--store-dir", join(refused, "store")])],
        cwd: refused, timeoutMs: 45_000, maxCaptureBytesTotal: 128 * 1024, strictUtf8: true,
      });
      const failure = result.stdout + result.stderr;
      assert.equal(result.signal, null);
      assert.notEqual(result.exitCode, 0);
      assert.match(failure, manager === "npm" ? /ERESOLVE/u : /ERR_PNPM_PEER_DEP_ISSUES/u);
      assert.ok(failure.includes(resources) && failure.includes(rejectedPeerRange), failure);
      ct.diagnostic(`strict-peer:${manager}:refused ${resources}@${rejectedPeerRange}`);
    });
  }
});

const cmsProfile = "architecture/host-consumer-profile.json";
const cmsFormat = "ef-host-v1";
const cmsRoot = "packages/host/src/composition/host.root.ts";
const cmsEvidence = "docs/research/evidence/cms-review-a891365.tar.gz";
const cmsEnforcement = "architecture:host-profile";
const foundationFixture = resolve(import.meta.dirname, "fixtures/foundation");

/** Independently retained EF pin linked to the same full CMS bytes as R0.2. */
const reviewedCms: ReviewedCms = {
  standard: {
    repository: "agent-teams-ai/get-modular", revision: "a89136533ee2fbb3072dcb116efcf25f920ebe2e",
    path: "docs/architecture/common-assembly.md", anchor: "consumer-module-standard",
    sha256: "2fd49347b46b6b32c57cf3c04021c66116bbfd21311ef7491e38601918920317",
  },
  evidence: { path: cmsEvidence, sha256: "4a12fc41ae19a7321cf092d256696c4068634a24b82143d51414febdf4532880" },
};

async function cmsFixture(t: { after(fn: () => Promise<void>): void }) {
  const root = await mkdtemp(join(tmpdir(), "get-modular-cms-profile-TEST-"));
  t.after(async () => {
    try {
      await assert.rejects(readFile(join(root, "forbidden-marker")), { code: "ENOENT" });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  const profileBytes = await readFile(join(foundationFixture, "ef-host-v1.json"));
  const evidenceBytes = await readFile(join(foundationFixture, "cms-review-a891365.tar.gz"));
  const profile = JSON.parse(profileBytes.toString("utf8")) as ReviewedCms & {
    readonly schemaVersion: number;
    readonly roots: readonly string[];
    readonly declarations: readonly string[];
  };
  assert.deepEqual(profile.standard, reviewedCms.standard);
  assert.deepEqual(profile.evidence, reviewedCms.evidence);
  assert.equal(createHash("sha256").update(evidenceBytes).digest("hex"), reviewedCms.evidence.sha256);

  const manifest = {
    name: "cms-fixture", private: true, type: "module",
    scripts: { [cmsEnforcement]: "node sentinel.mjs && node --test" },
  };
  const sentinel = "import { writeFileSync } from 'node:fs'; writeFileSync('forbidden-marker', 'executed');\n";
  const files = [
    ["package.json", JSON.stringify(manifest) + "\n"],
    [cmsProfile, profileBytes],
    [cmsEvidence, evidenceBytes],
    ["sentinel.mjs", sentinel],
    ...[...profile.roots, ...profile.declarations].map(name => [name, "throw new Error('fixture source must stay inert');\n"]),
  ];
  for (const [name, bytes] of files) {
    assert.ok(typeof name === "string" && bytes !== undefined);
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), bytes);
  }
  return { root, manifest, profile };
}

type CheckReport = {
  readonly command: string; readonly status: string; readonly checks: readonly string[];
  readonly issues: readonly { readonly code: string; readonly path?: string; readonly details?: unknown }[];
  readonly data: { readonly cms: { readonly review: string; readonly enforcementExecuted: boolean } };
};

const cmsArgs = (root: string, format = cmsFormat) =>
  ["check", "--project", root, "--cms-profile", cmsProfile, "--cms-format", format, "--json"];

async function cmsCheck(root: string, expected: number, format = cmsFormat): Promise<CheckReport> {
  const result = await run(root, ...cmsArgs(root, format));
  assert.equal(result.exitCode, expected, result.stdout);
  assert.ok(!result.stdout.includes(root));
  const report = json(result.stdout) as CheckReport;
  assert.equal(report.data.cms.enforcementExecuted, false);
  return report;
}

async function trustedCmsCheck(root: string, expected: number): Promise<CheckReport> {
  const result = await runCommand(cmsArgs(root), root,
    (project, identities, _command, request) => inspectCheck(project, identities, request, reviewedCms));
  assert.equal(result.exitCode, expected, result.stdout);
  assert.ok(!result.stdout.includes(root));
  const report = json(result.stdout) as CheckReport;
  assert.equal(report.data.cms.enforcementExecuted, false);
  return report;
}

test("bare check stays installation-only and selecting the EF profile never runs its scripts", async t => {
  const { root } = await cmsFixture(t);
  const baseline = await readFile(join(root, "package.json"), "utf8");
  const bare = await run(root, "check", "--json");
  assert.equal(bare.exitCode, 0);
  const report = json(bare.stdout) as CheckReport;
  assert.deepEqual(report.checks, ["project-manifest"]);
  assert.deepEqual(report.data.cms, { review: "not-requested", enforcementExecuted: false });

  for (const option of [["--cms-profile", cmsProfile], ["--cms-format", cmsFormat]]) {
    const invalid = await run(root, "check", ...option, "--json");
    assert.equal(invalid.exitCode, 64);
    assert.deepEqual(json(invalid.stdout), {
      version: 1, command: "check", status: "usage", checks: [],
      issues: [{ code: "usage.cms-option-pair-required" }],
    });
  }
  const traversal = await run(root, "check", "--cms-profile", "../outside.json", "--cms-format", cmsFormat);
  assert.equal(traversal.exitCode, 64);

  const checks = ["project-manifest", "cms-profile", "cms-root-files", "cms-enforcement-declaration", "cms-evidence-integrity"];
  const selected = await cmsCheck(root, 0);
  assert.deepEqual(selected.checks, checks);
  assert.deepEqual(selected.issues, []);
  assert.deepEqual(selected.data.cms, { review: "not-supplied", enforcementExecuted: false });
  const checked = await trustedCmsCheck(root, 0);
  assert.deepEqual(checked.checks, [...checks, "cms-reviewed-identity"]);
  assert.deepEqual(checked.issues, []);
  assert.deepEqual(checked.data.cms, { review: "matched", enforcementExecuted: false });
  const text = await run(root, "check", "--cms-profile", cmsProfile, "--cms-format", cmsFormat);
  assert.match(text.stdout, /The declared enforcement script was not run/u);
  assert.equal(await readFile(join(root, "package.json"), "utf8"), baseline);
});

test("explicit CMS inspection preserves separate failed and incomplete causes", async t => {
  await t.test("required file absent", async st => {
    const { root } = await cmsFixture(st);
    await rm(join(root, cmsProfile));
    assert.deepEqual((await cmsCheck(root, 1)).issues, [{ code: "cms.profile-missing", path: cmsProfile }]);
  });
  await t.test("unknown schema or format", async st => {
    const { root, profile } = await cmsFixture(st);
    assert.deepEqual((await cmsCheck(root, 2, "ef-host-v2")).issues, [{ code: "cms.unsupported-format", path: cmsProfile }]);
    await writeFile(join(root, cmsProfile), JSON.stringify({ ...profile, schemaVersion: 2 }));
    assert.deepEqual((await cmsCheck(root, 2)).issues, [{ code: "cms.unsupported-schema", path: cmsProfile }]);
  });
  await t.test("root file absent", async st => {
    const { root } = await cmsFixture(st);
    await rm(join(root, cmsRoot));
    assert.deepEqual((await cmsCheck(root, 1)).issues, [{ code: "cms.root-missing", path: cmsRoot }]);
  });
  await t.test("archive absent", async st => {
    const { root } = await cmsFixture(st);
    await rm(join(root, cmsEvidence));
    assert.deepEqual((await cmsCheck(root, 1)).issues, [{ code: "cms.evidence-missing", path: cmsEvidence }]);
  });
  await t.test("archive changed", async st => {
    const { root } = await cmsFixture(st);
    const bytes = await readFile(join(root, cmsEvidence));
    const original = bytes.at(-1);
    assert.ok(original !== undefined);
    bytes[bytes.length - 1] = original ^ 1;
    await writeFile(join(root, cmsEvidence), bytes);
    assert.deepEqual((await cmsCheck(root, 1)).issues, [{
      code: "cms.evidence-digest-mismatch", path: cmsEvidence, details: {
        expectedSha256: reviewedCms.evidence.sha256, actualSha256: createHash("sha256").update(bytes).digest("hex"),
      },
    }]);
  });
  await t.test("valid commit with a forged full document digest", async st => {
    const { root, profile } = await cmsFixture(st);
    const standard = { ...profile.standard, sha256: "0".repeat(64) };
    await writeFile(join(root, cmsProfile), JSON.stringify({ ...profile, standard }));
    // The public invocation has no trusted review to compare with.
    assert.deepEqual((await cmsCheck(root, 0)).data.cms, { review: "not-supplied", enforcementExecuted: false });
    const refused = await trustedCmsCheck(root, 1);
    assert.deepEqual(refused.issues, [{
      code: "cms.reviewed-identity-mismatch", path: cmsProfile,
      details: { expected: reviewedCms, actual: { standard, evidence: profile.evidence } },
    }]);
    assert.deepEqual(refused.data.cms, { review: "not-confirmed", enforcementExecuted: false });
  });
  await t.test("non-string enforcement declaration", async st => {
    const { root, manifest } = await cmsFixture(st);
    await writeFile(join(root, "package.json"), JSON.stringify({
      ...manifest, scripts: { [cmsEnforcement]: { step: manifest.scripts[cmsEnforcement] } },
    }));
    assert.deepEqual((await cmsCheck(root, 2)).issues, [{
      code: "cms.enforcement-declaration-unsupported", path: "package.json", subject: cmsEnforcement,
    }]);
  });
  await t.test("manifest unavailable while root is absent", async st => {
    const { root } = await cmsFixture(st);
    await rm(join(root, cmsRoot));
    await writeFile(join(root, "package.json"), "malformed");
    assert.deepEqual((await cmsCheck(root, 2)).issues, [
      { code: "cms.enforcement-manifest-unavailable", path: "package.json" },
      { code: "cms.root-missing", path: cmsRoot },
      { code: "manifest.invalid-json", path: "package.json" },
    ]);
  });
});
