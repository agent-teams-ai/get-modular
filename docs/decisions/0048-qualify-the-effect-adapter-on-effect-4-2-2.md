---
id: ADR-0048
type: adr
status: accepted
owner: architecture
approved_by: product-owner-delegated-orchestrator
accepted_at: 2026-12-25
related:
  - ADR-0043
  - ADR-0044
summary: Move the exact qualified effect peer of the optional adapter to 4.2.2.
---

# ADR-0048: Qualify the Effect adapter on Effect 4.2.2

## Context

ADR-0043 admitted `@get-modular/effect` with the exact peer Effect 4.1.4, and
ADR-0044 kept that peer for its release cohort. The latest stable Effect is 4.2.2.
Consumers that upgrade Effect cannot install the adapter without a peer conflict.
The owner asked on 2026-12-25 to move the adapter to the latest stable Effect.

## Decision

The exact qualified peer is **Effect 4.2.2**. This replaces only the peer version
selected by ADR-0043 and ADR-0044. The ownership, boundary and release rules of
both records stay in force.

The peer stays exact. Admission, type, lifecycle and packed consumer checks
qualify one Effect release, and a range would claim releases nobody has run.
A later Effect release moves the pin with the same checks.

The adapter ships the change as a 0.x minor, 0.2.0. Its public API and source do
not change. Core and Assembly are not affected.

Runtime behaviour under the adapter comes from Effect. It combines independent
entries with `Layer.mergeAll`, so upstream changes to concurrent construction,
such as the `Effect.forEach` startup failure fix in 4.2, apply to consumers.

## Consequences

- Consumers upgrade `effect` and the adapter together.
- The 0.1 line stays on Effect 4.1.4 and receives no backports.
- Each later Effect release needs a new adapter release before it is supported.

## Rejected alternatives

- A caret range such as `^4.2.2`: minor releases of Effect 4 change runtime
  behaviour, and the current checks prove only the installed version.
- Keeping 4.1.4: it blocks consumers that are on the current stable Effect.
