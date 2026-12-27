---
"@get-modular/core": minor
"@get-modular/assembly": minor
"@get-modular/resources": minor
"@get-modular/conformance": minor
"@get-modular/observation": minor
"@get-modular/effect": minor
---

Coordinated Promise resource-scope contract accepted in ADR-0047. Exact-source
release qualification remains required. Validate declared scope requirements
before factories, preserve them in preparation and Conformance wrappers, and
keep the exact Core/Assembly pair. Observation moves with its Resources peer
under ADR-0034. Effect moves with its changed Core/Assembly peer minor; native
Effect construction and the exact Effect runtime peer remain unchanged.

Migration (0.8 -> 0.9)

Better: missing or invalid declared resource scopes fail before factory effects;
scoped entries retain their required scope type through groups and preparation.

Codemod: `node <absolute-get-modular>/architecture/tooling/codemods/run.mjs 0.8-0.9 <absolute-consumer-repo> --write`.

By hand: review custom adapter validation and custom scope names; use
`implement()(declaration, factory, scoped)`, pass `scope.resources` to `run`, and
retain the specific scope type in annotations or infer it. Only explicitly pure
entries may use `NoScope`. Handle the new context failure in exhaustive outcome
switches. Keep the qualified peer cohort selected by the checked version plan.
The canonical adapter uses the implementation ID as the module scope name.
For previously customized names, review any Host routing, alerting or debt
report mappings that depend on scope paths. Migrate those mappings before
switching the binding; do not assume the old paths remain stable.
The codemod reports factory-producing expressions (such as calls and property
reads) at directly recognized `implement()` calls for manual review because
moving the scope-name read past their evaluation could change that name.
Bound or locally aliased calls, and previously wrapped factories saved in variables,
can remain unchanged without a diagnostic. Search for those bindings and
migrate them by hand; preserve evaluation order and verify paths. The own
factory property `validateRunScope` is reserved for the adapter protocol;
rename unrelated metadata using that property before binding, including when
passing the adapter explicitly.

Check: typecheck, then composition smoke tests with valid, missing, closed and
foreign-copy scopes. Confirm invalid runs start no factories and valid runs
release their own resources; verify affected Host cleanup-debt paths and alerts.
