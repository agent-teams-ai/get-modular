# Actual-main qualification and capsule preparation failure

This historical record binds source
`0a7d5ed2b0a95d517ffcd3dac94373d1164a5f64` (`S`), integrated through
[PR286](https://github.com/agent-teams-ai/get-modular/pull/286), to its completed
CI/M3 observations and the later failed custody preparation. The active
[custody plan](../../../../docs/plans/2026-12-10-release-custody-options.md)
owns the correction and remaining execution. No completed custody transaction,
durable six-asset read-back or final publication receipt is established here.

## Exact-source observations

Every listed run used S and `main`; every listed attempt is 1.

| Execution | Original result | Retained evidence |
| --- | --- | --- |
| [CI 49014155452](https://github.com/agent-teams-ai/get-modular/actions/runs/49014155452/attempts/1) | All 67 jobs succeeded, including all nine profile aggregates; zero skipped jobs. | [Run](ci/20261212T194742937Z-run.json), [complete job roster](ci/20261212T194742937Z-jobs.json) |
| [CodeQL 49014155196](https://github.com/agent-teams-ai/get-modular/actions/runs/49014155196/attempts/1) | Both jobs succeeded. | [Run](ci/20261212T194807503Z-codeql-run.json), [job roster](ci/20261212T194807503Z-codeql-jobs.json) |
| [M3 49016097623](https://github.com/agent-teams-ai/get-modular/actions/runs/49016097623/attempts/1) | Six successful jobs and twelve unexpired artifacts totaling 301,590,251 bytes at observation. | [Run](m3/run.json), [attempt](m3/attempt.json), [jobs](m3/jobs-1.json), [artifacts](m3/artifacts-1.json), [metadata validation](m3/metadata-validation-result.json) |
| [Automatic ordinary run 49018261743](https://github.com/agent-teams-ai/get-modular/actions/runs/49018261743/attempts/1) | Successful no-op: preparation succeeded; publication, installed-consumer verification, promotion and custody retention were skipped. No artifact was uploaded. | [Original log](ordinary/20261212T195115009Z-prepare.log), [terminal proof](ordinary/terminal-proof.json) |
| [Custody rehearsal 49024898695](https://github.com/agent-teams-ai/get-modular/actions/runs/49024898695/attempts/1) | Preparation failed; all four downstream jobs were skipped. The sole artifact is preparation diagnostics. | [Run](rehearsal-98/20261212205748-run-original.json), [jobs](rehearsal-98/20261212205748-jobs-original.json), [artifacts](rehearsal-98/20261212205748-artifacts-original.json), [original log](rehearsal-98/20261212205748-job-150795027127-decoded.log) |

The ordinary log records `CUSTODY_MODE: ordinary` and explains its early return:
all current public versions were already on `latest`. This occurred before
archive preparation. Installing repository dependencies does not execute the
published-package installed-consumer gate. This successful no-op is separate
from the later rehearsal and cannot close Exit B.

## Rehearsal failure and the measured boundary

The rehearsal log confirms `custody-rehearse`, M3 run `49016097623`, attempt
`1`, and empty evidence-key/attestation-digest inputs. Its source and current
main checks selected S. It qualified CI `49014155452/1` with 67 successful jobs
and selected the original Core SHA256
`39a20572753b73713b9af8dc52946ed14cef3554e69b489e86956b90578bf419`.

At 20:56:49 UTC, preparation failed with `custody.reference-bound` in
`readRef` at `custody-transport.ts:70`, called by `verifyAssets` at
`custody.ts:145:82`, then `freeze` and `runCustody`. The
[exact source reader](https://github.com/agent-teams-ai/get-modular/blob/0a7d5ed2b0a95d517ffcd3dac94373d1164a5f64/architecture/tooling/npm-release/custody.ts#L145)
identifies that expression as the read of `capsule.json` with a 16 MiB ceiling.
The [first bound check](https://github.com/agent-teams-ai/get-modular/blob/0a7d5ed2b0a95d517ffcd3dac94373d1164a5f64/architecture/tooling/npm-release/custody-transport.ts#L70)
rejects the reference's recorded byte count before opening the file. Thus the
generated capsule reference exceeded 16,777,216 bytes. The failed runner did
not retain the capsule or attestation, so their exact byte counts, hashes and
candidate key are unavailable. This source/stack inference is not a recovered
original capsule.

The later read-only size investigation retained separate
[failure diagnosis](rehearsal-98/failure-diagnosis-derived.json),
[recovery inventory comparison](rehearsal-98/m3-recovery-owner-inventory-comparison.json)
and [expanded-M3 lower bound](rehearsal-98/m3-expanded-index-lower-bound-derived.json).
The original recovery ZIP matched its API digest and size. Its sole inner
`recovery.tar.gz` is 210,515,249 bytes with SHA256
`620f0dcbe8a7058d569671b6bb95d8b6d8c18f3eb54f7ae532fec615195eda3e`.
The existing source-S `containerInventory` owner matched every field of all
21,413 independently inspected recovery members; the prefixed canonical
array occupies 5,816,749 bytes. This validates archive inventory only; no
recovered source or tool was executed by the observer.

The twelve retained ZIP name records require 48,716 expanded entries including
implied directories. Replacing actual mode and byte counts with one-digit
zeros and preserving path/type/digest widths gives a conservative lower bound
of 11,800,603 bytes for those rows. Together with the exact recovery array,
the known subset alone requires at least 17,617,349 bytes, exceeding 16 MiB
by 840,133 bytes before the remaining evidence/release metadata.

The [conservative known-subset envelope](rehearsal-98/known-capsule-size-envelope-derived.json)
occupies at most 18,149,626 bytes using maximum admitted M3 file-size/mode
widths for these 70,129 known rows and capsule framing. It excludes other API,
raw-ZIP, release-preparation and release rows. It is neither an upper bound
for the complete capsule nor the missing runner output. This measurement
supports review of a separate finite 32 MiB capsule limit while the actual
complete candidate remains subject to that bound and hosted read-back.
The [measurement manifest](rehearsal-98/diagnosis-handoff-manifest.json)
binds the seven diagnostic records before copying them here.

The selected Core log and the
[source control flow](https://github.com/agent-teams-ai/get-modular/blob/0a7d5ed2b0a95d517ffcd3dac94373d1164a5f64/architecture/tooling/npm-release/custody-run.ts)
place this failure after the existing matrix/recovery validation and package
preparation, during candidate freezing. No successful candidate output,
retention job, npm publication, installed-consumer verification or promotion
followed. The failed run remains failed.

## Original diagnostic bytes and limits of this record

Artifact `16637798934`,
[`npm-custody-49024898695-1-preparation.zip`](rehearsal-98/npm-custody-49024898695-1-preparation.zip),
is 551,045 bytes with SHA256
`96bcbe0424cf7318682ed48dec8d0d53276eb7186bc83a6ac73d423e1b330e18`.
Both size and digest match the original artifact API. Its
[member inventory](rehearsal-98/preparation-originals-inventory.json) covers
all 51 original command JSON files, totaling 8,327,003 bytes. The
[observer-derived summary](rehearsal-98/preparation-command-summary-derived.json)
records 51 successful captured commands: three source/main checks and four
ZIP transport commands for each of twelve M3 artifacts. These command counts
are not a separate count of successful runtime cases or semantic validators.
The summary's `preparation-originals/` prefix names the observer's extraction
directory; strip that prefix to resolve each file in the retained ZIP.

Expanded command JSON is not duplicated. Full M3 ZIPs and the source/tool
recovery archive are omitted from this historical Git record. The M3 metadata
validation checks source, attempt, producing jobs and artifact metadata; it
does not claim an independent local replay of all archive semantics.

[retention-index.json](retention-index.json) records every copied file's origin,
byte count and SHA256, plus explicit omissions. API responses and job logs are
unmodified connector-decoded text, not HTTP wire-byte captures. ZIP bytes are
original. The index, command summary, member inventory and metadata validation
are observer-derived records and remain distinct from a runtime attestation.
[Recovery ZIP read-back](rehearsal-98/m3-recovery-download-derived.json),
[inner-member identity](rehearsal-98/m3-recovery-inner-derived.json), the
independent census and existing-owner comparison retain their original local
paths. Those large archive/member-inventory paths are explicit omissions;
they are not files claimed present in this Git checkpoint.
[SHA256SUMS](SHA256SUMS) covers every retained file except itself. The local
attributes preserve original byte representations during Git staging.

The capacity correction must preserve complete inventories and digest checks.
Its new source requires its own complete main CI and fresh M3, then rehearsal,
durable six-asset read-back, publication and original final receipts. Historical
S qualification does not transfer to a new SHA. Public `claim: not-claimed`,
conformance `promotion: none` and the accepted scope remain unchanged.
