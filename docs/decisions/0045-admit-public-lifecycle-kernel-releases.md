---
id: ADR-0045
type: adr
status: accepted
owner: architecture
approved_by: product-owner
accepted_at: 2026-12-03
related:
  - ADR-0029
  - ADR-0044
summary: Admit qualified public releases of the optional lifecycle kernel.
---

# ADR-0045: Admit public lifecycle kernel releases

## Context

The owner requested publication of the optional lifecycle kernel. ADR-0029
admitted only its private candidate and tied public release to the broader G1
qualification. The generation and lease kernel is dependency-free and its
public release does not require a claim about historic Core or Assembly archives.
The G1 authority and historical source-binding gaps remain unresolved.

## Decision

Admit `@get-modular/lifecycle-kernel` as a public 0.x package, with initial
version 0.1.0, after the release checks below. This decision supersedes only
ADR-0029's restriction that the kernel must remain private until G1 is active.
It does not change G1 status, historical custody, ownership eligibility,
product adoption or the Host responsibilities described in ADR-0029.

The release requires exact-source full CI, including the kernel semantic,
type, packed-root and rejection tests. The existing protected npm release route
must bind the current main commit, actual successful CI attempt and one packed
archive with SHA-256 and SRI. Bootstrap a new npm name only using those retained
bytes under a candidate tag. Configure its trusted publisher for the existing
protected release workflow and npm environment. Reconcile uncertain outcomes,
compare registry bytes and install the downloaded archive in an independent
consumer before promotion to `latest`. Later stable 0.x releases follow ADR-0044.

The package records local synchronous generation, call and custody facts. It
does not authenticate code, isolate plugins, run async work, dispose resources
or prove physical cleanup. The Host retains these duties. TEST Host results do
not establish production adoption or a stable cross-consumer SPI.

## Consequences

- A Host can install the bounded kernel without depending on Core or Assembly.
- Release custody remains separate from product adoption and G1 activation.
- A new public package requires versioning, registry and security maintenance.

## Rejected alternatives

- Publishing an unqualified archive or treating an npm tag as cleanup evidence.
- Moving dynamic Host policy into Core or Assembly.
- Claiming the G1 historical source-binding gaps have been resolved.
