# 02. Validate declared resource requirements before construction

**Status:** proposed execution guarantee; this research update implements and
accepts no public API. Preserve accepted ADR-0031 until an explicit successor.
**Current source review:** Get Modular
`9ead0ae89e8907486f75cf55c8da532fbb235db3`, 2026-12-11 (Europe/Kiev).
**Historical baseline:** `5fb83478dd7b95216be92c4d3077eddf2774eef8`.
**Admission:** a bounded candidate with the declaration-only experiment below, not a
prerequisite for ordinary 0.x delivery or the separate minimum F custody work.

## Problem and exact guarantee

At the reviewed source, Core/Assembly are 0.8.0, Resources is 0.2.3,
Conformance is 0.5.3 and the optional Effect integration is 0.1.2.
`RunOptions.scope` is still optional and opaque. `scoped` authenticates it
only when its particular factory is invoked. In the previously executed source
probe, a plain provider ran before a later scoped consumer rejected a missing
scope. That probe is not a packed-package or TypeScript qualification result.
The existing behavior is explicitly documented in ADR-0031.

For entries that declare the admitted `scoped` adapter, reject a missing,
foreign-copy or already closing/closed run scope **before any selected factory
is invoked**. Make the required scope visible in the prepared assembly type.
This is a new execution guarantee, not a change to Core graph validation.

## Decision comparison and current admission

The owner's 2026-12-11 task requests module E2E completion and further plan
detail/research. It does not make every optional architecture candidate a
required feature. The following are different guarantee boundaries, not three
implementations that provide identical protection.

| Option | Concrete behavior and tradeoff | Falsifying check | P / T LOC; engineer days | U / N / C |
| --- | --- | --- | --- | --- |
| A. Retain ADR-0031 | Keep per-factory Resources validation and the existing partial-construction journal. No API migration; the Host handles prior successful factories after a later scope refusal. It cannot promise zero earlier factory effects. | A plain provider can run before a later scoped consumer rejects a missing scope; record that as the admitted boundary, not a preflight PASS. | 0 / 0; 0–0.5 for the factual decision record | 9 / 9 / 1 within the existing guarantee |
| B. Capture scoped requirements in Promise Assembly | Resources validates its facet; Assembly checks every selected requirement before factories and carries the requirement in types. Conformance preserves it through authentic entry wrapping. A coordinated breaking change and migration are required. | A missing or foreign facet must reject with zero factory calls through a nested group and through the installed smoke path; erasing the requirement must fail the type controls. | 450–900 / 700–1,300; 4–7 | 8 / 9 / 7 within the proposed cooperative guarantee |
| C. Add an explicit Resources guard for the Host | A Resources-owned synchronous guard checks a facet before an ordinary `run`; Assembly types and order stay unchanged. Less integration, but correctness depends on every Host calling the right package copy's guard. It cannot discover mixed scoped entries or protect a forgotten guard. | The guarded Host rejects before effects; intentionally omitting the guard retains ADR-0031 behavior. A successful guard never proves all selected package copies agree. | 80–160 / 150–300; 1–2 | 7 / 8 / 3 for explicitly guarded Hosts only |

P includes handwritten implementation/integration and, for B, the bounded
codemod below. T includes focused tests and installed-fixture qualification.
Docs, generated data, release coordination, CI queue time and production
consumer migration are excluded. Days assume one experienced engineer with
the existing tools and focused review. U is confidence in fitness, N expected
reliability within the stated guarantee and C complexity; none is a measured
availability claim. Do not sum alternatives.

**Conditional recommendation: B** when the zero-earlier-factory guarantee is
selected and the strict type experiment preserves native Effect independence.
A remains an adequate accepted choice for the current release. C is useful only
when explicit Host validation is the desired contract; it must not be described
as automatic assembly preflight. The strongest counterexample to B is a Host
that already owns a known single Resources copy and safely handles partial
construction: there the public type/migration cost may outweigh the benefit.

The 2026-11-24 fixture-first delivery direction replaces this plan's earlier
requirement to migrate Agent Runtime before library qualification. Qualify the
actual packages through the concrete TEST consumer below. Runtime and Keeper
remain outside this task; plugins and LMU have other owners. A merged research
update or a successful type experiment does not accept the new public contract.

## Ownership and scope

- Assembly owns authentic entry metadata, aggregation and execution ordering.
- Resources alone owns scope identity and state validation through its existing
  private `WeakMap` and close-request flag. Validation creates no child scope,
  listener, acquisition, cleanup, timer or asynchronous work.
- Host owns its scope, cancellation policy, cleanup and successful root handoff.
- Core plans, digest encoding, exact compatibility and dependency ordering stay
  unchanged. No package gains a runtime dependency on another scope owner.
- Promise Assembly and native Effect now share `entry-store.ts`, preparation
  helpers and public `Wiring`/`EntryFamily` contracts. The new validator metadata
  belongs to the existing private Promise-entry owner. It must not add a
  Resources requirement, validator protocol or disposer to generic entry
  families or native Effect Layers. Preserve their public wire-free preparation.
- No general context provider, service bag, adapter registry, runner framework,
  lease runtime, plugin lifecycle, parallel construction or rollback engine.

## Proposed small design for B

1. Extend the existing callable adapter with one immutable own data property,
   proposed name `validateRunScope`. Resources supplies a synchronous function
   accepting an opaque value and returning that same authenticated `Resources`
   facade, or throwing its existing invalid-scope/closed-scope error. Its return
   type carries the required scope type; Assembly neither interprets the scope
   nor awaits the result. The public structural adapter contract stays narrow;
   CMS continues to admit only `scoped`.
2. At `implement`, validate/capture the declaration, then read and capture the
   validator once using an own data descriptor **before invoking the adapter**;
   reject an accessor, missing validator on an adapter, non-callable validator
   or invalid adapted factory with `assembly.bind.invalid-factory`. Only after
   metadata admission invoke the adapter and validate its returned factory.
   The bad-metadata fixture must assert zero adapter-callback calls. Retain the
   callback with the existing private Promise-entry metadata; never trust a property
   later read from a consumer-supplied entry. Resources publishes the validator
   on `scoped`; no shared global registry, symbol registry or Assembly import.
3. Carry this metadata to existing Promise `Program.steps` through that owner;
   generic `Wiring` and `EntryFamily` keep their existing public shape. Before construction,
   walk the selected steps in dependency order and call each declared validator.
   Do not run validators at `prepare`, cache successful validation between runs,
   or derive it only from roots. Repeated checks of the same validator are cheap;
   no deduplication subsystem is necessary.
4. Propagate the required scope type through `ModuleEntry`, `EntriesOf`, nested
   groups, `AssemblyPreparationResult`, `PreparedAssembly` and `RunOptions`.
   A pure assembly still permits `run()`. A known resource assembly requires
   `scope: Resources`, in addition to any declared inputs. Use the existing
   group's entry union; do not add a second recursive group traversal type.
5. Widening must not silently produce a no-scope prepared assembly: reject a
   requirement-erasing assignment or conservatively require an explicit scope
   when entry information is unknown. Keep capability-map invariance separate
   from this requirement. Never infer purity merely from a missing type detail.
   An explicitly pure entry carries an explicit no-requirement type. A bare
   erased entry/group or a broad prepared annotation carries an unknown
   requirement and cannot acquire a zero-argument `run`. Select the exact
   invariant witness/default using the experiment below; `never`, `unknown`
   and an omitted generic must not accidentally mean the same thing.
6. The qualified Assembly form remains `implement(declaration, factory, scoped)`.
   Migrate existing integration fixtures using `implement(declaration,
   scoped(name, factory))`. A directly identifiable prewrapped factory must be
   rejected with a clear canonical rewrite, rather than quietly treated as pure;
   a small non-executable marker on the wrapper may support this guard. Keep
   standalone `scoped(name, factory)` useful outside Assembly. Hidden arbitrary
   closures, explicit casts and undeclared resource use cannot acquire an
   automatic requirement guarantee; do not claim otherwise.
7. Preserve these requirements through the existing Conformance smoke rebuild.
   Its current `implement(declaration, wrap(entry.factory))` loses adapter metadata.
   Use one narrow Assembly-owned operation, proposed `wrapEntry(entry, wrapFactory)`,
   which authenticates an existing module entry, wraps its already adapted factory
   once, and preserves its captured declaration, private validator and invariant
   capability/requirement types. Reject forged entries and non-callable results.
   This operation grants no new context, disposal right or dependency lookup.
   Conformance uses it instead of reconstructing an entry from public fields;
   it neither reads private metadata nor applies `scoped` again. Keep its current
   carrier-preserving wrapper and entry-copy cache. No generic interception API,
   hook registry or extra lifecycle layer is introduced.

Keep callable metadata read-only; replacing an adapter property after binding
must not change the captured callback or a prepared program. `wrapEntry` accepts
only an authentic Promise entry from the same Assembly instance, captures the
already-adapted factory once and returns a fresh authentic entry with the same
declaration and requirement. Its callback cannot replace the declaration,
validator or executor family. Neither a spread copy nor a native Effect entry
can acquire that authority. The wrapper is carrier-preserving, not `async` by
default; it must not normalize a Promise subclass or synchronous throw.

## Bounded type experiment before implementation

Use a disposable directory outside tracked source and the installed, pinned
TypeScript 7.0.2 compiler. Start from the exact current declarations and real
Resources/Effect types; keep any proposed type adapter explicitly local to the
experiment. Do not write public baselines or present a declaration sketch as an
implemented runtime. Run the same finite positive/negative file in NodeNext and
Bundler with strict checking, `exactOptionalPropertyTypes`,
`noUncheckedIndexedAccess` and `skipLibCheck: false`.

| Question to settle | Required compile observation |
| --- | --- |
| Pure versus required scope | A pure entry permits `run()`; an inferred scoped entry requires a Resources facet and rejects absent, undefined, control and Scope values. |
| Requirement propagation | A non-root scoped entry in nested groups survives `EntriesOf`, both prepare forms and an explicit prepared-result annotation. Inputs remain required independently. |
| Requirement erasure | Assigning a scoped entry/result to an explicitly pure annotation rejects. Widening to an unknown entry or group cannot recover a zero-argument run. Check `never`, `unknown`, mixed unions and omitted generics separately. |
| Authentic wrapping | The proposed `wrapEntry` preserves declaration, instance, capability and requirement types through the smoke composition callback. It cannot turn a native entry into a Promise entry. |
| Existing inference | Capability invariance, typed roots and dependency slots retain their current positive/negative outcomes; no broad cast is needed at public call sites. |
| Native Effect independence | Existing native family/layer types compile without a Resources type import or a Promise scope argument. Generic `Wiring`/`EntryFamily` retain their public contract. |

Record the exact source/compiler, commands, accepted and rejected assignments,
and selected representation. A requirement-erasing positive assignment or loss
of ordinary factory inference falsifies B's proposed type shape; correct that
shape within the bounded experiment before authorizing a production diff. A
runtime-only fallback must be presented as a narrower option, not declared an
equivalent type guarantee. This experiment does not prove authentic metadata,
packaging, resource lifetime or E2E; those remain in the matrix below.

### Executed declaration experiment, 2026-12-11

The bounded experiment ran against the reviewed source's actual built public
declarations: Core/Assembly 0.8.0, Resources 0.2.3, Effect integration 0.1.2 and
its installed Effect 4.1.4 peer. Existing `assembly:build`, `resources:build`
and `effect:build` scripts passed. The temporary consumer used Node 26.11.1 and
TypeScript 7.0.2, strict checking, `exactOptionalPropertyTypes`,
`noUncheckedIndexedAccess`, `skipLibCheck: false` and both module-resolution
profiles above. It resolved the built packages through the current frozen
installation; it was not an independently installed archive consumer.

| Observation | Result and implication |
| --- | --- |
| Existing public API control | Current `implement(declaration, factory, scoped)` still permits `prepared.run()` without scope. No proposed guarantee was accidentally credited to today's API. |
| First local declaration sketch | An invariant entry requirement plus a conditional prepared `run` signature allowed assignment to an explicitly pure prepared annotation. Both compilers reported the intended rejecting annotation as unused. This falsifies that sketch. |
| Corrected local declaration sketch | Add an invariant requirement witness to the prepared value as well; normalize mixed pure/required unions before producing its type. NodeNext and Bundler passed all 29 intended rejecting cases and the positive usages. |
| Independent rejecting compilation | Removing the 29 rejecting annotations produced 31 compiler errors at the expected invalid usages. The controls were not silently skipped. |
| Persistent requirement | Scoped non-root entries, nested groups, `EntriesOf`, both prepare forms, explicit exact result annotations and the proposed carrier-preserving wrapper retained the requirement. Erased entry/group views required an options argument; incompatible broad prepared annotations rejected. |
| Existing inference | Scope context, dependency values, typed roots and required inputs inferred without public call-site casts. Conflicting capability revisions, missing map keys and native entries in Promise preparation rejected. |
| Native family control | The real current native API compiled separately with no Resources import; its compiler file list contained zero Resources declarations. Generic `Wiring` stayed unchanged. |

The key correction is a type-only witness on both boundaries. This abbreviated
shape illustrates the experiment; it is not a proposed root export or accepted
public declaration:

```ts
declare const requirement: unique symbol;
declare const noRequirement: unique symbol;
type Pure = typeof noRequirement;
type Witness<S> = { readonly [requirement]: (scope: S) => S };
type Canonical<S> = [S] extends [never] ? unknown
  : [Exclude<S, Pure>] extends [never] ? Pure : Exclude<S, Pure>;
```

The local `Entry` intersects the real `ModuleEntry` with `Witness<S>`. The local
prepared value also carries `Witness<S>`; its `run` requires options and scope
unless `S` is explicitly pure, and required inputs remain independent.
Aggregation canonicalizes the entry union. `never` and omitted generics mean an
unknown requirement, not purity. A known Resources requirement rejects absent
scope, `undefined`, `ScopeControl` and the whole `Scope`; an unknown requirement
only promises an explicit scope argument, with authenticity still checked at
runtime. Broad existing prepared annotations need migration; retaining their
old zero-argument permission would discard the guarantee.

Commands in the temporary consumer were `node node_modules/typescript/bin/tsc
-p tsconfig.nodenext.json --pretty false` and the corresponding
`tsconfig.bundler.json`, plus a separate native-only configuration. The corrected
local proposal file SHA-256 was
`2d8d053ac9ed6234c522150405cdf22aa2507ccaba9d19af8d606e755d5eaf3b`;
the native control was
`87987afd8ddf2e9222a770a0aa6f82ff0f3738f3d9b6c588c54dd6878d858e47`.
Temporary source and compiler logs stayed outside tracked package source.

**Decision resolved:** this bounded type shape is viable on the actual compiler
floor, and a prepared-result witness is necessary for this shape. **Still
pending:** public declaration integration, the full Conformance `compose`
signature, growth qualification, runtime authentication, real package-copy
controls, migration census and the installed E2E matrix. The local wrapper
control does not execute smoke. This result supports further consideration of
B; it neither selects B nor accepts its API. Retain estimate confidence 6/10
until that integration and census are reviewed.

## Failure and cancellation contract

Preserve existing precedence: initial abort returns cancelled; then admit all
declared inputs; then validate context; then retain the existing abort check
before each factory and the success commit. Invalid inputs therefore retain
their existing precedence over an invalid resource scope.

A rejecting validator returns a failed outcome with proposed phase `context`
and code `assembly.run.invalid-context`. Preserve its original opaque cause,
the first rejecting implementation ID in dependency order, `created: []`,
`returned: undefined` and the existing observed-cancellation field. Validate
that success returns the supplied scope by identity, without inspecting it or
assimilating thenables; an invalid validator result is a context failure.
Attribution uses the first rejecting selected implementation in dependency
order, including a non-root entry. An input entry has no validator. No successful
result is cached across attempts, even when the same facet is supplied again.

Preflight is not a lifetime reservation. A scope closed by an earlier factory
must still fail when a later `scoped` factory opens its child; preserve the
already created journal and current factory error semantics in that case.
Each run validates its own scope, including repeated and concurrent runs.
No failure closes a borrowed scope, disposes journal values or starts a retry.
The existing Host attempt/run/close/handoff recipe remains the ownership path.

## Implementation sequence and files

1. Use the bounded type experiment to settle the full public type integration
   and record the selected option. If B is
   admitted, add a successor decision through the installed documentation workflow for
   the affected ADR-0030/0031/0036 clauses: adapter metadata, conditional run
   requirements and the new outcome phase. Preserve all accepted ADR bytes.
   Update current CMS and module-authoring guidance in the same delivery.
2. Implement the Resources validation seam and callable metadata in
   `packages/resources/src/features/scope/{scope,types}.ts`; keep curated
   root exports and zero dependencies. Share identity/open-state checks with
   `openModule`, but retain its check at the actual child creation boundary.
3. Change `packages/assembly/src/features/construction/{types,entry,ports,
   prepare-program,run}.ts` and the relevant public type exports. Reconcile the
   existing private `entry-store.ts` seam without changing generic public
   `Wiring`/`EntryFamily` or introducing a competing metadata owner. The existing
   authenticated collection and two public prepare routes retain their limits.
   Update Conformance `features/harness/smoke.ts` and its types in the same slice:
   the public `compose` callback carries the requirement parameter; loose harness
   views must not silently treat a requirement-bearing prepared value as pure.
   Audit `isolate` and other public type consumers for this generic change only.
4. Add one public-package integration test in
   `tests/assembly/run-context-preflight.test.ts`, include it in
   `tests/tsconfig.assembly-tooling.json`, and extend the existing
   `tests/resources/assembly-types.ts` NodeNext/Bundler fixtures. Update exact
   expected codes in affected old fixtures; preserve their original assertions.
5. Extend the existing semantic consumer and packed-entry proof with the small
   missing-scope case. Reuse the Conformance packed consumer, which already
   installs Core, Assembly and Resources archives; add no archive runner.
6. Implement the bounded codemod and qualifying fixtures through the existing
   codemod owner. Update fixture-held CMS references by reviewed delta, package
   peer pairing, examples and migration guidance; run the existing required
   gates. Real product pins stay with their owners and outside this delivery.

## Independent acceptance matrix

| Case | Required observation |
| --- | --- |
| Pure provider before scoped consumer; scope missing, `Scope` instead of its facet, forged facade, another package copy, closing or closed facet | Context failure; zero factory/acquisition calls; empty journal; scope remains Host-owned |
| Invalid inputs and invalid scope together | Existing input failure, no factory or validator work |
| Initially aborted run with invalid inputs/scope | Cancelled, no factory or validator work |
| Valid scope; scoped non-root inside nested group | Normal success, exact declared dependency values and one module child per call |
| Mixed authentic Resources package copies in selected entries | Reject before any factory even if an earlier validator accepts |
| Two concurrent runs; reuse after closing one scope | Independent outcomes; closed one rejected before calls, live one unaffected |
| Scope closes after preflight during an earlier factory | Later per-use refusal, original created/returned ownership preserved |
| Pure assembly and input-only dependencies | Existing optional-scope behavior and input borrowing preserved |
| Typed resource entry/group/annotated prepared value | Missing/undefined/wrong scope rejected where known; widening cannot restore optional run |
| Invalid adapter data/accessor and detectable prewrapped form | Bind-time refusal, no accidental callback/getter execution; malformed metadata is rejected before adapter invocation |
| Adapter property replaced after binding; invalid validator return | Captured validator is unchanged; a returned different value, Promise or thenable cannot pass identity validation |
| Authentic entry through smoke wrapping | The same preflight and required-scope type survive; one resource adaptation/child, unchanged carrier semantics; forged copies reject |
| Native Effect entry, generic family and ordinary Promise entries | Executors remain distinct; native Layer acquisition stays Effect-owned and needs no Resources installation or new scope argument |
| Packed NodeNext/Bundler consumer and changed-copy Resources control | Same public behavior/types; no deep imports or workspace-only identity |
| Mechanical migration and a deliberately ambiguous wrapper | `--dry`, `--check` and `--write` agree; a second write is unchanged; the migrated consumer compiles/runs; the ambiguous case stays an explicit manual edit |

Expected counters and outcomes are handwritten; do not generate their oracle
from the implementation. Missing-scope and duplicate-copy negative cases must
fail if preflight is removed. No wall-clock benchmark or unrelated test expansion.

## Fixture-first consumer and verification route

The library delivery uses the existing source-owned semantic consumer at
`tests/qualification/consumer-fixtures/semantic/` and the independently installed
Conformance consumer in `packages/conformance/tests/packed-root.test.mjs`.
Extend their existing materialization and archive owners; do not add a second
package installer, a production Host or a replacement task runtime.

1. In the semantic fixture, make the existing plain provider record an actual
   call and the scoped runner acquire its real test resource. With a valid
   Host-owned facet, exercise useful runner output, its journal and observed
   physical release. With a missing facet, both call/acquisition counters stay
   zero and the journal stays empty. Removing preflight must fail this negative
   control because the earlier plain provider then runs.
2. Exercise a scoped non-root inside the fixture's existing group. Reuse its
   attempt owner for concurrent live/closed facets and a scope that closes after
   preflight; compare independent expected ownership and release observations.
   Keep its existing cancellation, debt and natural-process-exit controls.
3. Pack the actual coordinated Core, Assembly, Resources and Conformance
   candidates once through the existing packed route. Install into a disposable
   consumer outside workspace aliases and source trees, with exact archive
   identities and a frozen dependency selection. Use public roots only.
4. The installed consumer constructs its own small plain-provider/scoped-runner
   graph, invokes useful behavior, closes its own scope and observes release.
   Repeat the missing-facet and two-physical-Resources-copy controls through
   ordinary preparation and Conformance smoke wrapping. A second copy is actual
   independently installed package bytes, not a forged object pretending to be
   another copy. Smoke must preserve the selected entry's original validator.
5. Compile positive and rejecting public usages in NodeNext and Bundler through
   the existing packed/type owners. Check the codemod's output as an installed
   consumer, not only against text snapshots.
6. Reuse `packages/effect/tests/packed-root.test.ts` for the existing native
   contract. Its bounded independent consumer must import and execute native
   Effect construction with only Core, Assembly, Effect and the qualified Effect
   peer installed; Resources is absent. Ordinary Promise construction remains
   usable without Effect. Assert package dependencies/exports as well as runtime
   behavior, rather than inferring neutrality from a source search.

These are two independently wired TEST consumers with separate ownership and
expected outcomes. They qualify the selected Node package/type boundary, not
production adoption, Browser/Desktop execution, hostile-code isolation or a
stable 1.0. Reuse their relevant existing checks rather than multiplying every
matrix row across both Hosts. Actual Runtime/Keeper migration, consumer pins
and adoption verdicts are not changed or required for this fixture-first exit.
The earlier Runtime source/pin observation below remains historical context.

After the repository's frozen installation and compiler floor guard:
`bun run assembly:build`, `bun run resources:build`,
`bun run assembly:typecheck`, `bun run resources:typecheck`,
`bun run assembly:test`, `bun run resources:test`, `bun run resources:pack`
and `bun run conformance:check` exercise the relevant existing routes. The
affected shared-entry boundary additionally requires `bun run effect:check`.
Use `bun run check:changed` during edits, `bun run check:fast` before handoff
and `bun run check` as the required final gate. The full gate still owns all
repository-wide checks. Source type stripping is not typecheck evidence.

## Migration, acceptance and stop boundary

This is a deliberate breaking contract, shipped through the current coordinated
0.x release rules. Determine exact next versions from the implementation base;
preserve the Core/Assembly pair and affected peer ranges. Add the mandated
`Migration (0.N -> 0.N+1)` block, including a same-PR codemod for recognizable
prewrapped calls and affected mechanical type annotations. Report wrappers with
nonmatching names, custom adapters and semantic scope ownership under `fix by
hand`; never invent or auto-close a scope. No compatibility alias or feature flag.
Do not edit released public-API baselines or weaken gates to admit the break.

Done for the library slice means an admitted successor and the complete
public-package/type/TEST-consumer matrix on the exact implementation head,
including required native CI, independent review and current guidance/fixture
pins. Registry publication follows its existing owner route and is a separate
observed result. Product adoption remains pending until its owner selects and
qualifies it; two TEST Hosts are not the two production adapters for stable 1.0.
If the design needs resource acquisition or lifecycle allocation during preflight,
a new cleanup authority,
scope-object introspection in Assembly or a general requirements registry,
reduce the design before continuing. Likewise stop if smoke preservation needs
a general instrumentation framework instead of the one authentic-entry wrapper.
A successful preflight never promises that
the Host will keep the scope open or that opaque capabilities cannot escape.
Ordinary diagnostic objects and existing per-run bookkeeping are permitted;
this is not a zero-heap-allocation requirement.

### Incremental estimate for option B

| Bounded part | P LOC | T LOC | Main uncertainty |
| --- | ---: | ---: | --- |
| Resources seam, Promise-entry requirement and smoke preservation | 350–700 | 550–1,000 | Requirement variance/inference and the current shared Effect preparation seam |
| Mechanical codemod and migrated public-consumer qualification | 100–200 | 150–300 | Recognizable prewrapped calls and affected explicit type annotations |
| **Complete selected library change** | **450–900** | **700–1,300** | Exact size is revised after public type integration and the affected-call census |

This is approximately 1,150–2,200 handwritten lines and 4–7 engineer days under
the comparison's assumptions, not an instruction to add that many lines. The
earlier 350–700 / 550–1,000 estimate excluded codemod qualification; it is not the
whole delivery estimate. Existing rejecting and packed fixtures are extended,
not re-created. Product migration is excluded, rather than charged to a paused
consumer. Docs, lockfiles and generated release records are separate.
**Confidence in fitness 8/10, expected reliability within this guarantee 9/10,
complexity 7/10; estimate confidence 6/10 until public type integration and census.**

This 2026-12-11 reconciliation inspected the current source and existing test
owners and executed only the declaration experiment recorded above. It executes
no proposed runtime API or package E2E and does not inherit the historical review
approvals as approval of this changed plan. Independent review must name the
changed plan and its exact subject and limits.

## Owner admission and remaining research questions (2026-12-14)

The owner accepted the bounded Promise preflight option in
[ADR-0047](../../docs/decisions/0047-validate-declared-resource-scope-before-promise-construction.md).
The preceding experiments remain historical. Current admission uses the exact
public API fingerprint and hosted verification; it does not promote an old
experiment into release evidence.

The following are open research questions, not admitted changes, new
implementation blockers, or additional work in ADR-0047:

1. **Portable asynchronous Observation feedback.** The installed native cohort
   exposes a deliberate boundary: Node can detect async feedback using its
   context mechanism, whereas Chromium and the isolated Electron renderer do not have
   that mechanism. Would explicit delivery provenance at the write boundary
   produce sufficiently practical parity without implicit global state or a
   Promise patch? Compare retaining the current behavior, an explicit per-call
   provenance value, and rejecting ambiguous feedback. A successor would need
   a real portable consumer, lost and forwarded provenance cases, independent
   parallel deliveries, stale results, close and drain controls, and measured
   cost. Do not change the synchronous observation contract merely for symmetry.
2. **Construction handoff and cleanup debt.** Scope preflight is deliberately
   not a reservation. A scope may start closing after admission, and a malformed
   returned product still requires Host-owned custody. Evaluate whether a typed
   handoff helper could reduce common error-path mistakes compared with the
   existing journal and scope-control recipe. Keep one resource owner; reject
   any design that adds a second disposal manager or blocks close indefinitely.
   Require concrete consumer failure evidence, concurrent close, partial return,
   cancellation, hot replacement and double-release negative controls before
   proposing an API change.

No new runtime or product adoption is authorized by this note. Leave both
questions open for a separate reviewed decision if practical evidence justifies
a change.

## Source anchors

- [Current Assembly entry and execution](../../packages/assembly/src/features/construction/run.ts)
- [Current adapter and run types](../../packages/assembly/src/features/construction/types.ts)
- [Shared entry owner](../../packages/assembly/src/features/construction/entry-store.ts) and [public executor-family contract](../../packages/assembly/src/features/construction/wiring-types.ts)
- [Current smoke wrapping](../../packages/conformance/src/features/harness/smoke.ts) and [native Effect entry family](../../packages/effect/src/features/construction/entry.ts)
- [Resources private identity and child creation](../../packages/resources/src/features/scope/scope.ts)
- [Accepted per-run scope contract](../../docs/decisions/0031-pass-a-per-run-scope-and-declared-inputs-to-assembly-runs.md)
- [Current Host ownership rules](../../docs/architecture/common-assembly.md#module-resource-scopes)
- [Fixture-first owner direction](../module-communication-2026-10/reconciliation-2026-11-24.md#foundation-work-starts-with-representative-fixtures)
- [Semantic consumer runner](../../tests/assembly/consumer-fixtures.test.mjs), [packed Conformance consumer](../../packages/conformance/tests/packed-root.test.mjs) and [packed Effect consumer](../../packages/effect/tests/packed-root.test.ts)
- [Historical Runtime adoption observation; no migration assigned](https://github.com/agent-teams-ai/agent-runtime/blob/f990acc26e1b8071ae22d0b87a2ddd3672be8e2e/docs/architecture/get-modular-adoption.md)

## 2026-12-13 implementation candidate (not an admitted successor)

The fixture-first implementation of option B is now available for review. It
captures a synchronous validator from the adapter at binding, passes only the
opaque run scope to that validator before the first factory, and retains the
existing Resources identity check at acquisition. Pure predecessors must not
execute if an initially missing, closed, forged or foreign-copy resource facet
is rejected. Initial cancellation and borrowed-input admission retain priority.
A scope closed after preflight can still fail a later factory: this check is not
a lease or a guarantee of subsequent availability.

The Promise entry and prepared result retain an invariant scope requirement;
unknown or widened entries cannot claim purity. `NoScope` names the explicitly
pure marker, and `wrapEntry` keeps the captured requirement through Conformance
smoke. The new failure code is `assembly.run.invalid-context`, phase `context`.
No new runtime dependencies, native Effect contract, lifecycle authority,
plugin mechanism or product migration are introduced.

Use `implement()(declaration, factory, scoped)` and pass `scope.resources` on
run. The mechanical migration recognizes direct prewrapped calls only where
scope naming is preserved; custom names and erased annotations require review.

The local candidate has passed strict NodeNext and Bundler type projects,
Assembly (134 tests), Resources (42 tests), Effect (47 tests), focused runtime
regressions and the independently installed packed Conformance fixture with two
physical Resources copies. These are local candidate results, not registry or
required native CI evidence. The proposed ADR creation transaction did not
complete in the recovered tool environment. Keep this candidate in review until
the successor is admitted, compatibility decisions are recorded, canonical CMS
and consumers are aligned, and the complete qualified release route succeeds.
No published baseline or earlier accepted ADR has been changed.

The [proposed ADR-0047](../../docs/decisions/0047-validate-declared-resource-scope-before-promise-construction.md)
records the bounded successor. The recovered authoring transaction completed;
acceptance, public API compatibility approval and current-source qualification
remain separate.

### Follow-up: installed roots, type aggregation and public API comparison

The first hosted candidate failed the installed Node root's old export census
and the Foundation native API extractor's forgotten-export check. The root now
exercises an authentic wrapped entry and requires zero predecessor calls on a
missing scope before its successful run. The type calculation intersects the
constraints of distinct selected entries, preserves a union within an entry and
keeps a known requirement when another entry is widened. Its intermediate
helpers no longer appear as unexported public declaration dependencies.

On the local Node 26.11.1 / TypeScript 7.0.2 build, the installed Node root suite
passed 3/3, focused Assembly/Resources/packed Conformance passed 27/27 and
NodeNext/Bundler type controls passed. The installed Foundation 4.2.5 selected
public API check completed extraction and returned one ordinary violation:
`package.public-api-compatibility.breaking-change-not-approved`, Assembly,
`sha256:28510148068c2991fe05c414adba79486a7b0e9ff7f73886d34db83cfbfc3cb2`.
That result is not a compatibility PASS. No approval or baseline was written.
The final candidate still needs the admitted decision and full native gates.

Actual Changesets planning identified that implicit peer propagation selects a
patch for Observation and Effect. The proposed intent selects an explicit
Observation minor as ADR-0034 requires, and an Effect minor for its changed
paired peer range. Native Effect and Observation behavior are not changed by
this release intent. Keep the existing checked version owner and replay.
