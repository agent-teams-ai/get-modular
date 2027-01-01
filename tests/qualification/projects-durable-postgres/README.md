# Projects PostgreSQL process-recovery qualification

This opt-in TEST campaign uses the published LMU PostgreSQL and Resources entry points. It verifies original receipt recovery and an independent product-store writer fence with real processes and a private PostgreSQL 19.0 cluster. It copies the current Projects History fixture source into its isolated directory so both Projects and LMU resolve against the frozen public dependencies. The ordinary memory, file and same-process live runners keep their existing launch paths.

Requires Linux x64, Node 26.12.1, npm 11.20.0, PostgreSQL 19.0 command-line binaries and flock. Use an already authorized machine and a short private scratch path. The evidence directory must be new. The default fixture combines the accepted Projects source with its live preparation variant. An explicit `PROJECTS_DURABLE_FIXTURE` may supply either the same repository-shaped fixture or a copy with the live preparation already materialized.

```sh
export PROJECTS_DURABLE_POSTGRES_BIN=/path/to/verified/postgresql-19.0/bin
export PROJECTS_DURABLE_SCRATCH_ROOT=/path/to/private-short-scratch
export PROJECTS_DURABLE_EVIDENCE=/path/to/new-projects-durable-evidence
sh tests/qualification/projects-durable-postgres/run.sh
```

The runner downloads the five exact registry archives, installs the private package with its frozen lock, runs strict TypeScript and validates the SHA-256, npm SRI and installed versions before starting PostgreSQL. The private manifest, lock and TypeScript sources are fixture files. The runner materializes their unchanged bytes only inside the disposable consumer, where the strict TypeScript check includes every source file. `fixture-sources.json` identifies every staged Projects source file and its SHA-256, including an override. The database uses only 0700 Unix sockets. It runs the original-intent kill, committed-before-ack kill, business lock and stale-owner checks, public LMU lock race and invalid data reopen. For the committed-before-ack case, database counters prove zero replay before a new authorized rename runs under B. A third process reads both entries. Compiled and installed package data is discarded after a verified native close. A run with unconfirmed native cleanup retains its unique scratch directory for recovery.

Use this command as an explicit Linux qualification step when a providing product requests it. No workspace production dependencies, product profile or protected shipping gate are required by this independent candidate.
