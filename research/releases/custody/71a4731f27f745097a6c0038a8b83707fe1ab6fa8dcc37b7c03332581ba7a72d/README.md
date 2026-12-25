# Ordinary retained release custody closeout

The exact source is `f2810bdea9f98e6896313cfe105f8a5653654067`. The owner launched custody publication on 2026-12-14. This is historical evidence for ADR-0046, not a new runtime qualification or package version. Public claim remains `not-claimed`; conformance promotion remains `none`.

- [Accepted custody decision](https://github.com/agent-teams-ai/get-modular/blob/f2810bdea9f98e6896313cfe105f8a5653654067/docs/decisions/0046-admit-ordinary-0-x-retained-release-custody.md)
- [Rehearsal and durable retention](https://github.com/agent-teams-ai/get-modular/actions/runs/49112725265)
- [Actual custody publication, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/49320187804/attempts/1)
- [Durable six-asset evidence release](https://github.com/agent-teams-ai/get-modular/releases/tag/gm-custody-71a4731f27f745097a6c0038a8b83707fe1ab6fa8dcc37b7c03332581ba7a72d)

The publication's prepare, registry, installed consumer and promotion jobs completed successfully. Rehearsal-only retention was skipped in publication mode, as intended. Its original [attestation](attestation.json) and [download receipt](download-receipt.json) bind the exact key, source and retained assets. The attestation SHA256 is `860304d7d4fcd08e5724705df309f5d58fc8a5f56829b4f667918791bb9717d2`.

## Receipt and archive verification

Downloaded all five original publication ZIP artifacts:

| Artifact ID | SHA256 |
| --- | --- |
| 16772690941 | c0c8b5810139ed5cd0a2b953b7fbd85c99bc3c19aff56f555db90109d86e9310 |
| 16773380555 | 943880b4b56c41cbcc4c428eface1561f3e88158b7b9406382488c4a38846cd5 |
| 16773195945 | 4579dff7c67d109586fcf8b31a32716ccb2ac927486653f70f15a9f6ed8792e5 |
| 16774035772 | fb3400da6c1e8e252759620d90965c1025074506514432c7418713e1ed7db67b |
| 16772811085 | 610e511416b0231d8054e5ce03c12f5a3c3a3ce70e35fe90e301a40774226147 |

Each ZIP SHA256 and size matched Actions metadata and each passed CRC validation. All seven package archives were byte-identical across original, registry and promotion artifacts and matched manifest SHA256 and SHA512 integrity. Original and registry manifests, publisher and promotion receipts, and all seven installed command records match the consumer receipt. The retained qualification's source and release manifest reference match these publication inputs. The 15 extracted text files in this directory were compared with their Git blob hashes derived from the original ZIP members before committing.

The original [installed-consumer receipt](consumers/consumer-receipt.json) binds seven successful command observations, [original manifest](consumers/original-release.json), [registry manifest](consumers/registry-release.json) and [publisher receipt](consumers/publisher-receipt.json). Each original command log is retained beside the receipt. The [promotion receipt](promotion/receipt.json) is byte-identical to the publisher receipt; the [last package tag observation](promotion/tags.json) is not a seven-package tag inventory. Actual hosted publisher [registry log](logs/publish.log), [consumer log](logs/verify.log) and [promotion log](logs/promote.log) are retained as decoded GitHub job logs.

Both registry phases reconciled existing coordinates: the original ZIPs contain empty absent lists and no effects file. No new upload or tag write is claimed. The real publisher read-back and installed consumer verification succeeded; no separate fresh local registry request is claimed because local registry DNS was unavailable. The source archives and full preparation/recovery evidence are retained in the linked immutable-input evidence Release, not copied into Git again. These receipts cover the frozen source only; they do not qualify subsequent PRs or a new source SHA.

Final retention is subject to the evidence PR's actual required CI, merge, and read-back from main. No repository protection, accepted ADR, package version, baseline, or runtime code changes are included.
