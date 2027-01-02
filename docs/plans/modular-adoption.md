---
id: ARCH-MODULAR-ADOPTION
type: architecture
status: active
owner: architecture
summary: Implementation sequence for portable module authoring and qualification in synthetic consumers.
---

# Modular adoption and author experience

## Current execution

**Outcome.** An independent author adds a provider to an installed application,
changes one binding, and proves the behavior with an unchanged client. A second
author can diagnose a missing binding from public output. Both can close their
scopes and explain which resource each scope owns.

**Scope.** Use purpose-built TEST projects, synthetic data and disposable
identities. This plan covers the author workflow, shared contracts and
reproducible proof. Production migrations, a plugin catalog and new stable
runtime commitments require their own decisions.

**Baseline.** Start with [the reviewed repository state](https://github.com/agent-teams-ai/get-modular/tree/1f16208af765a163af63b6076f3e923ed4aae30e)
and compare the selected revision with the [current contract](../architecture/current-contract.md),
[roadmap](../architecture/mvp-implementation-roadmap.md) and
[Consumer Module Standard](../architecture/common-assembly.md#consumer-module-standard).
[The Projects work in #305](https://github.com/agent-teams-ai/get-modular/pull/305)
is a candidate at that baseline. Check which examples, commands and tests have
landed before implementing another copy. An accepted decision governs its own
contract. These work cards describe proposed changes and how to qualify them.

**Available building blocks.** Start with the [consumer quickstart](../guides/consumer-quickstart.md),
existing assembly declarations, resource scopes, test helpers and typed
adapters. Keep the [feature profile](../architecture/feature-module-standard.md)
and its rejecting checks together. Record any gap between an example and its
published artifact at the failing boundary.

**Execution order.** Begin with [R0](modular-adoption/delivery.md) and one
observable use case. Finish a working static path before qualifying optional
live behavior. Independent work can use the same public inputs. Changing the
inputs invalidates only the dependent results. The table below routes each
change to a single owner.

**Acceptance.** Run the smallest applicable positive and negative cases in a
clean consumer, then the required repository checks on the actual changes.
[Packaging and recovery](modular-adoption/delivery.md) define the final evidence.
Stop when the stated workflow, failure, cleanup and recovery are reproducible
with the documented inputs. Report remaining platform or profile limitations
separately. A synthetic pass does not authorize a production rollout.

**Before recommending broad use.** Link the independent installed author and
recovery trials in [D0.1 and D0.2](modular-adoption/cli.md), the largest
maintainable subject in [S2.6](modular-adoption/scale.md) and the exact R2
package set in one handoff. State which result came from a private checkout.
Pass the installed identities to the
[joint TEST procedure](https://github.com/agent-teams-ai/.github/blob/main/docs/plans/modular-integration.md).
Keep the static result independent of an optional live or Effect profile.

## Choose the next change

| Need | Primary work cards | Observable handoff |
| --- | --- | --- |
| Understand an existing dependency or migrate a pin | [Readiness and migration](modular-adoption/migration.md) | A reviewed version delta, rejecting example and reversible upgrade |
| Add a capability, group or alternative implementation | [M1 to M3](modular-adoption/modules.md) | One declaration determines the required bindings and consumer types |
| Read state or react to a fact | [C1 to C3](modular-adoption/communication.md) | Only the owner writes, consumers detach, a late result cannot mutate a closed view |
| Choose an executor and bind ownership | [E1 to E3](modular-adoption/effect.md) | The Host can identify who cancels, drains and physically releases each acquisition |
| Scaffold, inspect, diagnose or upgrade | [D0 to D5](modular-adoption/cli.md) | A clean author can fix a failure through a public command without editing generated output |
| Check reuse across many modules | [S1 to S3](modular-adoption/scale.md) | An independent edit succeeds, the affected graph is verified and missing coverage is visible |
| Package or qualify a proposed change | [R0 to R3](modular-adoption/delivery.md) | Another consumer can install the same cohort and reproduce the useful result |

## One worked path through the cards

1. Pick an operation whose result is visible outside the implementation. In
   Projects, load one allowed project, rename it at its expected revision and
   read its history through a separate read capability. Keep the command and
   the stored fact under one owner. A client with only History cannot rename.
2. Define the smallest application port consumed by the use case. Keep the
   published capability under the feature's public contract. Composition
   checks compatibility and binds both. Application and domain code never
   import `contracts/`, including type-only imports from their own feature.
   A different transport or meaning justifies conversion in an adapter.
3. Select a provider in composition. Repeat with a second implementation.
   Verify behavior and refusal independently of the provider's code. A
   missing or duplicated binding fails before acquisition. Compare the
   client source, public declaration and unrelated feature files before and
   after the change. Capture the actual edit that was required.
4. Add observation only when someone needs to react to a change. Exercise
   two consumers, close one and write again. Check both the surviving
   reader and the absence of post-close effects. If a read-only History
   view is provided by a plugin, the Host owns its opening and revocation.
5. Classify the runtime profile. A finite computation can remain a plain
   function. Use Promise with explicit resources for simple roots. Exercise
   the native Effect adapter for typed failure, interruption, scoped resources
   or structured concurrency. Never finalize the same resource twice.
6. When live switching is required, run the same application contract first
   with a static installation, then with updates disabled, then with the
   supported live profile. Observe actual execution in A and B and the
   persisted result. A changed version label alone proves nothing.
7. Give the public types, command help and expected operation to a fresh
   author. Withhold the reference solution. Record the first missing input,
   ambiguous diagnostic or repeated declaration. Fix the owning surface
   and repeat the failed step on clean inputs.

## Reuse across applications

A shared algorithm can ship as a pure package. If a formatter, parser or mapper
has independent behavior, bind it behind the operation its client needs.
Exercise the same artifact in two synthetic compositions with different
policies. Change only the first binding and check both outputs. A helper that
changes with its feature can travel in the same update. Data shapes, utility
size and folder count alone do not justify a graph node or a live lifetime.

Expose reusable identities, schemas, ports, deterministic checks and conformance
examples under their owning packages. Product policy, persistence, process
supervision and UI remain at the Host boundary. Document the narrowest common
mechanism before extracting one. Compare dependencies, scope ownership,
failure behavior, the amount of code removed and what a second Host must
still implement. Require independent evidence before promising a general SPI.

## Adjacent owners

- [Engineering Foundation](https://github.com/agent-teams-ai/engineering-foundation/blob/main/docs/plans/modularity-checks.md) owns F1 to F3. It supplies reusable source facts and checks. GM defines what a valid module graph means.
- [Live Module Updates](https://github.com/agent-teams-ai/live-module-updates/blob/main/docs/plans/modular-live-adoption.md) owns L1 to L5.6, including the limitations on standalone replacement, generation retention and recovery.
- [Extension Foundation](https://github.com/agent-teams-ai/extension-foundation/blob/main/docs/plans/plugin-authoring.md) owns local authoring, Kit, admission and plugin Host behavior. Use the existing static slot unless actual dynamic admission is needed.
- [Frontend Document](https://github.com/agent-teams-ai/typescript-frontend-template/blob/main/docs/plans/modular-frontend.md) owns FE0 to FE7 and the lifetime of the editor and its UI.
- [Organization map](https://github.com/agent-teams-ai/.github/blob/main/docs/plans/modular-architecture.md) identifies where to hand off the combined TEST. Each package can advance independently while the other owners qualify their parts.
