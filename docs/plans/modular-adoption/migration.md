---
id: ARCH-MODULAR-ADOPTION-MIGRATION
type: architecture
status: active
owner: architecture
summary: Synthetic readiness, migration and installed-consumer qualification for Get Modular.
---

# Readiness and migration

This plan translates the readiness work into reproducible synthetic TEST scenarios. It is subordinate to the [Consumer Module Standard (CMS)](../../architecture/common-assembly.md#consumer-module-standard), the [Assembly contract](../../../packages/assembly/README.md), and the [Effect practices](../../../packages/effect/docs/practices.md). Use the [adoption plan](../modular-adoption.md) for sequencing and the related plans for their implementation. This is a plan and acceptance map, not a claim of present adoption, package publication, platform support, or completed execution.

**Current scope:** create purpose-built synthetic TEST projects and packages. Do not inspect, copy, migrate, or qualify real applications or their templates under this plan. Production adoption and its acceptance remain pending a separate decision; they do not block TEST work. Record the exact revision, package cohort and execution profile for each result. Historical examples and version numbers below explain the failure modes, not a current recommendation or a substitute for checking releases and peers.

## Outcome and boundaries

A developer installs two independently packaged adapters into one Host, selects implementations at one composition root, performs useful calls through public ports, and sees invalid configuration refused before acquisition. A failed or interrupted attempt has an observable owner and cleanup outcome. An infrastructure upgrade changes integration and tests, not domain rules when the contract's meaning stays the same. A static Host, an Effect-native Host and a dynamic Host make separate claims; one successful profile cannot qualify another.

Core and Assembly own composition semantics. A Host owns policy, authorization, readiness, effects, lifetime, drain, recovery and retirement. Keep domain packages independent of executor and infrastructure. Consider `@get-modular/effect` explicitly when typed failure, Layer, scopes, interruption or structured concurrency matter; a small Promise root may remain direct. A resource has exactly one lifetime owner, including when a port is borrowed across executors. For a dynamic plugin Host, evaluate the [lifecycle-kernel candidate](../../architecture/common-assembly.md#optional-dynamic-host-lifecycle-candidate) and its [contract](../../../packages/lifecycle-kernel/README.md); it does not replace Host admission, authorization, physical cleanup or recovery.

## Migration map

The identifiers retain the original readiness map so that decisions and cases remain traceable. They are labels, not evidence of completion. Follow the active companion plan when a related area has a more recent specification.

| ID | Risk and technical correction | Required synthetic evidence |
| --- | --- | --- |
| A | Native Effect testing must be usable from the installed package and compatible peer cohort. | Resolve the public testing subpath, typecheck and exercise actual acquire/release and test helpers; an older version without the export must fail rather than fall back to source. |
| B | A wiring oracle that collapses expectations into a dictionary can overwrite a contradiction. Keep expectations independent of the composition; delegate conflict rules to conformance. | Conflicting providers for one slot/capability fail in both orders; missing promised row fails; identical expectations and an unambiguous required edge remain valid. Exercise Host and instance roots. |
| C, J | Incompatible peer ranges prevent two adapters sharing one Host; equal version strings do not prove one physical identity. | Two synthetic packed SDKs install strictly into one external Host, execute both ports and share the relevant identity carriers. Incompatible peers and an extra physical copy are addressed negative controls. |
| P, H | Scope requirements must survive entries, nested groups and preparation; validate all declared context before any factory. | Type probes distinguish resource-owning and pure graphs; invalid, missing, closed and foreign scopes fail with empty `created`. Check acquisition after a close race, wrappers and codemod/manual cases. |
| D | A resource signal is not automatically the attempt signal, and waiting for preparation is not a stop request. | Controlled barriers cover cancellation before, during and after acquisition and close during pending preparation. Late results are cleaned, borrowed resources are not double-owned, and non-cancellable work remains accounted for until it settles. |
| G, S | Simplify integration through narrow contracts and typed inputs; prove first use and replacement with no infrastructure imports in domain rules. | Clean starter selects two formatters through one port, borrows input, owns a real disposable file, diagnoses a missing provider and closes after failure. An independent author follows public materials. |
| K, I | A moving CMS document is not an accepted pin; scope names can be operational interfaces. | Compare full pinned bytes and section changes, retain evidence and negative gates; map old and new cleanup-debt paths and test readers before switching. |
| F | Native execution needs its own proof, rather than a Promise wrapper labelled Effect. | Use real Layer/Scope and installed test APIs, independently wired roots, injected failure/defect/interruption and explicit leak observations. |
| L | Generation publication, active work and cleanup are distinct facts. | Hold A while B becomes current; fail C after acquisition, recover an uncertain outcome and retain cleanup debt. Qualify each platform/profile separately. |
| T, V, R | Scale, developer effort and readiness are independent measurements. | Measure named workloads and first-use/upgrade tasks; publish exact conditions and limitations. Change a readiness claim only for the evidenced profile. |

The historical 0.8/0.9 transition identified an especially important failure: changing only an SDK's peer range may allow installation while stale declarations erase a resource requirement or wrongly require a scope for a pure entry. Rebuild dependent synthetic adapters against the selected cohort, inspect their exported declarations, and test both branches. Do not copy old declarations into a new archive.

## Route 1: baseline and first use

1. Create a clean TEST project outside the source workspace. Record runtime, package manager, exact package versions, integrity and lockfile. Install from published packages or explicitly identified candidate archives, without source aliases or peer-error suppression. A candidate archive and a released registry package are distinct inputs.
2. Define one owner-controlled contract and two independently wired implementations. Select one at the root; demonstrate the other with the same consumer and common behavioral checks. Include a borrowed input, one acquired file and its registered cleanup. The owner of a borrowed value retains disposal responsibility.
3. Run the successful action, then omit a required provider. Check the diagnostic code and consumer/slot before any factory or file effect. Pre-cancel a separate attempt and assert an empty creation journal; inject a failure after acquisition and verify closure. Do not treat a successful build as readiness for traffic.
4. Have an independent author follow the public route, recording time to first useful result, domain files changed and undocumented manual decisions. Preserve manual composition as a viable route. Diagnose install, preparation, factory and cleanup failures separately.

## Route 2: compatible SDKs in one Host

Build two minimal independent synthetic SDK archives with one public port each. Their public peer ranges express tested compatibility; their own test dependencies and the Host lockfile pin exact versions. Under strict npm and pnpm installation, test the selected cohort and relevant advertised lower bound. Do not force or override the incompatible tree into passing.

- Resolve actual real paths from the Host and from each adapter for Core, Assembly and Resources where imported. Assert a single relevant identity carrier; a duplicate physical copy is a negative control.
- Compile an external strict TypeScript consumer with `skipLibCheck: false` in both NodeNext and Bundler modes. Its sources must not reach into the repository or private package paths. Inspect ESM exports, declarations, licenses and manifests of the actual archives.
- Prepare one explicit Host with both groups and typed inputs. A deliberately missing input fails before factories. Execute a useful call through each port, assert no premature effects, inject failure and cancellation for each factory, and close each attempt. A call after its owner closes must be rejected without repeating its effect.
- Change one synthetic SDK to an incompatible peer range; strict installation must identify the conflict. Restore a compatible range and verify the calls again. Separately test an already installed duplicated tree if diagnostics promise to detect it.

A passing installation proves only the tested cohort, managers and environments. It does not prove business correctness, network behavior, other versions or product adoption.

## Route 3: CMS pin and profile migration

For an existing TEST profile, inventory its current standard revision and full-document digest, retained bytes, package versions, boundaries, capabilities and revisions, selected groups and ordered `many` rows, borrowed inputs, resource owners, signals, cleanup names and gates. For a new TEST profile, record first adoption without inventing an earlier pin. Classify meaningful boundaries and their owners; feature-local helpers need not become graph nodes.

Compare the accepted bytes with a deliberately selected upstream revision, not a moving branch. Review both the full-document and relevant-section changes, linked restrictions and package support. For each changed rule record applicable, not applicable or pending, along with implementation, profile and rejecting test. Update the profile, retained evidence, documentation and effective enforcement together. Verify refusal for a wrong digest, unsupported key or inconsistent input where that profile governs them. Preserve accepted ADR bytes. A comparison tool prepares review evidence; it does not approve adoption. If the delta or gates are incomplete, leave the pin migration pending with exact remaining work.

## Route 4: Promise Assembly 0.8 to 0.9 case

This is a historical compatibility case, not a claim that 0.8 is the current release. The accepted [ADR-0047](../../decisions/0047-validate-declared-resource-scope-before-promise-construction.md) and current [Assembly migration instructions](../../../packages/assembly/README.md) govern the exact successor contract. Select and verify the actual cohort before running the exercise.

For an owning factory, migrate `implement<C>()(declaration, scoped(name, factory))` to `implement<C>()(declaration, factory, scoped)`. The module scope then uses the implementation ID. Compare old custom names with diagnostics and debt-path consumers before switching. Preserve contract IDs and semantic revisions unless the meaning changes.

On a clean TEST tree run the versioned codemod in dry, write and check modes, review the diff and complete its manual instructions. A zero exit does not prove every alias was found. Inventory saved wrappers, aliases, bound functions, factories returned from calls, property reads, decorators, custom names and broad types. Preserve evaluation order and single invocation. Use `wrapEntry` for genuine entries rather than reconstructing one and losing its validator. An adapter's own synchronous `validateRunScope` is reserved protocol data; rename unrelated properties and do not invoke getters to bypass validation. Do not erase nested requirements through `NoScope` or broad casts. Typecheck and run composition smoke tests.

For the selected successor, the observable preflight order is initial cancellation, borrowed inputs, declared context, then factories. Invalid scope reports `assembly.run.invalid-context`, identifies the failed implementation and leaves `created` empty. Validation is not a lease: acquisition must still reject a scope that starts closing afterward. Test missing, valid, closing and foreign-copy scope and nested entries. Handle the new failure in exhaustive switches. Keep the legacy guard while an older supported client still depends on it; remove it only after installed negative tests establish the new path.

The Host passes the attempt signal and owned resources separately and waits for `run()` to settle before closing. Test three distinct outcomes: pre-cancellation; a factory returning after cancellation, with any created instance retained for owner cleanup; and a rejecting factory, preserving failure and cancellation information. Process `created` and any returned ownership on every outcome; Assembly is not an automatic rollback owner. Do not use a short request signal as the sole lifetime of a successfully transferred service.

## Route 5: native Effect and live replacement

For an Effect-native TEST Host use the actual native adapter and Layer/Scope execution model. Test a successful root and independently wired isolate/smoke cases with typed failure, defect and interruption. Check actual acquisition and release, fiber interruption, cleanup function failure and cleanup reporting; count owned live resources as well as process handles. A handle check alone cannot see an ownerless fiber or a swallowed cleanup error. Borrowed values are not disposed by a borrower. Test Promise and Effect paths separately; do not start two lifetime owners for one resource.

For asynchronous acquisition, record ownership before publishing the result. An abort request does not prove an external operation stopped. If an operation returns after cancellation, do not publish it: route it to registered cleanup. If it cannot be cancelled, retain accounting and its dependencies until it actually settles. Incomplete cleanup remains visible debt; retry only unfinished operations allowed by the owner.

For a selected dynamic TEST profile, reserve preparation before invoking external callbacks. Exercise close during compatibility checks, `open`, and a barrier-held `prepare`; recheck publication facts after each asynchronous boundary. Keep the held resource usable until preparation settles, prevent late publication and close the owner once. A separate stop request is a candidate capability, not an assumed API: prove its ordering, reentrancy, failure preservation and platform portability before making a claim.

| Scenario | Required observation |
| --- | --- |
| A is held while B is prepared | New calls see B only after publication; A remains usable until its last admitted call drains. |
| C fails after acquisition | B remains current; C's partial acquisition is cleaned or recorded as debt. |
| Base changes during preparation | Compatibility is rechecked; the stale candidate is not published. |
| Same operation ID is repeated | Same input is distinguishable from conflicting input; do not blindly repeat an uncertain publication. |
| Cleanup fails or a limit is reached | Debt is attributable and bounded; subsequent work cannot exceed the declared limit or damage B. |
| Result or process is lost | Read authoritative state before retry/recovery; durable recovery needs separate evidence on each claimed profile. |

## Acceptance and evidence

Evaluate each named configuration independently. At minimum retain input and output revisions, package names and integrity, lockfile, runtime, platform, executor, scenario, observable positive and targeted negative result, cleanup outcome and remaining limitations. Reuse evidence only while its material inputs are unchanged. No test count, source inspection, published package or document alone proves adoption.

| Claim | Minimum evidence | If absent |
| --- | --- | --- |
| Static Host | Clean installed run, rejected invalid configuration before acquisition, owned cleanup and cancellation. | Keep that profile pending. |
| Shared Host with SDKs | Strict joint installation, one relevant physical identity, two useful public calls and targeted negative controls. | Do not promise compatibility for the pair. |
| Upgrade | Previous synthetic baseline, reviewed CMS delta and package cohort, codemod/manual review, strict types, negative scope cases and rollback to the prior lockfile with a fresh install. | Keep migration pending; do not change the accepted pin. |
| Native Effect | Installed native exports, actual Layer/Scope construction and tests for interruption and cleanup, including remaining blind spots. | Keep native qualification pending; Promise success does not transfer. |
| Live replacement | A/B/C, held work, failure, cleanup debt and recovery on each claimed platform and durability profile. | Use the supported static/restart path; retain explicit limits. |
| Developer experience and scale | Independent first-use and upgrade observations; named graph shapes, sizes, runtime and measurement method, with startup, cancellation and checks measured separately. | Retain the prior assessment and avoid extrapolating workload capacity. |

A behavioral contract for two implementations checks results, errors, ordering, idempotence and cancellation, not just matching types. Narrow ports and negative dependency probes establish interface segregation; domain rules depend on their own ports, not the executor. One failed security boundary, data loss, duplicated effect, unowned cleanup, private import or type/runtime mismatch blocks the affected claim. Record domain, adapter, test and documentation changes separately; no domain change is expected only when semantics remain unchanged.
