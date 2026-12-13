---
id: ARCH-CURRENT-CONTRACT
type: architecture
status: active
owner: architecture
summary: Explains the one current pre-1.0 contract and separates public naming from immutable qualification evidence.
related:
  - ADR-0005
  - ADR-0006
  - ADR-0007
  - ADR-0009
  - ADR-0010
  - ADR-0012
  - ADR-0013
  - ADR-0014
  - ADR-0015
  - ADR-0016
  - ADR-0017
  - ADR-0018
  - ADR-0020
  - ARCH-SELF-COMPOSITION-GUIDE
  - OD-004
  - OD-005
  - OD-006
  - GM-REQ-V1
---

# Current contract

For scoped Host adoption, use the [Consumer module standard](common-assembly.md#consumer-module-standard).
It preserves the Core and Host authority boundaries defined here.

This document is the navigation and implementation guide for the current
pre-1.0 contract. It does not replace an accepted ADR or mutate immutable
qualification artifacts.

The [compiler engineer handbook](../qualification/compiler-engineer-handbook.md)
maps the seventeen diagnostic prerequisites to input evidence, partial-failure
rules and independent examples. ADR-0018 resolves its cyclic-depth gap. Other
fact-derivation gaps follow existing accepted behavior; only a behavior change
requires successor authority. The checker is not the specification.

## Current M2 authorization

The product owner accepted [ADR-0021](../decisions/0021-freeze-combined-diagnostic-generation-two-for-m2.md)
on 2026-09-06, resolving OD-005/OD-006 through one combined successor and
activating the bounded roadmap owner record. The raw/carrier and repeated-record
semantics are authorized and implemented through the shared facade in the
current source checkpoint. The [Core API guide](../../packages/core/README.md)
describes both public entries and the additive diagnostic migration.
The [ordinary successor replay](../../packages/core/tests/public/m2-successor.test.mjs),
[isolation checks](../../packages/core/tests/public/m2-isolation.test.mjs) and
[complete ordered-many results](../../packages/core/tests/public/m2-ordered-many.test.mjs)
execute the production and direct subjects. The
[packed checks](../../packages/core/tests/package/packed-root.test.mjs) exercise
an installed M2 archive with Node and the supported TypeScript modes.
These executable checks do not by themselves finish retained M2 qualification.
M1 descriptions below identify the historical component checkpoints; the current
raw and repeated-record rules are governed by ADR-0021 and the accepted
[resource outcome correction](../decisions/0022-correct-two-in-envelope-m2-resource-outcomes.md).
Earlier conditional acceptance gates for those two decisions are satisfied;
external dependency selection, custody and M3 gates remain separate. The historical ADR-0013/0014 annexes retain their original bytes and
proposed metadata; ADR-0021 is their acceptance authority.

## Current M3 implementation checkpoint

The product owner authorized M3 implementation and full end-to-end qualification
on 2026-09-07. Generated production assembly is implemented in this atomic
checkpoint. The [production generator](../../architecture/tooling/generate-core.ts)
builds the current-source direct seed, compiles the real own input, verifies
direct construction and allowlist correspondence, and independently verifies
rendered wiring before publishing it. The public barrel uses that generated
root with unchanged compiler signatures, public exports and package resolution.
The [production generation tests](../../packages/core/tests/qualification/production-generation.test.ts)
cover the build integration. The bounded retained-archive cold/recovered
construction and independently installed, read-only Linux workspace TEST profiles
were subsequently qualified in [#273](https://github.com/agent-teams-ai/get-modular/pull/273)
and [#274](https://github.com/agent-teams-ai/get-modular/pull/274).
These results preserve their original archive and environment limits.
[M3 integration #278](https://github.com/agent-teams-ai/get-modular/pull/278)
implements separate stage0/stage1 source, dependency, cache and output roots,
with independent frozen offline installs and a verified handoff. Its literal
directory migration exercises generated wiring, public behavior, stale-path
rejection and reversal. The collector reuses the existing parent-sealed 272-case
M2 Node evidence, including nine TypeScript cases and four 1000-declaration
modes. Native drivers reuse the 56 non-P500 object-subject groups, including
their full results and ordered individual calls; existing native P500 evidence covers
the remaining group. The exact ordered-many reversal and all four concurrent
object/raw start orders are mandatory in every admitted realm. Private
structural counters execute the existing archived feature functions on both
the direct and generated subjects. Their module inventories and observations
are bound to the retained archive and rechecked after collection; these are
private component observations, not public-entry telemetry.
The [final #278 record](https://github.com/agent-teams-ai/get-modular/pull/278#issuecomment-7568619575)
qualifies this bounded A/B/C/E implementation at source
`a31e3e8e8f29c957d7283989cd9ab0e4cf72a0a9`: source CI
[48386018443](https://github.com/agent-teams-ai/get-modular/actions/runs/48386018443)
and native M3 [48405964389](https://github.com/agent-teams-ai/get-modular/actions/runs/48405964389)
passed. Squash main `57e4ca6f83616492221eaa7e46ddde213d641994`
has the same source tree; its [post-merge CI 48410885781](https://github.com/agent-teams-ai/get-modular/actions/runs/48410885781)
finished with 67 successful jobs and no failed, cancelled or skipped jobs.
The completed six-job M3 run qualifies the retained generated Core archive
`sha256:c08e1cb5526647bfc78de7ab7758517af22481d2957d7e7ad60c50db820c6d63`.
These results do not close the independent Windows #266 diagnosis, unmeasured
build-cost budgets, or the publisher-to-M3 archive handoff below.

The accepted [runtime applicability decision #281](https://github.com/agent-teams-ai/get-modular/issues/281)
classifies `dense-offset-buffer` in Chromium Window, Chromium Dedicated Worker
and Electron Renderer, and foreign-realm descriptor/invocation cases in
Chromium Dedicated Worker,
as `non-applicable`, never PASS. Node and Electron main retain both obligations;
Window and Renderer retain foreign-realm execution. Complete applicable runtime
evidence is retained by the successful #278 M3 run under those exact dispositions.
The archive remains `not-claimed`; no `self-composed-qualified`, broad
conformance or `release-eligible` claim follows from this scoped evidence.
Ordinary pre-1.0 publication already operates under ADR-0044/0045. Its actual
publisher archive differs from the #278 M3 archive in the package manifest's
resolved development catalog references, so successful publication does not
promote that M3 subject. The canonical carrier correction in
[#282](https://github.com/agent-teams-ai/get-modular/pull/282) uses the actual
pinned pnpm packer, verifies the exact authored-to-published manifest transform,
and selects original registry bytes through the existing complete payload
comparison before qualification. Historical c08 archive evidence does not
qualify that newly selected archive. The later
[M3 run 48556741131](https://github.com/agent-teams-ai/get-modular/actions/runs/48556741131)
completed all six jobs at exact source
`9aed01eecab9ed4e5eacbabb4004ed5f7f290571`, using the canonical 52,202-byte Core
archive `sha256:39a20572753b73713b9af8dc52946ed14cef3554e69b489e86956b90578bf419`.
The [independent original-artifact readback](https://github.com/agent-teams-ai/get-modular/pull/282#issuecomment-7588219129)
reproduced the collector and retained the existing partial diagnostic scope,
`claim: not-claimed` and `custody: not-established`. The
[execution checkpoint](mvp-implementation-roadmap.md#completion-checkpoint-2026-12-10)
keeps actual-main/publication results separate from that exact-source
qualification. [Accepted ADR0046](../decisions/0046-admit-ordinary-0-x-retained-release-custody.md)
and the [active minimum custody plan](../plans/2026-12-10-release-custody-options.md)
own the later bounded custody work; they do not change the historical result
above. The [budget and census record](https://github.com/agent-teams-ai/get-modular/pull/283#issuecomment-7590354559)
retains the completed canonical-archive observations and their inconclusive
runtime-budget result without changing the bounded owner disposition.

Standalone `bun run governance:check` performs a fresh build after validating the
accepted implementation scope against one captured Git index. After the explicit runtime, committed peer and policy gates, `bun run check`
invokes this governance entry before the remaining build gates and shares its
completed build; its later gates still run normally. Only the fixed generated root may differ from tracked
source: governance compares its complete bytes with the fresh emission held
in the same process, then applies the existing source checks. A previous build
or a writable receipt cannot authorize that exception. This local verification
does not establish retained release custody.

## Static consumer example

The [installed-package example](../../tests/qualification/support/static-consumer-source.mjs)
and its [executable checks](../../packages/core/tests/package/static-consumer.test.mjs)
show a finite application using the M1 plan to select factories, create providers
before consumers, and pass typed, closed dependencies. The consumer owns its
factory table and capability types. The example covers optional dependencies,
ordered many-provider slots, actual profile-dependent output, and failures
before or during construction. It exercises a disposable test application and
does not claim real product adoption or add a public construction API. The separately approved
[common assembly](common-assembly.md) adds optional construction mechanics under
[ADR-0023](../decisions/0023-add-a-thin-host-owned-assembly-component-above-core.md).
Its A0-A3 delivery is additional to Core qualification; dynamic lifecycle remains
outside both components.

## Accepted contract and public naming

Get Modular has one accepted contract. Private features in `packages/core`
currently implement owned canonicalization, inert authoring contracts,
bounded diagnostic ordering and immutable plan output with its digest.
Admission now has a private synchronous object-admission stage for the accepted
cooperative invocation record and dense ordinary declaration list. It proves
batch resource bounds before allocating document snapshots, admits complete
documents independently, and streams unique schema and admission-resource
diagnostics into the caller's per-invocation collector. Failed declarations
provide no partial semantic records; an incomplete admission census cannot
prove absent identities. Accepted documents are copied and deeply frozen.
Unknown versions suppress supported-schema checks; integer-format failures
remain distinct from type failures. One iterative identity grammar precedes
identifier-byte accounting. Admission also enforces ADR-0007's additional
`many.min <= many.max` constraint: inverted definitions produce
`schema.invalid-value` with an invalid-format reason at the cardinality object,
and that declaration supplies no partial semantic records. This refinement is
stronger than JSON Schema alone and precedes binding-count validation.
Oversized provider lists retain bounded,
owned resource-only counts separately from an admitted semantic profile.
Valid selection rows survive beside invalid rows; a separate census-complete
flag prevents treating missing evidence as proof of absence.
Semantic resource checks consume these counts after establishing the relevant
selection/consumer/slot evidence; they cannot create graph edges or plan bindings.
Malformed wrapper/carrier classifications remain outside this stage's claimed
domain. Admission now exposes its owner-local typed port and pure, zero-slot
module factory; the snapshot and resource algorithms stay private.
Composition semantics now has private iterative graph algorithms for an
already bounded, resolved selected graph of wholly valid binding edges. They
compute stable SCC membership, ASCII-minimal dependency order, original
consumer-to-provider closure and the ADR-0018 residual DAG depth. Graph failures
stream into the same caller-owned collector; cycles preserve their diagnostics
and depth overflow saturates at 2049. Operation counters cover distinct
adjacency traversal and bounded ready/traversal state. These algorithms do not
establish declaration/binding prerequisites or authorize an unreachable
diagnostic from an incomplete frontier. The graph implementation has no
cross-feature entry and does not consume admission.
Private declaration and profile censuses now inspect owned, whole-schema-valid
documents, preserving identity occurrences and explicit ambiguous lookups.
Legal alternative implementations of one module remain distinct. Duplicate
capability/slot paths use positions in their identity-sorted declaration lists;
normalized candidates are deduplicated before collection. Incomplete
declaration admission withholds census-dependent absence claims, while positive
duplicates and independent profile failures continue. Selected IDs, resolved
node/root observations and selection uniqueness remain separate values; none
alone proves graph eligibility or compiler success. Private binding validation
now resolves selected consumers, their unique slots and provider occurrences.
It checks explicit binding presence, cardinality, duplicate providers,
selection, capabilities and exact compatibility independently where eligible.
Missing optional records remain failures; explicit empty rows remain bindings.
Unknown or ambiguous records never supply a chosen value. Known unselected
consumers remain inert. Only wholly valid rows contribute provider references;
one invalid reference excludes the entire row. Per-consumer frontier observations
retain unrelated valid frontiers and do not themselves authorize unreachable
diagnostics. The stage consumes owned, fully admitted inputs with unique binding
records; it does not select M2 repeated-record behavior. It retains borrowed
rows and continues independent checks after a graph-edge budget failure.

A private semantic analysis now joins these operations using a consumer-owned
input contract, without importing admission. It counts selected provider
occurrences before validation, reports graph/many limits with their fixed
prerequisites and saturated values, and builds a graph only from complete
schema-valid profile data within the edge budget. Complete valid bindings
supply its edges. Unreachable diagnostics require every selection, including
non-root rows, to resolve to its module's unique implementation and every
reached consumer to have a complete valid frontier. Unrelated errors preserve
independent positive cycles. The collector finishes after all eligible checks;
any diagnostic prevents a plan. Success contains a deeply frozen normalized
plan, with original many-provider order and deterministic roots, selections,
bindings and dependency order. Digest emission stays in the output feature.
The semantics module factory receives only its declared canonicalizer slot and
creates a fresh diagnostic collector for each invocation. Admission and analysis
share that collector; neither factory owns mutable invocation state. The driven
canonicalizer and admitted-input shapes belong to the consuming feature and
join their providers structurally. Foundation permits feature consumers to
import these contracts while keeping concrete factories and algorithm files
behind separate implementation boundaries. The compiler facade now connects
admission, analysis and output through three driven ports. The literal direct
root supplies one canonicalizer to semantics and output. Each call owns its
input synchronously before awaiting output; internal primitive failures reject
the Promise and never become diagnostic records.
The build-only own profile now aggregates six declaration handles and compiles
through direct and generated production entries into a six-node, six-binding
plan. Its allowlist keeps static declaration
and factory references outside the production closure. The private root exports
its provided port, while the public entries annotate only the accepted compiler
signature. A separate seed build now binds the qualification-only canonicalizer
to both consumer slots. The fixed-input digest changes and restores on rebinding;
the actual semantics factory reverses the accepted private detail operands while
preserving SCC order. Two isolated consumer mutants prove that calling a provider
without using its returned bytes is insufficient. Production and packed inventory
checks exclude the variant. The independent finite static witness now checks
both direct roots against their plans, resolves declaration/factory imports and
allowlist text to the same source exports, and checks the provided-port root.
Its mutations reject compatible-factory substitutions even when value and text
are changed together. The finite declaration reader requires local identity
and declaration definitions in source and matching build, rejecting forwarding
modules and borrowed aliases that could hide a different sibling factory.
The historical M1 checkpoint A tests combine this construction proof
with behavioral replacement. Generated production wiring is now implemented;
full M3 W0/W1 and retained-subject qualification remain separate gates.
Tests connect the actual admission, semantic and output implementations against
independent object diagnostic, plan and digest expectations. The public barrel
and separate direct qualification entry now execute the accepted complete
object diagnostic partitions, normalization permutations, eight mixed
cycle/depth recipes, complete P500 plan/digest and ADR-0020 coverage vectors.
These source-build checks are not a completed M1. Disposable packed-consumer
regressions also execute the same object expectations through the installed
package root. They verify Node import/require identity, closed deep imports,
conditional resolution and the four TypeScript modes with 1000 literal
declarations, using each distinct pinned build and minimum consumer compiler,
both initially TypeScript 7.0.2 under
[ADR-0038](../decisions/0038-require-typescript-7-for-current-package-qualification.md).
Negative modes assert exact diagnostic codes: removed legacy resolution options
use TS5108, while the unsupported Node16 CommonJS consumer uses TS1479.
The current schedules contain 87 M1 commands and 272 combined M2 commands after
removing ten duplicate compiler invocations; their semantic cases remain.
These tests establish the current consumer floor but do not retain publication
evidence. The aliases are development-only and do not enter Core's archive.
Closure prerequisites require every selection to resolve, including non-root
rows. Suppressed absence diagnostics from an incomplete declaration census do
not turn an unresolved selection into positive closure evidence.
Diagnostic producers still need to normalize and deduplicate their eligible
candidates before collection. Public resource regressions now cover the object
admission and semantic limits at their boundaries, including complete scaled
plans, large diagnostic streams, saturation and prerequisite suppression.
The same injected-subject cases run through production, direct and installed
package entries. Raw limits remain outside M1; private operation counters and
diagnostic-path truncation are not claimed as public observations. Final
retained qualification remains pending. The
package file list now names its runtime closure and five public declaration
files explicitly. A private archive reader validates compressed identity,
physical entry framing, checksums, canonical paths, duplicates and file content
before installation. Packed regression compares its independent byte inventory
with npm's report and the reviewed file list, then compares installed bytes
with the archive. Unsupported metadata records, links and special entries fail
closed under this finite tooling profile. Its private input budgets do not
change Core resource limits. These disposable regressions also verify the
complete accepted diagnostic types and JavaScript authoring through the public
root. Separate finite static readers now inspect every archived JavaScript
module and public declaration before installation. They follow named imports
and aliases, require owned runtime roles and direct construction, and reject
external references, extra exports, ambient declarations and private type
leakage. Declaration checks preserve signatures, readonly shapes and diagnostic
code/phase/limit associations. Independent mutations accompany both readers;
these checks do not execute candidate code or establish algorithm correctness.
The historical private Linux [retained session runner](../../tests/qualification/m1-retained-session.mjs)
now reuses the [packed consumer harness](../../tests/qualification/support/m1-packed-consumers.mjs).
It builds a fresh checkout from exact Git objects, packs once, preserves the
archive and describes its original 97 prepared cases. Its sealed old compiler
subject is not run as new evidence under the exclusive TypeScript 7 floor. The
current archive regressions use the migrated schedule above. The invoking checkout must have
the pinned dependencies installed with workspace hoisting disabled, so its
tool dependency snapshot has no link back to the workspace Core package.
The runner rejects dependency links that escape that snapshot; it does not
silently include the candidate as a tool dependency.

Its opt-in `run` command requires explicit absolute checkout, output and tool
paths and exact source/trusted commits. Before consumers it exports the seal
hash; after all observations it exports the completed journal hash. API callers
must provide and await both outside capture sinks. The separate `verify`
command requires `--seal-sha256` and `--observations-sha256` from that outside
capture, plus a fresh verification directory. It regenerates the expected
inventory and checks the preserved source, tools, archive and observations.
See the [failure and custody tests](../../packages/core/tests/package/retained-session.test.mjs)
for controlled rejection cases. These private records remain `not-claimed`;
successful execution does not supply independent model review, M2 acceptance,
M3 construction, the full runtime matrix or release authority. Final retained
qualification remains pending until its applicable review and exit gates pass.
Accepted
ADR-0009 names the one pre-1.0 public surface: `compileComposition`,
`compileCompositionJson`, `defineModule`, `required`, `optional`, `many` and
the types `CompileCompositionResult`, `ModuleDeclaration`,
`CompositionProfile`, `CompositionPlan`, `Diagnostic`, `DiagnosticCode` and
`PlanDigest`. The
accepted evidence names `compileCompositionV1` and `compileCompositionJsonV1`
remain only inside the immutable qualification artifacts, the checkers under
`architecture/checks` that validate them and the qualification harnesses under
`tests/qualification` that execute those checkers;
no production source uses a generation-suffixed name.

ADR-0010 remains proposed until it passes the repository's governed acceptance
flow. Until then, no production package may silently choose a dependency
policy. Production source uses the ADR-0009 names from its first commit; before
1.0 a breaking change replaces the current export set, raises the `0.x` minor
version and is recorded in the package changelog with the consumer migration,
as ADR-0009 requires. Production package source still requires the authority
closure described below.

## What the version labels mean

The repository contains immutable qualification material created before the
public package exists. Its paths and IDs retain historical labels such as
`requirements/module-system-v1`, `contracts/v1`, `compileCompositionV1`, and
`resource-profile-v2`. These labels identify evidence lineage and must not be
interpreted as supported application API generations.

The following are deliberately different concepts:

| Label | Meaning | Public API generation? |
| --- | --- | --- |
| `schemaVersion: 1` | Inert persisted data-format discriminator | No |
| `familyVersion: 1` | Version of the closed capability-compatibility family | No |
| `profileVersion: 2` | Revision of the measured qualification artifact | No |
| `V1` in a path or evidence ID | Immutable historical contract evidence | No |
| `V1` in a TypeScript identifier | Prohibited by accepted ADR-0009 outside immutable qualification artifacts, their checkers and the qualification harnesses | No |

Applications do not select a resource profile by filename or version. The
current qualification contract uses one effective resource policy. An older
profile remains only as immutable historical evidence and is not a second
runtime option.

## Effective resource policy

The effective profile is the flat profile recorded in
`architecture/qualification/v1/resource-profile-v2.json`, with profile ID
`get-modular/resource-profile/v1-standard`. Its filename and
`profileVersion: 2` are retained because ADR-0007 and its qualification ledger
are immutable. They do not create a negotiable profile version.

The older
`architecture/contracts/v1/resource-profile.json` is historical base evidence.
Implementations must not merge both files, choose one based on chronology, or
expose both as configuration. The effective limits are read as one closed set,
including separate declaration and profile raw-byte limits and
`jsonValueOccurrences`.

The complete repository gate runs the effective resource qualification through
`contracts:test`, which invokes the same executable proof as the separately
available unversioned command `bun run qualification:resource-profile`. The test
and evidence filenames retain their historical names for custody and
traceability.

Accepted [ADR-0020](../decisions/0020-define-diagnostic-coverage-outside-object-resource-admission.md)
narrows diagnostic coverage only outside object resource admission. Within the
JSON occurrence/string/depth envelope, complete eligible diagnostics remain
deterministic under the existing equivalence. Outside it, reject with a
truthful named saturated resource failure and no plan/digest; the selected
limit and diagnostic subset may change with enumeration. Batch value/string
failure prevents all document snapshots and resource-only profile promotion;
depth is document-local. Preserve established shallow aggregates and earlier
depth failures. The [coverage supplement and permitted-result vectors](../../architecture/qualification/object-resource-coverage/contract.json)
apply alongside the immutable profile, not as a configurable resource policy.
Public M1 API documentation and direct/generated qualification must carry this
boundary forward; component tests do not themselves finish those gates.

## Implementation boundary

```mermaid
flowchart LR
    Evidence["Immutable qualification evidence"] --> Contract["One current contract"]
    Contract --> Core["One accepted Core contract"]
    Core --> Host["Product-owned host"]
    History["V1/v2 labels"] -. historical identity only .-> Evidence
```

The semantic core owns inert declarations, complete profiles, graph semantics,
bounded diagnostics, immutable plans, and digests. Product hosts own
authorization, executable loading, readiness, generations, routing, drain,
recovery, and reconciliation. Extension Foundation owns artifact trust,
admission, signatures, isolation, updates, and plugin state.

No historical evidence label grants a second authority, runtime discovery,
container, lifecycle, plugin, or authorization behavior.

The source layout of `packages/core` MUST follow the adopted organization Feature
Module Standard v1 through the local
[profile](feature-module-standard.md): feature-owned slices under
`packages/core/src/features/*`, a private composition root, and one curated
public entry point at `src/index.ts` that exports the names fixed by accepted
ADR-0009. The production root is now `src/composition/generated/stage1.ts`;
`src/composition/stage0.ts` remains the private direct seed and qualification
root, as the guide describes. The
[self-composition implementation guide](self-composition-implementation-guide.md)
names the own feature inventory, the feature skeleton, the build topology and
the emitter contract that implementation follows.

This layout applies Clean Architecture through consumer-owned ports, SOLID
through feature ownership and narrow dependency direction, DDD through one
semantic authority for the compiler domain, and DRY through one implementation
of each accepted rule. These principles do not authorize ceremonial layers,
an extra rule engine, or a second composition authority.

## Accepted implementation clarifications

Accepted ADR-0018 closes five implementation-readiness rules without accepting
ADR-0013 as a whole or resolving OD-005 or OD-006:

1. Calculate `graphDepth` on the residual DAG formed by removing every node in
   a cyclic SCC, every self-loop node, and all incident edges from the
   positive-valid-binding graph. Do not calculate a depth for a cycle. An
   independent residual overflow still emits beside cycle diagnostics. The
   limit is 2048 nodes. On overflow, `actual` saturates at 2049.
2. For raw JSON only, validate an integer lexeme against the exact mathematical
   safe-integer domain before `Number` rounding. Thus `1`, `1.0`, and `1e0` are
   admitted, while `1.0000000000000001`, `1e-400`, and every spelling of
   negative zero produce `schema.invalid-value`. Use a bounded lexeme algorithm,
   not unbounded `BigInt`. Raw exposure still waits for the combined diagnostic
   generation 2 transaction owned by OD-005 and OD-006.
3. Define public `DiagnosticCode` exactly as `Diagnostic['code']` over emittable
   diagnostic codes. Do not publish a catalog type. Reserved canonicalization
   failure remains a rejected `Promise`, not a compiler diagnostic.
4. The trusted object graph and the outer invocation wrapper and lists of both
   entry points are cooperative Host-owned data; the raw payload becomes
   untrusted bytes after carrier admission. Within the admitted domain Core
   snapshots synchronously and retains no caller aliases.
   Resource ceilings cover Core's bounded work and retained model, excluding
   unavoidable intrinsic reflection key/descriptor allocations and arbitrary
   `Proxy` execution. They do not claim impossible heap or wall-time safety.
5. A generated `0.x` archive may publish as `not-claimed` only after M3:
   the ADR-0012 packed Node and four TypeScript/type-scale cases pass, and the
   complete M3 P0/P1, W0/W1, direct/generated independent-vector,
   static/behavioral-witness, no-fallback, cold-bootstrap and generated-only
   closure proof passes. All six runtime cases remain required for
   `runtime-conformant` or `release-eligible`; release custody remains separate.

The closed [implementation-clarification supplement](../../architecture/qualification/implementation-clarifications/contract.json)
and its sibling `cases.json` pin complete mixed-graph failure results and raw
scalar numeric-admission projections. They are fixture-only evidence, not Core
source or conformance by themselves.

## Required closure before corresponding implementation

These are small contract gates, not a reason to redesign the architecture:

1. ADR-0009 is accepted: the public barrel follows its exhaustive export map,
   and the TypeScript authoring fixtures required by ADR-0007 arrive with the
   first package.
2. Accept ADR-0010 before admitting any selected production dependency adapter.
   Until then, keep external canonicalization and scanner packages behind
   development-only qualification and use the same private ports.
3. OD-004 is resolved by accepted ADR-0012: an ESM-only root export with a
   sibling `default` condition, one exact TypeScript and JavaScript resolution
   path, and the packed Node and TypeScript cases as the publication gate of
   every archive.
4. Resolve OD-006 and accept ADR-0014 or a successor before implementing
   duplicate binding-record behavior. The existing `binding.duplicate`
   coordinate describes a duplicate provider but not two records for one
   `(implementationId, slotId)`.
5. Resolve OD-005 and accept ADR-0013 or a successor before exposing raw input.
   The proposal closes the accepted byte-carrier domain and synchronous snapshot
   behavior, including detached, shared, resizable, offset, and subclass cases.
6. Resolve ADR-0013 and ADR-0014 through one diagnostic generation 2
   transaction. ADR-0007 keeps the accepted schema enum, diagnostic catalog, and
   code rank byte-identical, so a new diagnostic code needs a successor schema,
   catalog, diagnostic contract, snapshot set, checker, and qualification
   ledger. Two separate generations would duplicate those artifacts.

The first graph slice must not invent semantics for items 4 and 5. A private
normalized-value semantic compiler checkpoint may proceed after
accepted-authority preflight while excluding repeated binding records. That
checkpoint lives in `packages/core`, admitted by accepted ADR-0015. Its private
tests may execute normalized results without a digest. Only the completed M1
compiler exposes the full object result and becomes publishable under accepted
ADR-0017 with the export map and packed evidence of ADR-0012; a partial semantic
slice is not that publication subject.
Accepted ADR-0018 extends that publication path to a generated post-M3 archive
only after its full M3 gate. The governance gate admits M1 source and keeps
blocking runtime claims and the exposure of semantics owned by OD-005 and
OD-006. Inside that
checkpoint repeated binding-record inputs stay outside the claimed domain, and
the ADR-0014 semantics may be demonstrated only in fixtures until ADR-0014 is
accepted. The completed M1 compiler exposes the
accepted object entry point of ADR-0006 and ADR-0007 and does not claim the
OD-005 carrier refinements of proposed ADR-0013 or any raw-byte admission. The
raw entrypoint, the raw-carrier adapter, raw decoding, and production
dependency adapters remain gated by their corresponding decisions; the
trusted-object adapter behind `compileComposition` is admitted by accepted
ADR-0006, ADR-0007 and ADR-0017; the package carrier and
publication are governed by accepted ADR-0012, ADR-0017 and ADR-0018.

## Historical requirement wording

GM-REQ-008 and GM-REQ-010 still read "Until OD-003 is resolved, no package may
claim ... conformance." OD-003 was resolved by accepted ADR-0005, and the
requirements document is digest-pinned in the accepted authority ledger, so the
sentence is not edited. Treat that condition as satisfied: the remaining
conformance gates are the ones ADR-0007 and this document describe.

## Toolchain

Repository manager/runtime selection follows the [runtime profiles](feature-module-standard.md#repository-runtime-profiles):
Bun is the default manager and selected development-tool runtime; Node keeps
compiler, test, packed qualification and release roles. This changes no public
package runtime contract. The profile records source-bound lock/install
qualification and any remaining obligations instead of treating configuration
as evidence.

The private Core toolchain is pinned in the repository rather than chosen per
package:

- TypeScript `7.0.2`, the npm `latest` release of 2026-07-08, is pinned exactly
  in the `pnpm-workspace.yaml` catalog and declared development-only.
- `tsconfig.base.json` extends
  `stack-toolchain/presets/typescript/node.json` and adds
  `isolatedModules`, `isolatedDeclarations`, `erasableSyntaxOnly`,
  `declaration`, `types: []`, and `skipLibCheck`. Production emit starts at
  `src/index.ts`; the separate typecheck configuration checks every source
  feature, including an unselected implementation.
- Relative imports use `.js` specifiers in source. Do not enable
  `rewriteRelativeImportExtensions`: it rewrites emitted JavaScript but leaves
  `.ts` specifiers inside emitted declaration files.
- Tests run with `node --test` and an explicit glob. Private component tests use
  `dist-test`, public tests use production `dist`, and the direct qualification
  entry uses `dist-stage0`. `architecture/tooling/build-core.ts` coordinates
  verified generation and clean production, component and qualification builds.
  `architecture/tooling/generate-core.ts` uses `tsconfig.stage0.json` as the
  production seed; `tsconfig.seed.json` remains the qualification variant seed.
  Standalone `core:typecheck` prepares verified wiring before its no-emit check.
  Full and fast gates begin with dependency-free runtime preflight, committed
  peer validation, strict runtime policy typechecking and policy tests. Full
  governance prepares verified Core wiring; `assembly:build` and the leaf
  package gates precede Foundation and the internal already-prepared typecheck.
  Standalone source-policy fixtures require `core:build` first. Production-oriented typecheck and component
  globs exclude `stage1.variant.ts`; qualification owns it. Qualification tooling
  stays outside the production source closure and package allowlist.
- The `core:typecheck`, `core:build`, and `core:test` scripts run the first
  private package and are included in `check:fast` and `check`. The
  root script list is closed: `architecture:feature-module-profile` fails with
  "must use its exact closed pnpm command chain" until the same pull request
  updates the script definitions in
  `architecture/checks/feature-module-standard-profile.mjs`. That update is
  part of the first package change, not a separate follow-up.

## Historical evidence rule

Never rename or edit accepted evidence solely to remove a historical version
label. A change to current semantics requires a successor decision, a new
ledger, and new executable evidence. Accepted ADR-0009 makes the public API
one unversioned pre-1.0 surface until a concrete requirement proves that
concurrent public generations are necessary.
