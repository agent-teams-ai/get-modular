---
"@get-modular/assembly": minor
---

Reject descriptor unions that give one capability ID different value types or
revisions. Preserve complete feature maps, identical overlaps and unions
declared inside one capability value. Map construction requires one literal
ID and one literal revision per descriptor. Composition and runtime ownership
use the same contracts as before.

Migration (0.9 -> 0.10)

Better: a combined descriptor union fails before construction, including
conflicts on unused transitive capabilities. Inferred descriptors retain the
exact value type, including an explicit `undefined` in a value union.

Codemod: none. The correct migration depends on whether the caller reads
metadata, preserves the value type, builds a map, or must resolve a duplicate
contract.

By hand: replace `Contract<Id, unknown, Rev>` with `AnyContract` at an opaque
metadata boundary. Keep the exact value parameter where the value type is part
of the contract. For example, a generic `T extends AnyContract` can return the
unchanged descriptor as `T`. Keep specific ID and revision types where a
caller relies on them, and let `defineContract` infer its literal inputs when
deriving maps. When two definitions disagree, import the owner's descriptor or
resolve the intended revision at the source. Preserve complete descriptor
unions and separate interface bases. Generic Host helpers take
`C extends CapabilitySchema<C>`; supply a concrete derived map at the call site.

Check: run TypeScript and composition smoke tests for each affected Host. Check
the complete keys, values and tokens, and verify rejection of an unused
conflict in both separate bases and a combined union.
