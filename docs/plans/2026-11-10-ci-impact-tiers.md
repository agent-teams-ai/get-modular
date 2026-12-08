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

## Eight-point delivery optimization plan (2026-12-07)

### Scope and measured baseline

This plan optimizes the existing GitHub Actions workflow and the delivery
route for assigned Get Modular work. It does not select another CI provider,
replace GitHub Actions, or change release authority, required checks,
branch protection, package contracts or runtime coverage.

Observed source and policy at main `562088e7`:

- `.github/workflows/ci.yml` runs six lanes (core, assembly, packaging,
  governance, static, observation) across Ubuntu, macOS and Windows and
  three profiles (default Bun, Node 24, Node 26 rollback): 54 matrix
  lane jobs, plus aggregates, selector, compatibility and evidence jobs.
- `architecture/tooling/ci-impact.mjs` currently selects only
  `docs` or `full`. Only ordinary `docs/guides/*.md` qualifies for
  the PR docs tier. Every main push is full. New plans, ADRs, AGENTS,
  workflow, package, tests, policy and unknown paths are full.
- The existing concurrency group cancels an obsolete run only when a
  newer commit arrives on the same PR. Main runs use a unique run ID and
  are not cancelled. This is already the correct boundary; preserve it.
- Repository `allow_auto_merge=false`. Native auto-merge is not enabled.
- Central #576 merged as `cbced1d7`. Central #578 also merged as
  [`b0b024e7`](https://github.com/agent-teams-ai/.github/commit/b0b024e7828d7c47c7d81a19cc07626ce3043d29);
  its current [documentation delivery and CI guidance](https://github.com/agent-teams-ai/.github/blob/b0b024e7828d7c47c7d81a19cc07626ce3043d29/docs/ci-cd-practices.md)
  defines the low-risk route and same-tree main proof. This GM plan follows
  that accepted guidance but still requires local live-rule checks.

Two complete, comparable 67-job runs provide an initial cost sample:

| Run | Elapsed first start → last finish | Sum of job durations | Queue mean | Queue median | Queue p90 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [#275 post-merge](https://github.com/agent-teams-ai/get-modular/actions/runs/47697021126) | 53m 34s | 369 runner-min | 5.4m | 0.1m | 31.1m |
| [#270 exact head](https://github.com/agent-teams-ai/get-modular/actions/runs/47697120466) | 73m 21s | 370 runner-min | 12.9m | 4.5m | 56.1m |

Queue time is measured as GitHub job `created_at → started_at`;
execution time is `started_at → completed_at`. By platform, macOS
was the dominant queue in both samples: mean/p90 18.5/43.5 minutes
in #275 and 37.4/65.8 minutes in #270. The 369/370 runner-minute
totals are sums of overlapping job durations, not provider billing or
wall-clock time. Two runs are a useful signal, not a stable service-level
baseline. The post-merge run for #270,
[47706681608](https://github.com/agent-teams-ai/get-modular/actions/runs/47706681608)
completed with **failure** in the Windows Node 26 rollback packaging lane:
`sdk-growth:admission` produced `UNEXPECTED_PROCESS_FAILURE` / “The process
could not be started.” where the legacy-provenance refusal expected
`UNEXPECTED_FAILURE` in `public-api-compatibility-execution`. See
[job 146262924057](https://github.com/agent-teams-ai/get-modular/actions/runs/47706681608/job/146262924057)
and [retained artifact 16011214737](https://github.com/agent-teams-ai/get-modular/actions/runs/47706681608/artifacts/16011214737)
(SHA-256 `4e3a9e0f078fbefcb365c540ac3ef6081da98e3550a79fa5a6e28a2e7ecd46fb`).
This is current evidence for D/#266, not a resolved or proven-flaky failure.
A build cache alone will not solve runner queueing.

### What each optimization actually saves

| Point | Primary benefit | Does not directly save |
| --- | --- | --- |
| H1 coherent batches | Review/coordination and repeated setup overhead | Runner time for one unchanged full matrix |
| H2 eligible docs direct-main | Pre-merge waiting and PR handoff | Post-push CI; GM main currently runs full CI |
| H3 affected-lane selection | Scheduled jobs, queue exposure and runner-minutes on genuinely isolated changes | Shared prerequisites that still affect all lanes |
| H4 in-lane deduplication | Execution time and runner-minutes inside a job | Number of queued jobs |
| H5 immutable cache/artifact reuse | Repeated package download or build preparation | Queue time if job count and runner availability are unchanged |
| H6 same-PR supersession | Wasted work on obsolete PR heads | Latency of the newest head |
| H7 exact-tree main reuse | Duplicate post-merge matrix work and main queue exposure | Required PR CI, fresh main smoke or release evidence |
| H8 native auto-merge | Manual handoff after gates pass | Runner queue, job count or compute |

Prioritize based on the bottleneck being measured; do not report a reduction in runner-minutes as a wall-clock saving unless elapsed time also improves.

### H1 — Batch coherent work, not micro-PRs

**Current state:** the organization rule is accepted in central #576.
The GM M3 A-C/E work uses one integration PR; independent SDK issue #266
and the CI workflow track retain separate owners and rollback boundaries.

**Execution:** keep one PR for a coherent capability increment, with
implementation, rejecting tests, owning docs and review fixes in meaningful
commits. Split only for independent ownership, release/security boundary,
independent rollback or materially different review surface. The M3
integration owner alone edits shared build configuration, lockfiles,
projection map, source-boundary rules, collector and M3 workflow.

**Acceptance:** one authoritative PR per work stream; every dependent patch
is based on the reviewed predecessor; no competing writer to a shared file;
full final diff reviewed. This is a process rule, not a new code project.

### H2 — Direct main for genuinely obvious documentation

**Owner direction:** do not spend a PR/CI round trip on an assigned,
low-risk correction when the existing live owner route permits direct
main delivery.

Eligible changes are spelling, punctuation, broken navigation links,
or a factual status correction that is already proved by accepted evidence
and does not change meaning, policy or behavior. Use a fresh main SHA,
canonical owner identity, a small non-force commit and an exact expected
base. Before doing so, verify that the live route permits direct push for
this actor and scope. If a matching PR already exists, continue in that PR;
do not duplicate its changes on main. Verify the actual commit and post-push
checks; continue other independent work while those checks run.

Do not use this shortcut for architecture plans, ADRs, AGENTS or agent
instructions, governance, CI/workflow rules, security/admission policy,
release rules, published contracts, executable examples or a document
whose meaning changes. Those remain in their owning reviewed PR. Never
attach a change to another agent's branch.

The live GM Protect main ruleset has a pull-request rule and a
main-maintainer bypass. A direct push is permitted only when the exact
authenticated owner is currently authorized by that live route and has
explicitly assigned this low-risk documentation class. A PR-only grant
does not imply direct-push permission. Do not change the ruleset or create
a new bypass. If direct push is not authorized, use the existing PR route.

**Important cost distinction:** direct main avoids pre-merge waiting;
it does not eliminate post-push CI. GM currently runs full CI on main
pushes. Without H7's independently qualified same-tree path, a direct
push can consume more runner capacity than an ordinary docs-tier PR.
Do not claim a compute saving from H2.

### H3 — Select affected lanes from trusted dependency closure

**Current state:** the trusted-base selector is binary `docs/full`.
Do not replace it or add GitHub top-level path filters. Extend the same
selector and always-running aggregate only if the measured affected-lane
benefit justifies the extra policy.

**Important: lane names are not package ownership boundaries.** The six
effective command closures repeat shared prerequisites: runtime preflight,
governance checks, and the build/check chain for Assembly, Lifecycle,
Resources, Conformance, Observation and Effect. Packaging uses package
`*:check` scripts that own build/typecheck/test/pack prerequisites; other
lanes invoke several of those builds directly. A source change under one
`packages/<name>/src` directory can therefore affect multiple or all six
lanes. A one-directory-to-one-lane classifier would be unsound.

| Lane | Lane-specific obligations after shared prerequisites |
| --- | --- |
| `core` | `core:typecheck:prepared`, `core:test` |
| `assembly` | `assembly:typecheck`, `assembly:test` |
| `packaging` | Lifecycle/Resources/Conformance/Effect checks, Foundation, SDK growth, typed lint |
| `governance` | Ownership checkpoint, runtime policy typecheck/tests, release-owned-files, governance tests |
| `static` | Docs protocol, feature-module profile/tests, contracts, resource profile, diagnostics, graph semantics, self-composition templates |
| `observation` | Observation check and its package-owned typecheck/tests/evidence/pack |

The exact script lists in `.github/workflows/ci.yml` are authoritative.
Expand each root script recursively through `package.json` scripts before
classifying an input. `architecture/foundation/source-dependencies.yaml`
supplies governed roots and ownership constraints; it is not, by itself,
a complete CI lane dependency graph. Include generated outputs and test
imports in the closure. The first pilot must target a bounded test-only input with a proven
invocation and validation closure, not an arbitrary leaf package source
change. The exact `packages/observation/tests/processes.test.mjs` pilot
requires both `observation:check` and the Packaging lane: `foundation:check`
executes the full live source-dependency graph, whose Observation development
boundary explicitly includes this file. Retain both lanes on all nine native
OS/runtime profiles (18 lane jobs rather than 54); the old Observation-only
record must fall back to full CI. This is a scheduled-job reduction, not a
measured wall-clock or runner-minute improvement.

**Implementation sequence:**

1. Derive a bounded input map for the six existing lanes from the current
   workflow script lists, package/workspace manifests, the accepted
   source-dependency record, lockfiles, toolchain pins, generated-source
   inputs and tests. Do not infer a new dependency graph from filenames
   alone or build a generic graph engine.
2. For subsequent source changes, map a leaf package change to its own
   lane and all proven downstream consumers. Map shared Core, root scripts,
   package manager, lockfile, toolchain, source-boundary, governance, selector
   or workflow changes to every affected lane; use full when closure is uncertain.
3. Emit an explicit per-lane decision: selected with a reason, or
   not-affected with the trusted input-closure proof. Unknown, renamed,
   deleted, symlink/mode-changed, incomplete-diff, missing-base or
   unrecognized paths select full.
4. Keep the selector and contract tests on every PR. Keep the existing
   required aggregate names and always-run final gates. An aggregate may
   pass only when each lane is either actually successful or explicitly
   proven not affected by the trusted selector. A GitHub skipped job,
   missing status, neutral result or cancelled run is not proof.
5. Keep main/release full until H7 independently proves exact-tree
   post-merge reuse. Do not let a changed selector authorize its own
   omissions: execute its policy from the reviewed base and test the
   candidate classifier against it.

**Rejecting cases:** shared Core dependency; generated input; lockfile
or toolchain change; agent/governance/ADR/workflow policy; delete/rename;
mode change; stale or absent base; fork/untrusted diff; malformed path;
missing, failed, cancelled or unexpectedly skipped selected lane; wrong
aggregate; changed selector or workflow. Unknown input always means full.

**Acceptance:** same required status-context names; every applicable
lane executes on all required OS/runtime profiles; every omitted lane
has a deterministic reason and positive/negative fixture; no release
job-roster change; complete full fallback. The first pilot must have a small, independently understood test-only
invocation, import and validation closure; the owning test lane alone is
not proof that every other lane is unaffected.

### H4 — Remove repeated work inside each lane

Do not confuse repeated prerequisites **across separate jobs** with a
duplicate invocation **inside one job**. The common builds listed under H3
mostly repeat because each OS/runtime lane is an isolated job. That cross-job
repetition belongs to H5, not H4. First expand nested `*:check` scripts and
record the exact per-job command DAG. If a build is invoked only once in a
lane, or a nested check owns a required clean build, H4 has no code change.
Record that result and move on; do not refactor scripts merely to satisfy
this plan.

**Current state:** the lane script lists repeat common commands such as
runtime preflight, governance and several package builds. This is a
source-level observation, not proof that every invocation is redundant:
package scripts can own prerequisites and distinct lanes can require
independent clean builds.

**Execution:**

1. Use the existing job/step timestamps and current script graph to
   identify repeated commands and whether nested scripts rebuild the
   same output in the same job.
2. Remove only duplicate preparation with identical source, environment,
   toolchain and output ownership. Prefer one build followed by all
   consumers in that same job. Keep checks, tests, validation and
   platform-specific builds distinct.
3. Preserve clean-install, cold-build, rollback, package-boundary and
   failure-retention paths. Do not share mutable output between jobs
   as part of this step.

**Acceptance:** the same test and validation commands still execute;
the output is byte-identical where deterministic; the existing required
aggregates remain; job minutes decrease on a comparable lane. No
assertion, timeout or test is weakened.

### H5 — Reuse exact build artifacts across compatible jobs

Do this only after H4 and only if repeated cross-job preparation remains
a measured cost. Use existing GitHub Actions artifacts, not a new cache
service, registry or scheduler.

Before choosing an artifact, split repeated preparation into two measured
cases:

- If dependency download/install dominates, pilot the existing GitHub Actions
  cache mechanism for the **pnpm content-addressed store only**, keyed by
  OS/architecture, exact lockfile digest and pinned pnpm version. Treat restored
  bytes as untrusted; let pnpm verify package integrity and retain an uncached
  cold-install qualification. Never cache credentials, mutable `node_modules`,
  workspace symlinks or build outputs under a dependency-cache key. The current
  GM workflow has no explicit `actions/cache` step and installs independently
  in each lane, so this would be a small new use of the existing GitHub Actions
  cache—not a new service.
- This pnpm cache applies only to Node profiles that actually install with
  pnpm. Measure the default Bun profile separately and, only if justified,
  use its own manager-specific store/key; never restore pnpm data into Bun or
  share a cross-manager cache.
- If package compilation dominates, pilot one existing Actions artifact
  producer/consumer pair for a single deterministic package output. Keep the
  artifact distinct from the dependency store and bind it to exact source/build
  inputs and the platform tuple below.

Choose one pilot, not both by default. Include upload/download time and queue
delay in the comparison; a cache hit or fewer build commands is not itself
proof of lower end-to-end time.

A producer manifest must bind at least source commit/tree, lockfile digest,
toolchain/package-manager versions, OS/architecture, runtime profile,
build command/input identity, artifact ID and content digest. Consumers
verify the manifest and bytes before use. Reuse only outputs proven
portable for the same platform/runtime tuple. Do not transfer credentials,
mutable caches, an unverified workspace or `node_modules`; do not reuse
a Windows/macOS/Linux or Node/Bun output across incompatible profiles.
A missing, expired, altered or mismatched artifact falls back to the
existing cold build or fails closed.

Pilot one producer/consumer pair and one artifact class. Retain a separate
cold-install/recovery path and the required independent native builds.
**Acceptance:** wrong-source, wrong-lock, wrong-platform, wrong-runtime,
missing and corrupted artifacts are rejected; exact bytes are read back;
the pilot saves measurable runner time without hiding a cold-build failure.

### H6 — Supersede obsolete runs only within the same PR

**Current state:** already implemented correctly by the workflow concurrency
group. New commits cancel obsolete runs for that same PR. Main push runs
have unique groups and are retained.

**Action:** keep this behavior. Do not broaden the group to all PRs,
branches, main or releases. Do not cancel a run needed by a different PR
or a protected-main/release check. Add merge-group behavior only if the
repository later adopts a merge queue and qualifies that event explicitly.

**Acceptance:** a new head supersedes only its prior PR attempt; another
PR and every main/release run continue. No code change is currently needed.

### H7 — Reuse exact-tree PR qualification after merge

**Current state:** main always runs full CI. The central
[CI/CD guide](https://github.com/agent-teams-ai/.github/blob/b0b024e7828d7c47c7d81a19cc07626ce3043d29/docs/ci-cd-practices.md#what-pays-off)
now accepts the fail-closed same-tree route. A concrete implementation
reference is [Orchestrator PR #216](https://github.com/777genius/agent_teams_orchestrator/pull/216),
specifically its
[merged implementation](https://github.com/777genius/agent_teams_orchestrator/blob/932651b8a3ed58252963d4da0773bd596f00d5c1/scripts/ci/post-merge-reuse.ts).
It demonstrates the fail-closed shape: one merged PR, merge/tree and
first-parent identity, unchanged CI workflow, the latest authenticated PR gate
and a fresh main smoke. It is **not** a drop-in proof for GM: that implementation
does not explicitly bind `run_attempt`, the selector/lane-script blobs, or the
exact synthetic merge candidate tree when that is the SHA PR CI tested. GM must
implement the stronger checks below; do not treat #216 as already satisfying
them or copy its narrower checks as sufficient. Do not create a second protocol.

**GM-specific safety finding:** the #270 exact-head PR CI passed (66 successful
jobs and one policy-selected skip), but the subsequent
[main push CI 47706681608](https://github.com/agent-teams-ai/get-modular/actions/runs/47706681608)
failed in [Windows Node 26 rollback packaging](https://github.com/agent-teams-ai/get-modular/actions/runs/47706681608/job/146262924057)
because the SDK legacy-provenance refusal encountered an actual process-start
failure. Identical trees and a green PR run alone are therefore not sufficient
to skip this GM-specific Windows check. Until D/#266 is diagnosed and closed,
keep the Windows Node 26 SDK-growth negative-provenance smoke on main; if it
cannot be run independently with the same accepted environment, use full main
CI. H7 must not hide this observed failure.

**Implementation:** prioritize this after D's Windows failure diagnosis and a
read-only feasibility check. It may proceed before H3/H4 because its trust
proof is independent. A read-only main job must prove all of the following
before any expensive lane can be treated as reused:

- the main commit is associated with one actual merged PR in this repo;
- the PR author/commit source and exact head/base are accepted by the
  current identity and owner policy;
- the tree of the exact candidate that PR CI tested (the GitHub synthetic
  merge candidate when that is the tested SHA) equals the resulting main
  commit tree. Bind the PR head and base SHAs separately; comparing only the
  PR head tree is insufficient when CI tested a synthetic merge tree;
- the qualifying PR used the current workflow, selector and lane-script blobs
  unchanged from its trusted base. A PR that changes CI policy or workflow
  files cannot bootstrap its own post-merge reuse;
- the latest authoritative GitHub Actions run for that PR/head/base/target
  completed before merge, has the expected workflow identity and attempt, and
  its required aggregates and complete applicable job roster succeeded;
- the exact required contexts are present on the SHA GitHub evaluated, from
  the expected Actions integration. GM currently requires
  `check (ubuntu-24.04)`, `check (macos-15)` and `check (windows-2025)`;
- review/thread and merge-route evidence is read from the actual merged PR;
  `merged=true` alone does not prove an independent approval or an authorized
  owner merge. Do not relabel owner bypass as independent approval;
- the new main commit identity is valid and fresh main smoke succeeds,
  including the Windows Node 26 SDK-growth smoke described above.
- pending, failed, cancelled, neutral, missing, stale or unexpectedly
  skipped required evidence rejects reuse; an API error, ambiguous PR,
  unknown merge mode, direct push or release event takes the full path.

While H7 is unqualified, use the existing main scoped-docs job to record
read-only post-merge provenance after its frozen install and docs check.
The observation has no workflow output or omission authority; its bounded
policy inventory includes the root scripts, lockfiles, runtime pins and
projection rules. Every main and release lane remains fresh and full. The
observer does not certify independent review, an owner merge route, new
main identity or Windows smoke.

The main workflow still runs a fresh smoke/identity check and its
always-running required aggregates. Those aggregates pass only after
the exact PR evidence and fresh main smoke both pass. Do not copy PR
status onto main, forge a success context, change required check names,
or call PR evidence a completed publication/deployment check.

Direct pushes have no associated PR proof and therefore take full main
CI. A different merge tree, squash conflict resolution, API error,
missing check or changed input also takes full CI. Keep release and
registry publication qualification separate.

**Acceptance:** one positive exact same-tree fixture; rejecting fixtures for
no/ambiguous PR, untrusted author or unauthorized merge route, head/base/
first-parent mismatch, PR-head versus tested synthetic-merge-tree mismatch,
changed workflow/selector/lane-script blob, wrong or stale `run_attempt`,
pending/failed/cancelled/neutral/skipped/missing required context, wrong
status issuer, incomplete job roster, review evidence missing where current policy requires it, unauthorized owner
bypass, or an authorized owner bypass mislabeled as independent approval,
direct push, conflicting merge, API outage,
and release/merge-group event. Preserve current branch protection and exact
required context names. Compare matched PR/main pairs before claiming savings.

### H8 — Native GitHub auto-merge (optional)

GM currently has `allow_auto_merge=false`. Native auto-merge can remove
manual handoff after all required reviews and checks succeed; it does
not reduce job count, runner queue or compute time and it must never
merge early. Do not enable it as part of this plan. If the owner later
requests it, first qualify exact-head review dismissal, branch updates,
required contexts, squash attribution and cancellation behavior, then
enable only the repository setting through its authorized owner route.
No ruleset or required-check change is implied.

### Execution order and ownership

| Order | Work | Change | Why |
| --- | --- | --- | --- |
| 0 | H1 batching, H2 eligible docs route, H6 existing concurrency | Process only; no new workflow | Immediate delivery/coordination benefit; H6 already works |
| 1 | D: diagnose the observed Windows Node 26 failure | Existing SDK issue #266 and retained failure evidence | Prevent a real post-merge failure from being hidden by CI reuse |
| 2 | Read-only CI measurement and command-closure audit | No code | Separate queue, install, build and test costs before selecting an optimization |
| 3 | H7 same-tree main proof | Existing CI workflow and focused proof tests; keep Windows SDK smoke fresh | Largest potential reduction in duplicate post-merge matrix work; based on Orchestrator #216 |
| 4 | H3 affected-lane pilot | Existing selector/tests/aggregates only | Reduce PR jobs where a complete lane-local closure is actually proven |
| 5 | H4 in-lane audit, then H5 one cache/artifact pilot only if justified | Existing lane scripts or Actions cache/artifact | Remove demonstrated repeated work; no change if no safe duplication exists |
| 6 | H8 optional owner decision | Repository setting only after qualification | Removes manual handoff, not CI execution or runner queue |

The CI owner is the sole writer for `.github/workflows/ci.yml`,
`architecture/tooling/ci-impact.mjs`, its tests, shared lane scripts
and aggregate logic. M3 A-E remain with the M3 integration owner.
Do not have two agents edit the workflow or selector concurrently.
H is an independently reversible CI track; do not mix it into the
M3 product implementation PR merely to reduce PR count. Keep the plan
in this existing roadmap/CI plan and use the same implementation PR
for H's related fixes.

### Measurement and acceptance

For every comparable run, record: push-to-required-gates elapsed time;
per-job queue (`created_at → started_at`) and execution
(`started_at → completed_at`); sum of job minutes; time to first
actionable failure; number of scheduled lanes; number of repeated
install/build steps; selected vs full-fallback lanes; superseded runs;
and exact required status outcomes.

Compare at least three naturally occurring, comparable PR/main pairs
before declaring a stable improvement. Do not create repeated full runs
solely to produce a benchmark. Queue delay and job execution are separate
metrics; runner-minute reduction does not guarantee wall-clock reduction.
Accept an optimization only when the benefit is repeatable beyond normal
run variance and no required case, platform, runtime, release or review
coverage is lost.

### Estimates and stop conditions

Estimates below are conditional, incremental handwritten P/T LOC and
engineer-days, not a commitment to implement every option:

| Point | P LOC | T LOC | Days | C/N/U | Decision |
| --- | ---: | ---: | ---: | --- | --- |
| H1 batching | 0 | 0 | 0.5 | 2/9/9 | Adopted in central #576 |
| H2 direct low-risk docs | 0-20 | 0-20 | 0.5 | 3/9/8 | Use only under live owner route |
| H3 lane selection | 200-450 | 350-700 | 3-5 | 8/8/6 | First pilot must be test-local; package source often fans out |
| H4 in-lane audit/deduplication | 0-100 | 0-100 | 0.5-1.5 | 4/9/8 | Zero LOC is valid if no duplicate exists |
| H5 store cache or artifact pilot | 75-250 | 150-350 | 1-3 | 7/8/6 | Choose cache or build artifact from measured cost, not both |
| H6 same-PR cancellation | 0 | 0 | 0 | 1/10/10 | Already implemented; preserve |
| H7 exact-tree main reuse | 200-400 | 250-500 | 3-5 | 9/9/6 | Reuse Orchestrator proof pattern; keep Windows smoke |
| H8 native auto-merge | 0 code | 0 | 0.5-1 | 3/9/8 | Owner decision; currently disabled |

Do not sum these as a required project. H3, H5 and H7 are conditional and
must be measured independently. D is first because there is a concrete main
failure. H7 follows D and must retain the Windows smoke until that failure
is closed. H3 starts with a test-only pilot; if the script/dependency closure
is too broad or uncertain, stop rather than claim lane savings. H4 may
legitimately produce no code change. Do not implement H5 if H4 removes the
repeated work or if install/build preparation is not a material cost. Do not
implement H7 if exact provenance cannot be established. Do not enable H8
without a separate owner request.

**Non-goals:** new CI provider, scheduler, workflow framework, cross-platform
cache, mutable shared `node_modules`, blanket docs path ignore, broad
concurrency cancellation, weaker assertions, longer timeouts, changed
required status names, changed branch protection, early merge, new release
registry/protocol, or automatic rollout to other repositories.
