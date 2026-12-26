# npm publication

The owner authorized automatic publication and promotion of the public
packages on 2026-10-20. `latest` is the intended tag for each package. The
public lifecycle kernel is admitted by ADR-0045. The release inventory includes
it, builds its archive and verifies the downloaded package in an isolated typed
consumer before promotion. Package readiness remains a separate decision. This
workflow changes release delivery;
it does not change package versions, APIs, accepted ADRs or conformance claims.

The repository owns version selection, exact-source CI qualification, archive
preparation and the installed consumer. The organization owns the reusable
[publisher](https://github.com/agent-teams-ai/.github/blob/main/.github/workflows/npm-publish.yml),
pinned by commit in [the caller](../../../.github/workflows/npm-release.yml).
The shared mechanism validates the artifact protocol, uses npm Trusted
Publishing, reconciles uncertain uploads, downloads registry bytes and promotes
tags. It has no dependency on Get Modular tooling or package policy. This
keeps the common npm invariant reusable while package qualification remains local.

## Source candidates

[ADR-0044](../../../docs/decisions/0044-admit-checked-public-release-automation-and-effect.md)
admits Effect and its coordinated release. The source-only `0.0.0` candidate
still stops preparation before publication. Unknown public packages fail closed.
The checked version route selects the matching versions before release; the
candidate cannot be published beside Assembly 0.7.1.

## Normal release

1. Use the Changesets version branch and the
   [checked version route](../release-candidate/README.md). Changesets 3.0.2 is
   the sole version and dependent propagation engine. The wrapper qualifies its
   actual candidate before the action can commit or push. The separate existing
   public API baseline procedure retains its owner and scope. Merge the reviewed
   version change through the normal required CI gates. Do not raise versions
   on every main commit or publish the private candidate.
2. A completed `CI` run on main wakes `npm release`. Preparation requires the
   exact current main source, the actual `.github/workflows/ci.yml`, and every
   expected job from that run attempt to have succeeded. Matrix job names are
   expanded from the checked-in workflow. The accepted Bun/Node runtime matrix retains all lanes,
   nine aggregates and one installed Node 24 compatibility job. Missing, skipped,
   cancelled, duplicate or foreign-source jobs fail admission. An older
   `workflow_run` is skipped when its source differs from `github.sha` or live main.
3. Automatic runs compare current public versions with live npm version and
   `latest` metadata after exact-source CI. A missing version or candidate awaiting
   promotion needs release; all current versions already on `latest` skip. This
   also catches a pending version when a newer documentation commit superseded
   its original CI. Read-only requests have three bounded attempts and distinguish
   a permanent HTTP 404 from network failure. A registry `latest` newer than the
   source version fails closed to prevent accidental regression. An explicit
   main-branch workflow dispatch can reconcile the same versions without a bump,
   still requiring exact-source CI and no version regression. CI has no retained
   full package artifact, so new candidates use the existing build commands
   and are packed once.
4. Preparation uploads `npm-release-<run_id>-<run_attempt>`. The shared `publish`
   phase publishes or reconciles candidate versions, verifies downloaded bytes
   and uploads the same manifest, downloaded archives and receipt as
   `npm-release-<run_id>-<run_attempt>-registry`.
5. The credential-free `verify` job validates both manifests, hashes and the
   receipt's source and run ID, then installs the registry archives outside the
   source workspace. It runs the existing installed public-root consumer and a
   strict TypeScript 7 consumer using the six packages and Effect 4.2.2.
   The latter also executes native Effect acquisition and finalization, typed Assembly wiring, observation,
   module scope closure and a Conformance-isolated module. No consumer repacks.
6. Only successful consumer verification allows the shared `promote` phase to
   set every intended `latest` tag. A failed upload/read-back, hash mismatch or
   consumer check leaves promotion blocked. Repository concurrency serializes
   these runs without cancelling an active publication.

Preparation and verification have `contents: read` and `actions: read`, with no
OIDC grant. Only calls to the protected reusable publisher have `id-token: write`
and `actions: write`; the latter permits retiring its own bounded intent artifact
after successful registry reconciliation and receipt retention.
The protected `npm` environment and each package's npm Trusted Publisher must
admit this caller and the reviewed reusable workflow. No npm write token belongs
in repository secrets. npm interactive authentication is only needed for initial
publisher configuration or a provider-required bootstrap.

For lifecycle-kernel, configure its Trusted Publisher only when the first
qualified publication is ready: npm expires a newly configured publisher that
does not complete its first successful publication within two days.

For a new npm name, the provider requires package registration before a Trusted
Publisher can be configured. Bootstrap only from the exact archive prepared by
the qualified release run, retain its hashes and publish it under a non-default
candidate tag. Configure `npm-release.yml` in the `npm` environment with both
publish and dist-tag permissions. Then run the normal reconciliation path; it
must verify the registry bytes and installed consumer before promoting `latest`.
Do not repack or replay an uncertain upload. The initial interactive upload is
distinct from the subsequently verified OIDC route and its provenance.

The first Effect release, `@get-modular/effect@0.1.0`, completed this route on
2026-11-14 together with Core/Assembly 0.8.0, Resources 0.2.2, Conformance 0.5.2
and Observation 0.2.1. The [release run](https://github.com/agent-teams-ai/get-modular/actions/runs/43594353505)
passed publication, installed-consumer verification and promotion. Effect's
initial archive was registered interactively from the qualified release artifact
and therefore has no npm provenance attestation; its Trusted Publisher was then
validated for future automated releases.

## Existing qualified bytes

[The retained Observation release](../../../research/releases/observation-0.1.0/release-intent.md)
qualified Core/Assembly 0.6.0, resources 0.2.0, conformance 0.4.0 and observation
0.1.0. That historical record retains its original pending-publication wording.
The owner's 2026-10-20 delivery instruction authorizes this automation and all
five `latest` targets; the archived intent is not rewritten.

`policy.ts` binds each retained version to its qualified package Git tree,
SHA-256 and SHA-512 integrity. Preparation reuses those exact archives only if
that version and current package tree match, then verifies both hashes before
copying. Package metadata, README, changelog and license are inside those trees.
The historical commit `2cd561688bb223f944425718cc093e55ff4bc20d` is not an
ancestor of current main. Explicit CI setup materializes only that fixed commit,
requires tree `f04c469d8070a16a6b81c787eab72f2fd483c56b`, and retains it at
`refs/qualification/retained-observation-0.1.0` before a Node profile is cloned.
The selected clone verifies and retains the same exact object. Offline/local
qualification requires that pinned history to be available already; tests never
fetch it or accept missing-path fallbacks.
Root build scripts, compiler/pack configuration, lockfile, toolchain selection
and root license must also match the qualified release source; root development
scripts unrelated to package construction may evolve independently. Input drift
fails closed and requires a reviewed new release or retained-evidence binding.
Reuse claims only the earlier qualified package bytes, not qualification of a new
production implementation. New repository tooling and workflow changes still
require exact current-source CI. Same-version package source drift fails with
`release.retained-source-drift`; changing a tree never silently repacks an
already published version. New versions build from the qualified current source.

Other releases are packed once. When npm already has the same coordinate, the
current route checks registry SRI and compares the complete fresh and registry
payloads and modes before selecting the original registry bytes. A mismatch fails.
If the registry already has different bytes for that version, reconciliation
fails. Preserve the original artifact and registry observation, inspect the
mismatch and repair the version/release evidence. Never normalize, replace or
re-upload a published version to hide a mismatch. A future retained release can
extend this narrow binding only with its own reviewed qualification evidence.

### Accepted Resources validation input successor

The accepted Resources fix `ddf1e0b0053f546f12ca70190b237b4f7e78d09d`
changes only three validation declarations in `architecture/checks/leaf-packages.mjs`:
its required close-reentrancy test, its strict test-tooling project and its test
command. The release policy admits only this exact whole-file successor:

| Input | Git blob | SHA-256 |
| --- | --- | --- |
| Historical `2cd561688bb223f944425718cc093e55ff4bc20d` | `d998b031c65e7f5065e618552f429588569c094f` | `99a674571bf715046fe6867c3d0f4caefa4ef3142f73c4747fe2cbbc34800573` |
| Accepted `ddf1e0b0053f546f12ca70190b237b4f7e78d09d` | `5c450cb84c9a077d7203313eb18e2eee8d24faf7` | `d697d331dcff6a70884e83f4d7e47303249c8b5b83dae9316b3a7e455638ff26` |

The builder reads the selected row's `root` directly and derives outputs from
`subpaths` through `leafBuildOutputs`; those fields, build commands and all executable helpers are
unchanged. Independently stated replacements on the real historical Git bytes
must reproduce the complete accepted file. Any further validation, row, root,
subpath, build or helper edit fails the whole-file identity check. The relation
applies with or without the development dependency successor below; every other
compiler, build and dependency input retains its existing guard.

This preserves `retainedSource`, the original package-tree catalog, all retained
archives and historical qualification records. At the original preparation
checkpoint, the changed Resources source rejected reuse at `0.2.0` and required
its genuine Changesets patch release. The owning release below subsequently
published that correction as `0.2.1`.
The focused regression first failed against the previous policy with
`release.retained-build-input-drift`. The corrected policy then passed all seven
npm-release tests. An isolated TEST checkout installed the previously qualified
`@agent-teams/release-checks@0.0.0` archive with its actual pnpm resolution and SRI:
`sha256:d5e6eb3a48ea65f900ec18060dc1bfdb46fa2c3b694d2db1b239c698329318fe`.
Strict TypeScript 7.0.2, all seven npm-release tests, all fifteen release-candidate
tests and the complete docs protocol gate passed. The qualification owner checked
all seventeen copied source files before and after each command; each binding
remained exact throughout that run. This repeated an earlier run whose individual
commands passed but whose final source-binding assertion failed; that earlier run
is not a qualified source receipt.

This records the original preparatory checkpoint. At that time, exact-source
full CI and public registry archive/receipt/installed-consumer qualification
were pending, and production admission integrity remained null. The current
admitted dependency and its later installation evidence are recorded below.

### Release checks development dependency successor

The historical retained-tooling relation permits one bounded development
dependency addition and preserves the five original source tree, archive and
checksum records. When applying that relation, the checker requires root build
commands, toolchain inputs and every other development dependency to equal
`2cd561688bb223f944425718cc093e55ff4bc20d`. Those rejecting checks are unchanged;
they do not describe the separately accepted current Bun/Foundation 3 runtime
or authorize a broader historical-input exception.

The root development dependency must be `catalog:` and its workspace catalog
must select exactly `0.1.0`. The lock must add exactly the matching default
catalog record, root development importer record, package resolution and empty
snapshot. The package resolution has only its approved SHA-512 integrity and
exact engines. Runtime, peer and optional edges, resolution aliases, extra
importers and unrelated graph changes reject. The checker validates these exact
records before removing only those records for comparison of the remaining
complete parsed workspace and lock. Git blob identities bind both supplied
texts to the current and retained source; copied historical text cannot hide a
different current lock.

The [admission record](release-checks-adoption.json) records
the independently qualified public version `0.1.0` integrity. Its installed-package,
strict TypeScript 7.0.2, conformance and signature/provenance checks passed on
2026-10-26. The owner managers generated both authentic locks, and separate
Bun 1.4.3 and unchanged-source Node/pnpm 11.20 installations passed strict
TypeScript and focused Host qualification at `32c59334b43fc3aaec48fe8f2fffa056a7716092`.
[PR #214](https://github.com/agent-teams-ai/get-modular/pull/214) merged that
adoption as `b1866ac5328231b7fe1d63ed136e7a905a2facc1`, after the current runtime
migrations in [#206](https://github.com/agent-teams-ai/get-modular/pull/206)
and [#212](https://github.com/agent-teams-ai/get-modular/pull/212).
The earlier disposable `0.0.0` installation remains API preparation evidence.
Historical archive admission stays bounded by its original source/cohort policy.
New metadata routing still requires its own exact-source CI and public consumer
qualification; the merged dependency alone does not complete M3.

The original Resources-only preparation retained four unchanged package trees.
Those observations remain bound to that earlier source; the released base below
has five new versions outside the historical retained-version catalog. After
adoption, run the existing manual current-main publication dispatch and verify
downloaded archives and consumers; an automatic same-version skip is not
reconciliation proof.

## Released base for prepared adoption

[The owning release PR #208](https://github.com/agent-teams-ai/get-modular/pull/208)
merged as `7131d0d7a6bb5dd4c3e8906ccac065c0be0e0333`. Its exact-source
[CI run](https://github.com/agent-teams-ai/get-modular/actions/runs/39610900906)
and [publication run](https://github.com/agent-teams-ai/get-modular/actions/runs/39612969025)
completed successfully. Publication executed prepare, publish, installed-consumer
verification and promotion. Its source-bound registry evidence records all five
uploads; independent npm reads on 2026-10-21 confirmed each exact version,
matching integrity and intended `latest`:

| Package | Published version and `latest` |
| --- | --- |
| Core and Assembly | `0.7.0` |
| Resources | `0.2.1` |
| Conformance | `0.5.0` |
| Observation | `0.2.0` |

The preparation branch incorporates this released source, including the promoted
API baselines, accepted decisions, package versions/changelogs and Assembly
tooling checks. Its release-checks Host permissions remain unchanged. The
historical archive catalog, archive bytes and checksums also remain unchanged;
this synchronization adds no retained binding for the new versions.

The released tree has only `config.json` in `.changeset/`. After the real public
leaf installation and lock/SRI qualification, collect the official current
Changesets plan. If it still has no releases, use the existing no-release path;
do not create an artificial intent or reproduce the already published release.

This owning publication qualifies source `7131d0d7`; it did not qualify the later
adoption source. PR #214 subsequently admitted the dependency. Reconcile each
new qualification source through the existing publication route. Its ordinary
current-source packing is distinct from the exact current-cohort original
archive selection described below. Every registry-byte mismatch remains
visible; never substitute an old manifest, invent integrity or broaden the
historical retained-input guards to hide one.

## Artifact protocol and recovery

The original artifact contains only `release.json` and the public package archives.
The manifest has `schemaVersion: 1`, `repository`, `source` equal to the caller's
`github.sha`, and `packages`. Each entry has `name`, `version`, `file` (a safe
`.tgz` basename), `sha256` and `integrity` (`sha512-...`). It contains no token,
provisional tag or run ID. The shared receipt adds `complete: true`, `runId` and
`candidateTag` equal to `candidate-run-<runId>`, and binds the exact same package
entries. Downloads come from the same workflow run;
artifact names include the attempt so reruns cannot replace earlier artifacts.

On uncertainty, retain the Actions artifacts and job logs. The shared publisher
performs one candidate upload attempt and bounded registry reconciliation. A
fresh main-branch dispatch starts a new serialized reconciliation run and uses
the same qualified retained bytes where available. It never automatically bumps
a version or retries an uncertain upload as if it had definitely failed. Inspect
both publish and verify before considering publication complete; a green prepare
job or npm metadata alone is insufficient. After a main advance, use exact-source
CI for that new main rather than replaying an older source.

Focused development checks are `pnpm tooling:native:typecheck` and
`node --test tests/npm-release.test.ts tests/release-candidate.test.ts`. They are included in the normal runtime
policy gates and closed root script roster. `assembly:typecheck` also checks the
public consumer fixture. The full repository gates and genuine Actions execution
remain required delivery evidence; local fixtures alone do not prove npm OIDC.

## Scoped standard review

The release tooling and installed consumer are development-only, within the
existing `repository.development` boundary and outside the production scope of
the adopted Feature Module Standard v1 profile. This delivery extends its real
strict compiler/test gates without changing module contracts, lifecycle ownership
or a consumer adoption profile.

Reviewed on 2026-10-20: canonical main
`077434e34d75506a610bc9271f8b5b9d5718c876` has the same complete Consumer Module
Standard bytes as the implementation base: Git blob
`ae6792543bd19acc948e177e8d55632c9d51134e`, SHA-256
`c2fe582a14ff6e79620b232ca7ffc914afb0474ec21fd43f208251dd7252f4a3`.
No standard semantic delta is introduced here. The disposable consumer follows
explicit contracts, a single writer, read-only facets and subscriber-owned
resources; it is a publication smoke test, not production adoption or a new
conformance claim.

The separate pending SDK growth review retains its historical reviewed-current
pin `24d6557a1b04b01a3a73c64b1d9a9afd83d89c8f` (blob
`63540f7b0420134ba685002d01770da2f213c65a`). Its delta to current guidance includes
module resource scopes, run inputs, contract descriptors, entries/groups,
profile completion and observation, with 984 added and 44 removed lines.
That record belongs to the existing SDK growth HOLD, not this development
boundary; its pin and frozen evidence are preserved. Full current-standard
migration and external SDK authority remain pending in that owner track. This
release workflow does not activate it or use its historical pin as current
production guidance.

## Current cohort integration

The prepared Host intentionally incorporates accepted main `081ae02b` (PR #206
and #212), preserving Bun 1.4.3, Foundation 3.0.0, FMS 0.3.0, Stack 0.1.1
and the unchanged shared publisher `ff94f771`. The standard document at that
checkpoint is Git blob `df4eff7235ac781ec574903c6b2aec13bcd7bfaa`, SHA-256
`3c5814ebf1ab1bd17688e49955aa0baa2ee91dd3a369adcea4d38aaccd53ba86`.
Its reviewed delta from the prepared branch changes five repository verification
commands to Bun; the owning SDK evidence migration is retained unchanged.
The earlier review observations above remain historical. SDK activation remains
on HOLD. This tooling integration changes no production composition boundary.

The preceding reviewed standard was source checkpoint
`16d096d23d4a0232c4eab46520d42153baa4e338`, Git blob
`12ccc2fa8a6f267d1008bc6fec64a055923d7f78`, SHA-256
`ef5044eef1da7a01f3ca40323cd17d9f2597fc22b5abb905c7c77e5318b408d7`.
Its two-hunk delta clarifies existing subscription acquisition custody and the
strict TypeScript example runner. It changes no composition contract or
release-tooling boundary. The preceding preparation-envelope and ADR-0043 native
Effect reviews, their exact deltas and all earlier reviews remain authenticated
by the SDK guidance owner. Ordinary Promise ownership remains intact. This
source-candidate pin does not claim registry publication, production adoption
or SDK activation.

The previous lifecycle-publication successor is source checkpoint
`cc90c715ef4ebc0284fb61f37ffab0a1e7565f80`, Git blob
`daa5695bc70bf257721595b936d96f0e9fa54d3c`, SHA-256
`c54d74ee921f892c0982c7551402e4dcc9b17b5ec10e0d8e5ea191b8756df7e3`.
Its retained review keeps G1 and product adoption separate from release.

The current diagnostic-allocation successor is source checkpoint
`8c6012fc63e3237120db556856a3b979d2450c61`, Git blob
`8a0c128400f90a65dd7385b9e6153042414bb418`, SHA-256
`10ab5f59997da8163b24fdab534d73782ef3bfe0af6365f110f99ad1b8a2de4c`.
Its retained review bounds diagnostic candidate allocation and changes no
release-tooling boundary; G1 and product adoption stay separate from release.

## Coordinated metadata patch

ADR-0042 admits only Core/Assembly 0.7.1 with Conformance 0.5.1, Resources 0.2.1
and Observation 0.2.0. The checked version route uses the ordinary installed
public Foundation promoter in a private trusted release workspace, and its
independent replay authenticates the exact two Core/Assembly baseline outputs.
Preparation feature changes do not write those baselines. Public package versions,
changelogs and peer minimums come from Changesets. Exact-source CI, archive
identity, installed consumers and publication reconciliation remain separate
requirements; this admission is not a release completion claim.

For only this exact cohort, Resources 0.2.1 and Observation 0.2.0 keep their
original authenticated registry archives. Ordinary current build and pnpm pack
run first. The Host requires the fresh and original archives to have exactly
the same complete file inventory, modes, sizes, content bytes and package
manifests. The existing bounded inert archive reader rejects duplicate paths,
escapes, links and unknown physical entry types. Fixed registry URLs, SHA-256
and SHA-512 pins authenticate the original bytes; source/decision/cohort or
payload drift rejects before publication. The other three packages keep their
ordinary fresh archives.

The fresh Resources/Observation containers differ from their original public
archives even though their complete payloads match. Preparation always selects
the original registry bytes for those two coordinates, including when container
bytes happen to match. It never substitutes a fresh integrity for an already
published version. Separate preparation evidence retains both archives,
identities, complete inventory comparison, current qualification source/cohort
and selection reason. The publisher artifact remains only `release.json` and
its five selected archives. Its current source identifies this qualification;
it does not relabel the original publication's provenance. The historical
retained catalog and shared publisher's exact-byte protocol remain unchanged.
