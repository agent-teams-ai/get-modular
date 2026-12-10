---
id: ARCH-RELEASE-CUSTODY-20261210
type: architecture
status: proposed
owner: architecture
summary: Concrete minimum release custody options, existing-owner handoff and recovery for generated Core 0.x.
related:
  - ADR-0008
  - ADR-0011
  - ADR-0044
  - ARCH-MVP-IMPLEMENTATION-ROADMAP
---

# Get Modular — concrete minimum F custody proposal

Prepared 2026-12-10 (Europe/Kiev). **Review proposal, not an accepted decision.**
Inspected repository revision: `f56f396cf66950b184ac776e2fcbb45fb63f0da8`,
PR [#282](https://github.com/agent-teams-ai/get-modular/pull/282).
This proposed plan changes no executable source, workflow, accepted ADR,
publication authority or current claim. ADR0011 remains proposed. It records
reviewed revision 3; the [completion checkpoint](../architecture/mvp-implementation-roadmap.md#completion-checkpoint-2026-12-10)
tracks subsequent implementation and qualification results.

## 1. Recommended decision and three different exits

**Recommend the second exit below: a private, byte-bound custody handoff for
ordinary generated Core 0.x, retaining the public `not-claimed` state.** Reuse
Changesets, existing package preparation, M3 verifiers and the shared npm
publisher. Add one closed qualification report, one immutable attestation, a
finite retained-input handoff and actual durable evidence storage. Keep
cross-run case reuse disabled in this first protocol.

| Exit | What completion means | Claim boundary |
| --- | --- | --- |
| A. Current technical baseline and ordinary 0.x | Canonical pnpm carrier, exact selected-archive M3 evidence, current source CI, ordinary release gates and applicable budget/defect dispositions are complete. Existing publication/reconciliation remains available. | `claim: not-claimed`, `custody: not-established`. No acceptance of ADR0011; custody remains unfinished. |
| B. Proposed minimum F — recommended | Exit A plus the exact protocol below: byte-consuming verification, complete retained evidence and source/tool recovery inputs, executed restoration, no-credential rehearsal, existing publisher read-back/consumer/promotion and retained final receipt. | Private `custody: established` for the named archive and transaction. Public/conformance `claim: not-claimed`; `promotion: none` means no conformance promotion. This is not Phase8 `release-eligible`. |
| C. Full Phase8 release eligibility | Exit B plus all applicable accepted blockers resolved, same-subject structural/runtime qualification and reciprocal accepted promotion records, exact qualification-document anchors, full support representation, explicit owner approval and actual registry closure. | Only this exit can support `release-eligible`; stable1.0 and production-adoption claims remain separately governed. |

Exit B does not grant Exit C under a new label. The attestation's custody
assertion means that the repository has checked and retained the exact archive,
source/build evidence, runtime evidence and restoration inputs. It describes
the prepared inputs, not a future publication effect. A completed Exit B
additionally joins that attestation to the actual registry, installed-consumer,
promotion and final-retention receipts proving that the ordinary transaction
used that archive. It does not certify hostile-toolchain resistance,
an immutable hosted OS image, a public conformance API or production adoption.
The trust boundary stays the existing cooperative build/qualification system.

### The one substantive owner choice

The proposed owner decision is:

> Adopt Exit B and the closed protocol below as the minimum F scope for
> generated Core 0.x. Keep public, structural/runtime and release-eligibility
> claims at their existing governed states. Authorize indefinite retention of
> the named evidence assets in this existing repository, with no overwrite or
> deletion, and retain Changesets and the organization npm publisher as their
> sole existing owners. Full Phase8 promotion is a separate, explicit decision
> using the existing QUAL/governance route.

The same scope choice must explicitly address the disclosed ADR0008 budget
trigger in section 10: allow this one bounded F increment to proceed with the
inherited qualification-size excess and unfinished measurements recorded, or
defer it. This is not a numeric budget PASS or a blanket waiver. Keep the
existing thresholds and require actual evidence before claiming compliance.

This is a concrete scope/retention decision, not permission for each technical
edit or each already-authorized ordinary 0.x publication. Exit B adds no
per-release human approval ritual beyond the existing publication authority.
Choosing Exit C requires its actual governed promotion records; neither this
draft nor the instruction to finish minimum F silently supplies those records.

## 2. What exists and what is actually missing

The accepted architecture already requires one generated assembly, pack-once
archive identity, independent qualification and source/toolchain recovery.
ADR0018 separately admits generated 0.x with `not-claimed`; ADR0044/0045 own
ordinary version selection and publication. [S1–S4]

The demonstrated carrier mismatch is corrected in PR282. Historical M3 Core0.8.0
was SHA256 `c08e1cb5526647bfc78de7ab7758517af22481d2957d7e7ad60c50db820c6d63`
(51,793 bytes); live npm/original registry Core0.8.0 is
`39a20572753b73713b9af8dc52946ed14cef3554e69b489e86956b90578bf419`
(52,202 bytes). All 51 non-manifest members and modes matched. Seven development
catalog resolutions in `package.json` explain the payload change. A subsequent
actual build and single pack from current source `f56f396c`, using the pinned
Node26.11.1/pnpm11.20.0, also produced the exact 52,202-byte registry archive
above, with all 52 members verified and source unchanged. That focused proof
does not replace the complete fresh M3 run. No artificial version bump is
justified.

The current publisher already performs exact-source CI admission, canonical
archive selection, whole registry reconciliation, OIDC publication, exact
registry byte read-back, installed public consumers and tag promotion. It must
not be replaced. Its package manifest remains `release.json` schemaVersion1.
[S5–S7]

The concrete missing work for Exit B is:

- One report/attestation joining those owners without promoting old diagnostic
  records or accepting their status strings as proof.
- Transport of already-selected M3 Core bytes into preparation/publication,
  with no subsequent Core build or pack replacing them.
- Complete native OS version/build observations and explicit run/attempt
  context. Existing Node captures have OS type/release/version; current native
  result records mainly have platform/architecture and runtime identities.
  Missing native OS build identity must be collected, not inferred.
- Retained verification of every applicable row. The current collector checks
  sealed Node272/types for Linux; its native supplement check verifies inventory.
  The exported native semantic verifiers must run in the custody join, and the
  sealed Node check must cover all three OS rows.
- Durable bytes. npm release, registry and promotion artifacts expire after
  30 days. Upload-intent artifacts use 90 days and are eventually retired by
  the existing publisher. M3 run48405964389 artifacts explicitly expire on
  2027-03-09. None is a permanent recovery store. [S5–S8]
- Actual recovery inputs. Existing evidence records hashes and observed offline
  installs; it does not durably preserve the complete Node distribution and
  pnpm store. Capture and independent restoration are new work.

Small historical release tarballs are retained in `research/releases/`. The
Releases API returned an empty list during this review. The Release-assets
mechanism below is a proposed retention operation, not an existing deployment.
The eleven historical M3 artifacts total approximately 69 MB compressed; some
raw native JSON files exceed 100 MB. Putting them into the source tree would
conflict with the verifier's 16 MiB single-source-file limit and pressure its
128 MiB tracked-source budget. [S8–S10]

## 3. Closed private record format

Two semantic records are introduced: `qualification.json` and `attestation.json`.
Existing source manifests, construction/runtime records and the publisher
manifest retain their formats. A small `capsule.json` is a transport index only;
it owns no support or promotion state. The five-record replacement proposed in
ADR0011 is not adopted.

### Encoding and references

New JSON uses UTF-8 without BOM, compact `JSON.stringify` and exactly one final
LF, matching the existing private `jsonBytes` helper. Objects are reconstructed
in the field order stated below before encoding. Readers reject unknown,
missing or duplicate fields through exact-key checking plus byte equality with
canonical re-encoding. They reject alternate key order, extra whitespace,
non-canonical escapes/numeric spellings, negative zero and malformed UTF-8.
Numbers are nonnegative safe integers, positive where stated. Git commit/tree
IDs are lowercase 40-hex; SHA256 is lowercase 64-hex. SRI is canonical `sha512-`
plus base64 of exactly 64 digest bytes, recomputed from package bytes.

Ordered lists retain their declared order. Path sets are sorted by ASCII bytes
and reject duplicates. Paths are printable ASCII POSIX-relative strings without
empty/dot/dot-dot segments, backslashes, absolute forms, case-fold collisions or
platform aliases. References never select an arbitrary executable/module/URL.

All following objects are closed, with keys in the listed order:

| Type | Exact keys and meaning |
| --- | --- |
| `Ref` | `path, sha256, bytes`: a regular file in the verified capsule namespace; size/digest checked before parsing. |
| `Source` | `commit, tree, manifest`: exact Git source and a `Ref` to the existing complete source-input inventory. |
| `Archive` | `name, version, bytes, sha256, integrity, inventory`: name=`@get-modular/core`; version is source version `0.x.y`; inventory references actual complete member/mode data. |
| `Run` | `repository, workflow, sourceCommit, runId, attempt`: repository=`agent-teams-ai/get-modular`; runId is a nonzero decimal string; attempt a positive safe integer; workflow is one of the fixed CI/M3 workflow paths. |
| `Runtime` | `engine, version, executableSha256, osType, osRelease, osVersion, architecture, realm, browserBuild, electronVersion, embeddedNode, embeddedChromium`: engine=`node`, `chromium` or `electron`; browser/Electron-only fields are null only when inapplicable. OS strings are actual observations. Realm=`main`, `window`, `dedicated-worker` or `renderer`. Runtime executable identity is observed outside the package. |
| `Cell` | `id, runtime, expected, observations, applicability`: one fixed realm-cell ID; `Runtime`; independently prepared expected-input `Ref`; observation `Ref`; exact non-applicability evidence `Ref`. A fixed cell ID selects the existing owning realm, not an arbitrary JSON pointer. |

The seven realm cells, in order, are `node-24-linux/main`,
`node-24-macos/main`, `node-24-windows/main`, `chromium-window/window`,
`chromium-dedicated-worker/dedicated-worker`, `electron-desktop-smoke/main`,
`electron-desktop-smoke/renderer`. They implement the existing six matrix cases,
not a seventh platform requirement. Browser executable hashing and complete
native OS identity are small new observations where absent; historical records
do not acquire them retroactively.

For Node, browserBuild/electronVersion/embeddedNode/embeddedChromium are null.
For Chromium, browserBuild is the observed CDP product plus revision, and the
three Electron-specific fields are null. For Electron, electronVersion,
embeddedNode and embeddedChromium are the observed process.versions values;
browserBuild is null because the embedded Chromium identity has its own field.
Both Electron realms bind the actual selected Electron executable and retain
the existing renderer-process identity proof.

New aggregate inventories referenced by this report are canonical arrays of
`Ref` in ASCII path order, not extensible object bags. They cover only the fixed
owning records named in section 5. Original API/legacy record bytes retain their
original format and are interpreted by their existing owner. Producing-job
context is the closed object `run, jobId, role`: `run` is `Run`, jobId a nonzero
decimal string, and role is exactly `pack`, `node-24-linux`, `node-24-macos`,
`node-24-windows`, `native` or `collect`. The API job/run roster independently
checks that association. No arbitrary reference path can choose a verifier or
replace the fixed evidence role.

`qualification.json` has exactly these ordered top-level keys:

| Field | Exact shape/value |
| --- | --- |
| `kind` | `gm-core-custody-qualification` |
| `schemaVersion` | `1` |
| `repository` | `agent-teams-ai/get-modular` |
| `scope` | `generated-core-0x-custody` |
| `claim` | `not-claimed` |
| `source` | `Source` |
| `archive` | `Archive` |
| `authority` | Closed `decision, acceptedIndex, contractLedger, qualificationLedger, applicability, releasePolicy`, all `Ref`: accepted narrow decision, accepted-decision index, existing contract/qualification ledgers, accepted #281 applicability bytes, and ADR0018/0044/0045 release-policy byte inventory. |
| `verifier` | Closed `commit, sourceInventory`; commit equals the reviewed exact dispatch source; inventory is `Ref` to the existing trusted-runner inventory. |
| `build` | Closed `subject, host, toolsBefore, toolsAfter, sourceInputs`, each a `Ref` to the original observation. Exact Node/pnpm/TS/dependency bytes are verified through these records. |
| `runs` | Closed `ci, m3, observations`; first two are `Run`; observations references independently fetched API run/attempt/job/artifact records and producing-job run contexts. |
| `evidence` | Closed `construction, parity, collection, packageAudit, structuralCounters, restoration, budgets`; each is `Ref` to an owning result and its recursively verified inputs. |
| `supportEnvelope` | Closed `entrypoints, contract, resources, caseInputs, cells, typeConsumers, limits`; entrypoints exactly `compileComposition, compileCompositionJson`; contract/resources/caseInputs/typeConsumers are `Ref`; cells are the seven fixed `Cell` records; limits is the fixed list below. |
| `releaseManifest` | `Ref` to the exact unchanged schemaVersion1 `release.json` prepared with retained Core. |
| `outcome` | `verified`, emitted only after all required existing checks/new joins pass. |

`supportEnvelope.limits` is exactly, in order: `cooperative-inputs`,
`recorded-runtime-builds`, `accepted-resource-ceilings`,
`measurements-not-portable-performance-promises`, `product-host-lifecycle-outside-scope`.
This is private executed coverage, not a new public support claim. Independent
expectations stay in the existing ledgers/fixture producers. The caseInputs
reference covers exact M1/M2/P500, invocation, descriptor, semantic,
ordered-many and concurrent inventories. Accepted native exclusions remain
`non-applicable`, never PASS. Missing, failed, skipped or cancelled required
cases reject; counts/prose/green job titles cannot substitute for outcomes.
Node applicability references its outside-anchored expected plan and admits no
omitted case. Native applicability references the existing exact unmet-case
records. A failed case means a failed owning verdict: an expected negative
compiler result or nonzero child exit remains required evidence, not a failure
to be erased or reclassified.

`attestation.json` has exactly these ordered fields:

| Field | Exact shape/value |
| --- | --- |
| `kind` | `gm-core-release-attestation` |
| `schemaVersion` | `1` |
| `repository` | `agent-teams-ai/get-modular` |
| `qualification` | `Ref` to canonical `qualification.json` |
| `evidenceKey` | SHA256 defined in section4 |
| `capsule` | `Ref` to canonical `capsule.json` |
| `publisher` | Closed `repository, workflow, commit`: `agent-teams-ai/.github`, `.github/workflows/npm-publish.yml`, `ff94f77116923d7842a37a8004a5f4e31d65201e` |
| `claim` | `not-claimed` |
| `custody` | `established` |
| `promotion` | `none` — no structural/runtime/release-eligibility promotion |
| `outcome` | `verified` |

The attestation is issued only after the verified remote asset set and actual
restoration proof exist. Its `custody: established` describes those prepared
inputs; the attestation alone never proves that publication or Exit B closeout
has happened. Bytes assembled during rehearsal are not an issued claim.
Failure produces a diagnostic and no issued passing attestation; there
is no arbitrary status string overriding a failed check. Future npm receipts
are not included. Actual publication closure later joins those existing
receipts by exact manifest/source/package digests; the attestation is immutable.

## 4. Complete identity and conservative reuse

Let `Q` be SHA256 of canonical `qualification.json`. The key is:

```text
SHA256(UTF8("gm-core-custody/v1\0") || canonicalJSON({
  qualificationSha256: Q,
  releaseManifestSha256: SHA256(exact release.json bytes),
  publisherCommit: "ff94f77116923d7842a37a8004a5f4e31d65201e"
}))
```

`canonicalJSON` includes the final LF. The report contains no key, attestation
digest, storage locator or future receipt, so this is acyclic. It conservatively
binds complete inputs and observed evidence: source/authority/runner/schema/
command bytes, exact archive, runtime/OS/build/architecture/realm identities,
browser and embedded Electron identities, case inventories/outcomes and source
CI. Any change changes the key. It is stricter than a future per-case cache key.

**No individual case reuse between workflow runs or attempts in this protocol.**
All applicable M3 cells execute in one selected complete attempt. Transport
retries may re-download unchanged bytes; publisher retries may revalidate an
already-issued attestation with the identical key. Neither is a new runtime
result. A new source SHA needs its own actual source CI and fresh M3 attempt,
even with equal trees. Historical same-tree evidence remains historical.

Freshness is exact inputs and still-current main, not an arbitrary time window.
Before each publisher effect, existing current-main/registry checks still apply.
New authority/verifier bytes require a new report/key/qualification. Expired-only
Actions references, unavailable capsule bytes and unresolved budget/defect
dispositions block custody reuse. Cross-run case caching needs a successor;
no cache framework is included here.

## 5. Existing verifier owners and the additional join

The custody verifier runs without npm/OIDC credentials. Its checkout is the
reviewed exact source admitted by current CI; full trusted-runner inventory is
checked before and after. The package cannot select expected answers, checker
code or arbitrary imports. This is separation of roles/code/data in the current
cooperative system, not ADR0011's hostile-candidate trust boundary.

| Proof | Reused owner | Additional finite behavior |
| --- | --- | --- |
| Source CI | `npm-release/policy.ts::expectedCiJobNames/assertQualifiedCi`, `run.ts::selectQualifiedCi` | Retain actual API response bytes and exact run/attempt, not a job count. |
| Archive selection | `current-archives.ts::qualifyRegistryArchive`, `support/package-archive.mjs`, `m3-pack-subject.mjs` | Join the release manifest Core entry to exact selected M3 bytes/size/SRI/members/modes. |
| Construction/recovery | `m3-retained-construction.ts::verifyRetainedConstructionJoin/verifyRetainedConstructionMembers`, `support/closed-construction.ts` | Reuse P/W/witness, failure/restoration and cold offline controls; add actual retained source/tool capsule restoration. |
| Direct/generated vectors | `m3-retained-parity.mjs`, `m3-retained-archive.ts` | Reuse prepared independent cases and outcome validation on retained records, not merely aggregate status; expose an existing owning validator if needed without copying its oracle. |
| Node observations/types | `m3-runtime-node.mjs`, `support/m3-runtime-observations.mjs`, `m3-retained-archive.ts::verifyRetainedNodeConsumers` | Parameterize the retained checker over the three fixed Node IDs/platforms; preserve outside seal/observation anchors and complete inventories. |
| Native outcomes | `m3-chromium-consumer.mjs::verifyRecords/verifySemanticRecords/verifyP500Records/verifyDescriptorRecords/verifyInvocationRecords`, `m3-electron-consumer.mjs::verifyElectronResults`, `support/m3-object-runtime-fixtures.ts::verifyM3NativeSupplementRecords` | Invoke existing verifiers on retained bytes for four realms; check complete native host identity/applicability. Inventory-only success is insufficient. |
| Transport | `m3-runtime-matrix.mjs::collectRows/collect`, `m3-runtime-matrix.yml` | Bind repository/workflow/source/run/attempt/artifact IDs; add actual producing-job run context. Historical records remain unchanged. |
| Budgets/blockers | ADR0008 measurements and actual owner disposition | Bind exact measurements and explicit review of any breach. Interrupted/incomplete measurement is not PASS; no waiver is supplied here. |
| Registry/consumer | `npm-release/run.ts::verify`, shared publisher | Reuse downloaded-byte runtime/types; retain a small structured receipt of actual completed commands and their logs. |

New glue belongs in proposed private `architecture/tooling/npm-release/custody.ts`
and `tests/npm-release-custody.test.ts`; these files were not created by this
review. Existing qualification owners keep their validators. New maintained TS
uses the owning strict project and architecture classification. No public/
runtime package, new conformance API or third test framework is introduced.

## 6. Durable storage and retained contents

### Location and lifetime

Use one evidence-only GitHub prerelease in `agent-teams-ai/get-modular`:

```text
tag: gm-custody-<full evidenceKey>
target: qualification source commit
make_latest: false
```

Its exact six assets are `evidence.tar.gz`, `recovery.tar.gz`, `release.tar.gz`,
`qualification.json`, `capsule.json`, `attestation.json`. Create a draft, upload
all assets, independently download/check every digest and inventory, then publish
the evidence prerelease. Download and verify again after publication: that is
the retention barrier before new npm effects. Signed download URLs are only
transport; `release.json` remains unchanged.

No immutable-release setting or protection is changed. If immutable releases
are already enabled, all assets are ready before publication. Otherwise content
immutability is digest binding plus the no-overwrite policy, not an asserted
provider-enforced guarantee. GitHub documents Release assets and optional
immutable release behavior separately; assets can be downloaded by ID. [S11–S13]

Retain assets indefinitely while the repository retains the corresponding
public package/claim history, including after successors. No age-based deletion
or replacement is authorized. A mismatching existing tag/asset hard-stops;
identical complete bytes can be re-read idempotently. Loss suspends the custody
claim and blocks reuse; restore only exact independently retained bytes. This
does not promise survival of repository deletion, account compromise or loss
of every copy, nor permanent availability of hosted OS images.

| Asset | Exact contents / exclusions |
| --- | --- |
| `evidence.tar.gz` | Eleven original M3 artifact ZIPs, unmodified; actual CI/M3 run/attempt/job/artifact API responses; actual run/host identities; restoration result; budget evidence and its real disposition. Verify outer ZIP hashes and every referenced inner file. No credentials/private user data. |
| `recovery.tar.gz` | Self-contained Git bundle for exact committed source, with no prerequisite objects; exact canonical Linux Node distribution including npm; complete integrity-checked read-only pnpm store actually used for canonical construction; complete inventories/tool identities. Store includes real pnpm/TS7 closure. No generated wiring, stage output or `.tsbuildinfo` is recovery authority. |
| `release.tar.gz` | Original `release.json` and its complete listed package archives. Core is selected M3 bytes. Outer containerization never unpacks/repacks an npm tarball. |
| `qualification.json` | Closed report above. |
| `capsule.json` | Closed transport index below. |
| `attestation.json` | One immutable attestation above. |

`capsule.json` has exactly `kind, schemaVersion, evidenceKey, assets, members`.
Kind=`gm-core-custody-capsule`, schemaVersion=1. Assets are exactly four `Ref`
entries in ASCII name order: `evidence.tar.gz`, `qualification.json`,
`recovery.tar.gz`, `release.tar.gz`. Members is the complete recursively audited
inventory of the three containers; each row is exactly
`path, type, mode, bytes, sha256, target`. Regular files have type=file and
target=null. Directories have type=directory, zero bytes, null digest/target.
Only tool/store links admitted by the existing dependency-closure checker may
use type=symlink, normalized internal target, zero bytes, null digest. Source
and qualification evidence must be regular files. Reject devices, hard links,
escaping links, duplicates and undeclared members. Asset prefixes disambiguate
member paths. The index excludes itself/attestation to avoid cycles; the
attestation binds its digest.

Report limit = 1 MiB, attestation = 64 KiB, index = 16 MiB. Each binary asset is
below 1 GiB; aggregate expanded data is below 8 GiB. Original permission modes
are integers from 0 through 0o777 and preserved exactly. Existing owner-specific per-record limits
remain. These private transport bounds do not change Core's resource profile.
Overflow fails retention and requires a reviewed storage adjustment, never
truncation or automatic backend substitution. Use standard archive tools; no
new content-addressed service or custom binary format.

After the actual npm transaction, retain original registry/promotion evidence
and consumer receipt as small historical Git evidence under
`research/releases/custody/<evidenceKey>/`: original receipts, manifest,
effects/read-back logs and attestation digest. This reuses the existing small
Git-retention pattern without overwriting attestation/support state. Committing
after publication avoids advancing main between source guards and registry
effects. The custody transaction is incomplete until final receipt retention
is verified.

## 7. Source/tool restoration and recovery scope

The existing same-host recovery remains evidence of its actual execution.
Exit B adds one credential-free restoration from captured recovery bytes.
First freeze `recovery.tar.gz` and its existing source/tool/store inventories;
restore and verify that independently read copy. Only after the restoration
result exists may `evidence.tar.gz`, `qualification.json`, the evidence key,
final capsule index and attestation be frozen. The later remote read-back must
prove that the durably retained recovery asset is byte-identical to the one
actually restored. No step requires a final capsule that already contains its
own not-yet-produced restoration result.

1. Fresh compatible Linux x64 workspace, empty source/dependency/output/cache
   roots. Verify the frozen recovery archive against its source/tool/store
   inventories first; disable network for install/construction.
2. Restore source from its self-contained Git bundle; check commit/tree and
   every source byte/mode. Restore the Node distribution and pnpm store and
   recheck complete inventories. Use restored tool bytes, not another compiler
   reporting the same version.
3. Invoke existing closed construction with separate fresh stage0/stage1
   source/dependency/output/cache roots, integrity-checked offline installs,
   read-only store and actual network/write-negative controls.
4. Inject the existing failing source/build state and require its owned refusal.
   Restore exact known-good source/tool bytes, remove generated output, cold
   regenerate, repeat construction and independent packed-vector qualification,
   and compare P0/P1, W0/W1, witnesses and complete production bytes/modes.
5. Verify the publication Core archive is unchanged. Any temporary recovery/
   direct archive is only a comparison subject and never enters release.tar.gz.
   The original Core remains the one executed by all six runtime cases and the
   publisher.

Source/toolchain are exact. The hosted OS is recorded by observed target/version,
not retained as an immutable root filesystem. System primitives must pass existing
controls on the compatible recovery host; their actual identities are recorded.
Failure leaves recovery unproved, without weakening a control. This is
cooperative source/tool restoration, not ADR0011 hostile isolation, immutable
full-system images or empty-host full-system recovery.

## 8. Effect order on the existing workflow

Proposed closed dispatch modes: `ordinary` (existing default), `custody-rehearse`,
`custody-publish`. Rehearsal requires M3 run ID/attempt. Custody publication
requires full attestation SHA256 and the derived evidence tag. Unsupported or
mixed inputs reject. The current workflow does not already have these modes.

| Order | Action/barrier | Effects |
| --- | --- | --- |
| 1 | Exact current-main CI; canonical selected M3 archive; all applicable M3 evidence | Source/registry reads and disposable qualification. No npm credentials. |
| 2 | Custody rehearsal prepares the complete current package cohort once using retained Core; writes original release.json | Preparation only. `ready=false` blocks existing publish/promote jobs. |
| 3 | Existing verifiers read actual evidence; capsule restoration passes; report/key frozen | No npm effect. Failed/SKIP/SIGKILL/incomplete evidence cannot issue a passing attestation. |
| 4 | Retain/read back complete evidence Release; issue attestation | Bounded repository storage write with contents permission only, no OIDC/npm credential. |
| 5 | Custody publish downloads exact retained set; verifies attestation/key/source/current CI/registry and copies original release artifact | No versioning/build/pack/substitution. Only then `ready=true` feeds existing publisher. |
| 6 | Existing shared publisher reconciles whole registry set, records upload intent when needed, uploads candidate or reconciles existing coordinate, reads back exact tar bytes | Existing protected npm owner only; unchanged retry rules. |
| 7 | Existing repository verify checks original/registry manifest/receipt and actual installed runtime/strict public types | No tag promotion before actual consumer PASS. Retain command/result receipt. |
| 8 | Existing shared promote rechecks source/registry, prevents regression, updates latest if needed and reads tags back | Existing protected owner only. Already-latest is reconciliation, not new upload. |
| 9 | Retain final original registry/promotion/consumer receipts in historical Git; verify against attestation/manifest | Documentary retention, no registry mutation. Exit B transaction now complete. |

Retained-Core preparation stages its verified packed dist members as the Core
input needed by dependent builds, then calls existing `buildAssembly()` directly.
Current `assembly:build` first builds Core; that compound command must not run
in retained-Core mode. Other packages keep their existing build owners/current
source. Core is not rebuilt/repacked and gains no second producer. This is one
narrow mode in `npm-release/run.ts`, not a parallel pipeline.

Core0.8.0 already exists. The first custody transaction therefore reconciles
the original registry bytes; it does not create a version or republish the
coordinate. Automatic ordinary already-latest no-op remains correct. Manual
reconciliation exercises the actual receipt/consumer route.

Stale main before an effect stops that attempt. Unknown upload results use the
shared publisher's intent/read-only reconciliation. If final Git receipt
retention fails after tag promotion, retain the observed registry state and
report `publication observed; custody closeout incomplete`. Recovery stores
exact receipts after read-only reconciliation, not blind upload retries or
automatic tag rollback.

## 9. Required rejection and recovery cases

Keep existing tests with their owners. Add only new joins and concrete gaps to
the focused custody suite and no-credential rehearsal.

| Case | Required outcome |
| --- | --- |
| Unknown/duplicate field, bad UTF-8, non-canonical encoding, malformed SHA/SRI | Reject before publication readiness. |
| Same version/wrong archive, changed member/mode/manifest, substituted registry SRI | Existing archive owner rejects; no normalization or archive replacement to force equality. |
| Wrong repository/workflow/source/run/attempt/artifact, missing/extra artifact, stale main | Reject. Equal trees cannot rewrite source identity. |
| Cross-spliced construction/parity/native/Node evidence from another successful run | Reject source/archive/anchor/key/input mismatch. |
| Missing/duplicate/failed/skipped/cancelled/truncated required case | Reject; exact accepted non-applicability is separate, never PASS. |
| Candidate expected answer, changed fixture/ledger/verifier/command/tool/OS/runtime identity | Reject or require fresh complete qualification; no summary-string bypass. |
| Changed outside Node anchor; wrong native realm/embedded runtime; removed obligation | Existing semantic verifier rejects; counts alone cannot pass. |
| Missing/unsafe capsule member, substituted same-tag asset, expired-only Actions pointer | No custody claim or custody publication readiness. |
| Crash/partial asset upload | Incomplete draft, no issued attestation/readiness. Reconcile identical bytes; refuse mismatching overwrite. |
| Corrupt restored store/tool, network available, writable store, stale generated authority | Restoration fails; same version or fallback build is insufficient. |
| Deliberate source failure then exact restore | Observe refusal, cold regeneration/independent PASS, unchanged publication tarball. |
| Registry/consumer failure after candidate upload | Retain existing publisher evidence; latest promotion blocked. |
| Unknown upload/tag result | Existing reconciliation only; no second publisher/blind retry. |
| Post-promotion receipt-retention failure | Publication state honest; custody closeout incomplete until exact retention. |
| Changing not-claimed to conformance/release-eligible using this report | Reject; Exit C needs real separate promotion authority. |

## 10. Implementation map and whole-scope estimate

| Area | Bounded paths/delta |
| --- | --- |
| Closed report and joins | Proposed `architecture/tooling/npm-release/custody.ts`, `tests/npm-release-custody.test.ts`, owning strict/classification entries. |
| Retained row checks and identities | Existing `tests/qualification/m3-runtime-matrix.mjs`, `m3-retained-archive.ts`, `m3-retained-parity.mjs`, native consumer owners as needed; reuse exports/tests. |
| Capsule restoration | Existing `m3-retained-construction.ts`, `support/closed-construction.ts`; explicit restored source/tool/store inputs and proof, all current controls preserved. |
| Workflow/handoff | Existing M3 and npm-release workflows, `npm-release/run.ts` and README. Organization publisher protocol/code unchanged. |
| Decision/history | Narrow successor/indexes only after real acceptance; small final `research/releases/custody/<key>/` evidence; operator view derived from report. Historical accepted ADRs unchanged. |

Carrier correction is already delivered and excluded from remaining work.
These estimates cover **all missing Exit B**, including real storage/restoration,
not merely a JSON summary. P=handwritten private release/build integration;
T=focused tests/qualification. Runtime/public API P=0. Data/generated archives,
docs and third-party code are excluded. Qualification copies are disclosed
separately in the actual census.

| Remaining part | P LOC | T LOC | Engineer days |
| --- | ---: | ---: | ---: |
| Closed join, seven realm records, existing-verifier reuse | 180–300 | 250–400 | 1.5–2.5 |
| Retention index, source/tool capsule, actual restoration | 160–280 | 250–400 | 1.5–2.5 |
| Workflow/retained preparation/final receipts | 70–130 | 100–200 | 0.5–1 |
| Independent review, documentation, hosted rehearsal | included | included | 0.5–1 |
| **Whole missing Exit B** | **410–710** | **600–1,000** | **4–7** |

Planning judgment: **C=7/10, N=8/10, U=6/10**. C=complexity (higher harder),
N=expected reliability within scope, U=confidence in fitness/estimate. These are
neither measured completion percentages nor reliability guarantees. Main
uncertainty is real store/tool capture/restoration without broadening the build
owner. No N10. CI queue time and independent D/budget resolution are excluded.

Earlier 150–350 P / 200–500 T / 2–4 days was a provisional carrier/handoff estimate before
retention inspection. It is not the complete Exit B estimate now. The actual
qualification census still needs ADR0008's existing owner review when over its
threshold; this proposal does not alter that threshold.

### Existing budget evidence and the bounded continuation decision

The independently checked current `f56f396c` census is **P=1,210 and T=13,312**
under the maintained self-composition scope, approximately **11.002 times**.
Qualification therefore exceeds ADR0008's twice-production review trigger.
The existing roadmap records a bounded A/B/C/E continuation disposition, not a
numeric PASS or permission for every later increment. Ordinary carrier and
causal maintenance remain in their already-authorized scope; a new F protocol
needs its own explicit bounded continuation choice. [S1, S14]

| Budget | What the retained observations establish | What stays open |
| --- | --- | --- |
| Qualification size | Current scoped P/T above; intentional source copies counted once. | Owner disposition for additional F; no silent threshold change. |
| Archive growth | The carrier-aligned direct/generated pair is 51,869 / 52,202 bytes: +333 bytes, +0.642%, inside the unchanged 10 KiB allowance. The fresh current-source generated archive matches those 52,202 bytes. | This size result is not complete M3 or a runtime-performance result. |
| Runtime overhead | The earlier retained paired experiment completed 43 of 50 workloads; interruptions and a SIGKILL were retained. | The 5% bound remains inconclusive; no observed interruption is silently discarded. |
| Daily and promotion cost | No comparable complete executable direct-gate denominator has been established. | The 2x and 3x limits remain unmeasured, not passed or disproved. |

The new F estimate above uses P for private integration planning. Those
410–710 lines do **not** automatically belong in the production
self-composition denominator of this census. Recount using the same scoped
rule after the actual increment; never lower the ratio by changing its meaning.
An owner choice to proceed permits the named work while preserving these open
facts. It does not authorize missing evidence, public conformance promotion,
invented performance compliance or an enlarged privileged runtime kernel.

Exit C cannot be an extra `eligible` field. Existing governance already checks
QUAL evidence, ordered source/structural/runtime claims, reciprocal accepted
promotion and exact qualification-document anchors. A first current same-archive
claim needs those actual records and full support/derived-view closure.
Conditional allowance: another 1–3 engineer days, 80–180 private integration P,
120–250 T for record integration **only if** actual qualification and budget/
blocker prerequisites are complete. That is not a full delivery estimate for
unresolved prerequisites, and no Phase8 completion date follows from it. [S14]

## 11. Acceptance and reporting

The existing Docs Protocol/owner route can record this narrow successor.
Allocating an ADR ID is administrative; field formats, key, retention, recovery,
effects and rejection behavior are specified here. This review created or
accepted no repository decision.

An executed Exit B closeout must name exact source; current CI/attempt;
selected archive SHA/SRI/size; M3 run/attempt; attestation/key; durable capsule
location/verified bytes; actual restoration; registry/consumer/promotion
receipts; budget dispositions and limitations. It can state this precise
custody handoff is complete while retaining broader `not-claimed` status.

PR282 source/M3 qualification, D and budgets retain their separate owners and
evidence. This design and historical local PASS do not qualify a new Git SHA.
No build/test gate was run for this document.

## Sources inspected

- **S1:** [ADR0008](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/docs/decisions/0008-bounded-internal-engine-self-composition.md).
- **S2:** [Proposed ADR0011](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/docs/decisions/0011-define-private-self-composition-evidence-and-release-custody.md).
- **S3:** [ADR0018](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/docs/decisions/0018-close-implementation-readiness-rules.md).
- **S4:** [ADR0044](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/docs/decisions/0044-admit-checked-public-release-automation-and-effect.md), [ADR0045](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/docs/decisions/0045-admit-public-lifecycle-kernel-releases.md).
- **S5:** [npm workflow](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/.github/workflows/npm-release.yml), [prepare/verify](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/architecture/tooling/npm-release/run.ts).
- **S6:** [Archive selection](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/architecture/tooling/npm-release/current-archives.ts).
- **S7:** [Pinned publisher](https://github.com/agent-teams-ai/.github/blob/ff94f77116923d7842a37a8004a5f4e31d65201e/.github/workflows/npm-publish.yml).
- **S8:** [Actual M3 artifact metadata](https://api.github.com/repos/agent-teams-ai/get-modular/actions/runs/48405964389/artifacts); original ZIPs inspected locally. [Releases collection](https://api.github.com/repos/agent-teams-ai/get-modular/releases?per_page=100) was empty at review.
- **S9:** [Historical Git retention](https://github.com/agent-teams-ai/get-modular/tree/f56f396cf66950b184ac776e2fcbb45fb63f0da8/research/releases/observation-0.1.0).
- **S10:** [M3 collector](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/tests/qualification/m3-runtime-matrix.mjs), [Node/types owner](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/tests/qualification/m3-retained-archive.ts), [construction](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/tests/qualification/m3-retained-construction.ts).
- **S11:** [GitHub release management/optional immutability](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository).
- **S12:** [Release asset API/downloads](https://docs.github.com/en/rest/releases/assets).
- **S13:** [Release asset storage bounds](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases).
- **S14:** [Qualification governance](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/architecture/checks/governance.mjs), [profile checker](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/architecture/checks/feature-module-standard-profile.mjs), [Phase5/8 roadmap](https://github.com/agent-teams-ai/get-modular/blob/f56f396cf66950b184ac776e2fcbb45fb63f0da8/docs/architecture/mvp-implementation-roadmap.md).
