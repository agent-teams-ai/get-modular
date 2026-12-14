import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { changedPaths, classifyChangedPaths, laneDecisions, lanesForTier } from "../architecture/tooling/ci-impact.mjs";
import { observePostMergeCi } from "../architecture/tooling/ci-post-merge-proof.ts";

const cases = [
  ["empty => full", [], "full"],
  ["ordinary maintained guide", ["docs/guides/consumer-quickstart.md"], "docs"],
  ["multiple guides", ["docs/guides/module-authoring.md", "docs/guides/consumer-quickstart.md"], "docs"],
  ["exact observation leaf test only", ["packages/observation/tests/processes.test.mjs"], "observation"],
  ["observation test plus guide => full", ["packages/observation/tests/processes.test.mjs", "docs/guides/consumer-quickstart.md"], "full"],
  ["observation test plus support fixture => full", ["packages/observation/tests/processes.test.mjs", "packages/observation/tests/gc-probe.mjs"], "full"],
  ["observation source => full", ["packages/observation/src/store.ts"], "full"],
  ["unknown docs tree => full", ["docs/architecture/guarantees.md"], "full"],
  ["decision docs => full", ["docs/decisions/README.md"], "full"],
  ["research with executable evidence => full", ["research/effect/raw/code.txt"], "full"],
  ["plan excluded until protocol-qualified", ["docs/plans/proposed.md"], "full"],
  ["root README => full", ["README.md"], "full"],
  ["agent instructions => full", ["AGENTS.md"], "full"],
  ["copilot instructions => full", [".github/copilot-instructions.md"], "full"],
  ["workflow change => full", [".github/workflows/ci.yml"], "full"],
  ["policy => full", ["architecture/tooling/ci-impact.mjs"], "full"],
  ["native source => full", ["packages/core/src/index.ts"], "full"],
  ["code and prose => full", ["docs/guides/module-authoring.md", "packages/core/src/index.ts"], "full"],
  ["dependency manifest => full", ["package.json"], "full"],
  ["package lock => full", ["pnpm-lock.yaml"], "full"],
  ["unit tests => full", ["tests/governance.test.mjs"], "full"],
  ["invalid traversal => full", ["docs/guides/../README.md"], "full"],
  ["absolute file => full", ["/docs/guides/test.md"], "full"],
  ["windows path => full", ["docs\\guides\\test.md"], "full"],
  ["invalid utf8 => full", ["docs/guides/bad\uFFFD.md"], "full"],
  ["type confusion => full", [undefined], "full"],
  ["nested guide => full", ["docs/guides/example/sub.md"], "full"],
];
for (const [name, paths, expected] of cases)
  test(name, () => assert.equal(classifyChangedPaths(paths), expected));

test("lane matrix and per-lane decisions are exact and fail closed", () => {
  const all = ["core", "assembly", "packaging", "governance", "static", "observation"];
  assert.deepEqual(lanesForTier("observation"), ["packaging", "observation"]);
  assert.deepEqual(lanesForTier("docs"), all);
  assert.deepEqual(lanesForTier("full"), all);
  assert.deepEqual(lanesForTier("unknown"), all);

  const observation = laneDecisions("observation");
  assert.deepEqual(observation.map(row => row.lane), all);
  assert.deepEqual(observation.filter(row => row.decision === "selected").map(row => row.lane), ["packaging", "observation"]);
  assert.deepEqual(observation.filter(row => row.decision === "not-affected").map(row => row.lane),
    ["core", "assembly", "governance", "static"]);
  assert.ok(observation.every(row => typeof row.reason === "string" && row.reason.length > 0));
  assert.match(observation.find(row => row.lane === "observation").reason, /observation:check invokes observation:test/u);
  assert.match(observation.find(row => row.lane === "packaging").reason, /foundation:check runs the full live source-dependency graph/u);

  const docs = laneDecisions("docs");
  assert.deepEqual(docs.map(row => row.decision), all.map(() => "not-selected"));
  assert.ok(docs.every(row => row.reason.includes("docs-protocol")));
  const full = laneDecisions("full", "main push requires full CI");
  assert.deepEqual(full.map(row => row.decision), all.map(() => "selected"));
  assert.ok(full.every(row => row.reason === "main push requires full CI"));
  assert.deepEqual(laneDecisions("unknown").map(row => row.decision), all.map(() => "selected"));
});

test("the observation pilot retains both its executing lane and the live source-graph lane", () => {
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(manifest.scripts["observation:test"], /packages\/observation\/tests\/processes\.test\.mjs/u);
  assert.match(manifest.scripts["observation:check"], /command\.ts run observation:test/u);
  const profile = JSON.parse(readFileSync(new URL("../architecture/feature-module-standard-profile.json", import.meta.url), "utf8"));
  const observation = profile.adoption.abstractLayout.modules.find(module => module.moduleRoot === "packages/observation");
  assert.equal(observation.sourceRoot, "packages/observation/src");
  assert.equal(observation.testRoot, "packages/observation/tests");
  const source = readFileSync(new URL("../packages/observation/tests/processes.test.mjs", import.meta.url), "utf8");
  const imports = [...source.matchAll(/from ["']([^"']+)["']/gu)].map(([, specifier]) => specifier);
  assert.ok(imports.every(specifier => specifier.startsWith("node:") || specifier.startsWith("./")),
    "the pilot test imports only Node builtins and test-local helpers");
  const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const laneLine = workflow.split("\n").find(line => line.includes("LANE_SCRIPTS:"));
  assert.ok(laneLine, "the selected matrix must retain its exact script map");
  const rows = [...laneLine.matchAll(/matrix\.lane == '([a-z]+)' && '([^']+)'/gu)]
    .map(([, lane, scripts]) => [lane, scripts.split(/\s+/u)]);
  assert.deepEqual(rows.map(([lane]) => lane), ["core", "assembly", "packaging", "governance", "static", "observation"]);
  // The test is a governed source-graph entrypoint, even though only
  // Observation runs it. Keep the actual full Foundation check in Packaging.
  const policy = readFileSync(new URL("../architecture/foundation/source-dependencies.yaml", import.meta.url), "utf8");
  assert.match(policy, /(?:^|\n)  - packages\/observation\/tests\n/u, "the live governed roots include observation tests");
  const boundary = policy.slice(policy.indexOf("  - id: observation-development\n"));
  assert.ok(boundary.startsWith("  - id: observation-development\n"), "the pilot belongs to a governed development boundary");
  const nextBoundary = boundary.indexOf("\n  - id:", 1);
  assert.ok(nextBoundary > 0);
  assert.match(boundary.slice(0, nextBoundary), /(?:^|\n)      - packages\/observation\/tests\/processes\.test\.mjs\n/u);
  const config = readFileSync(new URL("../foundation.config.yaml", import.meta.url), "utf8");
  assert.match(config, /  architecture\.source-dependencies:\n    configPath: architecture\/foundation\/source-dependencies\.yaml\n/u);
  assert.match(manifest.scripts["foundation:check"], /node architecture\/checks\/native-public-api-migration\.ts/u);
  const admission = readFileSync(new URL("../architecture/checks/native-public-api-migration.ts", import.meta.url), "utf8");
  assert.match(admission, /\[producer\.path, "check", "--consumer", root, "--format", "json"\], root/u);
  assert.ok(rows.find(([lane]) => lane === "packaging")[1].includes("foundation:check"));
  assert.deepEqual(lanesForTier("observation"), ["packaging", "observation"]);
  for (const [lane, scripts] of rows) {
    if (lane === "observation") assert.ok(scripts.includes("observation:check"));
    else assert.ok(!scripts.includes("observation:check") && !scripts.includes("observation:test"),
      `${lane} must not execute observation tests`);
  }
});

test("real Git diff includes both old and new paths", () => {
  const cwd = mkdtempSync(join(tmpdir(), "get-modular-impact-"));
  const git = (...args) => execFileSync("git", ["-C", cwd, ...args], {encoding:"utf8"}).trim();
  const commit = (message) => {
    git("add", "-A");
    git("-c", "user.name=CI", "-c", "user.email=ci@example.invalid", "commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "-q");
    mkdirSync(join(cwd, "docs/guides"), {recursive:true});
    writeFileSync(join(cwd, "docs/guides/first.md"), "a\n");
    const base = commit("docs");
    mkdirSync(join(cwd, "packages/core/src"), {recursive:true});
    rmSync(join(cwd, "docs/guides/first.md"));
    writeFileSync(join(cwd, "packages/core/src/api.ts"), "export {};\n");
    const head = commit("code");
    const paths = changedPaths(base, head, cwd);
    assert.deepEqual(paths?.sort(), ["docs/guides/first.md", "packages/core/src/api.ts"].sort());
    assert.equal(classifyChangedPaths(paths), "full");
    assert.equal(changedPaths("invalid", head, cwd), null);
    assert.equal(changedPaths(base, base, cwd), null);
  } finally {
    rmSync(cwd, {recursive:true, force:true});
  }
});

test("the trusted selector emits all per-lane decisions and reasons", () => {
  const cwd = mkdtempSync(join(tmpdir(), "get-modular-impact-output-"));
  const git = (...args) => execFileSync("git", ["-C", cwd, ...args], {encoding:"utf8"}).trim();
  const commit = message => {
    git("add", "-A");
    git("-c", "user.name=CI", "-c", "user.email=ci@example.invalid", "commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "-q");
    const path = "packages/observation/tests/processes.test.mjs";
    mkdirSync(join(cwd, "packages/observation/tests"), {recursive:true});
    const file = join(cwd, path);
    writeFileSync(file, "test('fixture', () => {});\n");
    const base = commit("base");
    writeFileSync(file, "test('fixture', () => assert.ok(true));\n");
    const head = commit("observation test change");
    const output = join(cwd, "github-output.txt");
    const summary = join(cwd, "github-summary.md");
    execFileSync(process.execPath, [fileURLToPath(new URL("../architecture/tooling/ci-impact.mjs", import.meta.url))], {
      cwd,
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: "pull_request",
        CI_BASE_SHA: base,
        GITHUB_SHA: head,
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: summary,
      },
    });
    const values = Object.fromEntries(readFileSync(output, "utf8").trim().split("\n").map(line => {
      const index = line.indexOf("=");
      return [line.slice(0, index), line.slice(index + 1)];
    }));
    assert.equal(values.tier, "observation");
    assert.deepEqual(JSON.parse(values.lanes), ["packaging", "observation"]);
    const decisions = JSON.parse(values.lane_decisions);
    assert.deepEqual(decisions.map(row => row.lane),
      ["core", "assembly", "packaging", "governance", "static", "observation"]);
    assert.deepEqual(decisions.filter(row => row.decision === "selected").map(row => row.lane), ["packaging", "observation"]);
    assert.ok(decisions.every(row => typeof row.reason === "string" && row.reason.length > 0));
    const markdown = readFileSync(summary, "utf8");
    assert.match(markdown, /\| observation \| selected \|/u);
    assert.match(markdown, /\| packaging \| selected \|/u);
    assert.match(markdown, /\| core \| not-affected \|/u);
  } finally {
    rmSync(cwd, {recursive:true,force:true});
  }
});

test("only a regular observation test file selects the observation lane", () => {
  const cwd = mkdtempSync(join(tmpdir(), "get-modular-observation-mode-"));
  const git = (...args) => execFileSync("git", ["-C", cwd, ...args], {encoding:"utf8"}).trim();
  const path = "packages/observation/tests/processes.test.mjs";
  const commit = (message) => {
    git("add", "-A");
    git("-c", "user.name=CI", "-c", "user.email=ci@example.invalid", "commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "-q");
    mkdirSync(join(cwd, "packages/observation/tests"), {recursive:true});
    const file = join(cwd, path);
    writeFileSync(file, "test('fixture', () => {});\n");
    const base = commit("test-only");
    writeFileSync(file, "test('fixture', () => assert.ok(true));\n");
    const head = commit("test-only change");
    assert.deepEqual(changedPaths(base, head, cwd), [path]);
    assert.equal(classifyChangedPaths(changedPaths(base, head, cwd)), "observation");
    const blob = git("hash-object", file);
    git("update-index", "--cacheinfo", `100755,${blob},${path}`);
    assert.match(git("ls-files", "--stage", path), /^100755 /u);
    git("-c", "user.name=CI", "-c", "user.email=ci@example.invalid", "commit", "-q", "-m", "executable test");
    const executable = git("rev-parse", "HEAD");
    assert.equal(changedPaths(head, executable, cwd), null, "mode changes must force full CI");
  } finally {
    rmSync(cwd, {recursive:true,force:true});
  }
});

test("lightweight tiers reject added and deleted paths", () => {
  const cwd = mkdtempSync(join(tmpdir(), "get-modular-impact-presence-"));
  const git = (...args) => execFileSync("git", ["-C", cwd, ...args], {encoding:"utf8"}).trim();
  const commit = message => {
    git("add", "-A");
    git("-c", "user.name=CI", "-c", "user.email=ci@example.invalid", "commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "-q");
    git("-c", "user.name=CI", "-c", "user.email=ci@example.invalid", "commit", "--allow-empty", "-q", "-m", "empty base");
    const base = git("rev-parse", "HEAD");
    const guide = join(cwd, "docs/guides/new-guide.md");
    mkdirSync(join(cwd, "docs/guides"), {recursive:true});
    writeFileSync(guide, "guide\n");
    const guideAdded = commit("add guide");
    assert.equal(changedPaths(base, guideAdded, cwd), null, "guide additions require full CI");
    rmSync(guide);
    const guideDeleted = commit("delete guide");
    assert.equal(changedPaths(guideAdded, guideDeleted, cwd), null, "guide deletions require full CI");

    const observation = join(cwd, "packages/observation/tests/processes.test.mjs");
    mkdirSync(join(cwd, "packages/observation/tests"), {recursive:true});
    writeFileSync(observation, "test('fixture', () => {});\n");
    const observationAdded = commit("add observation test");
    assert.equal(changedPaths(guideDeleted, observationAdded, cwd), null,
      "observation test additions require full CI");
    rmSync(observation);
    const observationDeleted = commit("delete observation test");
    assert.equal(changedPaths(observationAdded, observationDeleted, cwd), null,
      "observation test deletions require full CI");
  } finally {
    rmSync(cwd, {recursive:true,force:true});
  }
});

test("symlinked and executable maintained guides require full CI", (t) => {
  if (process.platform === "win32") return t.skip("POSIX Git modes");
  const cwd = mkdtempSync(join(tmpdir(), "get-modular-modes-"));
  const git = (...args) => execFileSync("git", ["-C", cwd, ...args], {encoding:"utf8"}).trim();
  const commit = (message) => {
    git("add", "-A");
    git("-c", "user.name=CI", "-c", "user.email=ci@example.invalid", "commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "-q");
    mkdirSync(join(cwd, "docs/guides"), {recursive:true});
    const path = join(cwd, "docs/guides/guide.md");
    writeFileSync(path, "safe\n");
    const base = commit("regular");
    chmodSync(path, 0o755);
    const exec = commit("executable");
    assert.equal(changedPaths(base, exec, cwd), null);
    chmodSync(path, 0o644);
    rmSync(path);
    symlinkSync("../missing.md", path);
    const link = commit("symlink");
    assert.equal(changedPaths(base, link, cwd), null);
  } finally {
    rmSync(cwd, {recursive:true,force:true});
  }
});


test("draft cadence keeps deferred names separate from required results and preserves native gates", () => {
  const yaml = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.ok(yaml.includes("types: [opened, synchronize, reopened, labeled, edited]"));
  assert.ok(!yaml.includes("ready_for_review"), "Ready must not invalidate existing checks");
  assert.ok(yaml.includes("format('ci-unrequested-{0}', github.event.pull_request.number)"));
  assert.ok(!yaml.includes("format('ci-unrequested-{0}', github.run_id)"));
  assert.ok(yaml.includes("github.event.pull_request.number || github.run_id"));
  const relevant = "${{ !(github.event_name == 'pull_request' && ((github.event.action == 'labeled' && !(github.event.label.name == 'ci:full' || startsWith(github.event.label.name, 'ci:full:'))) || (github.event.action == 'edited' && github.event.changes.base == null && (github.event.changes.title != null || github.event.changes.body != null)))) }}";
  const requested = "${{ github.event_name != 'pull_request' || github.event.action == 'labeled' || github.event.action == 'edited' || github.event.pull_request.draft == false || github.head_ref == 'changeset-release/main' }}";
  const aggregate = "needs.impact.result != 'skipped' && (needs.impact.result != 'success' || needs.impact.outputs.requested != 'false')";
  const cancel = "${{ github.event_name == 'pull_request' && (github.event.action == 'synchronize' || (github.event.action == 'edited' && !(github.event.changes.base == null && (github.event.changes.title != null || github.event.changes.body != null)))) }}";
  assert.ok(yaml.includes("cancel-in-progress: " + cancel));
  assert.equal(yaml.split("\n").filter(line => line === "    if: " + relevant).length, 2);
  assert.equal(yaml.split("\n").filter(line => line === "      requested: " + requested).length, 1);
  const expression = "$" + "{{ ";
  for (const os of ["ubuntu-24.04", "macos-15", "windows-2025"]) {
    for (const suffix of ["", ", Node 24", ", Node 26 rollback"]) {
      const name = "check (" + os + suffix + ")";
      assert.ok(yaml.includes("    name: " + expression + "(" + aggregate + ") && '" + name + "' || 'deferred " + name + "' }}"), name);
    }
  }
  assert.equal(yaml.split("\n").filter(line => line.includes("if: needs.impact.outputs.requested == 'true'")).length, 11);
  assert.equal(yaml.split("\n").filter(line => line === "    if: " + expression + "always() && (" + aggregate + ") }}").length, 9);
  assert.ok(yaml.includes('(.impact.outputs.requested == "true") and'));
  assert.ok(yaml.includes("Enforce exact CI impact evidence"));
});


function assertTrustedSelectorWrapper(candidateOutput, candidateSummary, expectedTier, exits = false, headRef = "fix/probe") {
  const cwd = mkdtempSync(join(tmpdir(), "get-modular-selector-compat-"));
  const repository = join(cwd, "repository");
  const origin = join(cwd, "origin.git");
  const runnerTemp = join(cwd, "runner-temp");
  mkdirSync(repository, { recursive: true });
  mkdirSync(runnerTemp, { recursive: true });
  const git = (...args) => execFileSync("git", ["-C", repository, ...args], { encoding: "utf8" }).trim();
  try {
    execFileSync("git", ["init", "--bare", origin], { encoding: "utf8" });
    git("init", "-q");
    git("config", "user.name", "CI");
    git("config", "user.email", "ci@example.invalid");
    mkdirSync(join(repository, "architecture", "tooling"), { recursive: true });
    writeFileSync(join(repository, "architecture", "tooling", "ci-impact.mjs"), [
      'import { appendFileSync } from "node:fs";',
      'appendFileSync(process.env.GITHUB_OUTPUT, ' + JSON.stringify(candidateOutput) + ');',
      'appendFileSync(process.env.GITHUB_STEP_SUMMARY, ' + JSON.stringify(candidateSummary) + ');',
      exits ? "process.exitCode = 1;" : "",
      "",
    ].join("\n"));
    git("add", "-A");
    git("-c", "user.name=CI", "-c", "user.email=ci@example.invalid", "commit", "-m", "legacy selector");
    git("branch", "-M", "main");
    git("remote", "add", "origin", origin);
    git("push", "--quiet", "-u", "origin", "main");
    writeFileSync(join(repository, "README.md"), "candidate\n");
    git("add", "README.md");
    git("-c", "user.name=CI", "-c", "user.email=ci@example.invalid", "commit", "-m", "candidate");
    const head = git("rev-parse", "HEAD");

    const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
    const selectStart = workflow.indexOf("        id: select\n");
    assert.notEqual(selectStart, -1, "trusted impact selector step must exist");
    const runMarker = "        run: |\n";
    const runStart = workflow.indexOf(runMarker, selectStart);
    assert.notEqual(runStart, -1, "trusted impact selector script must exist");
    const scriptLines = [];
    for (const line of workflow.slice(runStart + runMarker.length).split("\n")) {
      if (line.length > 0 && !line.startsWith("          ")) break;
      scriptLines.push(line.length > 0 ? line.slice(10) : "");
    }
    const script = scriptLines.join("\n");
    const output = join(cwd, "github-output.txt");
    const summary = join(cwd, "github-summary.md");
    writeFileSync(output, "");
    writeFileSync(summary, "");
    execFileSync("bash", ["--noprofile", "--norc", "-e", "-c", script], {
      cwd: repository,
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: "pull_request",
        GITHUB_HEAD_REF: headRef,
        GITHUB_REPOSITORY: "agent-teams-ai/get-modular",
        GITHUB_SHA: head,
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: summary,
        PR_BASE_REF: "main",
        PR_HEAD_REPOSITORY: "agent-teams-ai/get-modular",
        PR_BASE_REPOSITORY: "agent-teams-ai/get-modular",
        RUNNER_TEMP: runnerTemp,
      },
    });
    const values = Object.fromEntries(readFileSync(output, "utf8").trim().split("\n").map(line => {
      const index = line.indexOf("=");
      return [line.slice(0, index), line.slice(index + 1)];
    }));
    assert.equal(values.tier, expectedTier);
    assert.deepEqual(Object.keys(values), ["tier", "lanes", "lane_decisions"], "exact output keys");
    assert.deepEqual(JSON.parse(values.lanes), lanesForTier(expectedTier));
    const decisions = JSON.parse(values.lane_decisions);
    const expected = laneDecisions(expectedTier);
    assert.deepEqual(decisions.map(row => row.lane), expected.map(row => row.lane));
    assert.deepEqual(decisions.map(row => row.decision), expected.map(row => row.decision));
    assert.ok(decisions.every(row => typeof row.reason === "string" && row.reason.length > 0));
    const actualSummary = readFileSync(summary, "utf8");
    const releaseFallback = !headRef || headRef === "changeset-release/main";
    if (expectedTier === "full" && (releaseFallback || exits || candidateOutput !== selectorRecord("full") || !candidateSummary)) {
      assert.match(actualSummary, releaseFallback ? /release candidate or unavailable PR head ref; full native CI/u
        : exits ? /trusted selector failed; full native CI/u
          : /trusted selector output is incomplete or predates lane evidence; full native CI/u);
      assert.ok(!actualSummary.includes("fixture summary"), "partial producer summary must not be published");
    } else {
      assert.equal(readFileSync(output, "utf8"), candidateOutput);
      assert.equal(actualSummary, candidateSummary);
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

function selectorRecord(tier, lanes = lanesForTier(tier), decisions = laneDecisions(tier)) {
  return "tier=" + tier + "\nlanes=" + JSON.stringify(lanes) + "\nlane_decisions=" + JSON.stringify(decisions) + "\n";
}

test("reviewed selector wrapper validates complete outputs before scheduling any lane", {
  skip: process.platform === "win32" ? "workflow selector shell is exercised on the Ubuntu impact runner" : false,
}, async t => {
  const valid = selectorRecord("observation");
  const decisions = laneDecisions("observation");
  const malformed = [
    ["legacy docs tier", "tier=docs\n"],
    ["malformed lane JSON", valid.replace('lanes=["packaging","observation"]', "lanes=invalid")],
    ["malformed decision JSON", valid.replace(/lane_decisions=.*\n/u, "lane_decisions={\n")],
    ["duplicate tier output", valid + "tier=full\n"],
    ["extra output", valid + "other=value\n"],
    ["unknown tier", valid.replace("tier=observation", "tier=unknown")],
    ["inconsistent matrix", selectorRecord("observation", ["core"])],
    ["legacy observation-only output omits live source graph", selectorRecord("observation", ["observation"],
      decisions.map(row => row.lane === "packaging" ? { ...row, decision: "not-affected" } : row))],
    ["missing decision", selectorRecord("observation", ["packaging", "observation"], decisions.slice(1))],
    ["wrong decision", selectorRecord("observation", ["packaging", "observation"],
      decisions.map((row, i) => i === 0 ? { ...row, decision: "selected" } : row))],
    ["empty decision reason", selectorRecord("observation", ["packaging", "observation"],
      decisions.map((row, i) => i === 0 ? { ...row, reason: "" } : row))],
    ["missing newline", valid.trimEnd()],
  ];
  for (const tier of ["full", "docs", "observation"]) {
    await t.test("valid " + tier, () => assertTrustedSelectorWrapper(selectorRecord(tier), "fixture summary\n", tier));
  }
  for (const [name, output] of malformed) {
    await t.test(name, () => assertTrustedSelectorWrapper(output, "fixture summary\n", "full"));
  }
  for (const tier of ["docs", "observation"]) {
    await t.test("release branch cannot select " + tier, () =>
      assertTrustedSelectorWrapper(selectorRecord(tier), "fixture summary\n", "full", false, "changeset-release/main"));
  }
  await t.test("missing head ref cannot select a narrow tier", () =>
    assertTrustedSelectorWrapper(valid, "fixture summary\n", "full", false, ""));
  await t.test("missing summary", () => assertTrustedSelectorWrapper(valid, "", "full"));
  await t.test("producer failed after writing valid output",
    () => assertTrustedSelectorWrapper(valid, "fixture summary\n", "full", true));
});

function proofFixture() {
  const repository = "agent-teams-ai/get-modular", root = `repos/${repository}/`;
  const head = "a".repeat(40), base = "b".repeat(40), candidate = "c".repeat(40), main = "d".repeat(40);
  const tree = "e".repeat(40), baseTree = "f".repeat(40), source = "1".repeat(40);
  const paths = [".github/workflows/ci.yml", ".github/workflows/commit-author-identity.yml",
    "architecture/tooling/ci-impact.mjs", "architecture/tooling/run-ci-check-lane.mjs", "architecture/tooling/ci-post-merge-proof.ts",
    "architecture/tooling/npm-release/policy.ts", "architecture/tooling/runtime/ci.ts",
    "architecture/tooling/runtime/dev.ts", "architecture/tooling/runtime/command.ts",
    "architecture/tooling/runtime/policy.ts", "architecture/tooling/runtime/admission.ts",
    "architecture/tooling/runtime/projection-custody.ts", "architecture/tooling/runtime/retained-history.ts",
    "architecture/checks/node-version.mjs", "package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml",
    "bun.lock", ".npmrc", "bunfig.toml", ".node-version", ".node-compat-version", ".bun-version",
    "foundation.config.yaml", "architecture/foundation/source-dependencies.yaml"];
  const profiles = ["", ", Node 24", ", Node 26 rollback"];
  const hosts = ["ubuntu-24.04", "macos-15", "windows-2025"];
  const lanes = ["core", "assembly", "packaging", "governance", "static", "observation"];
  const names = ["CI impact selection", "CI impact contract tests", "Scoped docs protocol", "Node 24 package root compatibility",
    ...hosts.flatMap(os => profiles.flatMap(profile => [`check (${os}${profile})`,
      ...lanes.map(lane => `check lane (${os}${profile}, ${lane})`)]))];
  const repo = { full_name: repository }, completed = "2026-12-07T01:00:00Z", merged = "2026-12-07T02:00:00Z";
  const pr = { number: 276, merged: true, merge_commit_sha: main, merged_at: merged,
    base: { sha: base, ref: "main", repo }, head: { sha: head, ref: "fix/probe", repo } };
  const title = `CI PR=276 HEAD=${head} BASE=${base} CANDIDATE=${candidate} TARGET=main`;
  const run = { id: 42, run_attempt: 2, check_suite_id: 92, workflow_id: 35, path: ".github/workflows/ci.yml", event: "pull_request",
    head_sha: head, head_branch: pr.head.ref, repository: repo, head_repository: repo, name: title, display_title: title,
    status: "completed", conclusion: "success", updated_at: completed, pull_requests: [] };
  const jobs = names.map((name, index) => ({ id: index + 100, name, head_sha: head, run_id: 42, run_attempt: 2,
    status: "completed", conclusion: name === "Scoped docs protocol" ? "skipped" : "success", completed_at: completed }));
  const checks = jobs.filter(job => job.name.startsWith("check (")).map(job => ({ id: job.id, name: job.name,
    head_sha: head, app: { slug: "github-actions", id: 15368 }, check_suite: { id: 92 },
    details_url: `https://github.com/${repository}/actions/runs/42/job/${job.id}`, status: "completed", conclusion: "success", completed_at: completed }));
  const inventory = sha => ({ sha, truncated: false, tree: paths.map(path => ({ path, type: "blob", mode: "100644", sha: source })) });
  const responses = new Map([
    [`commits/${main}/pulls?per_page=2`, [pr]], [`pulls/276`, pr], [`commits/${head}/pulls?per_page=2`, [pr]],
    ["actions/workflows/ci.yml", { id: 35, path: ".github/workflows/ci.yml" }],
    [`actions/workflows/ci.yml/runs?head_sha=${head}&event=pull_request&per_page=100`, { total_count: 1, workflow_runs: [run] }],
    ["actions/runs/42/attempts/2", structuredClone(run)], ["actions/runs/42", structuredClone(run)],
    [`git/commits/${main}`, { sha: main, tree: { sha: tree }, parents: [{ sha: base }] }],
    [`git/commits/${base}`, { sha: base, tree: { sha: baseTree }, parents: [] }],
    [`git/commits/${candidate}`, { sha: candidate, tree: { sha: tree }, parents: [{ sha: base }, { sha: head }] }],
    [`git/trees/${baseTree}?recursive=1`, inventory(baseTree)], [`git/trees/${tree}?recursive=1`, inventory(tree)],
    ["actions/runs/42/attempts/2/jobs?per_page=100", { total_count: jobs.length, jobs }],
    [`commits/${head}/check-runs?per_page=100`, { total_count: checks.length, check_runs: checks }],
  ]);
  const context = { event: "push", ref: "refs/heads/main", repository, sha: main };
  const read = async route => { assert(route.startsWith(root)); const key = route.slice(root.length); assert(responses.has(key)); return structuredClone(responses.get(key)); };
  return { context, read, responses, names, pr, run, jobs, checks, head, base, main, candidate, tree, baseTree };
}

test("post-merge observation binds a complete full PR attempt to the exact synthetic tree without authorizing omissions", async () => {
  const f = proofFixture();
  assert.equal(f.names.length, 67);
  assert.deepEqual(await observePostMergeCi(f.context, f.read, f.names), { decision: "full", evidence: "bound-full-pr-ci", pr: 276,
    head: f.head, base: f.base, candidate: f.candidate, tree: f.tree, run: 42, attempt: 2 });
});

test("post-merge observation rejects incomplete, stale, wrong-source and untrusted evidence", async t => {
  const cases = [
    ["non-main event", f => { f.context.event = "pull_request"; }, "event"],
    ["release event", f => { f.context.event = "release"; }, "event"],
    ["direct push", f => { f.responses.set(`commits/${f.main}/pulls?per_page=2`, []); }, "association"],
    ["ambiguous PR", f => { f.responses.set(`commits/${f.main}/pulls?per_page=2`, [f.pr, f.pr]); }, "association"],
    ["unmerged PR", f => { f.pr.merged = false; }, "association"],
    ["fork", f => { f.pr.head.repo = { full_name: "other/repo" }; }, "association"],
    ["old metadata without candidate", f => { f.run.display_title = "CI"; }, "latest-run"],
    ["newer pending run", f => { const r = f.responses.get(`actions/workflows/ci.yml/runs?head_sha=${f.head}&event=pull_request&per_page=100`); r.workflow_runs.push({ ...f.run, id: 43, status: "queued" }); r.total_count++; }, "latest-run"],
    ["stale attempt", f => { f.responses.get("actions/runs/42/attempts/2").run_attempt = 1; }, "attempt"],
    ["wrong merge parent", f => { f.responses.get(`git/commits/${f.main}`).parents = [{ sha: f.head }]; }, "tree"],
    ["wrong candidate parent", f => { f.responses.get(`git/commits/${f.candidate}`).parents = [{ sha: f.head }, { sha: f.base }]; }, "tree"],
    ["wrong candidate tree", f => { f.responses.get(`git/commits/${f.candidate}`).tree.sha = f.baseTree; }, "tree"],
    ["changed selector blob", f => { f.responses.get(`git/trees/${f.tree}?recursive=1`).tree[2].sha = f.head; }, "trusted-policy"],
    ["changed lane mode", f => { f.responses.get(`git/trees/${f.tree}?recursive=1`).tree[3].mode = "120000"; }, "trusted-policy"],
    ...["package.json", "pnpm-lock.yaml", "bun.lock", ".node-version", "architecture/tooling/runtime/policy.ts",
      "architecture/foundation/source-dependencies.yaml"].map(path => ["changed policy input " + path, f => {
      f.responses.get(`git/trees/${f.tree}?recursive=1`).tree.find(entry => entry.path === path).sha = f.head;
    }, "trusted-policy"]),
    ["truncated policy tree", f => { f.responses.get(`git/trees/${f.tree}?recursive=1`).truncated = true; }, "trusted-policy"],
    ["omitted job", f => { f.jobs.pop(); }, "roster"],
    ["skipped required job", f => { f.jobs[0].conclusion = "skipped"; }, "roster"],
    ["failed required job", f => { f.jobs[0].conclusion = "failure"; }, "roster"],
    ["cancelled required job", f => { f.jobs[0].conclusion = "cancelled"; }, "roster"],
    ["neutral required job", f => { f.jobs[0].conclusion = "neutral"; }, "roster"],
    ["unexpected job attempt", f => { f.jobs[0].run_attempt = 1; }, "roster"],
    ["wrong required issuer", f => { f.checks[0].app.id = 1; }, "required-contexts"],
    ["wrong required suite", f => { f.checks[0].check_suite.id = 3; }, "required-contexts"],
    ["missing required context", f => { f.checks.pop(); }, "required-contexts"],
    ["run changed while observed", f => { f.responses.get("actions/runs/42").run_attempt = 3; }, "attempt-changed"],
    ["API unavailable", f => { f.responses.delete("actions/workflows/ci.yml"); }, "latest-run"],
  ];
  for (const [name, mutate, reason] of cases) await t.test(name, async () => {
    const f = proofFixture(); mutate(f);
    assert.deepEqual(await observePostMergeCi(f.context, f.read, f.names), { decision: "full", evidence: "unavailable", reason });
  });
});
