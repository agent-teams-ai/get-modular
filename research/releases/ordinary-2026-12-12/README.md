# Ordinary reconciliation and actual-main qualification

This historical record retains the observed results for source
`f83823ad0f3ef2ed5cebbb1f5dfb34711d9651ed` on 2026-12-12. The active
[custody plan](../../../docs/plans/2026-12-10-release-custody-options.md)
owns the remaining execution. This directory establishes no custody key,
attestation, durable six-asset Release or completed Exit B transaction.

## Observed executions

| Execution | Exact run and attempt | Observed result |
| --- | --- | --- |
| Actual-main CI | [48912531580, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48912531580/attempts/1) | All 67 jobs succeeded; no skipped job. |
| Actual-main M3 | [48916840390, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48916840390/attempts/1) | All six jobs succeeded. The API lists twelve unexpired artifacts totaling 301,006,415 bytes. |
| Manual ordinary reconciliation | [48973257105, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48973257105/attempts/1) | Preparation, registry, installed consumers and promotion succeeded. Custody retention was skipped. |

The ordinary preparation log records `CUSTODY_MODE: ordinary` with empty M3,
evidence-key and attestation inputs. Its successful result cannot be joined
with a future custody publication run as one transaction. The public claim
remains `not-claimed` and conformance promotion remains `none`.

The prerequisite recovery preserves fresh original API bodies and all six
original M3 job logs after a temporary workspace reset. It is explicitly a
metadata recovery: the previous local M3 ZIP cache and byte-verification index
were lost. No new M3 archive-byte verification is claimed by that recovery.
The existing rehearsal owner must obtain and verify the original archives.

## Actual installed-consumer evidence

The original [consumer receipt](ordinary/artifacts/consumers/consumer-receipt.json)
binds the original and registry manifests, publisher receipt, source, run,
attempt and seven command observations. Every retained command has exit status
zero, no signal and no execution error:

| Observation | Original command record |
| --- | --- |
| Installed public runtime roots | [Runtime roots](ordinary/artifacts/consumers/0001-installed-runtime-roots.json) |
| Registry package installation | [Package installation](ordinary/artifacts/consumers/0002-installed-package-install.json) |
| Lifecycle public types | [Lifecycle types](ordinary/artifacts/consumers/0003-installed-lifecycle-types.json) |
| Lifecycle runtime | [Lifecycle runtime](ordinary/artifacts/consumers/0004-installed-lifecycle-runtime.json) |
| Public package types | [Public types](ordinary/artifacts/consumers/0005-installed-public-types.json) |
| Public package runtime | [Public runtime](ordinary/artifacts/consumers/0006-installed-public-runtime.json) |
| Effect runtime | [Effect runtime](ordinary/artifacts/consumers/0007-installed-effect-runtime.json) |

The [archive read-back observation](ordinary/ordinary-readback/readback-proof.json)
verified all five original ZIP sizes and SHA256 values against GitHub metadata,
all 35 package archive copies by bytes, SHA256 and SHA512 integrity, and all
223 packed inventory members. Seven original package archives are retained
once under `ordinary/artifacts/source`, alongside the unchanged
[release manifest](ordinary/artifacts/source/release.json).

## Registry and promotion interpretation

Both publisher phases reconciled existing packages. Their `absent.tsv` files
are empty and their complete original ZIP inventories contain no `effects.tsv`.
The pinned [publisher owner](https://github.com/agent-teams-ai/.github/blob/ff94f77116923d7842a37a8004a5f4e31d65201e/.github/workflows/npm-publish.yml)
records an attempt before each npm upload or tag mutation and retains those
records. Successful effect steps therefore made zero upload attempts and zero
`latest` writes in this run.

The promotion `receipt.json` is a byte-identical copy of the registry receipt;
it is not a separate promotion verdict. The original promotion job log records
the actual successful loop. Its final `metadata.json` and `tags.json` represent
only the last package because the owner overwrites them per iteration.

The separate [public registry read-back](ordinary/post-effect-registry-readback/readback.json)
retains fourteen original HTTP bodies for all seven package versions and their
dist-tags, observed at 12:24–12:25 UTC after the run. All 49 comparisons passed:
package/version identity, `latest`, archive SHA256, manifest and registry SHA512
integrity, and registry SHA1. Response-header retention uses an explicit safe
allowlist; transient transport cookie values are excluded.

## Retained bytes and limits

[retention-index.json](retention-index.json) lists every copied original or
observer file with its origin, size and SHA256, and explicitly lists omitted
observer inputs. [SHA256SUMS](SHA256SUMS) covers this retained directory,
excluding the checksum file itself. Original receipt, archive, log and HTTP
body bytes have not been reformatted or reconstructed.

The five ZIP containers and duplicate archive copies remain represented by
their verified digests and complete observer inventories. Ephemeral download
references and redundant source snapshots are omitted; the pinned source URLs
retain the owner identities. These omissions are explicit and do not establish
the durable six-asset custody barrier. Temporary local files, successful
ordinary reconciliation and finite Actions references cannot close Exit B.

The later [custody preparation checkpoint](../custody-preparation-2026-12-12/README.md)
records the HTTP 415 failure on this source. The transport repair requires a
new actual-main CI and M3 qualification before `custody-rehearse`. Its retention
and `custody-publish` must then use that new qualified source and its real
evidence key and attestation digest, with its own registry/consumer/promotion
observations and final original receipt retention in Git. These ordinary
observations remain historical evidence for the source named above.
