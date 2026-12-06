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
- Central #576 is merged. Central #578 proposes clarifying low-risk
  documentation delivery; it is not a prerequisite for this plan.
  The existing central guide permits direct documentation delivery only
  when the assigned route and live repository rules permit it.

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
[47706681608](https://github.com/agent-teams-ai/get-modular/actions/runs/47706681608),
was still queued at this observation. Do not infer that a build cache
alone will solve runner queueing.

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

**Acceptance:** one authoritative PR per workstream; every dependent patch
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

**Implementation sequence:**

1. Derive a bounded input map for the six existing lanes from the current
   workflow script lists, package/workspace manifests, the accepted
   source-dependency record, lockfiles, toolchain pins, generated-source
   inputs and tests. Do not infer a new dependency graph from filenames
   alone or build a generic graph engine.
2. Map a leaf package change to its own lane and all proven downstream
   consumers. Map shared Core, root scripts, package manager, lockfile,
   toolchain, source-boundary, governance, selector or workflow changes
   to every affected lane; use full when closure is uncertain.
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
job-roster change; complete full fallback. First pilot only a leaf
package with a small, independently understood dependency closure.

### H4 — Remove repeated work inside each lane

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
[CI/CD guide](https://github.com/agent-teams-ai/.github/blob/cbced1d71bf97496aa663212c7bf0bd294816bc1/docs/ci-cd-practices.md#what-pays-off)
already describes a same-tree proof route; GM has not qualified that
route in its local workflow.

**Implementation:** add this only after H3/H4 and only if duplicated
post-merge work is a material cost. A read-only main job must prove all
of the following before any expensive lane can be treated as reused:

- the main commit is associated with one actual merged PR in this repo;
- the PR author/commit source and exact head/base are accepted by the
  current identity and owner policy;
- the PR head tree exactly equals the resulting main commit tree;
  a matching subset of files is insufficient;
- the exact PR run attempt used the current workflow/selector version,
  correct Actions integration and complete authoritative job roster;
- every required PR aggregate and applicable selected lane succeeded;
  pending, failed, cancelled, missing, skipped or stale evidence rejects;
- required review/thread and merge rules were satisfied at the actual
  merge; no unresolved conflict-resolution or extra post-merge edits;
- API unavailability, unfamiliar merge mode, multiple/ambiguous PRs,
  release event or changed workflow takes the full path.

The main workflow still runs a fresh smoke/identity check and its
always-running required aggregates. Those aggregates pass only after
the exact PR evidence and fresh main smoke both pass. Do not copy PR
status onto main, forge a success context, change required check names,
or call PR evidence a completed publication/deployment check.

Direct pushes have no associated PR proof and therefore take full main
CI. A different merge tree, squash conflict resolution, API error,
missing check or changed input also takes full CI. Keep release and
registry publication qualification separate.

**Acceptance:** positive same-tree fixture, and rejecting fixtures for
different tree, direct push, conflicting merge, stale/failed/cancelled PR
run, wrong status issuer, API outage and missing aggregate. Preserve
the current branch protection and exact required context names. Compare
matched PR/main pairs before claiming a saving.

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
| 0 | H1 batching, H2 eligible docs route, H6 existing concurrency | Process only; no new workflow | Immediate delivery improvement; H6 needs no code |
| 1 | Read-only measurement | No code | Confirm queue vs execution vs repeated preparation |
| 2 | H3 affected-lane pilot | Existing selector/tests/aggregates only | Highest likely wall-clock benefit given macOS queue sample |
| 3 | H4 in-lane duplicate removal | Existing lane scripts and focused tests | Lower runner-minutes without cross-job trust transfer |
| 4 | H7 exact-tree post-merge proof | Existing CI workflow and proof tests | Avoid duplicate PR/main matrix when exact evidence permits |
| 5 | H5 artifact pilot, only if still justified | Existing artifact actions and one manifest | More trust/maintenance cost; use only for demonstrated repeated outputs |
| 6 | H8 optional owner decision | Repository setting only after qualification | Removes manual delay, not CI execution |

The CI owner is the sole writer for `.github/workflows/ci.yml`,
`architecture/tooling/ci-impact.mjs`, its tests, shared lane scripts
and aggregate logic. M3 A-E remain with the M3 integration owner.
Do not have two agents edit the workflow or selector concurrently.
H is an independently rollbackable CI track; do not mix it into the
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
| H3 lane selection | 150-350 | 250-500 | 2-4 | 7/8/6 | First conditional code optimization |
| H4 in-lane deduplication | 50-150 | 100-200 | 1-2 | 4/9/8 | After command/timing proof |
| H5 artifact reuse | 100-250 | 150-300 | 1-3 | 7/8/5 | Only if repeated cross-job output is proven |
| H6 same-PR cancellation | 0 | 0 | 0 | 1/10/10 | Already implemented; preserve |
| H7 exact-tree main reuse | 150-300 | 200-400 | 2-4 | 8/9/5 | Conditional on full provenance proof |
| H8 native auto-merge | 0 code | 0 | 0.5-1 | 3/9/8 | Owner decision; currently disabled |

Do not sum these as a required project. H3, H5 and H7 are alternatives/
complements whose benefit must be measured. Start with H3; if the safe
dependency closure is too expensive or uncertain, stop and prefer H4.
Do not implement H5 if H4 removes the repeated work. Do not implement
H7 if PR/main duplication is not a material cost or the exact proof
cannot be established. Do not enable H8 without a separate owner request.

**Non-goals:** new CI provider, scheduler, workflow framework, cross-platform
cache, mutable shared `node_modules`, blanket docs path ignore, broad
concurrency cancellation, weaker assertions, longer timeouts, changed
required status names, changed branch protection, early merge, new release
registry/protocol, or automatic rollout to other repositories.

