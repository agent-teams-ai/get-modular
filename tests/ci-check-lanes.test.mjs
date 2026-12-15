import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { parse } from "yaml";
import { validateFeatureModuleStandardProfile } from "../architecture/checks/feature-module-standard-profile.mjs";

const root = new URL("../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const workflow = parse(await read(".github/workflows/ci.yml"));
const growthDiagnostic = parse(await read(".github/workflows/fixture-growth-upstream-diagnostic.yml"));
const packageJson = JSON.parse(await read("package.json"));
const clone = value => JSON.parse(JSON.stringify(value));
const hosts = {
  ubuntu: "ubuntu-24.04",
  macos: "macos-15",
  windows: "windows-2025",
  "node24-ubuntu": "ubuntu-24.04",
  "node24-macos": "macos-15",
  "node24-windows": "windows-2025",
  "node26-ubuntu": "ubuntu-24.04",
  "node26-macos": "macos-15",
  "node26-windows": "windows-2025",
};
// Independent closed oracle: selected execution requires an explicit true request;
// every applicable dependency result and the complete lane proof must agree.
const nativeLaneCondition = "needs.impact.outputs.requested == 'true' && (needs.impact.outputs.tier == 'full' || needs.impact.outputs.tier == 'observation')";
const aggregateCondition = "${{ always() && (needs.impact.result != 'skipped' && (needs.impact.result != 'success' || needs.impact.outputs.requested != 'false')) }}";
const aggregateName = canonical => "${{ (needs.impact.result != 'skipped' && (needs.impact.result != 'success' || needs.impact.outputs.requested != 'false')) && '" + canonical + "' || 'deferred " + canonical + "' }}";
const canonicalAggregateBody = "set -euo pipefail\njq -e --arg tier \"$IMPACT_TIER\" --arg event \"$CI_EVENT_NAME\" '\n  (.impact.result == \"success\") and\n  (.impact.outputs.requested == \"true\") and\n  (.[ \"ci-impact-tests\" ].result == \"success\") and\n  (\n    (.[ \"impact\" ].outputs.lane_decisions | fromjson) as $decisions |\n    (.[ \"impact\" ].outputs.lanes | fromjson) as $lanes |\n    ($decisions | length == 6) and\n    ($decisions | map(.lane) == [\"core\", \"assembly\", \"packaging\", \"governance\", \"static\", \"observation\"]) and\n    ($decisions | all(.[]; (.decision == \"selected\" or .decision == \"not-affected\" or .decision == \"not-selected\") and (.reason | type == \"string\") and (.reason | length > 0))) and\n    (if $tier == \"full\"\n      then $lanes == [\"core\", \"assembly\", \"packaging\", \"governance\", \"static\", \"observation\"] and ($decisions | all(.[]; .decision == \"selected\"))\n     elif $tier == \"docs\"\n      then $lanes == [\"core\", \"assembly\", \"packaging\", \"governance\", \"static\", \"observation\"] and ($decisions | all(.[]; .decision == \"not-selected\"))\n     elif $tier == \"observation\"\n      then $lanes == [\"packaging\",\"observation\"] and ($decisions | all(.[]; if .lane == \"packaging\" or .lane == \"observation\" then .decision == \"selected\" else .decision == \"not-affected\" end))\n     else false end)\n  ) and\n  (if $tier == \"docs\" or ($tier == \"full\" and $event != \"pull_request\")\n    then .[\"docs-protocol\"].result == \"success\"\n   elif ($tier == \"full\" or $tier == \"observation\") and $event == \"pull_request\"\n    then .[\"docs-protocol\"].result == \"skipped\"\n   else false end) and\n  (to_entries | map(select(.key != \"impact\" and .key != \"ci-impact-tests\" and .key != \"docs-protocol\"))\n   | length > 0 and all(if .key == \"node-24-compatibility\" then .value.result == (if $tier == \"full\" then \"success\" else \"skipped\" end) else .value.result == (if $tier == \"full\" or $tier == \"observation\" then \"success\" else \"skipped\" end) end))\n' <<< \"$NEEDS_JSON\"\n";

// Independent oracle retains every check/precheck obligation at 0a81957c
// and adds the explicit root peer and runtime policy gates. Never derive it
// from the matrix or the profile checker's command definitions.
const baseline = [
  "runtime:preflight", "lockfile:peers:check", "runtime:policy:typecheck",
  "runtime:policy:test", "governance:check", "release-owned-files:check",
  "assembly:build", "lifecycle:check", "resources:check", "conformance:check", "observation:check", "effect:check", "foundation:check", "sdk-growth:check",
  "lint:typed", "docs:protocol:check", "architecture:feature-module-profile",
  "architecture:feature-module-profile:test", "core:typecheck:prepared", "core:test",
  "assembly:typecheck", "assembly:test", "contracts:check", "contracts:test",
  "qualification:resource-profile", "qualification:v1-diagnostics-protocol",
  "qualification:v1-graph-semantics", "qualification:self-composition-templates",
  "governance:test",
];
const primary = {
  observation: ["observation:check"],
  core: ["core:typecheck:prepared", "core:test"],
  assembly: ["assembly:typecheck", "assembly:test"],
  packaging: ["lifecycle:check", "resources:check", "conformance:check", "effect:check", "foundation:check", "sdk-growth:check", "lint:typed"],
  governance: [
    "ownership:checkpoint:test", "runtime:policy:typecheck", "runtime:policy:test",
    "governance:check", "release-owned-files:check", "governance:test",
  ],
  static: [
    "docs:protocol:check", "architecture:feature-module-profile",
    "architecture:feature-module-profile:test", "contracts:check", "contracts:test",
    "qualification:resource-profile", "qualification:v1-diagnostics-protocol",
    "qualification:v1-graph-semantics", "qualification:self-composition-templates",
  ],
};
const sharedBuilds = ["runtime:preflight", "governance:check", "assembly:build", "lifecycle:build",
  "resources:build", "conformance:build", "observation:build", "effect:build"];
const laneScripts = {
  core: [...sharedBuilds, ...primary.core].join(" "),
  assembly: [...sharedBuilds, ...primary.assembly].join(" "),
  packaging: [
    "runtime:preflight", "governance:check", "assembly:build", "lifecycle:check",
    "resources:check", "conformance:check", "observation:build", "effect:check",
    "foundation:check", "sdk-growth:check", "lint:typed",
  ].join(" "),
  governance: [
    "ownership:checkpoint:test", "runtime:preflight", "runtime:policy:typecheck",
    "runtime:policy:test", "governance:check", "release-owned-files:check",
    "assembly:build", "lifecycle:build", "resources:build", "conformance:build",
    "observation:build", "effect:build", "governance:test",
  ].join(" "),
  static: [...sharedBuilds, ...primary.static].join(" "),
  observation: [
    "runtime:preflight", "governance:check", "assembly:build", "lifecycle:build",
    "resources:build", "conformance:build", "observation:check", "effect:build",
  ].join(" "),
};
const laneScriptsExpression = "${{ " + Object.entries(laneScripts)
  .map(([lane, scripts]) => `matrix.lane == '${lane}' && '${scripts}'`).join(" || ") + " }}";
const laneRows = Object.entries(laneScripts).map(([lane, scripts]) => ({ lane, scripts }));
const scriptsOf = row => row.scripts.trim().split(/\s+/u);
const laneJob = (value, host) => value.jobs[`lanes-${host}`];
const aggregate = (value, host) => value.jobs[`check-${host}`];
const runner = job => job.steps.find(step => step.env?.LANE_SCRIPTS);

function validateLanes(value, manifest = packageJson) {
  assert.equal(value.name, "CI");
  assert.equal(value["run-name"], "${{ github.event_name == 'pull_request' && format('CI PR={0} HEAD={1} BASE={2} CANDIDATE={3} TARGET={4}', github.event.pull_request.number, github.event.pull_request.head.sha, github.event.pull_request.base.sha, github.sha, github.base_ref) || 'CI' }}", "PR run provenance must bind the tested synthetic merge SHA");
  assert.equal(value.defaults?.run?.shell, undefined, "payload needs the platform default shell");
  assert.equal(manifest.scripts.precheck, "node architecture/tooling/runtime/command.ts run ownership:checkpoint:test", "precheck drift");
  assert.equal(manifest.scripts.check, baseline.map(script => `node architecture/tooling/runtime/command.ts run ${script}`).join(" && "), "check chain drift");
  assert.equal(manifest.scripts["runtime:preflight"],
    "node architecture/checks/node-version.mjs", "dependency-free preflight drift");
  assert.equal(manifest.scripts["precheck:changed"],
    "node architecture/tooling/runtime/command.ts run runtime:preflight && node architecture/checks/compiler-floor.ts", "changed precheck drift");
  assert.equal(manifest.scripts["lockfile:peers:check"], "node architecture/tooling/runtime/dev.ts peers", "peer gate drift");
  assert.equal(manifest.scripts["runtime:policy:typecheck"],
    "node architecture/tooling/runtime/projection-check.ts && node architecture/tooling/runtime/command.ts run tooling:native:typecheck && node node_modules/typescript/bin/tsc -p tests/tsconfig.tooling-node-policy.json --noEmit && node node_modules/typescript/bin/tsc -p tests/tsconfig.repository-runtime.json --noEmit", "policy compiler drift");
  assert.equal(manifest.scripts["runtime:policy:test"],
    "node --test tests/tooling-node-policy.test.ts tests/npm-release.test.ts tests/npm-retained-core.test.ts tests/npm-custody-transport.test.ts tests/npm-custody-github.test.ts tests/npm-custody-zip.test.ts tests/npm-custody-report.test.ts tests/npm-release-custody.test.ts tests/npm-release-custody-mode.test.ts tests/m3-custody-recovery.test.ts tests/m3-custody-context.test.ts tests/m3-custody-semantics.test.ts tests/repository-runtime.test.ts tests/runtime-projection-custody.test.ts tests/m3-runtime-collection.test.ts tests/m3-structural-counters.test.ts tests/release-candidate.test.ts && node architecture/tooling/release-candidate/run.ts check-pr", "policy test drift");
  const selector = value.jobs.impact.steps.find(step => step.id === "select");
  assert.ok(selector, "the trusted-base selector must exist");
  assert.ok(selector.run.includes("write_full_fallback"), "non-PR and untrusted-base paths must emit explicit full decisions");
  assert.ok(selector.run.includes("lane_decisions=%s"), "full fallback must emit lane decisions");
  assert.ok(selector.run.includes('selector_output="$RUNNER_TEMP/gm-ci-impact-output"'), "trusted selector output must be isolated before normalization");
  assert.ok(selector.run.includes('GITHUB_OUTPUT="$selector_output" GITHUB_STEP_SUMMARY="$selector_summary"'), "trusted selector must not write incomplete outputs directly");
  assert.ok(selector.run.includes('validate_selector_output "$selector_output"'),
    "the reviewed selector must return a consistent matrix before its output is forwarded");
  assert.ok(selector.run.includes("trusted selector output is incomplete or predates lane evidence; full native CI"), "legacy selector output must fall back to full CI");
  assert.ok(selector.run.includes("GITHUB_STEP_SUMMARY"), "full fallback must retain an auditable decision summary");
  assert.ok(selector.run.includes('decision: "selected"'), "full fallback must select every lane");
  assert.ok(selector.run.includes("main/merge queue/manual full CI"), "main must retain an explicit full reason");
  assert.ok(selector.run.includes("fork or untrusted PR head; full native CI"),
    "fork and unavailable head identity must retain full CI");
  assert.ok(selector.run.includes('PR_HEAD_REPOSITORY" != "$PR_BASE_REPOSITORY"'),
    "only same-repository PR heads may use a lightweight tier");
  assert.ok(selector.run.includes("[[ -z \"${GITHUB_HEAD_REF:-}\" || \"$GITHUB_HEAD_REF\" == \"changeset-release/main\" ]]"), "release candidates and unidentified PR refs must retain the governance gate");
  assert.ok(selector.run.includes("release candidate or unavailable PR head ref; full native CI"));
  assert.deepEqual(selector.env, {
    PR_BASE_REF: "${{ github.base_ref }}",
    PR_HEAD_REPOSITORY: "${{ github.event.pull_request.head.repo.full_name }}",
    PR_BASE_REPOSITORY: "${{ github.event.pull_request.base.repo.full_name }}",
  });
  // Every independent checkout validates peers before its lane payload.
  assert.deepEqual([...Object.values(primary).flat(), "lockfile:peers:check"].sort(),
    ["ownership:checkpoint:test", ...baseline.filter(script => !["runtime:preflight", "assembly:build"].includes(script))].sort());
  for (const [host, os] of Object.entries(hosts)) {
    const node24 = host.startsWith("node24-");
    const rollback = host.startsWith("node26-");
    const job = laneJob(value, host);
    assert(job, `${host}: missing lane job`);
    assert.equal(job.name, `check lane (${os}, `
      + (node24 ? "Node 24, " : rollback ? "Node 26 rollback, " : "") + "${{ matrix.lane }})");
    assert.deepEqual(job.env, node24 ? { ROOT_CI_NODE_VERSION: "24.21.0", ROOT_CI_RUNTIME_PROFILE: "node" }
      : rollback ? { ROOT_CI_NODE_VERSION: "26.11.1", ROOT_CI_RUNTIME_PROFILE: "node" } : undefined,
      "default runtime or candidate selection drift");
    assert.equal(job["runs-on"], os);
    assert.equal(job["timeout-minutes"], host === "node24-windows"
      ? "${{ (matrix.lane == 'governance' || matrix.lane == 'static' || matrix.lane == 'packaging') && 20 || 15 }}"
      : host === "node26-windows"
        ? "${{ (matrix.lane == 'governance' || matrix.lane == 'static') && 20 || 15 }}"
        : host === "windows"
          ? "${{ matrix.lane == 'governance' && 20 || 15 }}"
          : 15);
    assert.equal(job.strategy["fail-fast"], false);
    assert.equal(job.needs, "impact", "every lane waits for the trusted scope selection");
    assert.equal(job.if, nativeLaneCondition,
      "full runs all lanes; the only narrowed tier is the exact observation test-only pilot");
    assert.equal(job["continue-on-error"], undefined);
    assert.equal(job.defaults?.run?.shell, undefined, "payload needs the platform default shell");
    assert.deepEqual(Object.keys(job.strategy.matrix), ["lane"]);
    assert.equal(job.strategy.matrix.lane, "${{ fromJSON(needs.impact.outputs.lanes) }}");
    const rows = laneRows;
    assert.deepEqual(rows.map(row => row.lane).sort(), Object.keys(primary).sort(), "lane inventory");
    assert.deepEqual(value.jobs.impact.outputs, {
      requested: "${{ github.event_name != 'pull_request' || github.event.action == 'labeled' || github.event.action == 'edited' || github.event.pull_request.draft == false || github.head_ref == 'changeset-release/main' }}",
      tier: "${{ steps.select.outputs.tier }}",
      lanes: "${{ steps.select.outputs.lanes || '[\"core\",\"assembly\",\"packaging\",\"governance\",\"static\",\"observation\"]' }}",
      lane_decisions: "${{ steps.select.outputs.lane_decisions }}",
    }, "trusted selector must export the exact lane matrix and auditable decisions");
    assert.match(job.steps[0].uses, /^actions\/checkout@[a-f0-9]{40}$/u);
    assert.equal(job.steps[0].with["fetch-depth"], 0);
    assert.equal(job.steps[0].with["persist-credentials"], false);
    assert.deepEqual(job.steps[2].with, {
      "node-version": "${{ env.ROOT_CI_NODE_VERSION }}",
      "node-version-file": ".node-version",
    }, "runtime selection must retain the Node 26 default and explicit Node 24 override");
    assert.equal(job.steps.length, 12, "checkout, provisioning, projection, install, peers, payload, integrity and bounded failure uploads");
    assert.equal(job.steps[3].uses, "oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6");
    assert.equal(job.steps[3].with["bun-version-file"], ".bun-version");
    assert.equal(job.steps[4].run, "node architecture/tooling/runtime/retained-history.ts");
    assert.equal(job.steps[5].run, "node architecture/tooling/runtime/ci.ts");
    assert.equal(job.steps[6].run, "node architecture/tooling/runtime/dev.ts install");
    assert.equal(job.steps[7].run, "node architecture/tooling/runtime/dev.ts peers");
    for (const step of job.steps.slice(6, 10)) {
      assert.equal(step["working-directory"], "${{ env.GM_RUNTIME_CHECKOUT || github.workspace }}");
    }
    for (const step of job.steps.slice(0, -2)) {
      assert.equal(step.if, undefined, "lane step must not be skipped");
      assert.equal(step["continue-on-error"], undefined);
    }
    const execution = runner(job);
    assert.equal(execution.shell, undefined, "payload needs the platform default shell");
    assert.equal(execution.env.LANE_SCRIPTS, laneScriptsExpression);
    assert.equal(execution.env.FOUNDATION_PR_HEAD_REPOSITORY,
      "${{ github.event.pull_request.head.repo.full_name }}");
    assert.equal(execution.env.SDK_GROWTH_FAILURE_ARTIFACT, "${{ runner.temp }}/sdk-growth-failure.json");
    assert.equal(execution.env.SDK_GROWTH_CHECKOUT_SHA, "${{ github.sha }}");
    assert.equal(execution.env.WORKFLOW_SUBPROCESS_FAILURE_ARTIFACT,
      "${{ runner.temp }}/workflow-subprocess-failure.json");
    const upload = job.steps.at(-2);
    assert.equal(upload.if, "failure() && matrix.lane == 'packaging'");
    assert.equal(upload.uses, "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a");
    assert.equal(upload["continue-on-error"], undefined);
    assert.deepEqual(upload.with, {
      name: "sdk-growth-${{ runner.os }}-${{ env.ROOT_CI_NODE_VERSION || '26.11.1' }}-${{ github.run_id }}-${{ github.run_attempt }}",
      path: "${{ runner.temp }}/sdk-growth-failure.json", "if-no-files-found": "ignore",
    });
    const subprocessUpload = job.steps.at(-1);
    assert.equal(subprocessUpload.name, "Retain bounded workflow subprocess failure evidence");
    assert.equal(subprocessUpload.if, "failure() && matrix.lane == 'static'");
    assert.equal(subprocessUpload.uses, "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a");
    assert.equal(subprocessUpload["continue-on-error"], undefined);
    assert.deepEqual(subprocessUpload.with, {
      name: "workflow-subprocess-${{ runner.os }}-${{ env.ROOT_CI_RUNTIME_PROFILE || 'bun' }}-${{ env.ROOT_CI_NODE_VERSION || '26.11.1' }}-${{ github.run_id }}-${{ github.run_attempt }}",
      path: "${{ runner.temp }}/workflow-subprocess-failure.json", "if-no-files-found": "ignore",
    });
    const integrity = job.steps.at(-3);
    assert.equal(integrity.run, "node architecture/tooling/runtime/dev.ts verify");
    assert.equal(integrity.env.EXPECTED_HEAD_SHA, "${{ github.sha }}");
    assert.equal(job.steps.indexOf(execution), job.steps.length - 4, "integrity must follow payload");
    for (const row of rows) {
      const scripts = scriptsOf(row);
      assert.equal(new Set(scripts).size, scripts.length, `${host}/${row.lane}: duplicate script`);
      assert(scripts.every(script =>
        [...baseline, "ownership:checkpoint:test", "lifecycle:build", "resources:build", "conformance:build", "observation:build", "effect:build"].includes(script)), "unknown script");
      assert(scripts.every(script => typeof manifest.scripts[script] === "string"), "undefined script");
      // Shared preparation is repeated per checkout, not counted as extra obligations.
      const setup = ["runtime:preflight", "assembly:build"];
      for (const leaf of ["lifecycle", "resources", "conformance", "observation", "effect"]) {
        if (!primary[row.lane].includes(`${leaf}:check`)) setup.push(`${leaf}:build`);
      }
      if (row.lane !== "governance") setup.push("governance:check");
      assert.deepEqual(scripts.filter(script => !setup.includes(script)),
        primary[row.lane], `${host}/${row.lane}: obligations`);
      const position = script => scripts.indexOf(script);
      assert.equal(position("runtime:preflight"), row.lane === "governance" ? 1 : 0,
        "runtime preflight must precede installed lane gates after any ownership checkpoint");
      assert(position("runtime:preflight") >= 0 && position("runtime:preflight") < position("governance:check"), "runtime prerequisite");
      assert(position("governance:check") < position("assembly:build"), "governance must precede builds");
      const lifecycle = position(row.lane === "packaging" ? "lifecycle:check" : "lifecycle:build");
      assert(position("assembly:build") >= 0 && lifecycle > position("assembly:build"), "build prerequisites");
      if (row.lane !== "packaging") {
        assert.equal(position("resources:build"), lifecycle + 1, "resources build follows lifecycle build");
        assert.equal(position("conformance:build"), lifecycle + 2, "conformance build follows resources build");
        assert.equal(position(row.lane === "observation" ? "observation:check" : "observation:build"),
          lifecycle + 3, "observation follows conformance build");
        assert.equal(position("effect:build"), lifecycle + 4,
          "native Effect build follows observation preparation");
      } else {
        assert.equal(position("observation:build"), position("conformance:check") + 1,
          "packaging prepares observation after conformance");
        assert.equal(position("effect:check"), position("observation:build") + 1,
          "packaging qualifies native Effect after existing leaves");
      }
      for (const script of baseline.slice(baseline.indexOf("lifecycle:check") + 1)) {
        if (scripts.includes(script)) assert(position(script) > lifecycle, `${script}: lifecycle prerequisite`);
      }
      if (row.lane === "governance") {
        assert.equal(position("ownership:checkpoint:test"), 0, "ownership precheck must run first");
        assert.equal(position("runtime:policy:typecheck"), position("runtime:preflight") + 1,
          "strict policy typecheck must follow pure preflight");
        assert.equal(position("runtime:policy:test"), position("runtime:policy:typecheck") + 1,
          "policy tests must follow their compiler gate");
        assert.equal(position("governance:check"), position("runtime:policy:test") + 1,
          "policy gates must precede governance preparation");
        assert(position("release-owned-files:check") < position("assembly:build"), "release check ordering");
      }
    }
    const gate = aggregate(value, host);
    assert(gate, `${host}: missing aggregate`);
    const requiredName = node24 ? `check (${os}, Node 24)` : rollback ? `check (${os}, Node 26 rollback)` : `check (${os})`;
    assert.equal(gate.name, aggregateName(requiredName), "required and deferred contexts must remain distinct");
    // Only the lanes themselves require the qualified OS. Every result
    // gate uses the exact same jq/bash completeness proof on Linux.
    assert.equal(gate["runs-on"], "ubuntu-24.04", "aggregate runner");
    assert.deepEqual(gate.needs, ["impact", "ci-impact-tests", "docs-protocol", `lanes-${host}`, ...(host === "node24-ubuntu" ? ["node-24-compatibility"] : [])], "aggregate dependency omission");
    assert.equal(gate.if, aggregateCondition, "requested aggregate must run after failures/skips");
    assert.equal(gate["continue-on-error"], undefined);
    assert.equal(gate.steps.length, 1);
    assert.equal(gate.steps[0].shell, "bash");
    assert.equal(gate.steps[0].env.NEEDS_JSON, "${{ toJSON(needs) }}");
    assert.equal(gate.steps[0].env.IMPACT_TIER, "${{ needs.impact.outputs.tier }}");
    assert.equal(gate.steps[0].env.CI_EVENT_NAME, "${{ github.event_name }}");
    assert.equal(gate.steps[0].run, canonicalAggregateBody, `${host}: scope-qualified aggregate body drift`);
    assert.equal(gate.steps[0].if, undefined);
    assert.equal(gate.steps[0]["continue-on-error"], undefined);
  }
}

async function fixture(run, cleanup = rm) {
  const cwd = await mkdtemp(join(tmpdir(), "get-modular-ci-TEST-"));
  let primary;
  let failed = false;
  try { await run(cwd); } catch (error) { primary = error; failed = true; }
  // The owned synchronous invocation has returned; this does not prove every
  // descendant exited. Retry only bounded removal, retaining either failure.
  try { await cleanup(cwd, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
  catch (secondary) {
    if (failed) throw new AggregateError([primary, secondary], "CI fixture failed and owned directory cleanup also failed", { cause: primary });
    throw secondary;
  }
  if (failed) throw primary;
}

function shell(command, cwd, environment) {
  // Own the real Bash process; Git's bin/bash.exe is a launcher that starts a child.
  const bashDirectory = process.platform === "win32"
    ? join(process.env.ProgramFiles, "Git", "usr", "bin") : null;
  const bash = bashDirectory === null ? "bash" : join(bashDirectory, "bash.exe");
  const env = { ...process.env, ROOT_CI_RUNTIME_PROFILE: "bun", ...environment };
  if (bashDirectory !== null) {
    const pathKey = Object.keys(env).find(key => key.toUpperCase() === "PATH") ?? "PATH";
    env[pathKey] = [bashDirectory, env[pathKey] ?? ""].filter(Boolean).join(delimiter);
  }
  const started = process.hrtime.bigint();
  const result = spawnSync(bash, ["--noprofile", "--norc", "-e", "-c", command], {
    cwd, encoding: "utf8", timeout: 15_000,
    env,
  });
  if (result.error !== undefined) {
    try {
      const code = "code" in result.error ? result.error.code : undefined;
      const stdout = result.stdout ?? ""; const stderr = result.stderr ?? "";
      writeFileSync(2, `${JSON.stringify({ phase: "ci-aggregate-shell-spawn-failure",
        elapsedMs: Number(process.hrtime.bigint() - started) / 1_000_000, deadlineMs: 15_000,
        errorCode: typeof code === "string" && ["ETIMEDOUT", "ENOBUFS", "ENOENT", "EACCES", "EPERM", "ENOMEM", "EAGAIN", "EINVAL", "E2BIG", "EIO"].includes(code) ? code : "UNKNOWN",
        status: result.status, signal: result.signal,
        stdout: { bytes: Buffer.byteLength(stdout, "utf8"), tail: stdout.slice(-1024), truncated: stdout.length > 1024 },
        stderr: { bytes: Buffer.byteLength(stderr, "utf8"), tail: stderr.slice(-1024), truncated: stderr.length > 1024 },
      })}\n`);
    } catch {
      // Diagnostic output must not replace the original subprocess error.
    }
  }
  assert.ifError(result.error);
  assert.equal(result.signal, null, result.stderr);
  return result.status;
}

function lane(step, cwd, environment) {
  const [command, ...args] = step.run.trim().split(/\s+/u);
  assert.equal(command, "node");
  const result = spawnSync(process.execPath, args, {
    cwd, encoding: "utf8", timeout: 15_000,
    env: { ...process.env, ROOT_CI_RUNTIME_PROFILE: "bun", ...environment },
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null, result.stderr);
  return result.status;
}

async function prepareLane(cwd) {
  await writeFile(join(cwd, "package.json"),
    JSON.stringify({ private: true, type: "commonjs" }) + "\n");
  await mkdir(join(cwd, "architecture", "tooling"), { recursive: true });
  await copyFile(new URL("architecture/tooling/run-ci-check-lane.mjs", root),
    join(cwd, "architecture", "tooling", "run-ci-check-lane.mjs"));
  const fake = [
    'const { appendFileSync } = require("node:fs");',
    'appendFileSync("calls.txt", JSON.stringify(process.argv.slice(2)) + "\\n");',
    'if (process.env.FAIL_SIGNAL) process.kill(process.pid, "SIGTERM");',
    'process.exit(process.argv[3] === process.env.FAIL_SCRIPT ? 37 : 0);',
    "",
  ].join("\n");
  await writeFile(join(cwd, "bun.cjs"), fake);
  await writeFile(join(cwd, process.platform === "win32" ? "bun.cmd" : "bun"),
    process.platform === "win32"
      ? `@"${process.execPath}" "%~dp0bun.cjs" %*\r\n@exit /b %errorlevel%\r\n`
      : `#!/usr/bin/env node\n${fake}`, { mode: 0o755 });
}

function impactEvidence(tier) {
  const lanes = ["core", "assembly", "packaging", "governance", "static", "observation"];
  const decisions = lanes.map(lane => ({
    lane,
    decision: tier === "docs" ? "not-selected"
      : tier === "observation" ? (["packaging", "observation"].includes(lane) ? "selected" : "not-affected")
        : "selected",
    reason: tier === "docs" ? "docs only"
      : tier === "observation" ? (["packaging", "observation"].includes(lane) ? "observation test" : "not affected")
        : "full CI",
  }));
  return {
    result: "success",
    outputs: {
      requested: "true",
      lanes: JSON.stringify(tier === "observation" ? ["packaging", "observation"] : lanes),
      lane_decisions: JSON.stringify(decisions),
    },
  };
}

function assertAggregate(step, cwd, dependencies, context = dependencies.join(", ")) {
  const successNeeds = {
    impact: impactEvidence("full"),
    "ci-impact-tests": { result: "success" },
    "docs-protocol": { result: "skipped" },
    ...Object.fromEntries(dependencies.map(key => [key, { result: "success" }])),
  };
  const status = (needs, tier, phase) => {
    try {
      return shell(step.run, cwd, {
        NEEDS_JSON: typeof needs === "string" ? needs : JSON.stringify(needs),
        IMPACT_TIER: tier,
        CI_EVENT_NAME: "pull_request",
      });
    } catch (cause) {
      throw new Error(`Aggregate shell for ${context} (${phase}) failed`, { cause });
    }
  };
  assert.equal(status(successNeeds, "full", "full success"), 0);
  for (const requested of [undefined, "false", "", "unknown", true, null]) {
    const needs = { ...successNeeds, impact: { ...successNeeds.impact,
      outputs: { ...successNeeds.impact.outputs, requested } } };
    assert.notEqual(status(needs, "full", `reject unrequested or malformed ${String(requested)}`), 0,
      "deferred or malformed evidence cannot qualify a required context");
  }
  const observationNeeds = {
    ...successNeeds,
    impact: impactEvidence("observation"),
    ...(dependencies.includes("node-24-compatibility")
      ? { "node-24-compatibility": { result: "skipped" } }
      : {}),
  };
  assert.equal(status(observationNeeds, "observation", "observation-only success"), 0);
  const wrongDecisionRows = JSON.parse(observationNeeds.impact.outputs.lane_decisions);
  wrongDecisionRows[0].decision = "selected";
  const wrongDecisions = {
    ...observationNeeds,
    impact: { ...observationNeeds.impact, outputs: {
      ...observationNeeds.impact.outputs, lane_decisions: JSON.stringify(wrongDecisionRows),
    } },
  };
  assert.notEqual(status(wrongDecisions, "observation", "reject omitted-lane spoof"), 0);
  const wrongLaneList = {
    ...observationNeeds,
    impact: { ...observationNeeds.impact, outputs: {
      ...observationNeeds.impact.outputs, lanes: JSON.stringify(["core", "observation"]),
    } },
  };
  assert.notEqual(status(wrongLaneList, "observation", "reject wrong matrix"), 0);
  const legacyRows = JSON.parse(observationNeeds.impact.outputs.lane_decisions);
  legacyRows.find(row => row.lane === "packaging").decision = "not-affected";
  const omittedGraph = {
    ...observationNeeds,
    impact: { ...observationNeeds.impact, outputs: {
      lanes: JSON.stringify(["observation"]), lane_decisions: JSON.stringify(legacyRows),
    } },
  };
  assert.notEqual(status(omittedGraph, "observation", "reject old observation-only proof"), 0,
    "the live Foundation source graph cannot be omitted");
  for (const result of ["failure", "cancelled", "skipped", "unknown", null]) {
    assert.notEqual(status({ ...observationNeeds, [dependencies[0]]: { result } }, "observation", `reject observation ${result}`), 0,
      `must reject ${result} in observation`);
  }
  const docsNeeds = {
    ...successNeeds,
    impact: impactEvidence("docs"),
    "docs-protocol": { result: "success" },
    ...Object.fromEntries(dependencies.map(key => [key, { result: "skipped" }])),
  };
  assert.equal(status(docsNeeds, "docs", "docs success"), 0);
  assert.equal(shell(step.run, cwd, { NEEDS_JSON: JSON.stringify({ ...successNeeds, "docs-protocol": { result: "success" } }), IMPACT_TIER: "full", CI_EVENT_NAME: "push" }), 0, "main must include docs proof");
  for (const result of ["failure", "cancelled", "skipped", "unknown", null]) {
    assert.notEqual(status({ ...successNeeds, [dependencies[0]]: { result } }, "full", `reject full ${result}`), 0,
      `must reject ${result} in full`);
  }
  for (const [index, needs] of [
    {}, { ...successNeeds, impact: { result: "failure" } },
    { ...successNeeds, "ci-impact-tests": { result: "skipped" } },
    { ...successNeeds, "docs-protocol": { result: "success" } },
    { ...docsNeeds, [dependencies[0]]: { result: "success" } },
    { ...successNeeds, extra: { result: "skipped" } },
  ].entries()) {
    assert.notEqual(status(needs, index === 4 ? "docs" : "full", `reject incomplete/mixed ${index}`), 0, "must reject incomplete/mixed needs");
  }
  assert.notEqual(status(successNeeds, "unknown", "reject tier spoof"), 0);
  assert.notEqual(status("invalid JSON", "full", "reject invalid JSON"), 0);
}

// Expand only the repository's explicit runtime command invocations. The
// seven owning builds must execute exactly once per lane even when a check
// includes its own build. Do not treat distinct cold pack fixtures as duplicates.
function assertOwnedBuildClosure(manifest) {
  const expand = (script, ancestors = []) => {
    assert.ok(!ancestors.includes(script), "cyclic package script: " + script);
    const command = manifest.scripts[script];
    assert.equal(typeof command, "string", "missing package script: " + script);
    return [script, ...[...command.matchAll(/node architecture\/tooling\/runtime\/command\.ts run ([a-z0-9:._-]+)/gu)]
      .flatMap(([, child]) => expand(child, [...ancestors, script]))];
  };
  const expected = ["assembly:build", "core:build", "lifecycle:build", "resources:build",
    "conformance:build", "observation:build", "effect:build"];
  for (const row of laneRows) {
    const builds = scriptsOf(row).flatMap(script => expand(script)).filter(script => script.endsWith(":build"));
    assert.deepEqual(builds, expected, row.lane + ": check-owned build closure");
  }
}

test("nested check-owned builds execute once per native lane", () => {
  assertOwnedBuildClosure(packageJson);
  const duplicated = clone(packageJson);
  duplicated.scripts["lifecycle:check"] += " && node architecture/tooling/runtime/command.ts run lifecycle:build";
  assert.throws(() => assertOwnedBuildClosure(duplicated), /packaging: check-owned build closure/u);
});

test("every OS executes the independent baseline obligations with their prerequisites", () => validateLanes(workflow));


test("post-merge proof runs read-only in the existing main docs job without changing gate authority", () => {
  assert.deepEqual(workflow.permissions, { contents: "read" });
  const job = workflow.jobs["docs-protocol"];
  assert.deepEqual(job.permissions, { contents: "read", actions: "read", checks: "read", "pull-requests": "read" });
  const observe = job.steps.find(step => step.name === "Observe exact post-merge CI evidence");
  assert.deepEqual(observe, {
    name: "Observe exact post-merge CI evidence",
    if: "github.event_name == 'push' && github.ref == 'refs/heads/main'",
    env: { GH_TOKEN: "${{ github.token }}" },
    run: "node architecture/tooling/ci-post-merge-proof.ts",
  });
  const verify = job.steps.find(step => step.name === "Verify tracked workspace integrity");
  assert.ok(job.steps.indexOf(observe) > job.steps.findIndex(step => step.name === "Qualify maintained docs protocol and quality"));
  assert.ok(job.steps.indexOf(observe) < job.steps.indexOf(verify));
  assert.equal(job["continue-on-error"], undefined);
  assert.equal(workflow.jobs.impact.outputs.reuse, undefined, "shadow evidence must not authorize omission");
  for (const host of Object.keys(hosts)) {
    assert.equal(laneJob(workflow, host).if, nativeLaneCondition);
  }
});

test("rejects absent or head-only PR run provenance", () => {
  const absent = clone(workflow);
  delete absent["run-name"];
  assert.throws(() => validateLanes(absent), /PR run provenance/u);
  const headOnly = clone(workflow);
  headOnly["run-name"] = headOnly["run-name"].replace("github.sha, github.base_ref", "github.event.pull_request.head.sha, github.base_ref");
  assert.throws(() => validateLanes(headOnly), /PR run provenance/u);
});

function validateGrowthDiagnostic(value) {
  assert.deepEqual(value.on.push.branches, ["test/fixture-growth-upstream-diagnostic"]);
  assert.deepEqual(value.permissions, { contents: "read" });
  const job = value.jobs["original-n1000"];
  assert.equal(job.env, undefined);
  assert.equal(job.defaults, undefined);
  assert.equal(job.steps[0].with.ref, "${{ github.sha }}");
  assert.equal(job.steps[0].with["persist-credentials"], false);
  assert.equal(job.steps[1].with.version, "11.20.0");
  assert.equal(job.steps[2].with["node-version"], "26.11.1");
  assert.equal(job.steps[3].uses, "oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6");
  assert.deepEqual(job.steps[3].with, { "bun-version-file": ".bun-version" });
  const prepare = job.steps[4];
  assert.equal(prepare.if, undefined);
  assert.equal(prepare.env, undefined);
  assert.equal(prepare["working-directory"], undefined);
  assert.deepEqual(prepare.run.trim().split("\n"), [
    "node architecture/tooling/runtime/dev.ts install-node-qualification",
    ...["lockfile:peers:check", "assembly:build", "resources:build", "conformance:build", "assembly:typecheck"]
      .map(script => `pnpm --pm-on-fail=ignore ${script}`),
  ]);
  assert.equal(job.steps[5].run, 'node tests/qualification/consumer-fixtures/growth/upstream-compiler.ts --directory "${{ runner.temp }}/gm-upstream-growth"');
  assert.equal(job.steps[6].if, "always()");
  assert.equal(job.steps[6].env.EXPECTED_HEAD_SHA, "${{ github.sha }}");
  assert.equal(job.steps[6].run, "node architecture/checks/tracked-workspace-integrity.mjs");
}

test("upstream growth diagnostic preserves source bytes with explicit Node qualification", () => {
  validateGrowthDiagnostic(growthDiagnostic);
  for (const change of [
    job => { job.steps.splice(3, 1); },
    job => { job.steps[3].with["bun-version-file"] = "other"; },
    job => { job.steps[2].with["node-version"] = "24.21.0"; },
    job => { job.env = { GET_MODULAR_RUNTIME_PROFILE: "node" }; },
    job => { job.steps[4]["working-directory"] = "${{ runner.temp }}/projected"; },
    job => { job.steps[4].run = job.steps[4].run.replace("install-node-qualification", "install"); },
    job => { job.steps[4].run = job.steps[4].run.replaceAll(" --pm-on-fail=ignore", ""); },
    job => { job.steps[4].run = job.steps[4].run.replace("pnpm --pm-on-fail=ignore assembly:typecheck\n", ""); },
    job => { job.steps[4].if = "false"; },
    job => { job.steps[6].env.EXPECTED_HEAD_SHA = "main"; },
  ]) {
    const mutant = clone(growthDiagnostic);
    change(mutant.jobs["original-n1000"]);
    assert.throws(() => validateGrowthDiagnostic(mutant));
  }
});

function validateHistoryPreparation(value) {
  let callers = 0;
  for (const job of Object.values(value.jobs)) {
    for (const [index, step] of (job.steps ?? []).entries()) {
      if (step.run !== "node architecture/tooling/runtime/ci.ts") continue;
      callers++;
      const preparation = job.steps[index - 1];
      assert.equal(preparation?.run, "node architecture/tooling/runtime/retained-history.ts");
      assert.equal(preparation.if, undefined);
      assert.equal(preparation["working-directory"], undefined);
      assert.equal(preparation["continue-on-error"], undefined);
    }
  }
  assert.equal(callers, 10, "nine runtime/OS lanes plus the installed compatibility job");
}

test("every Node projection caller provisions exact retained history before cloning", () => {
  validateHistoryPreparation(workflow);
  for (const [name, job] of Object.entries(workflow.jobs)) {
    const index = (job.steps ?? []).findIndex(step => step.run === "node architecture/tooling/runtime/ci.ts");
    if (index < 0) continue;
    for (const mutate of [
      steps => { steps.splice(index - 1, 1); },
      steps => { steps[index - 1].if = "false"; },
      steps => { steps[index - 1]["working-directory"] = "foreign"; },
    ]) {
      const mutant = clone(workflow);
      mutate(mutant.jobs[name].steps);
      assert.throws(() => validateHistoryPreparation(mutant));
    }
  }
});

test("the Node 24 consumer receives both observation entries from the default-runtime pack", () => {
  const job = workflow.jobs["node-24-compatibility"];
  const build = job.steps.find(step => step.name === "Build and pack libraries with the default Node 26 tooling");
  const lines = build.run.trim().split("\n").map(line => line.trim());
  assert.equal(lines[lines.indexOf("pnpm conformance:build") + 1], "pnpm observation:build");
  const pack = name => `pnpm --dir packages/${name} pack --pack-destination "$RUNNER_TEMP/node24-pack"`;
  assert.equal(lines[lines.indexOf(pack("conformance")) + 1], pack("observation"));
  assert.equal(job["timeout-minutes"], 10);
  assert.equal(job.steps.find(step => step.with?.["node-version"] === "24.21.0").with["node-version"], "24.21.0");
});

test("rejects missing, duplicate, unknown and reordered obligations on any OS", () => {
  for (const host of Object.keys(hosts)) {
    const mutate = change => {
      const value = clone(workflow);
      change(laneJob(value, host));
      assert.throws(() => validateLanes(value));
    };
    if (hosts[host] === "macos-15") mutate(job => { job["runs-on"] = "ubuntu-24.04"; });
    mutate(job => { runner(job).env.LANE_SCRIPTS = runner(job).env.LANE_SCRIPTS.replace("core:test", ""); });
    mutate(job => { runner(job).env.LANE_SCRIPTS = runner(job).env.LANE_SCRIPTS.replace("core:test", "core:test core:test"); });
    mutate(job => { runner(job).env.LANE_SCRIPTS = runner(job).env.LANE_SCRIPTS.replace("core:test", "unknown:check"); });
    mutate(job => { runner(job).env.LANE_SCRIPTS = runner(job).env.LANE_SCRIPTS.replace("runtime:preflight governance:check", "governance:check runtime:preflight"); });
    mutate(job => { job.strategy.matrix.lane = '["unknown"]'; });
    mutate(job => { job.if = "needs.impact.outputs.tier == 'full'"; });
    mutate(job => { job.steps[6].if = "false"; });
    mutate(job => { job.steps[6].run = "bun install"; });
    mutate(job => { job.steps[7].run = "pnpm peers check"; });
    mutate(job => { job.steps.splice(6, 1); });
    mutate(job => { job.env = { ROOT_CI_NODE_VERSION: "26.9.9" }; });
    mutate(job => { job.steps[2].with["node-version"] = "26.9.9"; });
    mutate(job => { delete job.steps[2].with["node-version-file"]; });
    mutate(job => {
      runner(job).env.LANE_SCRIPTS = runner(job).env.LANE_SCRIPTS.replace(
        "runtime:policy:typecheck runtime:policy:test",
        "runtime:policy:test runtime:policy:typecheck",
      );
    });
    mutate(job => {
      runner(job).env.LANE_SCRIPTS = runner(job).env.LANE_SCRIPTS.replace(
        "ownership:checkpoint:test runtime:preflight",
        "runtime:preflight ownership:checkpoint:test",
      );
    });
    mutate(job => { job["continue-on-error"] = true; });
    mutate(job => { job.strategy["fail-fast"] = true; });
    mutate(job => { runner(job).shell = "bash"; });
    mutate(job => { job.defaults = { run: { shell: "bash" } }; });
    mutate(job => { delete runner(job).env.FOUNDATION_PR_HEAD_REPOSITORY; });
    mutate(job => { job.steps.pop(); });
    mutate(job => { job.steps.splice(-2, 1); });
    mutate(job => { delete job.steps.at(-3).env.EXPECTED_HEAD_SHA; });
    // Regression: broad upload paths or conditions would retain unrelated packaging data.
    mutate(job => { job.steps.at(-2).with.path = "${{ runner.temp }}/**"; });
    mutate(job => { job.steps.at(-2).if = "failure()"; });
    mutate(job => { job.steps.at(-2).with.name = "sdk-growth"; });
    mutate(job => { job.steps.at(-2).uses = "actions/upload-artifact@v7"; });
    mutate(job => { delete runner(job).env.SDK_GROWTH_FAILURE_ARTIFACT; });
    mutate(job => { delete runner(job).env.SDK_GROWTH_CHECKOUT_SHA; });
    // Static diagnostics retain only the bounded record, with a distinct runtime identity.
    mutate(job => { job.steps.at(-1).name = "Upload diagnostics"; });
    mutate(job => { job.steps.at(-1).with.path = "${{ runner.temp }}/**"; });
    mutate(job => { job.steps.at(-1).if = "failure()"; });
    mutate(job => { job.steps.at(-1).if = "failure() && matrix.lane == 'packaging'"; });
    mutate(job => { job.steps.at(-1).with.name = "workflow-subprocess"; });
    mutate(job => { job.steps.at(-1).with.name = job.steps.at(-1).with.name.replace("-${{ env.ROOT_CI_RUNTIME_PROFILE || 'bun' }}", ""); });
    mutate(job => { job.steps.at(-1).uses = "actions/upload-artifact@v7"; });
    mutate(job => { job.steps.at(-1).with["if-no-files-found"] = "error"; });
    mutate(job => { job.steps.at(-1)["continue-on-error"] = true; });
    mutate(job => { delete runner(job).env.WORKFLOW_SUBPROCESS_FAILURE_ARTIFACT; });
    mutate(job => { runner(job).env.WORKFLOW_SUBPROCESS_FAILURE_ARTIFACT = "${{ runner.temp }}/other.json"; });
  }
  const drift = clone(packageJson);
  drift.scripts.check += " && node architecture/tooling/runtime/command.ts run new:check";
  assert.throws(() => validateLanes(workflow, drift), /check chain drift/u);
});

test("rejects an unexpected packaging build before governance", () => {
  for (const host of Object.keys(hosts)) {
    const value = clone(workflow);
    runner(laneJob(value, host)).env.LANE_SCRIPTS =
      runner(laneJob(value, host)).env.LANE_SCRIPTS.replace(
        "matrix.lane == 'packaging' && '",
        "matrix.lane == 'packaging' && 'lifecycle:build ",
      );
    assert.throws(() => validateLanes(value));
  }
});

test("rejects an omitted dependency, skipped aggregate or renamed required context", () => {
  for (const host of Object.keys(hosts)) {
    for (const change of [
      gate => { gate.needs = []; },
      gate => { gate.needs = ["lanes-ubuntu", "lanes-macos"]; },
      gate => { gate.if = "success()"; },
      gate => { gate.name = "other"; },
      gate => { gate.name = gate.name.replace("deferred check", "check"); },
      gate => { gate.if = "always()"; },
      gate => { gate["runs-on"] = "macos-15"; },
      gate => { gate.steps[0].if = "false"; },
    ]) {
      const value = clone(workflow);
      change(aggregate(value, host));
      assert.throws(() => validateLanes(value));
    }
  }
});

test("the actual aggregate shell fails closed for failure, cancellation, skips and empty needs", async () => {
  await fixture(async cwd => {
    // Bind every actual body to the independently stated key-blind predicate
    // before grouping. Equality between actual bodies alone would miss an
    // identically wrong key-dependent body on all nine hosts.
    validateLanes(workflow);
    // Exercise the complete exit matrix once per exact qualified body here.
    const bodies = new Map();
    for (const host of Object.keys(hosts)) {
      const step = aggregate(workflow, host).steps[0];
      if (!bodies.has(step.run)) bodies.set(step.run, { step, dependencies: [] });
      const keys = [`lanes-${host}`, ...(host === "node24-ubuntu" ? ["node-24-compatibility"] : [])];
      if (host === "node24-ubuntu") bodies.get(step.run).dependencies = keys;
      else if (bodies.get(step.run).dependencies.length === 0) bodies.get(step.run).dependencies = keys;
    }
    for (const { step, dependencies } of bodies.values()) {
      assertAggregate(step, cwd, dependencies, dependencies.join(", "));
    }
    // Demonstrates rejection of the credible regression: treating skipped as green.
    const original = aggregate(workflow, "ubuntu").steps[0].run;
    const permissive = {
      run: original.replace(
        'else .value.result == (if $tier == "full" or $tier == "observation" then "success" else "skipped" end)',
        'else (.value.result == "success" or .value.result == "skipped")',
      ),
    };
    assert.notEqual(permissive.run, original, "the skipped-result mutation must change the actual gate");
    assert.throws(() => assertAggregate(permissive, cwd, ["lanes-ubuntu"]), /must reject skipped in observation/u);
  });
});

test("all aggregate definitions reject an identically hardcoded dependency-key predicate", () => {
  const changed = clone(workflow);
  for (const host of Object.keys(hosts)) {
    aggregate(changed, host).steps[0].run = "jq -e '.[\"lanes-ubuntu\"].result == \"success\"' <<< \"$NEEDS_JSON\"\n";
  }
  assert.throws(() => validateLanes(changed), /scope-qualified aggregate body drift/u);
});

test("owned fixture cleanup retains the primary failure and bounded cleanup failure", async () => {
  const primary = new Error("original fixture failure");
  const secondary = new Error("owned cleanup failure");
  await assert.rejects(fixture(async () => { throw primary; }), error => error === primary);
  await assert.rejects(fixture(async () => { throw primary; }, async (cwd, options) => {
    await rm(cwd, options); // Close the real owned scope before injecting its diagnostic.
    throw secondary;
  }), error => error instanceof AggregateError && error.cause === primary
    && error.errors.length === 2 && error.errors[0] === primary && error.errors[1] === secondary);
});

// The prior Bash payload changed Windows tar selection, coerced child exits to 1,
// and accepted empty lanes. Native .cmd fixtures and these boundaries catch that regression.
test("the actual native lane runner passes argv in order and preserves the first failed exit", async () => {
  await fixture(async cwd => {
    await prepareLane(cwd);
    const host = process.platform === "win32" ? "windows" : process.platform === "darwin" ? "macos" : "ubuntu";
    const job = laneJob(workflow, host);
    for (const [laneName, scriptsText] of Object.entries(laneScripts)) {
      const scripts = scriptsText.trim().split(/\s+/u);
      for (const failure of [undefined, scripts[1], scripts.at(-2), scripts.at(-1)]) {
        await rm(join(cwd, "calls.txt"), { force: true });
        const status = lane(runner(job), cwd, {
          PATH: `${cwd}${delimiter}${process.env.PATH}`, LANE_SCRIPTS: scriptsText, FAIL_SCRIPT: failure ?? "",
        });
        assert.equal(status, failure ? 37 : 0, `${laneName}: failure propagation`);
        const calls = (await readFile(join(cwd, "calls.txt"), "utf8")).trim().split(/\r?\n/u).map(line => JSON.parse(line));
        const expected = failure ? scripts.slice(0, scripts.indexOf(failure) + 1) : scripts;
        assert.deepEqual(calls, expected.map(script => ["run", script]));
      }
    }
  });
});

test("the native lane rejects empty or unsafe input before invoking any script", async () => {
  await fixture(async cwd => {
    await prepareLane(cwd);
    const step = runner(laneJob(workflow, "ubuntu"));
    for (const scripts of [undefined, "", " \n\t ", "safe bad&name", "safe bad;name",
      "safe bad|name", "safe %PATH%", "safe !PATH!", "safe $(node)", 'safe "quoted"', "safe ../path", "-flag"]) {
      assert.notEqual(lane(step, cwd, {
        PATH: `${cwd}${delimiter}${process.env.PATH}`, LANE_SCRIPTS: scripts,
      }), 0);
      await assert.rejects(readFile(join(cwd, "calls.txt")), { code: "ENOENT" });
    }
  });
});

test("the native lane fails for a terminated child or unavailable native tool", async () => {
  await fixture(async cwd => {
    await prepareLane(cwd);
    const step = runner(laneJob(workflow, "ubuntu"));
    const env = { PATH: `${cwd}${delimiter}${process.env.PATH}`, LANE_SCRIPTS: "first later" };
    assert.notEqual(lane(step, cwd, { ...env, FAIL_SIGNAL: "1" }), 0);
    assert.deepEqual((await readFile(join(cwd, "calls.txt"), "utf8")).trim().split(/\r?\n/u).map(line => JSON.parse(line)),
      [["run", "first"]]);
    await rm(join(cwd, "bun"), { force: true });
    await rm(join(cwd, "bun.cmd"), { force: true });
    assert.notEqual(lane(step, cwd, { ...env, PATH: cwd }), 0);
  });
});

test("the feature profile rejects removing parity tests from the complete gate", async () => {
  const inputs = {
    profile: JSON.parse(await read("architecture/feature-module-standard-profile.json")),
    document: await read("docs/architecture/feature-module-standard.md"),
    docsIndex: await read("docs/README.md"), agentInstructions: await read("AGENTS.md"), packageJson,
  };
  assert.doesNotThrow(() => validateFeatureModuleStandardProfile(inputs));
  const omitted = clone(packageJson);
  omitted.scripts["governance:test"] = omitted.scripts["governance:test"].replace(" tests/ci-check-lanes.test.mjs", "");
  assert.throws(() => validateFeatureModuleStandardProfile({ ...inputs, packageJson: omitted }), /governance:test/u);
});

test("M3 setup preserves the Node 24 proof cells separately from the default controller pin", async () => {
  const matrix = parse(await read(".github/workflows/m3-runtime-matrix.yml"));
  for (const job of ["pack", "native", "collect"]) {
    const setup = matrix.jobs[job].steps.find(step => step.uses?.startsWith("actions/setup-node@"));
    assert.equal(setup.with["node-version-file"], ".node-version", job);
  }
  const node = matrix.jobs.node;
  const setup = node.steps.find(step => step.uses?.startsWith("actions/setup-node@"));
  assert.equal(setup.with["node-version-file"], ".node-compat-version");
  assert.equal(await read(".node-compat-version"), "24.21.0\n");
  assert.deepEqual(node.strategy.matrix.include.map(row => row.row), ["node-24-linux", "node-24-macos", "node-24-windows"]);
});

// Windows lanes still run natively; these gates only verify their receipts.
test("Windows result-only gates are Linux-hosted without changing native matrices", () => {
  for (const host of ["windows", "node24-windows", "node26-windows"]) {
    const native = laneJob(workflow, host);
    const gate = aggregate(workflow, host);
    assert.equal(native["runs-on"], "windows-2025");
    assert.equal(gate["runs-on"], "ubuntu-24.04");
    assert.equal(gate.needs.includes("lanes-" + host), true);
    assert.equal(gate.if, aggregateCondition);
    assert.equal(gate.steps[0].run, canonicalAggregateBody);
  }
});
