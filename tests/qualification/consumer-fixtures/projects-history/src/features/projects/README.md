# Projects TEST feature

## Feature card

- Purpose: rename a project with an expected revision and read its confirmed rename history.
- Parent: none.
- Publishes: `example/projects/rename` r1 for commands and `example/projects/history` r1 for queries. Projects defines `example/projects/store` r2 and `example/projects/session` r2 for the store and session providers.
- Consumes: the store and the Host's borrowed session through their respective ports.
- Modules: `example/projects/rename/default` handles rename and the confirmed history query.
- Sub-features: none.
- Expected growth: independent store providers and a sibling History view consume the same contracts.
- Likely split seams: persistence and presentation remain sibling features. Name validation stays inside Projects domain.
- Split signals now: 1/12 modules, 2/20 use cases, depth 1/3, aggregate Projects.

A successful rename commits the normalized name, next revision, and one history entry together. Authorization and name validation precede store access. A confirmed result carries the revision of that operation. A store checks the expected revision before comparing names and returns a single immutable snapshot for history reads.

The file and memory store adapters live in this feature beside the ports and data they implement.
The adjacent provider feature compositions call the curated storage entry points under
`projects/composition/` and retain their own factory and resource lifetime.
The application consumes its project store port independently of either implementation.
