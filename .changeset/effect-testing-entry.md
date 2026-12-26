---
"@get-modular/effect": minor
"@get-modular/conformance": minor
---

`@get-modular/effect/testing` adds `isolate` and `smoke` for native Effect
modules. It needs the optional peer `@get-modular/conformance`, which now
exports `fakeDependencies`, `portMemberViolations`, `portViolationError` and the
error code `conformance.cleanup.incomplete`.
