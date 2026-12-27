---
id: ADR-0047
type: adr
status: accepted
owner: architecture
approved_by: product-owner
accepted_at: 2026-12-14
summary: Admit a typed scope requirement and authenticated preflight for Promise entries without changing Core or native Effect.
related:
  - ADR-0030
  - ADR-0031
  - ADR-0032
  - ADR-0033
  - ADR-0036
  - ADR-0043
  - ADR-0044
---

# ADR-0047: Validate declared resource scope before Promise construction

## Context

The accepted ADR-0031 delivers an opaque optional `scope` to Promise factories.
Resources authenticates the facet at the point where a `scoped` factory is
invoked. In a valid composition a preceding pure factory can already have
executed before the later factory rejects a missing scope. The existing
partial-construction journal remains necessary for failures after acquisition.
The [resource preflight research](../../research/architecture-guarantees-2026-11/02-resource-preflight.md)
compares retaining that behavior, a Host-only guard and an automatic typed
preflight. The owner requested further module corrections and end-to-end work
on 2026-12-13. The product owner accepted the automatic option and its
coordinated public API migration on 2026-12-14, with exact-source verification
and the existing release gates retained.

## Decision

Accepted bounded successor to ADR-0031 for ordinary Promise Assembly only:

- Capture an adapter's own synchronous `validateRunScope` data property before
  calling the adapter. Resources alone authenticates its facet and checks that
  its scope has not started closing. No child scope, listener or acquisition is
  created during validation. Require the validator to return the supplied facet
  by identity; it must not transform the scope. Only `scoped` is admitted as a
  production adapter; other validators in tests qualify the structural boundary.
- Retain the captured validator on the authentic Promise entry's callable.
  Generic executor families and native Effect keep their existing contracts.
  `wrapEntry` authenticates an existing Promise entry and preserves its captured
  declaration and validator when Conformance wraps the factory. It never
  reapplies the original adapter or normalizes the factory's carrier.
- On every run, observe initial cancellation, admit all borrowed inputs, then
  validate each selected requirement in dependency order before any factory.
  Reject with phase `context`, code `assembly.run.invalid-context`, original
  cause and implementation ID, an empty created journal and no returned
  product. Retain the existing cancellation observations. Acquisition still
  authenticates the scope; a scope may begin closing after preflight. Never
  treat validation as a lease or a physical resource guarantee.
- Preserve the scope requirement in entry, group and prepared-result types.
  Require the intersection of the selected entries' constraints, while a union
  within one entry remains a union. Only explicitly pure entries permit
  omission of scope; widening a known entry cannot confer purity. Required
  inputs remain independent. Runtime identity checks remain authoritative
  even if TypeScript accepts a structurally compatible foreign facet.
- Reserve the own factory property `validateRunScope` for the adapter
  protocol. Reject raw factories carrying that property in either binding
  form, without evaluating getters; this includes unrelated metadata using
  the reserved name. Rename such metadata and use an unwrapped factory with
  `implement()(declaration, factory, scoped)`. Standalone `scoped(name, factory)`
  remains usable outside Assembly. Hidden closures, arbitrary casts and
  undeclared acquisitions are not covered by this guarantee.
- Keep Core semantics, canonical bytes, native Effect, Host authority, resource
  cleanup, LMU and plugin mechanisms unchanged. Do not add a runtime dependency,
  global registry, general context bag or disposal policy to Assembly.

## Consequences

This decision changes public Promise types and failure outcomes. Follow the
existing checked Changesets route for a coordinated pre-1.0 minor release and
actual dependent propagation. ADR-0033 and ADR-0034 require Conformance and
Observation minor releases with their changed peers. Select an Effect minor
for its changed paired peer range as well; retain its exact Effect runtime
peer and native behavior. The migration codemod handles directly recognized
previously wrapped calls when their scope name is already the implementation ID
and factory expression evaluation preserves it. Search for bound or locally
aliased calls and stored previously wrapped factories: they can remain unchanged
without diagnostics. Other cases, including custom names, reserved factory
metadata and widened annotations, require semantic review. The
accepted Consumer Module Standard, examples and package guides must agree with
this accepted successor. This decision authorizes only the following observed
Assembly breaking change, through the existing exact-fingerprint approval
route. It does not promote a released baseline. The installed Foundation
4.2.5 comparison against the current released baseline identified one Assembly
breaking change fingerprint:

`sha256:047f0a9b0d0f1fcecd8ace6a441ef015c9415804b8b388481393e10c3cf2d902`

Admit this exact fingerprint for Assembly only. Re-observe the final source
through the ordinary Foundation gate; another fingerprint requires a separate
review and decision. Keep released baselines owned by the existing publisher.

The qualification target is a real installed package cohort: missing, closed,
forged and foreign-copy facets reject before any factory; valid runs preserve
independent acquisition and cleanup, and Conformance retains the validator.
Type controls cover pure, nested, widened, mixed and impossible requirements in
NodeNext and Bundler. Preserve the native Effect-only installed consumer,
including absence of a Resources import. The existing exact-source CI, review
and publisher gates remain mandatory. No new product adoption, conformance
claim or live-update profile is authorized.

## Rejected alternatives

- A Host-only explicit guard: a forgotten call or a different Resources copy
  can still permit an earlier factory effect. This narrower guarantee remains
  available to existing consumers under ADR-0031.
- A required scope for every pure module: needless runtime context and migration
  cost where the module borrows or computes only.
- A generic context registry or new resource owner in Assembly: duplicates
  responsibility and hides dependencies. The validator is one finite captured
  contract, not an extensible execution service.
- Bypassing the public API comparison or editing an accepted baseline: neither
  demonstrates a compatible or authorized migration.
