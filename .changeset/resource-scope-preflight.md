---
"@get-modular/core": minor
"@get-modular/assembly": minor
"@get-modular/resources": minor
"@get-modular/conformance": minor
---

Candidate for the coordinated Promise resource-scope contract. Admission and
release qualification remain required. Validate declared scope requirements
before factories, preserve them in preparation and Conformance wrappers, and
keep the exact Core/Assembly pair. Native Effect construction is unchanged.

Migration (0.8 -> 0.9)

Better: missing or invalid declared resource scopes fail before factory effects;
scoped entries retain their required scope type through groups and preparation.

Codemod: `node <absolute-get-modular>/architecture/tooling/codemods/run.mjs 0.8-0.9 <absolute-consumer-repo> --write`.

By hand: review custom adapter validation and custom scope names; use
`implement()(declaration, factory, scoped)`, pass `scope.resources` to `run`, and
retain the specific scope type in annotations or infer it. Only explicitly pure
entries may use `NoScope`. Handle the new context failure in exhaustive outcome
switches. Keep the qualified peer cohort selected by the checked version plan.

Check: typecheck, then composition smoke tests with valid, missing, closed and
foreign-copy scopes. Confirm invalid runs start no factories and valid runs
release their own resources.
