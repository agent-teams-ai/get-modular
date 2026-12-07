import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { changedPaths, classifyChangedPaths, laneDecisions, lanesForTier } from "../architecture/tooling/ci-impact.mjs";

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
  assert.deepEqual(lanesForTier("observation"), ["observation"]);
  assert.deepEqual(lanesForTier("docs"), all);
  assert.deepEqual(lanesForTier("full"), all);
  assert.deepEqual(lanesForTier("unknown"), all);

  const observation = laneDecisions("observation");
  assert.deepEqual(observation.map(row => row.lane), all);
  assert.deepEqual(observation.filter(row => row.decision === "selected").map(row => row.lane), ["observation"]);
  assert.deepEqual(observation.filter(row => row.decision === "not-affected").map(row => row.lane),
    ["core", "assembly", "packaging", "governance", "static"]);
  assert.ok(observation.every(row => typeof row.reason === "string" && row.reason.length > 0));
  assert.match(observation.find(row => row.lane === "observation").reason, /observation:check invokes observation:test/u);

  const docs = laneDecisions("docs");
  assert.deepEqual(docs.map(row => row.decision), all.map(() => "not-selected"));
  assert.ok(docs.every(row => row.reason.includes("docs-protocol")));
  const full = laneDecisions("full", "main push requires full CI");
  assert.deepEqual(full.map(row => row.decision), all.map(() => "selected"));
  assert.ok(full.every(row => row.reason === "main push requires full CI"));
  assert.deepEqual(laneDecisions("unknown").map(row => row.decision), all.map(() => "selected"));
});

test("the observation pilot test is invoked only by the observation lane", () => {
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
    assert.deepEqual(JSON.parse(values.lanes), ["observation"]);
    const decisions = JSON.parse(values.lane_decisions);
    assert.deepEqual(decisions.map(row => row.lane),
      ["core", "assembly", "packaging", "governance", "static", "observation"]);
    assert.deepEqual(decisions.filter(row => row.decision === "selected").map(row => row.lane), ["observation"]);
    assert.ok(decisions.every(row => typeof row.reason === "string" && row.reason.length > 0));
    const markdown = readFileSync(summary, "utf8");
    assert.match(markdown, /\| observation \| selected \|/u);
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


test("CI supersedes PRs only; preserves each protected main merge run", () => {
  const yaml = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.match(yaml, /  pull_request:\n  push:\n    branches: \[main\]/);
  const group = "group: ci-${{ github.workflow }}-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.event.pull_request.number || github.run_id }}";
  assert.ok(yaml.includes(group), "main must group runs by unique run_id");
  assert.ok(yaml.includes("cancel-in-progress: ${{ github.event_name == 'pull_request' }}"),
    "only superseded PR CI can be cancelled");
  assert.doesNotMatch(yaml, /cancel-in-progress:\s*true/);
});

function assertTrustedSelectorWrapper(candidateOutput, candidateSummary, expectedTier, exits = false) {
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
    if (expectedTier === "full" && (exits || candidateOutput !== selectorRecord("full") || !candidateSummary)) {
      assert.match(actualSummary, exits ? /trusted selector failed; full native CI/u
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
    ["malformed lane JSON", valid.replace('lanes=["observation"]', "lanes=invalid")],
    ["malformed decision JSON", valid.replace(/lane_decisions=.*\n/u, "lane_decisions={\n")],
    ["duplicate tier output", valid + "tier=full\n"],
    ["extra output", valid + "other=value\n"],
    ["unknown tier", valid.replace("tier=observation", "tier=unknown")],
    ["inconsistent matrix", selectorRecord("observation", ["core"])],
    ["missing decision", selectorRecord("observation", ["observation"], decisions.slice(1))],
    ["wrong decision", selectorRecord("observation", ["observation"],
      decisions.map((row, i) => i === 0 ? { ...row, decision: "selected" } : row))],
    ["empty decision reason", selectorRecord("observation", ["observation"],
      decisions.map((row, i) => i === 0 ? { ...row, reason: "" } : row))],
    ["missing newline", valid.trimEnd()],
  ];
  for (const tier of ["full", "docs", "observation"]) {
    await t.test("valid " + tier, () => assertTrustedSelectorWrapper(selectorRecord(tier), "fixture summary\n", tier));
  }
  for (const [name, output] of malformed) {
    await t.test(name, () => assertTrustedSelectorWrapper(output, "fixture summary\n", "full"));
  }
  await t.test("missing summary", () => assertTrustedSelectorWrapper(valid, "", "full"));
  await t.test("producer failed after writing valid output",
    () => assertTrustedSelectorWrapper(valid, "fixture summary\n", "full", true));
});
