---
id: ARCH-CI-IMPACT-20261110
type: architecture
status: proposed
owner: architecture
summary: Bounded trusted-base scope selection for native CI while preserving release qualification.
---

# Get Modular — CI impact tiers (2026-11-10)

## Goal and measurement

The existing 3-OS × Node 22/24/26 rollback qualification suite cost 352 total runner-minutes on PR #231 (run #42536676117). #231 edits `AGENTS.md` and Copilot instructions, so it **must not** be treated as docs-only. Preserve all existing coverage on code and tooling changes.

## Narrow first iteration

- `docs`: only a top-level maintained `docs/guides/[a-z0-9-]+.md` file that does not change executable architecture inputs. New plans, decisions, agent instructions, metadata and all other paths trigger `full`. Run dedicated documentation quality and required status gates; skip runtime matrix on ordinary prose-only PRs.
- `full`: everything else, including `AGENTS.md`, `.github/`, root package manifests, `research/` containing saved raw code/evidence, source, tests, changed/renamed symlinks, unknown files, mixed changes or unresolvable Git refs.
- Main push/release qualification is always full, including the docs protocol and exact authoritative CI job roster; unchanged 3-OS × Node 22/24/26 native matrix on full.
- The new selector may only execute trusted-base policy from PR base. Git diff is complete and NUL-safe. No new deps, migrations, CI bypasses, release or default-branch edits before E2E acceptance.

## Verification and reviews

- R1: scope and unsafe documentation consumed by tests/scripts; all unexpected paths full.
- R2: fail-closed Git range, renames, missing trusted classifier, forks, mutation of workflows.
- R3: do not alter public required check identity, enforce exact lane status in always-running aggregate.
- R4: run targeted Node classifier tests and disposable documentation PR; confirm full PR and full post-merge `main`; compare runner minutes only from completed executed jobs, not skipped ones.
- Measure baseline and prove the actual narrowed scope; if no safe docs set, ship only analysis rather than weakening checks.

## Risk

Complexity 4/10, risk 4/10, expected ~140–250 lines (classifier/tests/workflow), plus this plan. Stop on failed contract or missing full evidence. No direct production publishing.


## Follow-up: coherent delivery and measured bottlenecks (2026-12-06)

The first selector already exists in
`architecture/tooling/ci-impact.mjs`, called from `.github/workflows/ci.yml`
using reviewed base bytes, with `tests/ci-impact.test.mjs` and
`tests/ci-check-lanes.test.mjs`. The preceding Node 22/24/26 baseline is
historical; use the current Bun, Node 24 compatibility and Node 26 rollback
matrix. New plans and agent instructions remain authority-bearing and full,
not ordinary guide prose.

A read-back of the complete job inventories establishes the current cost:

| Run | Scope | Successful jobs | Policy skips | First job start to last finish | Sum of job durations |
| --- | --- | ---: | ---: | ---: | ---: |
| [47697021126](https://github.com/agent-teams-ai/get-modular/actions/runs/47697021126) | #275 actual main | 67 | 0 | 53m 34s | about 369 min |
| [47697120466](https://github.com/agent-teams-ai/get-modular/actions/runs/47697120466) | #270 exact updated head | 66 | 1 | 73m 21s | about 370 min |

These are observed job timestamp sums, not provider billing or isolated
CPU time. Jobs overlap; the elapsed span includes gaps between jobs and
is not an estimate of pure runner work. Each run has 21 named jobs for
each of Ubuntu, macOS and Windows (including aggregates). Do not infer
a permanent runner shortage or a guaranteed saving from these two samples.

### Next bounded increment

Use the [remaining M3 execution map](../architecture/mvp-implementation-roadmap.md#remaining-m3-execution-increments)
to avoid fragmented delivery first. Optimize CI independently of M3;
this plan is still proposed and does not change the current selector,
required checks, admission or release policy.

1. Inventory the existing six check lanes, their build prerequisites,
   exact source/test/toolchain inputs and overlapping install/build work
   through `architecture/tooling/run-ci-check-lane.mjs` and the current
   workflow. Measure queue time separately from executed job time and
   retain actual affected changes, run attempts and job durations. Check
   whether repeated preparation or available runner capacity is the
   dominant delay before changing orchestration.
2. Compare the bounded options below. Prefer the existing selector and
   artifact/evidence mechanisms over a new scheduler or cache protocol.
   Do not label policy/contract/AGENTS edits inert, remove required
   platform/runtime coverage or alter the release job roster.
3. If a lane-level selector is justified, extend only the existing
   trusted-base classifier and always-running aggregates. Define complete
   affected-input closure, including transitive dependencies, lockfiles,
   generated-source inputs, tests, policy and workflow changes. Select
   all potentially affected lanes for unknown or incomplete input. A
   changed selector cannot authorize its own omissions.
4. Qualify positive and rejecting cases in the existing selector and
   lane tests: code in a leaf package, shared Core or toolchain input,
   authoritative docs, deletion/rename and mode change, stale or missing
   base, selector/workflow mutation, cancelled/missing/unexpectedly
   skipped selected job and incorrect required aggregate. Preserve the
   complete actual required result for every applicable event. Use one
   reviewed disposable qualification if needed, not repetitive full
   matrix runs on identical inputs.
5. Compare completed before/after runs on comparable inputs. Preserve
   fresh main smoke/full paths and release qualification as currently
   required. A future same-tree post-merge optimization needs its own
   accepted exact-input and required-PR-evidence proof; the observed
   same tree alone is not enough. Do not combine an early-merge grant
   or branch-rule change with this task.

### Options and stopping criteria

These are planning estimates, not authorization or measured savings.
P is handwritten implementation/integration LOC, T test LOC, C complexity
(higher is harder), N expected reliability within scope, U confidence.
Engineer days exclude queue time and assume one experienced engineer.

| Option | P LOC | T LOC | Days | C/N/U | Tradeoff |
| --- | ---: | ---: | ---: | --- | --- |
| A. Keep current CI; batch coherent work and measure | 0 | 0 | 1-2 | 2/9/9 | No gate change; reduces needless delivery churn, not intrinsic matrix cost |
| B. Extend the current affected-lane selector after closure proof | 150-450 | 250-650 | 2-4 | 6/8/6 | Potential savings for independent changes; wrong input classification is the key risk |
| C. Qualify exact-input reusable preparation via existing artifact route | 150-500 | 200-600 | 2-4 | 7/8/5 | Can reduce repeated preparation; source, platform and artifact identity must be verified |

Start with A and the read-only comparison; B or C requires a demonstrated
benefit and reviewed scope.

### First measurable experiment: repeated lane preparation

The current workflow expands six lanes across three OS and three runtime
profiles (54 lane jobs before aggregates and other jobs). Each lane runs
a frozen workspace installation; many script lists repeat
`governance:check`, `assembly:build`, `lifecycle:build`,
`resources:build`, `conformance:build`, `observation:build` and
`effect:build` or their owning checks. This is a source observation,
not proof that all repeated invocations are semantically redundant.

Use completed job step timestamps and inspect the actual script
dependency graph first. Record per-platform/profile install, build,
test and runner-wait costs where observable. Check whether nested
scripts rebuild unchanged artifacts inside a lane. Remove only
demonstrated duplicate work with the same inputs and ownership; keep
the same native compiler, environment, cold and negative controls.

If cross-lane preparation is the larger cost, test a single existing
GitHub Actions artifact preparation path for one compatible platform
and runtime profile. Transfer only the admitted output and its exact
input identity, not credentials, mutable compiler caches or the whole
workspace. Keep independent cold-build/recovery qualification where
required. Compare the existing full lane inventory with the candidate
inventory and test missing, altered and wrong-platform artifacts.

Acceptance: no missing required case, same required aggregate names,
no release job-roster change, correct fail-closed behavior and a
measured reduction in job minutes or required-gate elapsed time.
Record time-to-first-failure and queue observations separately.
Do not introduce a CI framework or another provider. Choose affected
selection or shared preparation only when evidence shows the greater
benefit; neither delays independent M3 work.
 Do not implement both by default. Stop if no
independent safe lane or reusable preparation is demonstrated, or if
qualification cost exceeds the likely saving. Report the real measurement,
maintain all accepted checks and keep M3 work moving independently.
