# Installed Projects live-update qualification

<!-- cspell:words mktemp -->

The Assembly suite includes an opt-in Projects Host test for replacement, original
publication, cleanup, and native Effect scopes. It uses the archive cohort listed
below and this fixture's frozen npm lock. The default Assembly invocation reports
the opt-in test as skipped. This lets the regular suite retain its offline
execution path.

Provision and run the opt-in profile with Node `>=24.22.3 <25` or
`>=26.12.1 <27`, as required by the locked LMU 0.6.0 package. On Node 26,
put 26.12.1 or newer on `PATH` for these commands. The repository's pinned
Node 26.11.1 remains the runtime for the regular suite.

| Package | Exact version | Source |
| --- | --- | --- |
| `@get-modular/core` | `0.9.0` | Get Modular `5303c6b73c4807de64451d2e27e0809cf8340121` |
| `@get-modular/assembly` | `0.9.0` | Get Modular `5303c6b73c4807de64451d2e27e0809cf8340121` |
| `@get-modular/resources` | `0.3.0` | Get Modular `5303c6b73c4807de64451d2e27e0809cf8340121` |
| `@get-modular/conformance` | `0.7.0` | Get Modular `5303c6b73c4807de64451d2e27e0809cf8340121` |
| `live-module-updates` | `0.6.0` | Live Module Updates `58e03be458be7806881e65db60beb1624182e4b0` |
| `@get-modular/effect` | `0.4.0` | Get Modular `5303c6b73c4807de64451d2e27e0809cf8340121` |
| `effect` | `4.2.2` | Published `effect@4.2.2` |

Every archive in the cohort except `effect@4.2.2` is a local TEST pack of the
named source tree. The version numbers match the published npm packages, but the
registry bytes differ: the registry archives were packed at earlier sources
(`f9b4a0e679505540c019cfe4a518c3af19698269` for Get Modular and
`afcb2273e6ab8bf9ae3b7ac716b7c65e9d85a252` for LMU), not at the merged cohort.
The fixture lock keeps `file:` references and the matching sha512 integrity
values, so an install cannot substitute the registry bytes.

| Archive | SHA-256 |
| --- | --- |
| `get-modular-core-0.9.0.tgz` | `799771dbb641c2172098819fa95e4fcdfb5d2216bd18d775eb7883e83dc1041a` |
| `get-modular-assembly-0.9.0.tgz` | `85f2833cd2e21b23ab9211806b7a878e83d9d9ff2d7a422a8d74054e8b6047d4` |
| `get-modular-resources-0.3.0.tgz` | `e53066c853502148f17f774389916eaeb1020a9300ad62b1410291c46cb2aab0` |
| `get-modular-conformance-0.7.0.tgz` | `4939c7dbf8ad9c27f18ec97499291527e9bf33f5f4562cb6e54d45b1ad100200` |
| `get-modular-effect-0.4.0.tgz` | `edd9234698a83bd3985596fde30e2961b7bdd9542d2169836b6c1940431b3dbc` |
| `live-module-updates-0.6.0.tgz` | `bb63ce51778e5db3ac91c0a2f2d62d59a5da9a4bb0eee2e4d5d1a6a5692da08b` |
| `effect-4.2.2.tgz` | `347b03a6c8a3add44526f9da660063478b4a9f52fbe4ae98b7cfc0be644b3da0` |

Prepare the seven archives under a local `archives` directory. The archive names
and SHA-256 digests are recorded in the Assembly runner, and the fixture
`package-lock.json` records their sha512 integrity values. On a clean checkout of
Get Modular `5303c6b73c4807de64451d2e27e0809cf8340121`, the five Get Modular
archives were reproduced with the frozen lock, then each package was packed once
after its own build. The LMU archive was built from the source of
`58e03be458be7806881e65db60beb1624182e4b0`; its `dist` bytes equal a fresh
`pnpm install --frozen-lockfile --ignore-scripts && pnpm run build` of that
commit. `effect@4.2.2` is the published archive. A different packer produces
different container bytes, so the runner digest check fails until the recorded
values above are updated together with the fixture lock and runner pins.

```sh
inputs=$(mktemp -d)
mkdir "$inputs/archives" "$inputs/consumer"

# Run in a clean Get Modular checkout at 5303c6b73c4807de64451d2e27e0809cf8340121.
bun install --frozen-lockfile
bun run assembly:build
bun run resources:build
bun run conformance:build
bun run effect:build
# `pnpm pack` refuses the repository's bun packageManager field. For packing
# only, set the root packageManager to `pnpm@11.20.0`; package archives keep
# their own manifest, so the packed bytes do not include the root manifest.
for package in core assembly resources conformance effect; do
  pnpm --dir "packages/$package" pack --pack-destination "$inputs/archives"
done
# Place the LMU archive built from 58e03be4… and the published effect-4.2.2
# archive in "$inputs/archives" as well.
```

To provision an empty machine, run the installed lock once with network access
after placing those archives. A previously provisioned archive directory and npm
cache can be used directly.

```sh
fixture=tests/qualification/consumer-fixtures/projects-history/variants/live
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

## Recorded observation

On 2027-01-01 the focused replay passed on the cohort above with Node 26.15.1 on
macOS arm64: 127 installed tests and strict TypeScript passed, including the nine
native Projects cases. The modes test exercised the same client in static,
disabled and live profiles; the disabled Host refused the update before selecting
or loading B with zero B preparations, publications and business writes, while
live replacement served new calls from B and finished the accepted A call. A
separate installed consumer built from only the Get Modular Core and Assembly
archives, with no `live-module-updates` in `node_modules`, ran the same client,
resolved `live-module-updates` as `ERR_MODULE_NOT_FOUND`, and emitted declarations
without an update dependency. The Linux replay and product adoption remain
pending.
