---
id: DOCS-INDEX
type: index
status: active
owner: architecture
summary: Canonical navigation for Get Modular architecture and evidence.
---

# Documentation

## Choose a task

| Task | Start here | Owning contract or evidence |
| --- | --- | --- |
| Add a replaceable provider or qualify its migration | [Modular adoption plan and work cards](plans/modular-adoption.md) | [Consumer Module Standard](architecture/common-assembly.md#consumer-module-standard) and [installed checks](plans/modular-adoption/delivery.md) |
| Author, extend or qualify the embedded SDK | [Universal SDK standard](https://github.com/agent-teams-ai/.github/blob/main/docs/universal-sdk-standard.md), [local profile adoption](../README.md#universal-sdk-embedded-profile) | Get Modular's Core/Assembly public contracts and packed Host qualification |
| Qualify a foundation before applications | [Foundation starting route](guides/consumer-quickstart.md#qualify-the-foundation-before-an-application) | [Representative fixtures](../tests/qualification/consumer-fixtures/README.md), [Consumer Module Standard](architecture/common-assembly.md#consumer-module-standard) and later consumer adoption |
| Write or extract a headless feature | [Module authoring](guides/module-authoring.md), then [portable boundaries](guides/consumer-quickstart.md#portable-headless-boundaries) | [Feature layout](architecture/common-assembly.md#feature-layout-and-implementation-form) and [package contracts](architecture/common-assembly.md#module-packages-and-contracts) |
| Plan independently built module or plugin compatibility | [Contract evolution entry](guides/consumer-quickstart.md#independently-built-module-and-plugin-contracts) | Current exact-revision rules in the CMS; the existing deferred revision-window plan supplies proposals and re-verification steps |
| Own cleanup or follow state | [Resources](../packages/resources/README.md) and [Observation](../packages/observation/README.md) | Their package contracts, trust limits and the Host's lifetime policy |
| Choose native Effect construction | [Effect practices](../packages/effect/docs/practices.md) | The [released integration contract](../packages/effect/README.md), including its exact qualified peer |
| Design plugin admission and distribution | [Extension Foundation research](https://github.com/agent-teams-ai/extension-foundation/blob/main/docs/research/plugin-system-research-reference.md) | Its [delivery plan](https://github.com/agent-teams-ai/extension-foundation/blob/main/docs/architecture/plugin-delivery-plan.md); accepted EF and Host contracts retain authority |
| Plan continuous evolution or optional Headless UI | [Live Module Updates docs](https://github.com/agent-teams-ai/live-module-updates/tree/main/docs) | The [foundation delivery plan](https://github.com/agent-teams-ai/live-module-updates/blob/main/docs/plans/foundation-delivery-plan.md), with source and qualification limits |
| Work on the compiler | [Current contract](architecture/current-contract.md), then [phase reading map](architecture/mvp-implementation-roadmap.md#phase-reading-and-delivery-map) | Accepted decisions and exact qualification inputs |

Current package usage and consumer rules live in the package READMEs and CMS.
The evidence section below preserves why earlier choices were made and what
their exact subjects proved. Research, TEST fixtures, package publication and
production adoption are separate claims. The
[SDK growth status](../architecture/sdk-growth/status.json) owns its pending
activation; the [kernel contract](../packages/lifecycle-kernel/README.md) owns
its candidate status. Neither is a prerequisite for ordinary static composition.
Browser, Desktop and untrusted extensions constrain the architecture now.
Their supported runtime and trust profiles require specific qualification;
the [portable boundary route](guides/consumer-quickstart.md#portable-headless-boundaries)
separates those profiles from ordinary trusted Node fixtures.

## Architecture

- [Consumer quickstart](guides/consumer-quickstart.md) - install, compile,
  construct, diagnose, cancel, clean up, and apply the optional executable
  module Host recipe.
- [Module authoring guide](guides/module-authoring.md) - add and grow features and modules in the
  Consumer Module Standard layout, with compiled examples, recipes, anti-patterns and checklists.
- [Consumer profile template](templates/consumer-module-profile.md) - a
  copyable checklist for scoped Consumer Module Standard adoption.
- [Consumer module standard](architecture/common-assembly.md#consumer-module-standard) - scoped adoption rules and executable evidence.

- [System boundary](architecture/system-boundary.md)
- [Current implementation contract](architecture/current-contract.md)
- [Accepted implementation readiness rules](decisions/0018-close-implementation-readiness-rules.md) - exact depth, numeric, type, trust and generated-publication rules.
- [Feature Module Standard profile](architecture/feature-module-standard.md)
- [MVP implementation roadmap](architecture/mvp-implementation-roadmap.md) - start with the [agent execution route and phase reading map](architecture/mvp-implementation-roadmap.md#agent-execution-route), [parallel delivery](architecture/mvp-implementation-roadmap.md#dependency-safe-parallel-delivery) and [phase Definition of Done](architecture/mvp-implementation-roadmap.md#phase-definition-of-done-and-evidence-map).
- [Self-composition implementation guide](architecture/self-composition-implementation-guide.md) - own feature inventory, feature skeleton, build topology and emitter contract for ADR-0008.
- [MVP decision packet](architecture/mvp-decision-packet.md) - non-authoritative choices and implementation stop points.
- [Internal engine self-composition](decisions/0008-bounded-internal-engine-self-composition.md) - accepted build-time self-use architecture; implementation evidence remains pending.
- [Self-composition evidence and release custody](decisions/0011-define-private-self-composition-evidence-and-release-custody.md) - proposed private qualification protocol for the first packed Core.

## Governance

- [Accepted decisions](decisions/README.md)
- [Open decisions](open-decisions/README.md)

## Current contract and immutable evidence

- [Module System requirements and immutable evidence](requirements/module-system-v1.md)
- [Composition schema evidence](../architecture/contracts/v1/composition.schema.json)
- [Effective resource profile evidence](../architecture/qualification/v1/resource-profile-v2.json)
- [Diagnostic catalog evidence](../architecture/contracts/v1/diagnostic-catalog.json)
- [Canonical vectors evidence](../architecture/contracts/v1/canonical-vectors.json)
- [Requirement traceability](traceability/module-system-v1.yaml)

The `V1` and `v2` path names above are historical evidence identifiers, not
parallel public API or selectable runtime profiles. The current effective
resource policy is the single profile described in the current contract.

## Evidence

- [Documentation dependency security plan](qualification/dependency-security-2026-11.md) - bounded parser update plan, dual-manager checks and the Bun security-update support limit.
- [Communication research reconciliation](../research/module-communication-2026-10/reconciliation-2026-11-24.md) - current disposition of PR210/213/222, exact archival sources and bounded adapter E2E scope; routes to the preserved industry failure cases and adversarial review without treating them as current runtime qualification.
- [Typed build custody and construction verification](qualification/typed-build-custody-2026-11.md) - bounded E2E refactor plan, independent review and verification record.
- [Communication C1.1–C3.2 on the current cohort](qualification/communication-c1-c3-current-cohort-2027-01.md) - current-main re-run of the observed Projects/History and native Effect TESTs with their negative controls.
- [Foundational runtime refactor](qualification/foundational-runtime-refactor-2026-11.md) - audit findings, bounded preparation and ownership fixes, verification plan and review record.
- [Current TypeScript tooling qualification](qualification/native-typescript-tooling.md) - current native compiler scope, historical input custody and the separate release handoff.
- [Historical implementation-readiness audit](../research/implementation-readiness/report.md) - dispositions belong to the recorded historical subjects; use the current contract and roadmap for today's start conditions.
- [Module resource scopes and foundation review](../research/module-resources-2026-10/README.md) - research and planning archive for the resources package, Assembly 0.3.0 and the foundation decisions; not an accepted decision.
- [Train 1 release plan](../research/releases/0.3.0-train/release-plan.md) - rehearsal 3 and release PR plan for Core and Assembly 0.3.0, resources 0.1.0 and conformance 0.1.0; not an accepted decision.
- [Contract revision windows train plan](../research/contract-evolution-2026-10/README.md) - deferred by the owner on 2026-10-10 until separately built plugins appear. Its 0.4.0 targets and measurements are historical; use the [current compatibility entry](guides/consumer-quickstart.md#independently-built-module-and-plugin-contracts) before reusing the proposals. It is not an accepted decision or a current package upgrade instruction.
- [Module DX 0.5.0 train plan](../research/module-dx-2026-10/README.md) - implementation plan of the 0.5.0 train and the Feature Module Standard v1.1 nested features draft; planning only, not an accepted decision.
- [Module entries spike results](../research/module-entries-2026-10/README.md) - measurements and prototype diff behind the entries-and-groups design, merge experiment, port check, oxlint probes and ADR-0036 and ADR-0037 drafts; research only, not an accepted decision.
- [Module communication study and observation API design](../research/module-communication-2026-10/README.md) - practices catalog, surveys, critiques and the tested API shape for observation (variant B, "watch what you read"); the research remains evidence. [ADR-0034](decisions/0034-admit-the-module-change-observation-package.md) resolves OD-007; the [implementation record](../research/module-communication-2026-10/implementation-port.md) tracks implementation and release qualification separately.
- [Module fixture implementation plan](qualification/module-fixture-plan.md) - phased public-package consumer, lifetime, restart, source-boundary and scale experiments, with exact scenarios and agent handoffs; planning only, with Agent Runtime outside the change scope.
- [Lifecycle kernel extraction plan](../research/lifecycle-kernel-2026-09/README.md) - archived working plan behind ADR-0029; the current authority listed in its README takes precedence.
- [Compiler engineer handbook](qualification/compiler-engineer-handbook.md) - seventeen fact derivations, partial failure rules and independent examples.
- [Growth and first-publication readiness review](qualification/growth-and-release-readiness-review.md) - reconciled capability migration, namespace admission and release-mechanics findings.
- [Source map](provenance/source-map.yaml)
- [Five-critic bootstrap review](qualification/bootstrap-five-critic-review.md)
- [V1 contract council and resource profile](qualification/v1-contract-council-and-resource-profile.md)

- [GM-02 API evidence erratum](qualification/gm02-api-erratum.md)

## Paradev implementation reference (2026-12-02; advisory)

[Central source-pinned research dossier](https://github.com/agent-teams-ai/engineering-research/blob/bac02d07ee3bce3a0b4b2efd318ce0510c9597e7/docs/competitors/competitor-watchlist.md#paradev-targeted-source-audit-2026-12-02) (PD-14/15). Study shared libraries, narrow agent-drivable interfaces and pragmatic monorepo/package boundaries against the existing composition model. These examples do not establish independent module lifecycle, portable composition or dynamic-update qualification.

Reference only: inspected source and documented claims, no executed competitor benchmark or adoption. Reconcile current owner evidence, existing contracts and counterexamples before considering a change; no new implementation is authorized by this link.
