---
id: ARCH-FEATURE-MODULE-STANDARD
type: architecture
status: active
owner: architecture
summary: Maps the immutable organization Feature Module Standard v1 to Get Modular without claiming premature conformance.
related:
  - ADR-0002
  - GM-REQ-V1
  - OD-001
---

# Get Modular Feature Module Standard Profile

## Adoption

Get Modular adopts `agent-teams.feature-module-standard` `v1` from the
[organization authority](https://github.com/agent-teams-ai/.github/blob/eef92e7fd40f538b4e9ba03e01bbd4e2d23f12f2/docs/architecture/feature-module-standard/v1.md).
The immutable content identity is Git blob
`d0bfff2033faf544fe65268c1dcdfd524d093015` and SHA-256
`851653f96643cf0466b67ab22963661976b00de44840fa3144a48a8c054f95fa`.

The central document remains the sole authority for universal feature ownership,
layer responsibilities, composition, dependency mechanisms, tests, and module
extraction. This document owns only the Get Modular mapping and stricter local
rules. The machine-readable authority is
`architecture/feature-module-standard-profile.json`.

## Scope mapping

Future production modules live under `packages/*`. A module maps its production
code to `src`, feature-owned capabilities to `src/features/*`, module assembly to
`src/composition`, its curated public surface to `src/index.ts`, and non-colocated
tests to `tests`.

Get Modular is a library repository, so it has no application roots. Root
`architecture`, `docs`, and `tests` contain repository governance and
qualification tooling and are outside production-module scope. No production
package or empty feature layout is created by this adoption.

Initial package boundaries are owned by `ADR-0003`, which resolves `OD-001`.
`ADR-0029` adds the optional candidate-only lifecycle kernel module and retains
G1 public qualification and npm namespace verification as release gates.
`ADR-0030` adds the optional public resource scope module and `ADR-0033` the
optional public conformance module, and `ADR-0034` the optional public observation module.

## Local extensions

- TypeScript declarations, deterministic compilation, immutable plans, and
  closed dependency objects follow `GM-REQ-V1`.
- Package identity and physical topology follow `ADR-0003` and cannot be inferred
  by a generator.
- Repository dependencies follow the exact pnpm and development-only rules in
  `architecture/foundation/dependency-declarations.yaml`.
- Engineering Foundation and Docs Protocol remain development tooling. Their
  runtime or types cannot enter a public package surface.
- Internal self-composition follows accepted ADR-0008; the
  [self-composition implementation guide](self-composition-implementation-guide.md)
  owns its implementation mapping. Every edge of the own graph uses the
  standard's second mechanism, a consumer-owned port whose provider is selected
  by module composition through the own profile; the plan-then-apply emitter
  is the form that composition takes, not a separate mechanism. Fixed library
  imports inside a feature, such as diagnostics and graph helpers, use the first
  mechanism. The third mechanism, a runtime activation plan, is not used inside
  the Core. The build-only directory `packages/*/self-composition` holds the
  own profile, the allowlist, the emitter and the qualification entries beside
  the build configuration, outside the mapped `sourceRoot`; the direct stage0
  root lives at `packages/*/src/composition/stage0.ts` until generated stage1
  replaces it in M3. This extension concerns Core alone; it creates no edge to
  the separate lifecycle kernel package.
- The lifecycle kernel has one feature for local generation/lease policy, a
  thin `src/composition/root.ts` package factory, and a curated root export.
  Its local bookkeeping identities are not product generation IDs or Host
  cleanup resources. Runtime dependencies and Core/Assembly imports are absent.
- The resource scope package has one feature for ordered cooperative cleanup, a
  thin `src/composition/root.ts` seam and a curated root export. It has no
  runtime dependency, imports neither Core, Assembly nor a builtin, and Core
  and Assembly do not import it. Its Assembly integration tests live in root
  `tests/resources` because a leaf package declares no workspace dependency except
  declared peers (ADR-0033).
- The conformance package has four features (errors, harness, suites and
  handles), a thin `src/composition/root.ts` seam and a curated root export. It
  is development tooling for module authors and contract owners. Its only
  packages are the Core, Assembly and resources peers, imported by root name,
  and it imports no builtin. Its tests live in the package. Get Modular's own
  qualification stays in `tests/qualification`.
- The observation package has the features errors, delivery, store and testing,
  thin `src/composition/root.ts` and `src/composition/testing.ts` seams, the curated
  root export `src/index.ts` and a second curated surface `src/testing.ts` for
  `./testing`, the `testing` public module surface of FMS v1. Its only package is
  the resources peer, imported by root name, and it imports no builtin. Its
  Assembly integration tests live in root `tests/observation`.
- No deviation from organization `v1` is declared.

## Enforcement

`bun run architecture:feature-module-profile` verifies the pinned standard,
repository mapping, local authorities, navigation, gate wiring, and explicit
qualification states. `bun run governance:check` uses the same repository-wide
production-artifact inventory. It always rejects production artifacts outside
`packages`. Accepted ADR-0015 admits source only inside a package identity
accepted by ADR-0003, ADR-0023, the bounded ADR-0029 successor, ADR-0030, ADR-0033 or ADR-0034 and, on its
own, only while that manifest is
`private: true` and declares no publication field. Accepted ADR-0017 supersedes
those two conditions and blocks publication surfaces only while an open
decision listed under `publicationBlockers` in the traceability catalog remains
active, which is currently none. The accepted identities, the location below
`packages/`, the accepted carrier prohibitions of ADR-0012 and the rejection of
a manifest nested below a package root all hold regardless. `runtime-conformant` claims remain blocked
while any open decision is active. `source-admitted` and
`structural-conformant` describe source custody and may proceed without claiming
unresolved runtime semantics. Both commands run through the complete repository
gate, and profile binding also runs in the fast gate.

## Source admission

With an empty production-artifact inventory, the profile must remain
`pre-production`; governance and qualification tooling do not count as
production. The first production package must atomically:

- keep every production artifact below `packages`;
- change the admission state to `source-admitted`;
- enable Engineering Foundation's `architecture.source-dependencies`
  capability at `architecture/foundation/source-dependencies.yaml`; and
- execute the pinned `@agent-teams/engineering-foundation` `4.4.0` command
  through `node architecture/tooling/runtime/command.ts tool agent-teams-foundation check`
  in both the complete and fast gates.

The current tooling pins Foundation `4.4.0`, Feature Module Standard `0.4.12`,
Stack Toolchain `0.1.1` and Docs Protocol `0.6.6` as exact registry development
dependencies. Foundation 4.4.0 supplies the opt-in declarative CI workflow
capability; its cadence declaration remains consumer-owned. The earlier
Foundation 4.2.5/FMS 0.4.12 diagnostic cohort retains its original archive identity
and source-bound consumer qualification in the
[published diagnostic cohort](../qualification/native-typescript-tooling.md#published-diagnostic-cohort-2026-12-10).
The FMS
package update does not change this repository's adopted FMS v1 authority.
SDK growth admission remains
explicitly pending: the active public-API capability retains schema v1 until a
trusted external authority binds the PR base and candidate to authenticated
released Core and Assembly artifacts. Local qualification records cannot
activate that route. The published
`quality.source-coverage` route uses the existing production profile and source
policy through quality v5's neutral topology: `quality:coverage:scope` runs in the fast gate and `lint:typed` runs in
the complete gate. Suppression governance covers Core, Assembly, lifecycle kernel, resources, conformance and observation source with
no waivers. Activation does not claim that existing source passes typed lint
or establish structural or runtime conformance. Docs retains its portable
workflow without a managed adapter or cohort binding.

The earlier native Foundation 1.10.0 binding followed the retained 1.7.4 and
1.7.2 records. Those archive, compiler and CLI observations remain historical
evidence under their original identities. The current Foundation 4.4.0 binding
keeps the immutable Feature Module Standard authority and the separately reviewed
Consumer Module Standard chain. Neither publication nor a tooling pin confers
SDK authority or completes composition qualification.
SDK status stays pending, activation stays on hold and release eligibility stays
false.

The current tooling selects the published Foundation 4.4.0 and FMS
0.4.12 archives while retaining Stack Toolchain 0.1.1 and Docs Protocol 0.6.6.
FMS declares its optional `^1.8.0 || ^2.0.0 || ^3.0.0 || ^4.0.0` Foundation peer;
the immutable FMS v1 adoption and selected v1.1 identities remain unchanged.
Stack Toolchain owns the generic stack
command and preset surface; Foundation retains source policy, quality and
workflow semantics. Consumer profiles own applicability and exact command roles.
The source-graph correction keeps ordinary import/export declarations with
inline `type` specifiers in runtime mode; declaration-level `import type` and
`export type` remain type-only. The
[retained selected-flat source receipt](../../tests/qualification/consumer-fixtures/growth/source-evidence/2026-10-21/observations.json)
qualifies its original published package pair and source subjects. It does not
qualify the later Bun runtime migration or the current repository head. The
selected successors and both current manager profiles were qualified at
`9aed01eecab9ed4e5eacbabb4004ed5f7f290571` in
[#282](https://github.com/agent-teams-ai/get-modular/pull/282). The published
cohort record separates that source evidence from each later actual-main and
publisher result.

Quality v5 keeps all seven production compiler projects in
`toolchain.config.json`. The public FMS `quality-topology` mapper produces
`architecture/foundation/quality-source-topology.json`; its `derivedFrom`
entries bind the actual FMS profile and quality profile bytes. The existing
required profile checker verifies the projection, and standalone Foundation
quality rejects stale input bindings independently. Regenerate explicitly with
`node architecture/tooling/quality-topology.ts --write` after reviewing either
input. Generation does not replace the FMS architecture gate or create another
source classifier. The single 900000 ms invocation budget and each tool's
120000 ms child cap remain unchanged. CI job ceilings also cover installation
and preceding checks. The bounded
[Windows Node 24 packaging correction](../plans/2026-12-10-release-custody-options.md#windows-node24-packaging-envelope-correction-2026-12-12)
gives only that job 20 minutes; the other profile/lane ceilings are unchanged.
The preceding 4.2.4 preparation's complete invocation passed locally for both
isolated manager profiles; the
[preparation record](../qualification/native-typescript-tooling.md#local-preparation-evidence)
binds those durations and all seven projects. The
[published diagnostic cohort](../qualification/native-typescript-tooling.md#published-diagnostic-cohort-2026-12-10)
records the current archive identities and its separate consumer qualification.

The current `check:changed` script calls the published Foundation
`agent-workflow check-changed` successor with repository-agent-workflow policy
schema v2. The repository scope requires lint, typecheck, tests, standards and
architecture facets; its declared `repository` check runs the complete `check`
script. The legacy `changedChecks` code/docs mappings remain for the separately
tested `agent-workflow changed` command; they do not describe the successor's
coverage plan.

The legacy full-scan list groups Core metadata under `packages/core` to retain
all six previous metadata triggers within the 64-entry policy limit. Every
Core descendant, including its documentation, now selects fast-full escalation.

The successor emits report schema v2 with explicit planned checks, per-path
coverage and input custody. When a selected check passes but mutable input
binding is unverified, its outcome is `feedback-only`, with reason
`mutable-input-binding-unverified`. Editing feedback does not prove exclusive
input custody, complete CI qualification or release authority. `bun run check`
remains the complete required gate. This route stays inside the existing
development-tooling boundary; it adds no production composition node or
consumer adoption scope.

### Repository runtime profiles

Bun 1.4.3 is the default package manager and runtime for the explicitly listed
repository checks, Foundation and Docs CLIs. Nested package-script dispatch uses
`architecture/tooling/runtime/command.ts`; its finite tool-role policy selects
Bun for Foundation and Docs. Stack Toolchain 0.1.1 is the explicit Node CLI
exception in both profiles: its published archive uses Node loader behavior,
and the controller validates the supported physical Node runtime before launch.
Literal Node commands keep `node:test`, native TypeScript controls,
Core generation/build qualification, packed consumers and release tooling on
Node. No production package depends on these development tools.

`contracts:test` keeps its 16 Node test files and runs the closed raw-invocation
corpus separately with the standard `spec` reporter directed to stderr. This
diagnostic channel retains all 92 observation records verbatim; the other 15
files keep normal stdout reporting. The two invocations are joined by `&&`, so
failure stops the gate. The existing 4 MiB capture limit applies independently
to stdout and stderr and still fails closed. Changes to the corpus or reporting
must pass the same limits. This finite reporting choice adds no qualification,
custody or release authority.

The root `workspaces` packages/catalog are a checked projection of
`pnpm-workspace.yaml`. The latter and `pnpm-lock.yaml` remain the Node rollback
authority. Before installing, the pinned Bun parses YAML natively and rejects a
mismatched root projection. Both managers use genuine frozen lockfiles and disable
dependency lifecycle scripts. Bun uses its explicit isolated linker; existing
unknown or opposite-manager trees are rejected. `trustedDependencies: []` removes Bun's implicit
allowlist. User-script hooks remain enabled and are checked separately from
installation hooks by the compiler-floor regression.

Run `node architecture/tooling/runtime/dev.ts install` for the default profile.
Create Node rollback only from a clean committed checkout with
`node architecture/tooling/runtime/dev.ts prepare-node /absolute/new/path`.
This clones the exact source into a new external directory and projects only
`package.json` and the two manager policies. In that directory, use
`dev.ts install`, `dev.ts run check` and `dev.ts verify` through their full path
`architecture/tooling/runtime/dev.ts`. The marker is routing metadata, not
qualification evidence. Verification independently recomputes the three
projections from Git and checks all other tracked bytes against the same head.
A shared `node_modules`, an unknown profile or projection drift fails closed.

The Host authenticates the original index objects before admitting those three
source-derived working representations. Other authority reads retain strict
index-to-file equality. Full verification checks the index and working files in
two passes without restoring or writing source files. These manager projections
belong to the existing development Host and add no production module boundary.

`lockfile:peers:check` always executes the real pinned pnpm manager. The Bun
profile creates an isolated manifest-only root for this lock-only graph check;
it never interprets a Bun installation as pnpm evidence. pnpm itself is a declared
catalog development dependency, so installed dispatch runs its exact CLI with
Node and preserves argv on Windows. Initial Node installation uses only the
provisioned pinned manager and a finite argument list.

The native OS matrix keeps its required aggregate names and complete obligation
inventory. The three macOS result aggregates run their Bash/jq admission on
Ubuntu; their native lane dependencies retain macOS runners and must all succeed.
Default lanes install Bun; Node 24 compatibility and Node 26 rollback
lanes each have a separate projected checkout and installation. The public
installed-archive lane stays Node. M3 also stays Node: its trusted runner
requires a clean exact-SHA source tree and scans the actual `.pnpm` compiler/parser
closure, so it uses the explicit `dev.ts install-node-qualification` command in
a fresh checkout. Only that frozen installation passes the command-local
pnpm `--pm-on-fail=ignore` manager-selection option; it preserves the original Bun source metadata
and the existing custody checks. M3's three `node-24-*` rows run the exact
`.node-compat-version` pin (24.21.0), while pack, native and collect controllers
run `.node-version` (26.11.1). Each controller compares its working pin bytes
with the exact dispatched Git source and requires that actual runtime; the
Node 24 packed-consumer guards remain unchanged. This is a Node execution/retained-pnpm graph
qualification route, separate from the projected rollback profile.
The M3 pack job selects the hosted Ubuntu 22.04 construction environment and
records its actual image identity in `pack-host.json`. The existing runtime rows
keep their own platforms. Construction still requires fresh user, mount, network
and PID namespaces, a live loopback positive control, network denial and actual
read-only write rejection. The job changes no host protection and has no fallback
when those controls fail. The [current qualification record](../qualification/native-typescript-tooling.md#closed-construction-host-correction-2026-12-06)
retains the failed Ubuntu 24.04 attempt and the remaining execution gate.
CI must prove all routes on the candidate
head; configuration alone records no successful run.

Dependency security maintenance uses the same owner PR route. As of 2026-11-23,
[GitHub supports Bun version updates but not Bun security updates](https://docs.github.com/en/code-security/reference/supply-chain-security/supported-ecosystems-and-repositories).
The retained pnpm lockfile does not make automatic security updates work for
the Bun-managed root. For an alert or reported advisory, select a supported
upstream fix, update the YAML catalog and its root projection together, and
regenerate both locks with their pinned managers in separate manager roots.
Validate actual frozen Bun and projected Node/pnpm installations, the affected
consumer command and the unchanged required checks before the owner merge.
Keep the organization security settings and update owner unchanged. This manual
route does not certify automatic security PR generation or remote alert closure;
those require their own observed outcome. The
[bounded documentation-parser update](../qualification/dependency-security-2026-11.md)
records the support limit and the independent installation checks.

This is a fixed development-tooling relationship inside `repository.development`,
not an independently assembled capability. It creates no Core/Assembly graph
node and has no generation/resource lifetime needing the lifecycle kernel.
Shared-first review retains generic command/quality/workflow semantics in
Engineering Foundation's public CLIs, with process mechanism owned by the existing
runtime/toolchain providers. The consumer owns only its finite script roles,
version pins, install projection and CI selection (about 350 handwritten lines).
A possible shared runtime-role facade would belong to Foundation's process-execution
owner (roughly 30-50 lines), with consumer script tables and pins depending on that
port. It would add another dependency without a new invariant: generic workflow
and quality behavior already use Foundation's public CLIs, and the process
primitive is supplied by the runtime. Host install projections and version
policy remain local. Copying Foundation's complete Host runtime would duplicate
policy and lifecycle ownership. No broad reusable runtime SPI is claimed.

The current Consumer Module Standard review pins exact source checkpoint
`16d096d23d4a0232c4eab46520d42153baa4e338`, blob
`12ccc2fa8a6f267d1008bc6fec64a055923d7f78`, with full-document SHA-256
`ef5044eef1da7a01f3ca40323cd17d9f2597fc22b5abb905c7c77e5318b408d7`.
Its two-hunk delta from reviewed `c25a498e` clarifies existing subscription
acquisition custody and links the strict TypeScript example runner. Acquire
subscriptions through `resources.setup` when provider callbacks can close the
scope before returning a disposer; `use` transfers an already-held resource.
This source checkpoint does not establish a release or product adoption.

The preceding preparation-envelope review retains its one-hunk, six-addition
delta from `49f09f51`. Module entries and borrowed inputs share the
selected-entry ceiling; module entries and group nodes separately share the
module-tree ceiling. The combined entry check precedes metadata collection and
profile completion. Valid boundary cases and the composition contract remain
unchanged.

The preceding native Effect successor still records ADR-0043's optional native
construction over shared inert Assembly preparation. Ordinary Promise authoring,
execution and ownership remain unchanged. Native Layers keep their own resource
and error contract, while the application owns the work using roots.

The accepted ADR-0041 authoring successor remains intact: complete own,
transitive, unused and private-child descriptor unions;
one separate `CapabilitiesOf` base for each imported union plus own descriptors;
matching source lists and compiled exact key, value and compatibility-token
parity. Separate bases retain unused value/revision conflict rejection at a
feature or team before Host selection. An upward edge names the ancestor's
descriptor, and custom maps keep their complete interface until a separate
compatibility proof. The Host continues to compose complete public parent maps.
This uses existing TypeScript and Assembly types and adds no runtime mechanism.

The prior P0, 300e, Bun, drain, descriptor-union, native Effect, preparation and selected-flat
reviews and complete snapshots remain authenticated, including their accepted
ADR and dated measurement bytes.
The historical raw delta from upstream descriptor-union source `b70ba393` to
`b2fec1fa` remains five Bun verification command substitutions. The historical
native successor is retained as five hunks, 52 additions and eight
removals. Changed current growth
source identities require fresh qualification; old timings do not qualify the
successor. SDK growth does not adopt Effect and stays fixed development tooling, pending with activation
HOLD and the same four external authority/custody blockers. The full review and
retained deltas are bound by
`architecture/sdk-growth/evidence/consumer-module-standard.json` and its
rejecting tests; no production adoption or SDK authority is inferred.

The preceding Foundation 3 tool cohort was published and reconciled. Foundation 3.0.0, FMS
0.3.0, Stack Toolchain 0.1.1 and Docs Protocol 0.6.6 were published by successful
[release run 40187728694, attempt 1](https://github.com/agent-teams-ai/engineering-foundation/actions/runs/40187728694/attempts/1)
from exact source `23b5a885ba46a2b43b5715ce82db28fcf04f2175`.
Its archive identities and consumer observations remain in the
[historical Foundation 3 checkpoint](../qualification/native-typescript-tooling.md#published-foundation-3-checkpoint-2026-10-25).
The earlier Foundation 2.0.1/FMS 0.2.1 release run 39511720000 from source
`1218dbb53369d3beb3ee5b1b7544c261bf93136c`, and Docs 0.6.3 from
`4ca4ad30b1efc5e3b43a2c012348ea8afea21864`, remain dated history in the
[published tooling checkpoint](../qualification/native-typescript-tooling.md#published-tooling-checkpoint-2026-10-21).
Those upstream receipts do not qualify the current Get Modular checkout.

For that preceding cohort, both real locks existed. Pinned pnpm 11.20.0 generated its strict lock and
passed frozen strict lock-only admission; Bun 1.4.3 generated `bun.lock` and
passed a frozen dry run. The root workspaces/catalog projection was preserved.
Those are historical lock-admission observations only. The Foundation 4
preparation now has freshly generated locks and successful frozen isolated
Linux installs, with complete quality and ordinary Foundation consumer results
in the [current preparation record](../qualification/native-typescript-tooling.md#local-preparation-evidence).
The complete manager/compiler-hook regressions, six-role OS/profile matrix,
M3 and packed qualification subsequently executed on the exact #282 candidate,
as recorded in the
[published diagnostic cohort](../qualification/native-typescript-tooling.md#published-diagnostic-cohort-2026-12-10).
Earlier Foundation 1.10.0 observations do not prove this cutover.

Retained Node tooling qualification used Node 26.11.1 by default, with Node
24.21.0 compatibility. Its root/tooling policy remains
`>=24.21.0 <25 || >=26.10.0 <27`; the public library policy keeps its Node 24.18.0
floor. Node 25, Node 26 below 26.10.0, Node 27 and malformed versions remain
rejected by the existing dependency-free version mechanism.

`runtime:preflight` is exactly `node architecture/checks/node-version.mjs` and
requires no installed repository dependencies. `precheck:changed` first runs
that guard, then reads the compiler metadata before loading Foundation. The
`quality:coverage:scope` and `lint:typed` commands run the same compiler guard
through their user-script hooks, before the wrapped public CLI commands. The isolated pnpm route explicitly
enables user-script pre/post hooks in `.npmrc`; installation scripts remain
disabled. Normal `bun run` commands and the isolated Node/pnpm route execute those hooks;
the regression also invokes the CI lane runner and a nested package script. This is not a guard for arbitrary direct CLI calls
or commands that deliberately disable hooks.
Both full and fast gates explicitly execute
`lockfile:peers:check`, `runtime:policy:typecheck` and `runtime:policy:test`
after preflight and before preparation. The peer gate validates the committed
graph with the real `pnpm peers check --lockfile-only` in an isolated Node manager root; strict frozen installation alone
does not replace it. The policy compiler gate uses the pinned TypeScript 7.0.2
compiler and the existing strict NodeNext configuration, including
`erasableSyntaxOnly`, `noUncheckedIndexedAccess` and
`exactOptionalPropertyTypes`. Native Node type stripping does not replace that
gate.

The retained Node 26.11.1 and Node 24.21.0 compatibility CI routes each used six independent
lanes on Ubuntu, macOS and Windows, including strict frozen installation,
committed peer validation, the complete gate union and tracked workspace
integrity. The governance lane explicitly executes policy typechecking and
tests. The existing installed public archive compatibility lane remains
separate. The retained Docs Protocol `0.6.3` checkpoint declared
Node `^24.18.0 || ^26.0.0`; `0.6.0` excludes Node 26.
The `portable-v1` profile and schema remain unchanged. The Node 24.21.0 and
Node 26.10.0 root routes, with the exact Docs `0.6.2` closure, strict frozen
installations under pnpm 11.20.0, Foundation and Docs checks and the complete
mandatory gates, were qualified by genuine CI on all three operating systems in
PR #149 (merge `557b713`). That historical Docs 0.6.2 closure is not evidence for
the current cohort. Default Bun lanes on the Node 26.11.1 controller, projected
Node 24.21.0 compatibility and projected Node 26.11.1 rollback must all pass
exact-head CI before merge. Source `9aed01eecab9ed4e5eacbabb4004ed5f7f290571`
passed all nine OS/profile aggregates. The private lock-fixture correction and
its actual-main follow-up are recorded in
[#283](https://github.com/agent-teams-ai/get-modular/pull/283). This mapping and
repository gate declare no managed cohort binding, installer authorization,
production qualification of a product or release eligibility.

`bun run quality:critical:test` runs the existing source dependency and quality
activation entries through `agent-teams-node-test`. Its consumer checker binds
the complete selected file command and the SHA-256 of the reviewed required
identity contract. Fast and full gates execute this route; other tests retain
their existing Node runners. The consumer inventory has no OS exceptions.
Disposable regressions reject missing identities, skip, todo, late failure,
removed selected files and changed contracts, and exercise an exact Windows-only
fixture exception on POSIX.

| Installed mechanism | Applicability and enforcement | Command |
| --- | --- | --- |
| Root runtime and committed peers | Dependency-free preflight; explicit strict policy typecheck and tests in full/fast gates; committed peer validation after frozen installation | `bun run runtime:preflight`, `bun run lockfile:peers:check`, `bun run runtime:policy:typecheck`, `bun run runtime:policy:test` |
| Source dependencies v3 | Root development tooling, Core, Assembly, lifecycle kernel, resources, conformance and observation; preserve declared roots, generated output and dependency budgets | `bun run foundation:check` |
| Source coverage and typed quality | All declared compiler projects; missing inputs fail; the default unknown assertion bridge gate remains active with no admissions | `bun run quality:coverage:scope`, `bun run lint:typed` |
| Suppression governance | All six production source roots, no waivers | `bun run foundation:check` |
| Required Node execution | Fourteen critical identities in three existing files; complete selected file list is bound | `bun run quality:critical:test` |
| Documentation, decisions, workflow and dependency declarations | Existing installed profiles and repository routes remain active | `bun run foundation:check`, `bun run docs:protocol:check` |
| Public API compatibility | Existing v1 profiles and released baselines; baseline mutation guard retained | `bun run foundation:check`, `bun run release-owned-files:check` |
| SDK growth authority | Current installed verifier and disposable qualification; activation remains pending without external authority | `bun run sdk-growth:check` |
| JSON schema release evolution and executable specifications | No installed release profile/catalog adopted; current immutable contracts use their existing owner gates | `bun run contracts:check`, `bun run governance:check` |
| Protobuf, property testing and repository security capabilities | No adopted capability profiles; no protobuf production root or property-testing toolchain is declared | Review `foundation.config.yaml` and `package.json` |
| Scaffolding, local mode and native managed processes | No requested scaffold owner, native boundary or managed adapter; registry mode remains required | `bun run foundation:assert-registry` |

The gate resolves the checked-in `foundation:check` script to that actual
Foundation command, so replacing the script with a successful no-op cannot
admit source. Foundation remains the sole source classifier and dependency
policy engine; Get Modular does not parse imports or implement a second source
dependency checker.

`source-admitted` means only that production location and source-dependency
policy are enforced. It is not structural or runtime conformance.

## Qualification states

Adoption fixes the rules but does not prove a production module follows them.
Qualification records therefore use distinct, ordered states:

- `source-admitted` binds evidence to an existing subject below `packages`;
- `structural-conformant` additionally requires a related source-admission
  claim, positive and negative structural evidence, and an accepted reciprocal
  promotion decision; and
- `runtime-conformant` additionally requires a related structural claim for
  the same subject, packed-artifact runtime evidence, and an accepted reciprocal
  promotion decision.

Every claim names its production subject and carries closed evidence identities
with exactly `path` and `digest`. Each digest is lowercase
`sha256:<64hex>` over the file's exact bytes. Evidence must be a regular
checked-in repository file; symlinks, missing files, paths outside the
repository, and digest drift fail closed.

Structural and runtime claims name the same-subject prerequisite claim in
`related`. Their accepted reciprocal promotion ADR must name the qualification
record and contain the exact sentence
``The exact qualification document bytes for `QUAL-...` at
`docs/qualification/...md` are anchored as `sha256:<64hex>`.`` using the
claim document's actual path and byte digest. This is deliberately one-way: the
claim names its promotion ADR but does not hash it, avoiding circular custody.
Anchoring the claim bytes also binds its subject, prerequisite relationship,
and evidence digests. A `reviewed` record is evidence or analysis only and
makes no admission or conformance claim.

The materialized private features in `packages/core` are `source-admitted`.
Structural conformance and runtime conformance remain independently
`not-claimed`. The Foundation policy enumerates materialized files and their
allowed entrypoints; its executable fixtures in
`tests/source-dependencies.test.mjs` cover source ownership, dependency edges,
cycles and rejected undeclared layers. They do not establish complete Core
structural conformance. Structural evidence cannot stand in for packed runtime
execution, and packed runtime execution cannot bypass source admission or
structural qualification.

## Optional common assembly delivery

The [Consumer module standard](common-assembly.md#consumer-module-standard) defines
scoped consumer wiring adoption; this repository profile does not certify consumers.

[Common assembly](common-assembly.md) defines the separate A0-A3 route and
acceptance checks admitted by [ADR-0023](../decisions/0023-add-a-thin-host-owned-assembly-component-above-core.md).
Core callable surfaces and historical qualification remain unchanged. Assembly
is a separate construction feature; Host retains permissions and lifecycle.
