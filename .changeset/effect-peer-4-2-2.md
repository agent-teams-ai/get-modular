---
"@get-modular/effect": minor
---

Qualify the adapter against Effect 4.2.2. The exact `effect` peer moves from
4.1.4 to 4.2.2. The package API is unchanged.

Migration (0.1 -> 0.2)

Better: Effect 4.2 fixes, including `Effect.all` and `Effect.forEach` skipping
pending work and waiting for cleanup when a sibling fails during startup.

Codemod: none - this is a dependency version move, not a source change here.

By hand: upgrade `effect` and `@get-modular/effect` together, then review the
Effect changelog from 4.1.4 to 4.2.2 for your own use of Effect.

Check: typecheck, then the composition smoke tests.
