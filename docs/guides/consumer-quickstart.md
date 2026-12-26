---
id: GUIDE-CONSUMER-QUICKSTART
type: architecture
status: active
owner: architecture
summary: Consumer construction and a Host-owned admission and lifecycle recipe for optional executable modules.
related:
  - ARCH-COMMON-ASSEMBLY
  - ARCH-CURRENT-CONTRACT
  - ADR-0023
  - ADR-0036
---

# Consumer quickstart

Use Core to validate composition data and create a deterministic plan. Add
Assembly when the Host also needs to construct already selected and authorized
factories.

## First useful TypeScript run

Copy the [installed-package TypeScript starter](../../tests/qualification/consumer-fixtures/typescript-starter/README.md)
into an empty directory, run `cp package.json.fixture package.json`, then
`npm ci` and `npm start`. It exports a real
file through a static group, checks exact output, switches between two format
providers and closes its owned handle. `npm test` exercises failure and cleanup;
`npm run diagnose` demonstrates a typed missing-provider diagnostic. Its grouped
`prepare({ profileId, modules, roots, inputs })` path completes required bindings
without a hand-written composition schema or profile. This is a small TEST entry
point; the foundation and production-adoption routes below retain their scope.

## Qualify the foundation before an application

Start with representative library-owned fixtures, discriminating spikes and
independently wired test Hosts. Exercise meaningful output, invalid composition,
resource ownership, failure and reset before a real application depends on the
foundation. The [existing consumer fixtures](../../tests/qualification/consumer-fixtures/README.md)
provide concrete source, installed-package, lifetime and recovery subjects;
their results remain separate. Use the existing
[Consumer Module Standard](../architecture/common-assembly.md#consumer-module-standard)
and [consumer profile](../templates/consumer-module-profile.md) to identify each
test composition, reviewed package and standard pins, runtime, trust assumptions,
resource owner, expected outcomes and actual commands. A first product feature
or actual application migration is not the entry gate for this work.

Keep the useful behavior behind consumer-owned typed ports, assemble selected
providers, and test the actual root through the
[module authoring route](module-authoring.md#17-tests).
Preparation rejection must occur before factory effects; lifetime tests cover
what the fixture actually acquires or borrows. Use independently specified
outputs and rejecting controls, not expectations derived from the implementation.
An existing consumer's accepted scope and promotion gates remain unchanged.

Real applications later adopt the qualified profile through their own reviewed
gate. Executable plugin admission belongs to the Host and Extension Foundation;
live replacement needs its own preparation, authority, state, drain and recovery
evidence. The
[foundation research route](../README.md#choose-a-task) locates that work.
Static qualification does not require the optional lifecycle kernel.

### Portable module authoring reference

The [portable-document reference](https://github.com/agent-teams-ai/live-module-updates/blob/main/tests/qualification/portable-document/README.md)
provides a maintained, executed authoring path for Document, Format and Export.
It keeps consumer-owned ports and ordinary behavior in a dependency-free core,
with public GM composition in a separately packed optional adapter. The adapter
declares compatible GM peers; each consuming Host supplies the exact runtime
cohort and checks one physical package identity.

Independent Node and actual Chromium Hosts execute the same installed artifacts.
The author exercise adds and selects a third formatting provider without changing
Document or Export implementations. Each Host owns canonical state, grants and
native resources. Controlled restart seals ingress, waits for actual work
settlement and requires complete cleanup before constructing a successor.

Follow the reference README for commands, exact artifact/profile pins, source
checks and passing execution evidence. Its [original implementation plan](https://github.com/agent-teams-ai/live-module-updates/blob/bf9da1dbdcd1795f2624de1aba55434014d2e7bc/docs/plans/module-authoring-implementation-plan.md)
records the original reviewed scope and corrections. The published Get Modular packages
below remain distinct from these private TEST artifacts. The CMS remains the
authoring authority; production EF/LMU runtimes, live overlap, Desktop and
hostile-code isolation retain their separate qualification and adoption gates.

## Portable headless boundaries

Keep feature behavior, domain state rules and consumer-owned port types usable
without an application UI, transport or Get Modular import. The
[CMS layout rules](../architecture/common-assembly.md#feature-layout-and-implementation-form)
put declarations, entries and selected implementations in outer composition.
A reusable package can keep that GM adapter separate from its portable core;
the [package rules](../architecture/common-assembly.md#module-packages-and-contracts)
govern the peers of an adapter that imports GM. Each Host supplies its compatible
runtime copies. A similar TypeScript interface alone proves neither compatible
behavior nor physical runtime identity.

For foundation reuse, run the same contract against independent test Host
integrations before product adoption. Each needs its own outer driver, adapter
and lifetime owner; two configurations or scopes of one Host do not establish
that independence. Record error, cancellation, ordering, state and resource
semantics. The [optional-adapter fixture](../../tests/assembly/optional-event-adapters.test.ts)
connects one portable behavior to a bounded callback-request Host and a separately
wired EventTarget-session Host. Both execute on Node and qualify only the
behaviors their tests observe. A UI renderer is an optional adapter to
that feature's capabilities. The proposed declarative Headless UI surface is
part of [Live Module Updates design](https://github.com/agent-teams-ai/live-module-updates/blob/main/docs/architecture/headless-plugins-and-ui.md),
not a Get Modular API or an accepted cross-application schema.

Browser, Desktop and untrusted extensions are known architecture targets now:

| Target | Boundary to design now | Separate qualification |
| --- | --- | --- |
| Browser | Portable behavior, browser IO and UI adapters, cancellation and storage ownership | Actual selected browser runtime, module loading and interaction behavior |
| Desktop | Renderer/main/native-resource separation and explicit IPC authority | Selected shell, OS resource custody, packaging and native stop behavior |
| Untrusted extension | Admission, narrow effect capabilities and an enforceable isolation boundary | Denied ambient IO/IPC/authority, resource limits, revocation and observed stop |

A process or Worker is a placement choice, not evidence of containment. No
trusted in-process fixture establishes hostile-code isolation. These design
targets need not wait for a first product; their execution claims remain scoped.

Use [Resources](../../packages/resources/README.md) for owned cooperative cleanup
and [Observation](../../packages/observation/README.md#mechanism-and-trust) only
when a consumer needs to follow replaceable state. Neither is a plugin SPI,
authorization boundary or proof of physical release. Observation does not own
canonical product state, route fencing or durable delivery; its
[platform limits](../../packages/observation/README.md#known-items-and-revisit-triggers)
still apply. Node qualification does not establish browser or Electron renderer
qualification. Add platform adapters and evidence for the actual runtime used.

## Install the reviewed package pair

```sh
npm install --save-exact @get-modular/core@0.8.0 @get-modular/assembly@0.8.0
```

These versions are published on npm. Commit the selected versions and lockfile,
then use the consumer's frozen installation in CI. Review changelogs, matching
Core/Assembly versions and package peers before changing a pre-1.0 minor. This
recipe does not migrate an existing consumer's accepted pins.

Add `@get-modular/resources@0.2.2` when modules own resources that need cleanup,
and `@get-modular/conformance@0.5.2` as a development dependency for module and
composition tests. Observation `0.2.1` is optional for following replaceable
latest state. To add a feature or a module to a consumer, read the
[module authoring guide](module-authoring.md).

### Discover, then pin a compatible cohort

Discovery reads current registry metadata without choosing a moving dependency:

```sh
npm view @get-modular/core@latest version
npm view @get-modular/assembly@latest version
npm view @get-modular/conformance@0.5.2 peerDependencies
npm view @get-modular/observation@0.2.1 peerDependencies
```

Use the selected versions' metadata and changelogs to review one compatible
cohort before installation and qualification. Packages have independent versions;
matching names or a `latest` tag alone proves no compatibility. The commands above
do not authorize an accepted consumer-pin upgrade. For the cohort in this guide:

```sh
npm install --save-exact @get-modular/resources@0.2.2
npm install --save-exact @get-modular/observation@0.2.1
npm install --save-dev --save-exact @get-modular/conformance@0.5.2
npm ls @get-modular/core @get-modular/assembly @get-modular/resources @get-modular/observation @get-modular/conformance
```

Install only packages the selected profile needs. Within one interacting
Host/realm, keep one physical runtime copy of each identity-bearing package,
and resolve peer conflicts before qualification;
do not force an incompatible install. `npm ls` inspects the installed tree but
is not a complete duplicate-identity rejection gate. If preparation reports
`assembly.prepare.handles` or `assembly.prepare.input-handles` despite matching
IDs, check the physical Assembly package resolved by the Host and by each
adapter, as well as the executor family (ordinary Promise or native Effect).
For `resources.scoped.invalid-run-scope`, pass the Host's `scope.resources`
facet from the same Resources package instance, not `scope` or `scope.control`.
Do not repair identity mismatches with casts or reconstructed entries.
A reusable GM adapter declares its GM imports as peers within a compatible `0.x` minor and exact
development versions for its own tests; its Host supplies runtime copies.
Its portable core needs no GM import. Follow the
[package rules](../architecture/common-assembly.md#module-packages-and-contracts),
commit the manifest and lockfile, then use `npm ci` or the consumer's equivalent
frozen installation. The optional public `@get-modular/lifecycle-kernel@0.1.0`
is available for explicitly adopted dynamic Host scopes under
[ADR-0045](../decisions/0045-admit-public-lifecycle-kernel-releases.md).
It is not needed for static composition; its publication does not qualify a
live-update profile.

The complete [basic Host example](../../packages/assembly/examples/basic-host.mjs)
defines a configuration provider, a greeting feature, and an application root.
Its test runs in the repository's Assembly gate, so the example cannot silently
drift from the public API.

The essential flow is:

```js
// Each module makes its entry beside its declaration: implement<Map>()(declaration, factory, scoped).
// A feature lists its entries in one static group; the root lists feature groups.
const modules = [ordersGroup, billingGroup];
// An input entry comes from `input<Map>()(declaration)`; each run supplies its value.
const inputs = { session: sessionInput };
const inputValues = { session: { "acme/session-id": { id: sessionId } } };

const preparation = await api.prepare({ profileId: "acme/app", modules, roots, inputs });
if (preparation.status === "failed") {
  // No factory has run. Inspect error.code and preparation.diagnostics.
  throw preparation.error;
}

const outcome = await preparation.prepared.run({ signal, scope, inputs: inputValues });
```

Write declarations with `defineContract` and `declareModule`. In the published
0.8 cohort selected above, the Promise run permits scope omission. A `scoped`
factory checks its scope when invoked, so an earlier pure factory can already
have run before a missing or invalid scope fails. Resource-owning runs must
supply the Resources facet, not its control. `inputs` is required when the Host
declares inputs. `inputs` maps aliases to input entries; `inputValues` maps the
same aliases to plain records keyed by capability ID. A Host that compiles a profile itself, such as from
bytes, calls `compileComposition` and passes `{ composition, modules, roots }`
instead of `profileId`; a failed compilation returns `ok: false` with stable
diagnostic codes to translate at the Host boundary. The
[Consumer Module Standard](../architecture/common-assembly.md#module-packages-and-contracts)
describes the authoring rules.

### Promise scope preflight: 0.8 to 0.9 successor

[ADR-0047](../decisions/0047-validate-declared-resource-scope-before-promise-construction.md)
admits a coordinated successor; it is not part of the published 0.8 instructions
above. The 0.9 contract requires `scope` when any selected entry declares the
`scoped` adapter; only explicitly pure entries permit omission. After initial
cancellation and borrowed-input admission, Assembly validates every declared
scope requirement before any factory. Missing, foreign or closing scopes return
`assembly.run.invalid-context` with an empty `created` journal. A later close can
still prevent acquisition because validation does not reserve the scope.

Keep factories unwrapped and pass `scoped` as the third argument of
`implement<C>()(declaration, factory, scoped)`. Follow the
[0.8 to 0.9 migration](../../packages/assembly/README.md) for the
codemod, required type updates and manual review of custom module scope names
and Host cleanup-debt paths. Adopt the matching released cohort only after its
release qualification and the consumer's pin review; these instructions do not
change the exact published pins above.

## Errors

Keep the three failure layers separate:

1. Core returns `ok: false` for invalid declarations, selections, bindings, or
   graph semantics. Translate the stable diagnostic `code`; do not parse text.
2. Assembly preparation returns `status: "failed"` for incomplete, mismatched,
   or malformed factory wiring. Preparation completes before product effects.
3. Execution returns `status: "failed"` when a factory throws or returns an
   invalid product. Use `phase`, `implementationId`, `cause`, `created`, and
   `returned` to apply the Host's recovery policy.

`formatFailure` from `@get-modular/assembly` renders Core compilation and
Assembly preparation failures as bounded text for a Host startup error. Retain
the original structured failure privately. Authoring labels require explicit
`{ includeAuthoringContext: true }` for local developer diagnostics.

Unexpected infrastructure failures may reject the async call. Do not convert
them into domain diagnostics owned by Core.

Identify errors of every Get Modular package by `code`, never by class or
message; see the error-code bullet in
[Module packages and contracts](../architecture/common-assembly.md#module-packages-and-contracts).

## Cancellation

Pass one `AbortSignal` per construction attempt. Assembly forwards it to every
factory and stops before starting another factory after cancellation. An
in-flight factory must settle before Assembly returns the final outcome, so each
factory should observe the signal and stop its own work promptly.

```js
const controller = new AbortController();
const outcome = await prepared.run({ signal: controller.signal });
```

Repeated or concurrent `run` calls are isolated attempts. Do not reuse an
aborted controller for a later attempt.

## Host-owned cleanup

Assembly records every successfully created product in `outcome.created`; it
does not dispose or roll back resources. A journal entry is not a claim of
independent resource ownership. Closing every disposable instance or capability
can close a borrowed resource or close one resource through several wrappers;
deduplicating object references alone does not establish ownership.

Use the resource's known factory or Host owner to register cleanup when it is
acquired. A capability consumer does not gain cleanup authority by receiving a
reference. Resources not handed back by a rejected factory remain that factory's
or its Host owner's responsibility. Keep the exact `returned` handoff available
to the known owner; do not inspect arbitrary values for a disposal method.

The basic example registers its known configuration owner in an
`AsyncDisposableStack` before construction handoff. It awaits construction and
root use inside the protected lifetime, then closes the scope exactly once.
Its one-shot result contains a message and implementation IDs, never graph roots,
created products or raw returned products. Opaque failure causes remain untouched.
A Host that returns usable roots must also transfer their lifetime to the caller.

The example's `status` describes work. A separate `cleanupFailure: { cause }`
preserves cleanup failure alongside any primary failure, including
`throw undefined`; CLI success requires successful work and no cleanup failure.
An async acquisition provider must clean up allocations it never successfully
hands back: registration after `await acquire()` cannot recover an unreturned resource.

Modules that acquire their own resources register cleanup through the optional
resources package. The Host passes one scope per run and decides when to close
it; see [Module resource scopes](../architecture/common-assembly.md#module-resource-scopes)
for the rules and a Host template.

Readiness, retries, permissions, routing, drain, recovery, and long-lived
lifecycle state also remain Host policies. Keep them outside module factories
unless they are part of the feature's own capability contract.

## Composition mistakes to avoid

These examples apply the existing
[Consumer Module Standard](../architecture/common-assembly.md#consumer-module-standard)
and [ownership contract](../architecture/common-assembly.md#outcomes-and-ownership-transfer).
They do not introduce another standard or qualify a new runtime scope.

| Tempting shortcut | Boundary to preserve |
| --- | --- |
| Give every module a context with all services or `resolve(id)` | Pass only that consumer's declared, typed dependency record. Keep selection in the composition adapter. |
| Make every parser, DTO or class a graph node | Keep fixed private helpers in their cohesive feature; model independently assembled relationships. |
| Add a global registry to share entries across package copies | Entries and groups are local authenticated identities. Transfer inert declarations and create entries in the receiving Assembly copy. |
| Pull product types or host internals into a convenient shared SDK | Keep ports consumer-owned and adapters at the product boundary; use public package roots. |
| Select whichever provider registered first or use an instance fallback | Author a complete profile with exact implementation/capability bindings and explicit many ordering. |
| Hide a capability/token mismatch behind `any` or a double cast | Correct the declaration, factory or binding; preserve rejecting type fixtures. |
| Treat a green library suite as consumer adoption | Retain the consumer's own pin, wiring oracle and blocking positive/rejecting checks for its actual scope. |

## Independently built module and plugin contracts

The current [package and contract rules](../architecture/common-assembly.md#module-packages-and-contracts)
use the same capability revision for a provider and its consumers. A provider
implementation can have its own release without changing that contract; a
different implementation version is not itself a capability-revision mismatch.
Changing a published value type, including an additive change, raises the
revision. Core rejects a mismatched binding before construction.

The owner deferred the existing [contract revision-window plan](../../research/contract-evolution-2026-10/README.md)
until separately built plugins appear. Revisit it when the assigned plugin
profile needs an old independently built consumer to keep working across a
contract revision. Its original 0.4.0 release numbers, source observations and
prototype results remain historical; re-read its briefs' verification steps
against the actual current source and accepted consumer pins. The package pair
in this guide remains 0.8.0.

For that decision, the contract owner records one useful compatibility promise,
the supported provider/consumer revisions and their behavior: defaults, errors,
cancellation, ordering and resource ownership where applicable. Reuse existing
conformance and packed-consumer fixtures to exercise an old consumer without
rebuilding it, a separately built provider that preserves the promise, and an
incompatible binding that is refused before factory effects. Record the exact
packages and runtime cohort as evidence. Type compatibility alone does not
establish the behavioral promise.

Keep composition compatibility with GM, artifact selection with EF and actual
operation/adoption with the Host and LMU. Use the existing decision route before
implementing revision windows; a plugin planner does not select a new GM wire
contract. Ordinary exact-revision composition continues under the current CMS.

## Runtime expectations

Assembly constructs a selected graph; it does not provide plugin activation or
hot replacement. When designing a product Host, keep these distinctions explicit:

- A new profile changes future construction, not references already captured by
  consumers. The Host owns rebuilding affected consumers or an explicit invocation
  boundary. A plan digest is not an instance or generation identity.
- A cancellation request or observation deadline is not proof that work stopped.
  Preserve the owner of an in-flight factory and its resources until settlement
  or the Host's actual termination proof. Construction success is not readiness.
- Package installation and module selection do not establish executable trust or
  permissions. Admission and target-local loading belong to the product Host;
  an `owner.authority` string is not an authenticated principal.

See the [system boundary](../architecture/system-boundary.md) and
[capability evolution](../architecture/mvp-implementation-roadmap.md#capability-evolution-and-namespace-admission).
Changing a capability contract requires its explicit migration path; adding a
runtime manager to Core or Assembly does not solve that product responsibility.

## Host recipe for optional executable modules

Use this recipe only when the product actually selects executable modules or
keeps constructed roots alive. A fixed, passive composition can use the smaller
one-shot Host above. The [synthetic TEST Host](https://github.com/agent-teams-ai/modularity-host-test/tree/fa11296f0c69d80216dec0c44d9742368a913a9d)
exercises this recipe against exact Core/Assembly package pairs; it is an example
of product-owned code, not another Get Modular package or a production Host.

1. **Define the scope.** Record the production root, composition owner, accepted
   local decision, exact standard and package pins, and real verification commands
   in a [consumer profile](../templates/consumer-module-profile.md). Classify new
   composition boundaries through the existing source inventory. Keep feature
   helpers that are fixed inside one owner out of the graph.
2. **Admit the entire selection before loading candidate code.** Build an inert
   snapshot from a Host-trusted candidate inventory, namespace assignments,
   capability grants and selection. Reject duplicates, unknown IDs and every
   unauthorized binding across the whole selected set. Core accepting a graph
   does not grant a module permission to receive a capability. Treat request
   metadata and `owner.authority` strings as claims, not trusted principals.
3. **Compile and prepare exact wiring.** Project the admitted snapshot to one
   complete Core profile; call public `compileComposition`; map every selected
   implementation ID to exactly one Host-owned lazy loader and module entry;
   then call public Assembly `prepare`. Refuse any selected implementation ID
   without exactly one loader before invoking a candidate loader. Import code
   only inside the admitted factory path. Check Host authority immediately
   before invoking its loader, then again after an async import and before
   calling the candidate factory.
4. **Retain one lifetime owner.** Create the product Host and a scope for the
   attempt before `prepared.run({ signal, scope })` and publish its construction flight synchronously
   before invoking that run. Reserve ownership before an asynchronous acquire;
   register each acquired resource with that same owner as soon as it exists.
   If acquisition fails after an unreturned allocation, the provider must clean
   it up or hand the obligation to an already reachable owner. Preserve the raw
   Assembly `created`/`returned` handoff without disposing borrowed capabilities.
5. **Fence effects and close once.** Keep issued capabilities bound to that Host
   lifetime. Check authority again immediately before each effect after an
   `await`, including through saved handles and extracted methods. On close,
   stop admitting work, retain the single close flight before notifying abort
   listeners, drain tracked construction and operations, and invoke each owned
   disposer once. An observer deadline may return `pending`; it must not turn
   unfinished cleanup into `closed`. Keep cleanup debt reachable for readback
   and an explicit retry owner.
6. **Prove the product boundary.** Add a positive constructed graph and
   rejecting cases for a bad final grant, a valid Core graph without Host receive
   permission, wrong loader mapping, import after revocation, late acquisition,
   post-`await` effects, saved handles, concurrent close and failed disposal.
   Check the consumer's real adapters and recovery holder in a disposable TEST
   project. Link these checks to the profile's blocking commands; a green library
   suite or this synthetic stand alone does not qualify the product.

The TEST stand has [admission code](https://github.com/agent-teams-ai/modularity-host-test/blob/fa11296f0c69d80216dec0c44d9742368a913a9d/src/admission/run.ts),
[one concrete Host owner](https://github.com/agent-teams-ai/modularity-host-test/blob/fa11296f0c69d80216dec0c44d9742368a913a9d/src/host/lifetime.ts)
and [evidence limits](https://github.com/agent-teams-ai/modularity-host-test/blob/fa11296f0c69d80216dec0c44d9742368a913a9d/docs/implementation-plan.md#claim-ledger).
Its in-memory effects do not prove external process termination, physical
cancellation, crash recovery, arbitrary-code isolation or Agent Runtime adoption.

## Adopt the Consumer Module Standard

For a production boundary, copy the [consumer profile template](../templates/consumer-module-profile.md),
pin the exact reviewed standard revision, and connect its real commands to the
consumer's fast and full gates. Installing the packages alone is not an adoption
claim. The canonical requirements are in the
[Consumer Module Standard](../architecture/common-assembly.md#consumer-module-standard).
