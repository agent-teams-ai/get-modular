---
id: ARCH-RELEASE-CUSTODY-20261210
type: architecture
status: active
owner: architecture
summary: Concrete minimum release custody options, existing-owner handoff and recovery for generated Core 0.x.
related:
  - ADR-0008
  - ADR-0011
  - ADR-0044
  - ADR-0046
  - ARCH-MVP-IMPLEMENTATION-ROADMAP
---

# Get Modular — ordinary 0.x minimum F custody

Prepared 2026-12-10; reconciled 2026-12-13 (Europe/Kiev).
[Accepted ADR0046](../decisions/0046-admit-ordinary-0-x-retained-release-custody.md)
selects Exit B and its bounded continuation. This active plan records that
decision's implementation and remaining execution evidence; it does not amend
the accepted ADR or accept proposed ADR0011. The original review inspected
`f56f396cf66950b184ac776e2fcbb45fb63f0da8` in
[#282](https://github.com/agent-teams-ai/get-modular/pull/282); those historical
observations remain identified below. The implementation from main `9ead0ae8`,
including retained-verifier commit `1d41039`, landed through
[PR284](https://github.com/agent-teams-ai/get-modular/pull/284) at
`bbf4786a5ec36cfcc73122820910013241da090b`.
The private HTTP and Windows packaging envelope corrections landed through
[PR286](https://github.com/agent-teams-ai/get-modular/pull/286) at actual-main
`0a7d5ed2b0a95d517ffcd3dac94373d1164a5f64`.
The capsule capacity correction landed through
[PR287](https://github.com/agent-teams-ai/get-modular/pull/287) at actual-main
`c2c9f2329c35df17568bd61f16798275fe24bf4d`.
**That source passed all 67 CI jobs and all six fresh M3 jobs. Its correct-input
rehearsal then rejected a differently ordered packed manifest before candidate
creation. The producer correction below and its new-source qualification remain
pending; the release-custody transaction and Exit B are incomplete.** The
[completion checkpoint](../architecture/mvp-implementation-roadmap.md#custody-implementation-checkpoint-2026-12-11)
separates source implementation from those execution results.

## 1. Accepted scope and three different exits

**ADR0046 selects the second exit below: a private, byte-bound custody handoff for
ordinary generated Core 0.x, retaining the public `not-claimed` state.** Reuse
Changesets, existing package preparation, M3 verifiers and the shared npm
publisher. Add one closed qualification report, one immutable attestation, a
finite retained-input handoff and actual durable evidence storage. Keep
cross-run case reuse disabled in this first protocol.

| Exit | What completion means | Claim boundary |
| --- | --- | --- |
| A. Current technical baseline and ordinary 0.x | Canonical pnpm carrier, exact selected-archive M3 evidence, current source CI, ordinary release gates and applicable budget/defect dispositions are complete. Existing publication/reconciliation remains available. | `claim: not-claimed`, `custody: not-established`. No acceptance of ADR0011; custody remains unfinished. |
| B. Accepted ordinary 0.x minimum F | Exit A plus the exact protocol below: byte-consuming verification, complete retained evidence and source/tool recovery inputs, executed restoration, no-credential rehearsal, existing publisher read-back/consumer/promotion and retained final receipt. | Private `custody: established` for the exact prepared inputs only after restoration and durable read-back. Completed transaction additionally requires its registry/consumer/promotion/final-retention receipts. Public/conformance `claim: not-claimed`; `promotion: none` means no conformance promotion. This is not Phase8 `release-eligible`. |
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

### Accepted owner decision and its limits

ADR0046 records the owner's 2026-12-11 instruction to finish the modules end to
end and admits this exact ordinary 0.x scope: indefinite retention of the six
named assets, no overwrite/deletion, unchanged Changesets/shared publisher
ownership and a bounded F continuation with the disclosed ADR0008 excess.
The historical complete 50-workload campaign remains inconclusive at the 5%
runtime threshold; daily/promotion cost ratios remain unmeasured. Acceptance
of the increment supplies neither a numeric budget PASS nor a blanket waiver.

This decision does not require fresh permission for each authorized technical
edit or ordinary release. Existing publication authority and protection remain.
Exit C still requires its actual QUAL/governance records. Accepted ADR history,
public API, plugins, LMU and product consumer ownership remain unchanged.

## 2. Implemented source and pending execution evidence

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

The 2026-12-11 source implementation now includes these finite owners:

| Part | Implemented mechanism | Evidence still required for the final source and transaction |
| --- | --- | --- |
| Closed report, key, capsule and attestation | Private `custody.ts`, `custody-report.ts` and `custody-transport.ts`; closed fields, bounded byte reads and complete container inventories | Integrated strict/focused checks and actual complete report read-back for the final source |
| Retained Core preparation | `retained-core.ts` and the existing release preparation stage verified Core dist and call the Assembly owner without rebuilding/repacking Core | Hosted rehearsal and actual publisher/consumer join using that same retained archive |
| Source/run/native identity | `m3-custody-context.ts` records producing job, exact run/attempt and observed host/OS/build identities | Fresh complete observations from all actual producing jobs |
| Retained semantic verification | `m3-custody-semantics.ts` and `m3-custody-parity.ts` reuse existing owners across all three sealed Node rows and four native realms | Final source's seven cell results; old diagnostic status strings cannot substitute |
| Source/tool recovery | `m3-custody-recovery.ts` captures source bundle, full Node/npm, pinned pnpm bootstrap and actual store; restores independently and joins original/restored dependency closure, construction and parity | Real hosted capture/restoration with actual positive and negative controls; focused fixtures alone are insufficient |
| Remote retention and read-back | `custody-github.ts`, `custody-zip.ts` and `custody-run.ts` bind exact API bytes, twelve original M3 ZIPs and the six-asset Release barrier | Hosted workflow execution, completed durable read-back and final registry/consumer/promotion receipt retention |

The current M3 source requires **twelve** artifacts: generated archive,
recovery, pack diagnostics, three Node row artifacts and their three diagnostic
artifacts, native rows and diagnostics, and collector diagnostics. The fixed
`m3-recovery` artifact carries `recovery.tar.gz`; it is not reconstructed from
a status string or a different run. Local tests establish their exercised
contracts, not a completed hosted run or publication transaction.

Small historical release tarballs are retained in `research/releases/`. The
Releases API was empty at the original 2026-12-10 inspection; that observation
does not establish the later Release state. Historical Actions artifacts have
finite retention and do not provide this durable barrier. [S5–S8]
The eleven historical M3 artifacts totaled approximately 69 MB compressed; some
raw native JSON files exceed 100 MB. Putting them into the source tree would
conflict with the verifier's 16 MiB single-source-file limit and pressure its
128 MiB tracked-source budget. [S8–S10]

### Executed integration checkpoint

[M3 run 48817900603, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48817900603)
completed successfully on exact source
`93f86bfb68e4e708ee1757f1ae7fd094baec2d7b`: pack with actual source/tool/store
restoration, three Node rows, native realms and collection all passed. Its
[artifact inventory](https://api.github.com/repos/agent-teams-ai/get-modular/actions/runs/48817900603/artifacts?per_page=100)
contains the required twelve artifacts. This is execution evidence for that
feature-branch source; finite Actions retention is not the durable six-asset
Release barrier.

The separate [CI run 48817700682](https://github.com/agent-teams-ai/get-modular/actions/runs/48817700682)
found portable tar-fixture/admission differences on macOS/Windows and a Windows
workflow-test subprocess timeout. The timeout's original diagnostic records
30,024.33 ms against 30,000 ms, no stdout/stderr and a timeout error; no causal link
to the new custody source is established. Correct the demonstrated portability
issues, then qualify the final source. Do not weaken a path check, increase a
timeout without a cause or count this failed CI as passed.

A later [Windows Node-profile job](https://github.com/agent-teams-ai/get-modular/actions/runs/48826215764/job/150128502822)
in CI run 48826215764 failed at the same `agent-workflow changed` subprocess
boundary. Its PR head was `e889cbe3650e9f4f0674b821015e4d39928b7391`; the
executed PR-merge checkout was `80d47ff63b2ceeed1df7582d39962b8bdb5a3967`.
The retained failure records 30,011.1047 ms against 30,000 ms, `ETIMEDOUT`
and empty stdout/stderr. The different trigger and manager do not identify
the causal stage. Checkpoint `23628788c7ed5d4c69880fea0afba8760b549610`
adds bounded, per-invocation Git and compiler diagnostics while preserving
the existing deadline and real TS2322 assertions. Its focused diagnostic
tests passed; causal resolution requires its own evidence.

The full local `check` on frozen `23628788` **failed after 421.83 seconds**:
`runtime:policy:test` reported 185 tests, 182 passed, three failed and none
skipped. `tests/npm-release-custody.test.ts` ended with a generic process
failure; two runtime child probes reached the unchanged 30-second timeout. Separate
real-metadata and Effect promotion/replay controls passed. An unchanged
focused custody rerun passed all seven cases in 3.52 seconds with maximum
RSS 836,092 KiB.

Inspection of [Node26.11.1](https://github.com/nodejs/node/blob/v26.11.1/lib/internal/assert/assertion_error.js)
and [Node24.21.0](https://github.com/nodejs/node/blob/v24.21.0/lib/internal/assert/assertion_error.js)
identified the same assertion owner constructing a Myers diff from full
Buffers on failure.
Subsequent local corrections use `Buffer.equals` for raw byte comparisons
across the new F transport/report/run and retained parity/semantics/recovery
owners; serialized admission and object-shape checks remain unchanged.
The same seven-case file and fixtures then passed in 1.114 seconds with
maximum RSS 108,016 KiB, and its rejecting JSON case fell from 2,813.68 to
4.73 ms. Those measurements apply only to that test file, not Core runtime
performance or budget compliance. They do not establish the generic process
failure's cause or the Windows timeout's cause. A subsequent baseline cleanup
correction preserves both the primary and cleanup errors with `AggregateError`; its
strict check and focused control passed. These corrections are included in
the frozen `42f5dcdc` census below; each later change still needs its own
integrated-source gates.

[CI run 48833160854](https://github.com/agent-teams-ai/get-modular/actions/runs/48833160854)
tracks the `23628788` checkpoint and has failed Windows lanes. The new
diagnostic test treated a directory as unreadable by relying on a read error;
Windows instead reports its size as zero and permits a zero-length read.
The correction checks `isFile()` before allocating or reading and preserves
the existing rejecting test. These failures did not produce a new workflow
subprocess timeout artifact.

The [Windows Node26 governance job](https://github.com/agent-teams-ai/get-modular/actions/runs/48833160854/job/150153203539)
passed metadata promotion/replay but reached the existing 120-second public
producer timeout during Effect replay. The original exception remained visible;
no cleanup error replaced it in that invocation. The
[Windows Node24 packaging job](https://github.com/agent-teams-ai/get-modular/actions/runs/48833160854/job/150153203127)
observed a process-cleanup failure instead of the required legacy provenance
refusal. Those internal causes remain under investigation. Neither a different
failure nor a successful focused control satisfies the original assertion.
Record the actual completed CI result and qualify later integrated changes
separately.

On `42f5dcdc50b5d1aa2fac0982a05916ccae63204e`, the three Ubuntu governance
profiles in [CI run 48842767408](https://github.com/agent-teams-ai/get-modular/actions/runs/48842767408)
each passed all 191 runtime-policy tests without skips, including the complete
native semantic rejection control and metadata/Effect replay. All three Windows
profile aggregates also passed. At the 18:43 UTC snapshot, the remaining macOS
jobs had not established a complete CI verdict. The separate local full `check` failed after 203.842
seconds: its runtime-policy stage reported 137 passed and six failed, including
four prematurely ended file processes. The host-wide OOM-kill counter rose
from 141 to 148; it does not identify individual failed processes. That local
failure remains retained independently of the successful hosted controls.

Review of the original successful M3 native ZIP found an additional handoff
defect before rehearsal. Artifact `16542326567` from run `48817900603`, attempt 1,
is 11,568,442 bytes with SHA256
`05f5912bd253c3df037fddc5c0197d05ba784c8c755166f908d35cdc798d4096`.
Its 301 regular files include ordinary Electron profile names such as
`electron/sessionData/Local State` and `Code Cache`. The implemented path reader
incorrectly excluded every ASCII space, although the contract below allows
printable ASCII. The correction admits internal spaces literally and keeps
component-edge whitespace, device aliases, traversal, controls and case-fold
collisions rejected. Original ZIP/member bytes and the complete inventory stay
unchanged. The owning strict check and 46 focused transport/ZIP checks passed.
The corrected reader then extracted that original ZIP and independently
matched all 301 names, modes, sizes and SHA256 values: 755,861,722 expanded
bytes, including 70 paths with internal spaces. This is an actual transport
check, without semantic replay. This correction is outside the frozen
`42f5dcdc` census and needs its own integrated qualification; the old successful
M3 alone cannot qualify it.

A read-only registry check on 2026-12-11 at 18:20 UTC downloaded all seven
source-version archives and verified their SHA512 values against live npm
metadata. Every source version was already `latest`; Core 0.8.0 was exactly
52,202 bytes with the selected M3 SHA256
`39a20572753b73713b9af8dc52946ed14cef3554e69b489e86956b90578bf419`.
This observation does not execute publisher, consumer or promotion jobs and
does not replace the final main-source transaction.

On `3a22f9a6221a5cb5d82c035f042408bd37a8cd58`,
[CI run 48852917872](https://github.com/agent-teams-ai/get-modular/actions/runs/48852917872)
passed all three Linux profile aggregates and the Windows default/Node 24
aggregates. The inspected Linux governance profiles passed 197 runtime-policy
tests without skips, including all 46 transport/ZIP controls and the native
semantic rejection. The full documentation protocol also passed in the Linux
static lane. Its separate local full documentation gate had ended with SIGKILL
after 52.154 seconds; the local quality-only check passed 358 Markdown and 432
spelling inputs. Keep these outcomes separate.

The same run's Windows Node 26 governance lane failed in the existing actual
aggregate-shell fixture. Its first full-success invocation reached the unchanged
15,000 ms Bash timeout; cleanup then reported `EBUSY`. The existing aggregate
error preserved both failures. This lane passed its runtime-policy stage and
reported 295 governance passes, one failure and one explicit historical skip.
It cannot qualify a complete CI result.

The fixture invoked Git for Windows' `bin/bash.exe` compatibility launcher,
which creates the real `usr/bin/bash.exe` process and waits for it [S19].
The bounded correction invokes that real Bash directly and prepends its
`usr/bin` to the child PATH while preserving the runner's existing PATH.
Command bytes, flags, the complete success/refusal matrix and the 15-second
deadline stay unchanged. A spawn error now retains bounded output tails and
process outcome fields with its original cause. This removes the verified
launcher indirection; it does not prove the original stall's cause or guarantee
teardown of every possible descendant. Cleanup failures remain visible. The
corrected source requires its own qualification.

On exact source `7d8cfd3c6a1011ab4cfe3a5ef043df718b733471`,
[CI run 48858366580, attempt 3](https://github.com/agent-teams-ai/get-modular/actions/runs/48858366580/attempts/3)
completed successfully: all 54 lanes, nine aggregates and three other controls
passed. One scoped documentation job was explicitly skipped; full documentation
ran in the static lanes. Attempts 1 and 2 remain failures: original annotations
identify macOS jobs that never acquired a hosted runner. Attempt 3 preserved
61 successful records and actually executed the remaining three lanes and two
aggregates. It is not 66 re-executed jobs or 67 passes.

[M3 run 48870232253, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48870232253)
passed all six jobs on that same feature source. All twelve original ZIPs,
300,955,245 bytes in total, matched their API sizes and SHA256 values; the six
producing contexts bind the actual source/run/attempt/jobs. Source/tool/store
restoration verified 21,149 dependency-closure entries. Linux, macOS and Windows
Node consumers each passed 272 cases, and the hosted collector verified all four
native realms. The original Core remains 52,202 bytes with the SHA256 above.
Large native results were checked by streaming size/hash; no local native
semantic replay is claimed. These results do not establish actual-main custody.

The subsequent full independent review found one closed-record defect: comparing
the nested `publisher` values did not reject an alternative field order. The
correction applies the existing ordered-object validator before the unchanged
publisher-value comparison. The focused regression first failed on the old
reader, then all eight custody tests and the owning strict TypeScript check
passed with the correction. The publisher pin and evidence-key format stay
unchanged. Independent review confirmed this narrow correction; its new source
required fresh hosted CI and M3 rather than inheriting the `7d8cfd3c` PASS.

On exact feature source `63ac198356612eac92ac79a538c420812b1c4eed`,
[CI run 48883126534, attempt 2](https://github.com/agent-teams-ai/get-modular/actions/runs/48883126534/attempts/2)
passed all 54 lanes, nine aggregates and three controls; scoped documentation
was skipped and the static lanes ran full documentation. The attempt retained
62 successful job records and actually executed four remaining jobs. Attempt 1
remains failed: Windows Node24 packaging was cancelled at its 15-minute job
boundary and the Windows Node26 Effect replay reached its unchanged 120-second
child deadline.
Neither underlying slowdown cause was established by the later success.
[M3 run 48900790062, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48900790062)
passed all six jobs on that feature source. All twelve original ZIPs, totaling
300,977,663 bytes, matched the API sizes and SHA256 values; restoration verified
21,149 dependency-closure entries. The Core archive remained the original
52,202-byte registry archive. PR284 then merged with the same source tree;
the different actual-main SHA still requires its own qualification.

The automatic [Review Router run 48877052167](https://github.com/agent-teams-ai/get-modular/actions/runs/48877052167)
failed in provider transport with an unknown gateway effect and unavailable
revision guard. It supplied no completed review or approval. Its failure remains
separate from the independent source review; no provider retry or substituted
GitHub approval is claimed.

After the reviewed merge, run CI and M3 on the actual `main` commit. Custody
admission requires both the exact source and `head_branch: main`; neither this
feature-branch run nor an equal tree at another SHA substitutes. Complete the
rehearsal, six-asset read-back, existing registry/consumer/promotion transaction
and final receipt retention in sections 6–9 before closing Exit B.

### Post-merge documentation dependency correction

The [main security-update run 48904563875](https://github.com/agent-teams-ai/get-modular/actions/runs/48904563875)
failed before dependency resolution because its npm updater rejected the
Bun-managed root. Both committed locks actually exist and resolve
`markdownlint-cli2@0.24.2` → `markdownlint@0.42.2` →
`micromark-extension-math@3.1.0` → `katex@0.16.47`.
The [maintainer advisory](https://github.com/KaTeX/KaTeX/security/advisories/GHSA-238p-pmpm-9mq7)
includes that KaTeX version and identifies `0.18.2` as patched. This is a
repository documentation dependency; the seven public package runtime closures
exclude it. No rendered-HTML exposure in those modules is established.

Registry inspection on 2026-12-12 found the three parents already at their latest
stable releases; the math extension still requires `katex: ^0.16.0`.
The bounded candidate is exact `katex@0.19.1`, the latest stable non-deprecated
release, through the two managers' native override settings. Its compatibility
must be established by the actual documentation consumer before admission.
Independent implementation review found that a parent-scoped override makes
Bun 1.4.3 generate lockfile format 3, while pinned Foundation 4.2.5 requires
format 2. The existing `foundation:assert-registry` command reproduced that
failure. Use the flat exact KaTeX override, which covers the sole current
dependency chain, and regenerate format 2 from the original lock through Bun;
do not edit the generated format number or weaken its reader. Remove this
temporary override when the upstream range admits a patched version and both
manager graphs and consumer gates qualify that replacement.
Follow the existing [manual dependency-maintenance route](../qualification/dependency-security-2026-11.md):

1. Add the exact root Bun override and the matching pnpm workspace override.
   Regenerate both locks with Bun 1.4.3 and pnpm 11.20.0 in separate manager roots,
   using the existing Node manifest projection. Inspect every changed resolution;
   retain unrelated pins and disabled installation scripts.
2. Run the frozen Bun install, projection/peer checks and full docs protocol gate.
   After committing the candidate, prepare a clean isolated Node profile, run its
   frozen install and the same docs gate, inspect the installed dependency chain
   and verify projected workspace custody. Lock generation is not installation
   qualification. No new executable tests or parser policy changes are planned.
3. Complete independent review and the unchanged required checks, merge the
   reviewed head, then qualify that actual-main SHA with CI and a fresh M3.
   Only those final-source inputs can enter the existing custody transaction.

The [current GitHub support table](https://docs.github.com/en/code-security/reference/supply-chain-security/supported-ecosystems-and-repositories)
still supports Bun version updates but not Bun security updates. Adding a Bun
configuration with version PRs disabled would not repair that limitation.
The manual fix does not claim automatic security PR support or remote alert
closure. Existing security settings and update ownership stay in force.

Estimated delta: zero production/integration lines and zero executable test
lines, about 6 configuration lines, 20–60 generated lockfile lines and 40–70
documentation lines. Engineering judgments before execution: complexity 2/10,
confidence 9/10 and achievable reliability 8/10. Actual frozen installs and
hosted checks determine acceptance; these scores are not measured availability.

### Actual-main qualification and ordinary reconciliation, 2026-12-12

[PR285](https://github.com/agent-teams-ai/get-modular/pull/285) delivered the
documentation dependency correction at actual-main source
`f83823ad0f3ef2ed5cebbb1f5dfb34711d9651ed`. Its
[CI run 48912531580, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48912531580/attempts/1)
passed all 67 jobs without skips. Its
[M3 run 48916840390, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48916840390/attempts/1)
passed all six jobs. The retained API read-back confirms the complete
twelve-artifact roster, exact source and producing jobs; all artifacts were
unexpired at that observation.

The subsequent manual
[ordinary run 48973257105, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48973257105/attempts/1)
passed preparation, registry reconciliation, installed consumers and promotion.
Its actual inputs selected `ordinary` with empty custody fields, so the
retention job correctly skipped. All seven actual consumer command observations
passed. Original-byte comparison covered five ZIPs, 35 package archive copies
and 223 packed inventory members. Both publisher phases reconciled already
published versions without upload or tag-write attempts. Post-effect registry
read-back separately verified all seven package coordinates and `latest` tags.

The [retained ordinary record](../../research/releases/ordinary-2026-12-12/README.md)
preserves original receipts, package archives, API/log observations and the
fourteen post-effect registry response bodies. Its metadata-recovery record
explicitly distinguishes the lost temporary M3 ZIP cache from fresh API/log
recovery; it claims no new archive-byte verification. This ordinary transaction
does not substitute the custody rehearsal or its later publication transaction.

The ordinary evidence checkpoint at `d794aabe` changed zero production or
executable test lines. That historical count does not describe the subsequent
private transport correction or its regression controls.

### Custody download correction and source transition, 2026-12-12

[Run 48993524690, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48993524690/attempts/1)
was cancelled during dependency installation, before the custody input step;
its actual form inputs and the cancellation cause are not established.
[Run 48993567373, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48993567373/attempts/1)
reached `custody-rehearse` on `f83823ad`, but its M3 run and attempt fields were
empty. The existing input guard rejected it before source/M3 selection or
candidate creation. These separate outcomes do not establish the cause of the
later artifact-download failure.

[Run 48995085142, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48995085142/attempts/1)
used the correct `custody-rehearse` inputs on exact source
`f83823ad0f3ef2ed5cebbb1f5dfb34711d9651ed`: M3 run `48916840390`, attempt `1`,
with empty K/D fields. It failed with HTTP 415 while downloading an original
M3 Actions artifact, before candidate creation, K/D issuance, evidence
retention or npm effects. The
[custody preparation record](../../research/releases/custody-preparation-2026-12-12/README.md)
retains the separate run/attempt observations, original logs and preparation
diagnostic bytes. It contains no successful custody or publication receipts.

The existing private `npm-release/custody-github.ts` download owner sent a
binary media type to both API endpoint families. GitHub documents JSON Accept
for the Actions artifact endpoint and binary Accept for downloading a Release
asset. The bounded correction requires an explicit closed choice at the three
existing callers: Actions uses `application/vnd.github+json`; Release asset
read-back uses `application/octet-stream`. The signed storage hop remains
binary without API credentials; the existing redirect, source, size and digest
guards remain in force. No API-version, workflow, publisher or public package
contract changes are required. [S12, S20]

The strengthened existing Actions fixture first failed against the old owner
on the incorrect initial Accept value. With the correction, all seven focused
synthetic controls passed, including direct and redirected Release downloads
and HTTP 415 rejection without retry or extraction. This is bounded local
regression evidence. The owning strict native TypeScript check also passed.
At that checkpoint, complete checks and hosted qualification of the repair
remained pending; the later actual-main result is recorded below. The failed
hosted rehearsal has not been relabelled.

The observed failure superseded the previously planned `f83823ad` freeze.
The transition selected at that checkpoint was:

1. Complete the download correction, bounded CI envelope adjustment and
   historical evidence in
   [PR286](https://github.com/agent-teams-ai/get-modular/pull/286), review its
   exact head, pass the applicable unchanged gates and merge the repair.
2. Record the resulting actual-main SHA and qualify it with complete CI and a
   fresh complete M3 run. The earlier CI, M3 and ordinary receipts qualify
   `f83823ad` only; equal package bytes do not qualify a new source SHA.
3. Freeze that newly qualified source through `custody-rehearse`, durable
   six-asset read-back and `custody-publish`. Rehearsal uses the new M3 run and
   attempt with empty K/D inputs. Only successful retention/read-back supplies
   the actual key and attestation digest for publication.
4. Retain and verify that publication's original registry, installed-consumer
   and promotion receipts in a dependent final evidence PR. The repair must
   already be on main, so its later execution receipts cannot be appended to
   the merged PR286. This is the source-to-execution dependency boundary.

Until those effects and final retention execute, Exit B remains pending, with
public `claim: not-claimed` and `promotion: none`. Accepted ADR0046 and the
existing budget dispositions are unchanged.

### Windows Node24 packaging envelope correction, 2026-12-12

On feature source `5cd50c997cb587ae40c7378e7e6a26e97a63129f`,
[CI run 48999785597, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48999785597/attempts/1)
executed PR candidate `54b1af054035642047c662a5176dfa82688c1040`.
The Windows Node24 packaging job began at 16:48:49 UTC, entered the final
`lint:typed` command at 17:03:41.184 UTC and logged cancellation at
17:03:49.775 UTC. The step API records completion exactly 900 seconds after
job start; the job API includes eight further seconds of cleanup. This
supports exhaustion of the configured 15-minute job envelope as an inference.
The log only states that the operation was cancelled; the cancellation actor
and explicit timeout annotation remain unavailable. This checkpoint records
the terminal lane outcome; overall CI qualification remains pending. [S21]

| Exact observation | Job elapsed, including cleanup | Final quality command |
| --- | --- | --- |
| `5cd50c99`, [Windows Node24 job 150713574192](https://github.com/agent-teams-ai/get-modular/actions/runs/48999785597/job/150713574192) | Cancelled, 15 min 08 s | 8.591 s observed before cancellation; no result |
| `5cd50c99`, [Windows Bun job 150713574347](https://github.com/agent-teams-ai/get-modular/actions/runs/48999785597/job/150713574347) | Passed, 12 min 48 s | Passed, 25.004 s |
| `5cd50c99`, [Windows Node26 job 150713574540](https://github.com/agent-teams-ai/get-modular/actions/runs/48999785597/job/150713574540) | Passed, 13 min 33 s | Passed, 26.889 s |
| `f83823ad`, [main Windows Node24 job 150431316181](https://github.com/agent-teams-ai/get-modular/actions/runs/48912531580/job/150431316181) | Passed, 13 min 44 s | Passed, 30.650 s |

All four compared SDK summaries report 164 passed tests and zero failures.
The cancelled lane completed its three registry installs in 53.614, 51.930
and 51.889 seconds, within their unchanged 300-second individual limits.
Its additional 104.810 seconds before quality, relative to the earlier main
Node24 lane, accumulated across completed phases. That includes 25.816 seconds
in preflight/governance and 52.725 seconds in SDK work before registry
installation. These command-boundary intervals include orchestration; they
are not isolated benchmarks or runtime-budget evidence. The observed final
8.591 seconds do not establish a hanging quality tool. [S21]

The earlier failed attempt 1 of run `48883126534` also identifies
[Windows Node24 packaging job 150329858165](https://github.com/agent-teams-ai/get-modular/actions/runs/48883126534/job/150329858165)
as the cancelled packaging profile. Its Windows Bun and Node26 packaging jobs
passed in 11 min 32 s and 9 min 15 s respectively. The separate Node26
governance/Effect child failure and later successful attempt remain distinct;
neither establishes the packaging slowdown cause. [S21]

The bounded correction grants **20 minutes only to Windows Node24 packaging**
in the existing CI job expression. Other profiles and lanes, all payload
steps and their order, the required roster and aggregate predicates, pins,
source/digest guards and concurrency policy stay unchanged. The quality
invocation retains 900000 ms, each Foundation child retains 120000 ms, and
registry installs retain 300000 ms. Update the existing workflow expectation;
this introduces no gate skip, runtime or semantic budget waiver. Fresh normal
CI must qualify the resulting source before merge, followed by complete
actual-main CI and fresh M3 before the source freeze and custody transaction
above. The failed attempt is retained, and the larger envelope is not a PASS
or proof of an underlying cause. Exit B, public claim and promotion remain
unchanged.

### Main qualification and capsule capacity correction, 2026-12-12

PR286 merged as `0a7d5ed2b0a95d517ffcd3dac94373d1164a5f64` (`S`).
[CI 49014155452, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/49014155452/attempts/1)
passed all 67 jobs with zero skips, and
[CodeQL 49014155196, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/49014155196/attempts/1)
passed both jobs. The existing exact-source CI owner qualified the complete
job roster. [M3 49016097623, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/49016097623/attempts/1)
passed all six jobs; its twelve original artifact metadata records total
301,590,251 bytes. These are actual-main observations for S, distinct from the
earlier feature-head results and source `f83823ad`.

The automatic
[ordinary run 49018261743, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/49018261743/attempts/1)
was a successful no-op: all current public versions were already on `latest`.
Only preparation ran; publication, installed-consumer verification, promotion
and custody retention were skipped, with no artifacts. It returned before
archive preparation and cannot serve as custody or publisher reconciliation.

[Custody rehearsal 49024898695, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/49024898695/attempts/1)
used S, `main`, `custody-rehearse`, M3 `49016097623/1` and empty K/D inputs.
Its original log qualifies CI with 67 successful jobs and identifies the
selected original Core SHA256
`39a20572753b73713b9af8dc52946ed14cef3554e69b489e86956b90578bf419`.
Preparation then failed at `custody.reference-bound` while `verifyAssets`
read the generated `capsule.json` during freezing. The source-S call and the
first `readRef` guard establish that its declared size exceeded 16,777,216
bytes. The exact failing capsule/attestation bytes were not retained, so this
record supplies no exact capsule size, digest or candidate key.

The [historical source and failure record](../../research/releases/custody-policy/source-0a7d5ed2-2026-12-12/README.md)
retains terminal original API bodies, decoded preparation logs and the sole
551,045-byte preparation ZIP. Its 51 original command records all exited
successfully: three source/main checks and 48 ZIP transport commands. These
counts do not count runtime cases. The source control flow places the failure
after existing M3 semantic/recovery checks and archive preparation, but before
a successful candidate output or durable read-back. All four downstream jobs
were skipped; no npm effect occurred in this rehearsal.

Section 6 requires a reviewed storage adjustment for overflow. Inspection of
the retained recovery archive counted 21,413 members, occupying 5,816,749 bytes
when serialized as prefixed capsule rows. The retained M3 ZIP name records
supply another 48,716 expanded file/directory entries with a conservative
serialized lower bound of 11,800,603 bytes. Their combined lower bound is
17,617,349 bytes, already 840,133 bytes above 16 MiB, before API, release and
other metadata. This reconstructs a necessary size floor from original
inputs; it does not recover the exact missing capsule.

The bounded adjustment admits **32 MiB only for the capsule index**, through
its parser, local readers and remote asset bounds. The separate API JSON and
ZIP-roster limits remain 16 MiB. Report/attestation limits, complete membership,
source binding, digest/path checks, the per-container member-count bound and
the binary/expanded-data ceilings remain unchanged. Keep all inventory rows
and source/tool recovery; no backend substitution is introduced. The repair
requires independent review, an oversized valid-index read-back regression,
rejecting digest/overflow controls and corrected-source hosted qualification.
Until those gates execute, the increased capacity is not a successful custody
transaction.

The S freeze is superseded by the required correction. Complete and review
that bounded repair, pass applicable checks and merge; qualify its resulting
actual-main SHA with complete CI and fresh M3. Freeze the new source through
rehearsal, durable six-asset read-back and publication using the actual K/D.
Then retain the original registry, installed-consumer and promotion receipts
in the dependent final evidence PR. The failed S rehearsal and old successful
CI/M3 remain historical outcomes, not qualification of the corrected source.
No new version, public API, publisher, plugin or lifecycle owner is introduced.
Exit B, public claim and conformance-promotion boundaries remain unchanged.

## 3. Closed private record format

Two semantic records are introduced: `qualification.json` and `attestation.json`.
Existing source manifests, construction/runtime records and the publisher
manifest retain their formats. `capsule.json` is a bounded transport index only;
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
and reject duplicates. Paths are printable ASCII POSIX-relative strings.
Internal ASCII spaces are literal filename characters, including ordinary
Electron profile names; they are never trimmed or renamed. Empty/dot/dot-dot
segments, component-edge spaces, backslashes, absolute forms, case-fold
collisions and platform aliases remain rejected. References never select an
arbitrary executable/module/URL.
The fixed recovery profile admits internal tool/store symlinks through ordinary
tar link headers and rejects extended link metadata before extraction. This
preserves the canonical npm/npx links without relying on a target spelling
already normalized by a platform. Extended member paths remain checked.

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
| Direct/generated vectors | `m3-retained-parity.mjs`, `m3-retained-archive.ts`, `m3-custody-parity.ts` | Reuse prepared independent cases and outcome validation on retained records, not merely aggregate status; no copied semantic oracle. |
| Node observations/types | `m3-runtime-node.mjs`, `support/m3-runtime-observations.mjs`, `m3-retained-archive.ts::verifyRetainedNodeConsumers` | The retained checker now covers the three fixed Node IDs/platforms and preserves outside seal/observation anchors and complete inventories. |
| Native outcomes | `m3-chromium-consumer.mjs::verifyRecords/verifySemanticRecords/verifyP500Records/verifyDescriptorRecords/verifyInvocationRecords`, `m3-electron-consumer.mjs::verifyElectronResults`, `support/m3-object-runtime-fixtures.ts::verifyM3NativeSupplementRecords` | `m3-custody-semantics.ts` invokes the existing verifiers on retained bytes for four realms; `m3-custody-context.ts` checks observed native host identity/applicability. Inventory-only success is insufficient. |
| Transport | `m3-runtime-matrix.mjs::collectRows/collect`, `m3-runtime-matrix.yml`, `custody-github.ts`, `custody-zip.ts` | Bind repository/workflow/source/run/attempt/job/artifact IDs and all twelve original ZIPs. The collector uses normal pinned dependencies. Historical records remain unchanged. |
| Restored source/tool proof | `m3-custody-recovery.ts::captureAndRestore/verifyRetainedRecovery` and existing construction/dependency/parity owners | Join the original full dependency closure to the restored closure; require exact subject relocation, actual bootstrap positive/negative controls and all retained semantic outcomes. |
| Budgets/blockers | ADR0008 measurements and actual owner disposition | Bind exact measurements and explicit review of any breach. Interrupted/incomplete measurement is not PASS; no waiver is supplied here. |
| Registry/consumer | `npm-release/run.ts::verify`, shared publisher | Reuse downloaded-byte runtime/types; retain a small structured receipt of actual completed commands and their logs. |

The private glue is implemented under `architecture/tooling/npm-release/`:
`custody.ts`, `custody-transport.ts`, `custody-github.ts`, `custody-zip.ts`,
`custody-report.ts`, `custody-run.ts` and `retained-core.ts`. Existing
qualification owners keep their validators. Maintained helpers and focused
tests are registered in the owning strict project and source boundary; tests
join the existing runtime-policy gate. These private integration and
qualification lines are counted separately in section 10. No public/runtime
package, conformance API or third test framework is introduced.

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
| `evidence.tar.gz` | Twelve original M3 artifact ZIPs, unmodified, including `m3-recovery`; actual CI/M3 run/attempt/job/artifact API responses; actual run/host identities; restoration result; budget evidence and its real disposition. Verify outer ZIP hashes and every referenced inner file. No credentials/private user data. |
| `recovery.tar.gz` | Exact fixed archive retained by `m3-recovery`: self-contained Git bundle for the committed source, with no prerequisite objects; full canonical Linux Node distribution including npm; full pinned pnpm bootstrap package; complete integrity-checked read-only pnpm store actually used for canonical construction; complete inventories/tool identities. No generated wiring, stage output or `.tsbuildinfo` is recovery authority. |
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

Report limit = 1 MiB, attestation = 64 KiB, capsule index = 32 MiB. The
[observed capsule overflow and reviewed capacity adjustment](#main-qualification-and-capsule-capacity-correction-2026-12-12)
supersede the earlier 16 MiB capsule bound. API JSON and ZIP-roster limits stay
16 MiB. Each binary asset is below 1 GiB; aggregate expanded data is below
8 GiB. Original permission modes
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

The implemented `verifyRetainedRecovery` reads fixed owner records, verifies
the original subject against actual pack bytes and permits only the eight
declared path relocations in the restored subject. It reuses the complete
original/restored build-dependency join and existing construction/parity
verifiers. Bootstrap proof includes parent network-positive controls and the
child's actual `EROFS`/`ENETUNREACH` controls. During later capsule read-back,
the separately retained `recovery.tar.gz` is mapped into
`diagnostics/custody/recovery.tar.gz` in a disposable verification workspace;
the frozen original evidence containers are unchanged. Recomputed hashes or
`status: passed` alone cannot supply this proof. Focused rejecting tests cover
the join. Hosted source/tool/store restoration also passed in M3 run
48817900603, attempt 1, on exact source
`93f86bfb68e4e708ee1757f1ae7fd094baec2d7b`. The final `main` source requires
its own complete M3 attempt and restoration evidence. Durable read-back must
then prove that the retained recovery archive is byte-identical to the archive
actually restored.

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

The admitted closed dispatch modes are `ordinary` (existing default),
`custody-rehearse` and `custody-publish`. Rehearsal requires M3 run ID/attempt.
Custody publication requires full attestation SHA256 and the 64-hex
`evidence_key` without the `gm-custody-` prefix; the owner derives the evidence
tag. Unsupported or mixed inputs reject. The private runner, existing-workflow
handoff and installed-consumer receipt integration are implemented. Their
final-source hosted execution and final documentary retention remain pending.
Source presence and focused test results do not establish that a hosted
custody transaction has completed. Following the HTTP correction, this order
applies to the new actual-main source qualified under the
[source transition](#custody-download-correction-and-source-transition-2026-12-12).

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

A failed retention-only rerun consumes the original successful preparation
job's `candidate_artifact` output. GitHub preserves outputs of jobs excluded
from a partial rerun [S18]; deriving the candidate name from the new retention
attempt would instead request an artifact that preparation never uploaded.
The producer output and actual upload name are checked together, and the
retention download uses that output. Reuse keeps the frozen key, attestation
and candidate bytes unchanged. Record the preparation attempt and the actual
retention attempt separately; this does not admit mixed M3 case attempts.
Before effects, existing verification still checks current main, the exact
candidate and every existing Release asset. A missing original candidate or
changed source requires fresh complete qualification; do not recreate bytes
under an old identity. This configuration and focused contract do not replace
an observed hosted recovery result.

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

### Deterministic sibling packing and failure retention, 2026-12-13

PR287 merged as `c2c9f2329c35df17568bd61f16798275fe24bf4d` (`S`).
[CI 49031276326/1](https://github.com/agent-teams-ai/get-modular/actions/runs/49031276326/attempts/1)
passed all 67 jobs with no skips;
[M3 49039681818/1](https://github.com/agent-teams-ai/get-modular/actions/runs/49039681818/attempts/1)
passed all six jobs and produced twelve artifacts. The complete source-S
rosters passed their existing metadata owners. These outcomes qualify S only.

[Rehearsal 49042405848/1](https://github.com/agent-teams-ai/get-modular/actions/runs/49042405848/attempts/1)
used `custody-rehearse`, that M3 attempt and empty K/D fields. It selected the
same original Core bytes, then failed at `release.current-archive-payload`
while preparing `@get-modular/conformance@0.5.3`. All 40 archive inventory rows
matched except the 1,262-byte `package.json`: the three peer ranges had equal
values but a different key order. The failed runner did not retain those two
archives. Its full assertion log supplies their exact member hashes; explicitly
derived reconstructions match both hashes. No successful candidate, durable
retention, npm publication or consumer/promotion result followed.

The pinned pnpm11.20.0 producer fills dependency objects as asynchronous
workspace-manifest reads finish. A private `beforePacking` hook in the existing
release preparer places ordinary/catalog dependencies first, then workspace
dependencies, with lexical order inside each group. It uses source declarations
only to classify the groups; pnpm remains the resolver and archive producer.
All resolved names/values, other manifest fields and source files are preserved.
The hook is explicit for release packing, without changing installation hooks,
lockfiles, package versions or the retained M3 Core path. A global alphabetical
sort would change the published Effect manifest and was rejected.

The local qualification packed all six siblings through the pinned pnpm command
and passed the unchanged full-payload and registry-integrity owner against all
six downloaded original registry archives: 171 members in total. Focused tests
cover every three-workspace-peer ordering, actual workspace/catalog packing,
continued rejection of equal JSON with different serialized bytes, and evidence
retention after a failed preparation. The existing always-upload artifact path
now receives preparation originals before workspace cleanup. No new uploader,
publisher or archive-comparison exception is introduced. The
[source-S failure and correction evidence](../../research/releases/custody-policy/source-c2c9f232-2026-12-13/README.md)
distinguishes original observations, reconstructions and local fixture results.

The [PR288 review](https://github.com/agent-teams-ai/get-modular/pull/288)
keeps failure diagnostics separate from complete custody evidence. The optional
always-upload directory can contain partial diagnostics after a copy failure;
it has no completeness claim and is not a candidate or publisher input. The
complete in-capsule copy and successful preparation remain required. When
preparation and diagnostic preservation both fail, a built-in `AggregateError`
retains both original failures and the preparation failure as its cause.
Standalone preparation and copy errors keep their original identities;
workspace cleanup retains its existing behavior. This is a bounded diagnostic
correction, without a new transfer protocol or publication path.

Complete strict/full gates and independent review, merge this bounded repair,
then qualify its actual-main SHA with complete CI and fresh M3. Freeze that
source through rehearsal, six-asset retention and publication with actual K/D.
Retain final registry, installed-consumer and promotion receipts afterward in
the dependent evidence PR. Local packing does not close that hosted transaction.

## 10. Implementation map and whole-scope estimate

| Area | Bounded paths/delta |
| --- | --- |
| Closed report and joins | Implemented private custody helpers listed in section 5, focused tests, owning strict/classification entries. |
| Retained row checks and identities | `m3-custody-context.ts`, `m3-custody-semantics.ts`, `m3-custody-parity.ts` and the existing collector, Node, parity and native owners; validators reused. |
| Capsule restoration | `m3-custody-recovery.ts` invokes existing construction/dependency/parity owners, with explicit restored source/tool/store inputs and proof; all current controls preserved. |
| Workflow/handoff | Existing M3 and npm-release workflows, `npm-release/run.ts`, private `custody-run.ts`, consumer receipts and final retention. Organization publisher protocol/code unchanged. |
| Decision/history | Accepted ADR0046; small final `research/releases/custody/<key>/` evidence only after an actual transaction; operator view derived from report. Historical accepted ADRs unchanged. |

The initial estimate for the HTTP Accept correction was **5–12 private P lines
and 25–50 focused T lines**, with zero runtime/public API P lines. The reviewed
diff against `d794aabe` is **P +6/−5 (net +1), T +54/−26 (net +28)**. The
physical T count includes indentation of the existing read-back test body when
running its direct/redirected cases. Documentation and retained original
data are excluded. For this
documented header contract only, expert judgments are **U=9/10, N=9/10,
C=2/10**, using the definitions below. They do not measure empirical
availability, qualify the whole workflow or change a budget disposition.

The capsule capacity correction is estimated at **about 10 private P lines
and 80 focused T lines**, with zero runtime/public API P lines. This is a
bounded repair estimate, not the measured final diff. Documentation and
retained original data are excluded. Expert judgments for this adjustment
are **C=2/10, N=9/10, U=8/10**, using the definitions below; actual hosted
read-back remains required and the wider budget dispositions are unchanged.

The deterministic packing/failure-retention repair, including preservation of
both failures from the review follow-up, is estimated at **45–65 net private P
lines and 125–155 net focused T lines**, with zero runtime/public API
P lines. It reuses the existing pnpm hook, preparer, strict archive owner and
artifact uploader. Expert judgments are **C=3/10, N=9/10, U=9/10** for this
bounded repair. The principal falsifying check is a real fresh sibling archive
failing full comparison with its original registry bytes. Hosted source
qualification and custody execution remain separate gates.

Carrier correction is delivered and excluded from remaining work. The following
table preserves the **2026-12-10 pre-implementation estimate**; its values are
not current remaining LOC. Actual source/tool recovery and byte-consuming
read-back required more qualification code than this estimate allowed.
P here means handwritten private release/build integration, T means focused
tests/qualification. Runtime/public API P=0. Data/generated archives,
documentation and third-party code are excluded.

| Historical planned part | P LOC | T LOC | Engineer days |
| --- | ---: | ---: | ---: |
| Closed join, seven realm records, existing-verifier reuse | 180–300 | 250–400 | 1.5–2.5 |
| Retention index, source/tool capsule, actual restoration | 160–280 | 250–400 | 1.5–2.5 |
| Workflow/retained preparation/final receipts | 70–130 | 100–200 | 0.5–1 |
| Independent review, documentation, hosted rehearsal | included | included | 0.5–1 |
| **Historical whole Exit B estimate** | **410–710** | **600–1,000** | **4–7** |

The preceding 150–350 P / 200–500 T / 2–4 days estimate covered only an early
carrier/handoff sketch. Neither old range may be presented as today's total
or as code still to write. The 2026-12-11 implementation inventory includes
the seven private release helpers, four dedicated qualification helpers and
their focused tests, plus the bounded edits to existing release/M3 owners.
The physical LOC census below is a **frozen snapshot of committed
`42f5dcdc50b5d1aa2fac0982a05916ccae63204e`**, compared with base main
`9ead0ae89e8907486f75cf55c8da532fbb235db3`. It counts physical Git-blob lines,
including comments and blank lines, and excludes generated outputs, archived
contents and dependencies. Later source corrections and this documentation
update are outside that snapshot. It is not the eventual final-source census,
a new production denominator or proof of completion. [S17]

| Frozen `42f5dcdc` implementation bucket | Physical LOC accounting |
| --- | --- |
| Private release integration | 1,563 lines in the seven new helpers plus 168 net lines in the existing npm release and release-candidate owners: 1,731 net P lines. |
| Dedicated qualification helpers | 900 lines in the four new `m3-custody-*` helpers plus 44 net lines in existing qualification owners: 944 net lines. These remain qualification code. |
| Focused tests | 2,231 lines in ten new suites plus 200 net lines in existing regressions and fixtures: 2,431 net lines. Combined with qualification helpers and owners, this increment adds 3,375 net T lines. |
| Runtime/public API | 0 new lines for this private F increment. |

The frozen snapshot adds 5,106 net code lines across 38 changed code paths;
workflows, configuration, documentation and retained text data add another
925 net lines. One zero-net checker remains in the configuration category.
The complete 55-path diff is +6,330/-299 text lines, or 6,031 net lines, plus
one 1,049,839-byte budget archive. The seven public package source/test
inventories and manifest versions are unchanged from `b93003a7`. Subsequent
integration corrections require their own final-source recount.

The earlier 0–200 private integration / 0–300 focused-test allowance was a
planning buffer at the preceding checkpoint, not the current remaining
implementation count. Remaining changes are driven by observed failures and
independent review and must be estimated from their identified cause.
Final-source qualification, durable read-back, registry/installed-consumer/
promotion and final receipt retention are execution and documentary gates,
not a fixed number of source lines still to write. Independent D diagnosis
and unmeasured daily/promotion cost retain their separate scope.

Whole-scope planning judgment: **C=7/10, N=8/10, U=5/10**. C=complexity (higher
harder), N=expected reliability within this bounded scope, U=confidence in the
remaining estimate. These are not completion percentages or guarantees. Hosted
queue/runtime and unknown platform failures prevent a credible completion date.

### Existing budget evidence and the bounded continuation decision

The historical `f56f396c` census is P=1,210/T=13,312; the unchanged 23-production/
52-qualification-path scope at `7491b994` is **P=1,210/T=13,319**, approximately
**11.007 times**. Qualification exceeds ADR0008's twice-production review
trigger. ADR0046 admits the bounded additional F work with this disclosed
excess; it does not invent a numeric PASS, lower a threshold or grant a waiver
for every later increment. At frozen `42f5dcdc`, the same 23/52-path scope is
**P=1,210/T=13,361**, approximately **11.042 times**: +42 qualification lines
relative to `7491b994`, with the same P/T totals as the `a0e80141` recount.
Four new F helpers and ten new focused suites add **3,131 lines outside that historical
scope**; another +2 retained M1 helper and +200 existing regression/fixture
lines are also separate. Keep these scopes separate in the final source
recount. [S1, S14–S17]

| Budget | What the retained observations establish | What stays open |
| --- | --- | --- |
| Qualification size | Historical scope and frozen `42f5dcdc` recount above; the same 23/52 paths and new F files are disclosed separately. ADR0046 records the bounded continuation. | Recount later integration corrections; no silent threshold or denominator change. |
| Archive growth | The carrier-aligned direct/generated pair is 51,869 / 52,202 bytes: +333 bytes, +0.642%, inside the unchanged 10 KiB allowance. The fresh current-source generated archive matches those 52,202 bytes. | This size result is not complete M3 or a runtime-performance result. |
| Runtime overhead | The canonical 51,869/52,202-byte campaign completed all 400 processes and 50/50 fixed workloads: 1,600 measured batches and 41,920 correct measured outputs. Wall estimate +1.198%, descriptive 95% interval -8.990% to +12.526%; CPU +1.170%, interval -9.003% to +12.479%. Earlier 43/50 results and SIGKILL remain separate history. | The 5% bound remains explicitly inconclusive despite complete execution. No workload replay, discarded samples or new campaign is implied by retaining the records. |
| Daily and promotion cost | No comparable complete executable direct-gate denominator has been established. | The 2x and 3x limits remain unmeasured, not passed or disproved. |

Private release integration P above does **not** automatically belong in the
production self-composition denominator. The retained
`research/releases/custody-policy/budget-records.json` declares its historical
subset and omissions; it preserves the campaign rather than rerunning it and
does not replace the separate complete fresh recovery asset. Its runtime
summary remains SHA256
`0c58792da675c0286e5726c4cacfe6d94e6d9b59035c51ca4730c3a8f6d8b559`.
The scoped continuation does not authorize missing evidence, public conformance
promotion, invented performance compliance or an enlarged runtime kernel.

Issue [#266](https://github.com/agent-teams-ai/get-modular/issues/266) is
administratively closed. The historical intermittent Windows spawn cause was
not identified by that closure. Qualified diagnostics and successful installed
controls are useful evidence, not a technical causal resolution. This state
must remain explicit rather than describing a closed issue as open or treating
the closure as a missing-obligation PASS.

Exit C cannot be an extra `eligible` field. Existing governance already checks
QUAL evidence, ordered source/structural/runtime claims, reciprocal accepted
promotion and exact qualification-document anchors. A first current same-archive
claim needs those actual records and full support/derived-view closure.
Conditional allowance: another 1–3 engineer days, 80–180 private integration P,
120–250 T for record integration **only if** actual qualification and budget/
blocker prerequisites are complete. That is not a full delivery estimate for
unresolved prerequisites, and no Phase8 completion date follows from it. [S14]

## 11. Acceptance and reporting

ADR0046 supplies the narrow accepted authority. This plan remains its active
implementation/execution record; it cannot amend immutable accepted history or
substitute a proposed broader authority. Field formats, key, retention,
recovery, effects and rejection behavior stay bounded as specified here.

An executed Exit B closeout must name exact source; current CI/attempt;
selected archive SHA/SRI/size; M3 run/attempt; attestation/key; durable capsule
location/verified bytes; actual restoration; registry/consumer/promotion
receipts; budget dispositions and limitations. It can state this precise
custody handoff is complete while retaining broader `not-claimed` status.

PR282 source/M3 qualification, D and budgets retain their separate owners and
evidence. The historical ordinary reconciliation on `f83823ad` retains its
installed-consumer evidence. HTTP/envelope and capsule repairs landed through
PR286/PR287. Actual-main `c2c9f232` passed complete CI and fresh M3; its
correct-input rehearsal failed at sibling manifest byte comparison. The
producer correction requires new-source qualification. **Successful custody
rehearsal, durable six-asset read-back, its publication transaction and completed
Exit B remain pending.** Report each actual failure,
skip, rehearsal, registry reconciliation and retention result separately;
never substitute the presence of source code or local fixtures for execution.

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
- **S15:** [Accepted ADR0046](../decisions/0046-admit-ordinary-0-x-retained-release-custody.md); current source owners are named in sections 2, 5 and 10. Their final hosted results must bind the integrated commit rather than the historical S1–S14 source.
- **S16:** [Completed historical budget campaign](https://github.com/agent-teams-ai/get-modular/pull/283#issuecomment-7590354559), [retained subset and explicit omissions](../../research/releases/custody-policy/budget-records.json).
- **S17:** Physical-line census from [frozen source `42f5dcdc`](https://github.com/agent-teams-ai/get-modular/tree/42f5dcdc50b5d1aa2fac0982a05916ccae63204e) against [base `9ead0ae89`](https://github.com/agent-teams-ai/get-modular/tree/9ead0ae89e8907486f75cf55c8da532fbb235db3), using Git blobs only and the unchanged 23-production/52-qualification-path ADR0008 scope. Later source and documentation changes are excluded.
- **S18:** [GitHub job reruns](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs), read 2026-12-11: jobs outside a partial rerun retain their original outputs for dependent jobs; reruns retain the original event source and ref.
- **S19:** Git for Windows' immutable [compatibility Bash target](https://github.com/git-for-windows/MINGW-packages/blob/1263be20973d5739ce5bb8846dc5b0f57a772f85/mingw-w64-git/compat-bash.rc) and [launcher process/environment owner](https://github.com/git-for-windows/MINGW-packages/blob/1263be20973d5739ce5bb8846dc5b0f57a772f85/mingw-w64-git/git-wrapper.c); the project's [direct Bash invocation](https://github.com/git-for-windows/build-extra/blob/305dbeb69eb13233d604f78fc1d832cf8dfffbfd/post-install.bat) supplies an explicit `usr/bin` PATH prefix. These sources establish invocation mechanics, not the cause of the observed timeout.
- **S20:** [Actions artifact download API](https://docs.github.com/en/rest/actions/artifacts#download-an-artifact), read 2026-12-12: JSON Accept for the API request that returns the download redirect. The Release asset binary-download contract remains S12; this media-type distinction does not require changing the pinned API version.
- **S21:** Official job metadata and timestamped logs for [CI 48999785597, attempt 1](https://api.github.com/repos/agent-teams-ai/get-modular/actions/runs/48999785597/attempts/1/jobs?per_page=100), the [earlier actual-main CI](https://api.github.com/repos/agent-teams-ai/get-modular/actions/runs/48912531580/attempts/1/jobs?per_page=100), and [historical failed attempt 1](https://api.github.com/repos/agent-teams-ai/get-modular/actions/runs/48883126534/attempts/1/jobs?per_page=100), inspected 2026-12-12. The individual job links above identify the exact four log comparisons. Job and step durations use whole-second API timestamps; phase durations use log command boundaries. The current 15-minute boundary supports a capacity inference, while the explicit timeout annotation, cancellation initiator and slowdown cause remain unverified.
