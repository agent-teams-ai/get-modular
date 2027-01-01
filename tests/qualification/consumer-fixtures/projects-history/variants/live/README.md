# Installed Projects live-update qualification

<!-- cspell:words mktemp -->

The Assembly suite includes an opt-in Projects Host test for replacement, original
publication, cleanup, and native Effect scopes. It uses the public archive cohort listed below and this
fixture's frozen npm lock. The default Assembly invocation reports the opt-in test
as skipped. This lets the regular suite retain its offline execution path.

Provision and run the opt-in profile with Node `>=24.22.3 <25` or
`>=26.12.1 <27`, as required by the locked LMU 0.6.0 package. On Node 26,
put 26.12.1 or newer on `PATH` for these commands. The repository's pinned
Node 26.11.1 remains the runtime for the regular suite.

| Package | Exact public version |
| --- | --- |
| `@get-modular/core` | `0.9.0` |
| `@get-modular/assembly` | `0.9.0` |
| `@get-modular/resources` | `0.3.0` |
| `@get-modular/conformance` | `0.7.0` |
| `live-module-updates` | `0.6.0` |
| `@get-modular/effect` | `0.4.0` |
| `effect` | `4.2.2` |

Prepare the seven public archives under a local `archives` directory. The
archive names and SHA-256 digests are recorded in the Assembly runner. The
fixture `package-lock.json` also records their npm integrity values. To provision
an empty machine, run the following once from the Get Modular repository root
with network access. A previously provisioned archive directory and npm cache
can be used directly.

```sh
fixture=tests/qualification/consumer-fixtures/projects-history/variants/live
inputs=$(mktemp -d)
mkdir "$inputs/archives" "$inputs/consumer"
npm pack --ignore-scripts --registry=https://registry.npmjs.org/ \
  --pack-destination "$inputs/archives" \
  @get-modular/core@0.9.0 @get-modular/assembly@0.9.0 \
  @get-modular/resources@0.3.0 @get-modular/conformance@0.7.0 \
  live-module-updates@0.6.0 @get-modular/effect@0.4.0 effect@4.2.2
cp "$fixture/package.json.fixture" "$inputs/consumer/package.json"
cp "$fixture/package-lock.json" "$inputs/consumer/package-lock.json"
(cd "$inputs/consumer" && npm ci --ignore-scripts --no-audit --no-fund --strict-peer-deps --engine-strict \
  --registry=https://registry.npmjs.org/ --cache "$inputs/cache")
```

The cache must contain the locked test tools for the platform that runs the
check. Set the paths on an invocation of the supported Assembly profile.

```sh
GM_PROJECTS_LIVE_ARCHIVE_DIR="$inputs/archives" \
  GM_PROJECTS_LIVE_NPM_CACHE="$inputs/cache" bun run assembly:test
```

For a focused replay, use the same two environment variables with
`node --test tests/assembly/projects-history-live.test.ts`. Read the output for
the installed Projects count and the strict TypeScript result. The runner uses
`npm ci --offline`, verifies the archive digests, and runs the materialized root
against its own installed dependencies. A missing package, empty cache, or
changed archive fails an opted-in run.

The native test uses an Effect Scope for each Projects generation. The Scope
finalizes its descriptor and native services. LMU manages admission and waits
for that Scope's cleanup report. The Host retains ownership of the borrowed
store across generation changes.

The modes test exercises the same Projects client against the borrowed static
root, a Host with replacement disabled, and a live A-to-B replacement. Its B
root is a separate TEST implementation; the Host checks its source digest and
the test observes a real B history invocation. A control that returns A under
the B marker fails that observation. The static isolation test runs separately
without resolving LMU and checks the client's emitted declarations. These tests
establish only the selected synthetic profiles, not production plugin admission
or general live-update readiness.
