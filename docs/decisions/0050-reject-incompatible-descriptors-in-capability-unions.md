---
id: ADR-0050
type: adr
status: accepted
approved_by: product-owner-delegated-orchestrator
accepted_at: 2027-01-01
owner: architecture
summary: Validate retained descriptor identities in capability unions while preserving complete feature maps.
related:
  - ADR-0032
  - ADR-0035
  - ADR-0041
---

# ADR-0050: Reject incompatible descriptors in capability unions

## Context

[ADR-0041](0041-preserve-complete-feature-maps-with-descriptor-unions.md)
defines complete feature maps and retains TS2320 when separate bases
disagree, even for an unused transitive capability. Folding those descriptors
into one `CapabilitiesOf` base allowed incompatible values or revisions to
merge under one ID. TypeScript could also reduce some inferred descriptor
unions when one capability value type was assignable to another.

## Decision

Assembly checks the descriptors kept in each `CapabilitiesOf` map. Compare
only descriptors sharing an ID. All occurrences must agree on the value type
and revision, and each descriptor must have one literal ID and revision.
A union declared as one descriptor's value is a single value type.

Keep the complete descriptor union and separate interface bases prescribed
by ADR-0041. Separate bases retain TS2320 and identify the disagreeing
sources. One combined interface base fails with TS2312. A combined map also
fails the schema check at `assemblyFor` or the declaration check when passed
to `implement` or `input`. Native Effect uses the same declaration check.
Release checks retain the owner of the runtime graph and resource lifetime.

A descriptor's type-only value witness is invariant so the checked program
retains differing values in inferred unions. Use `AnyContract` for intentionally
opaque metadata. A type alias can name the invalid diagnostic type without
using it. A caller can also erase information with type projections or build
a smaller manual map. This check covers the descriptor types that reach the
map. The CMS continues to require complete source lists and compiled parity.

This decision extends ADR-0041 by closing the combined-base failure it
recorded. It preserves the separate-base recipe, historical evidence and
accepted ADR bytes.

## Consequences

- Existing literal authoring, valid manual maps and runtime wire tokens retain
  their shape. Generic Host helpers accept a map constraint and callers supply
  a concrete map.
- Assigning a concrete descriptor to `Contract<Id, unknown, Revision>` is a
  breaking type change. A minor release carries migration guidance for that
  boundary and for explicitly widened descriptor identities.
- Validate the extracted CMS examples, the transitive conflict controls and
  package type fixtures with the pinned and minimum compilers. Qualification
  and profile pins use exact reviewed source commits and retained bytes.

## Rejected alternatives

- Accept the combined union and rely on review to detect duplicate IDs. That
  leaves the omission observable only in separate-base authoring.
- Turn every conflicting entry into `never`. A value of type `never` satisfies
  the schema constraint and can let an unused disagreement through.
- Compare every descriptor with all descriptors in the full map. Group by
  ID so unrelated keys do not require compatibility comparisons.
