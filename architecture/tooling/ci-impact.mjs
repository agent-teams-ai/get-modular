import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SHA = /^[a-f0-9]{40}$/u;

/** Only maintained prose guides are outside executable architecture inputs. */
function isOrdinaryGuide(path) {
  return /^docs\/guides\/[a-z0-9][a-z0-9-]*\.md$/u.test(path);
}

const OBSERVATION_TEST_ONLY_PATH = "packages/observation/tests/processes.test.mjs";
const ALL_LANES = ["core", "assembly", "packaging", "governance", "static", "observation"];
// The test itself is Observation-owned, but the live Foundation source graph
// also reads it in the packaging lane. Both obligations must remain selected.
const OBSERVATION_LANES = ["packaging", "observation"];

/** Unknown files and noncanonical paths always require the native matrix. */
export function classifyChangedPaths(paths) {
  if (!Array.isArray(paths) || paths.length === 0) return "full";
  for (const path of paths) {
    if (
      typeof path !== "string" ||
      !path ||
      path.startsWith("/") ||
      path.includes("\\") ||
      path.includes("\uFFFD") ||
      path.split("/").some((segment) => !segment || segment === "." || segment === "..")
    ) return "full";
  }
  // The first lane pilot is deliberately one test-only leaf input. Any
  // companion path, rename, support-fixture change or production input falls
  // back to the complete native matrix.
  if (paths.length === 1 && paths[0] === OBSERVATION_TEST_ONLY_PATH) return "observation";
  return paths.every(isOrdinaryGuide) ? "docs" : "full";
}

/** Return the exact matrix subset; docs still use a nonempty inert matrix because the job is skipped. */
export function lanesForTier(tier) {
  return tier === "observation" ? [...OBSERVATION_LANES] : [...ALL_LANES];
}

/** Retain an auditable decision and positive reason for every lane. */
export function laneDecisions(tier, fullReason = "Shared, unknown or untrusted inputs require the complete lane matrix.") {
  if (tier === "docs") {
    return ALL_LANES.map(lane => ({
      lane,
      decision: "not-selected",
      reason: "Only maintained guide paths changed; docs-protocol is the required gate and lane jobs remain skipped.",
    }));
  }
  if (tier === "observation") {
    const reasons = {
      core: "No Core command or import edge invokes the observation package test.",
      assembly: "No Assembly command or import edge invokes the observation package test.",
      governance: "Governance commands and tests do not invoke the observation package test.",
      static: "Static docs, profile, contract and qualification commands do not invoke the observation package test.",
    };
    return ALL_LANES.map(lane => OBSERVATION_LANES.includes(lane)
      ? {
          lane,
          decision: "selected",
          reason: lane === "packaging"
            ? "foundation:check runs the full live source-dependency graph, including the observation-development entrypoint."
            : "The exact changed file is an observation package test; observation:check invokes observation:test.",
        }
      : { lane, decision: "not-affected", reason: reasons[lane] });
  }
  return ALL_LANES.map(lane => ({ lane, decision: "selected", reason: fullReason }));
}

function git(args, cwd) {
  const result = spawnSync("git", args, {
    cwd, encoding: null, maxBuffer: 32 * 1024 * 1024,
  });
  return result.error || result.status !== 0 ? null : result.stdout;
}

/** Both sides of a light doc change must be non-executable regular files. */
function regularAt(ref, path, cwd) {
  const entry = git(["ls-tree", "-z", ref, "--", path], cwd);
  if (entry === null) return false;
  if (entry.length === 0) return false;
  const rows = entry.toString("utf8").split("\0");
  return rows.length === 2 && rows[1] === "" &&
    /^100644 blob [a-f0-9]{40}\t/u.test(rows[0]) &&
    rows[0].endsWith("\t" + path);
}

/** Validate exact merge SHA and inspect both sides of any cross-scope rename. */
export function changedPaths(base, head, cwd = process.cwd()) {
  if (!SHA.test(base) || !SHA.test(head)) return null;
  const actual = git(["rev-parse", "HEAD"], cwd);
  if (actual === null || actual.toString("utf8").trim() !== head) return null;
  if (git(["merge-base", "--is-ancestor", base, head], cwd) === null) return null;
  const buffer = git(["diff", "--name-only", "--no-renames", "-z", base, head], cwd);
  if (buffer === null) return null;
  const output = buffer.toString("utf8");
  if (output.includes("\uFFFD")) return null;
  const paths = output.split("\0");
  if (paths.at(-1) === "") paths.pop();
  if (paths.length > 100) return null;
  // Never grant a lightweight tier for symlink/gitlink/executable mode changes.
  if (["docs", "observation"].includes(classifyChangedPaths(paths)) &&
      paths.some((path) => !regularAt(base, path, cwd) || !regularAt(head, path, cwd)))
    return null;
  return paths;
}

function main() {
  const event = process.env.GITHUB_EVENT_NAME;
  const paths = event === "pull_request"
    ? changedPaths(process.env.CI_BASE_SHA, process.env.GITHUB_SHA)
    : null;
  const tier = event === "pull_request" && paths !== null
    ? classifyChangedPaths(paths)
    : "full";
  const reason = event !== "pull_request"
    ? "main/merge queue/manual full CI"
    : paths === null ? "invalid or unavailable trusted diff; fail closed"
      : tier === "docs" ? "only maintained guide paths changed"
        : tier === "observation" ? "exact observation test input and its live source-graph gate"
          : "shared, mixed, unknown or unsupported input; fail closed";
  const lanes = lanesForTier(tier);
  const decisions = laneDecisions(tier, reason);
  process.stdout.write(`CI impact: ${tier} (${reason}); lanes=${lanes.join(",")}; decisions=${JSON.stringify(decisions)}\n`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT,
      `tier=${tier}\nlanes=${JSON.stringify(lanes)}\nlane_decisions=${JSON.stringify(decisions)}\n`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = decisions.map(({ lane, decision, reason: detail }) =>
      `| ${lane} | ${decision} | ${detail} |`).join("\n");
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      `Impact **${tier}**: ${reason}\n\n| Lane | Decision | Reason |\n| --- | --- | --- |\n${rows}\n`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
