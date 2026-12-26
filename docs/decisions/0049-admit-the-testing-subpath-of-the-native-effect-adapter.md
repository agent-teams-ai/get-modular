---
id: ADR-0049
type: adr
status: accepted
approved_by: product-owner-delegated-orchestrator
accepted_at: 2026-12-25
owner: architecture
related:
  - ADR-0003
  - ADR-0012
  - ADR-0034
  - ADR-0043
summary: Admit the ./testing subpath of the Effect adapter.
---

# ADR-0049: Admit the testing subpath of the native Effect adapter

## Context

ADR-0012 requires a successor decision for a new package subpath. ADR-0043
admitted only the root of `@get-modular/effect`.

## Decision

`@get-modular/effect` gets one subpath, `./testing`, with `isolate` and `smoke`
for native modules, with the ESM carrier of ADR-0012. It may use
`@get-modular/conformance` as an optional peer; the root entry imports neither
conformance nor resources. Production code does not import `./testing`.

For this package's `./testing` only, this decision takes precedence over the
ADR-0003 rejection of conformance subpaths, the ADR-0034 statement that every
other leaf keeps one root, and the ADR-0043 limit to the Core and Assembly roots.
Those records otherwise stay in force. `./testing` is for test files only and
carries no test runner.

## Consequences

- Consumers install conformance only to use `./testing`.
- Conformance publishes the shared fake-provider and port-object helpers.

## Rejected alternatives

- Copying the helpers into effect.
- A separate testing package.
- A mandatory conformance peer.
