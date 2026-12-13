# Actual-main qualification and nondeterministic sibling packing

This historical record binds main source
`c2c9f2329c35df17568bd61f16798275fe24bf4d` (`S`, PR287) to its successful
CI/M3 and subsequent failed custody rehearsal. The
[active plan](../../../../docs/plans/2026-12-10-release-custody-options.md#deterministic-sibling-packing-and-failure-retention-2026-12-13)
owns the bounded correction and the remaining transaction. No successful
custody candidate, durable retention or publication is established here.

## Original hosted results

| Execution on S, attempt 1 | Observed outcome | Original evidence |
| --- | --- | --- |
| [CI 49031276326](https://github.com/agent-teams-ai/get-modular/actions/runs/49031276326/attempts/1) | 67 successful jobs; no skips. | Complete original run/attempt/jobs in `main-ci/ci/`; existing-owner validation in `main-ci/owner/`. |
| [M3 49039681818](https://github.com/agent-teams-ai/get-modular/actions/runs/49039681818/attempts/1) | Six successful jobs, twelve artifacts totaling 302,089,448 bytes. | Original API records in `m3-49039681818/retained-api/`; metadata validation in its `owner/` directory. |
| [Rehearsal 49042405848](https://github.com/agent-teams-ai/get-modular/actions/runs/49042405848/attempts/1) | Preparation failed; all four downstream jobs skipped. | Original API records and complete decoded preparation log in `rehearsal/`. |

The rehearsal log confirms `custody-rehearse`, M3 `49039681818/1` and empty
K/D inputs. It qualified the complete CI roster and selected original Core
SHA256 `39a20572753b73713b9af8dc52946ed14cef3554e69b489e86956b90578bf419`.
At 23:54:06 UTC on 2026-12-12, `release.current-archive-payload` rejected
Conformance 0.5.3. Its two inventories each contain 40 members; only the
1,262-byte `package.json` differs. The log records fresh member SHA256
`c7f2e88debddab30536e7332d9e15308b3d4824c094d0586084434e3cb41527b`
and registry member SHA256
`23c101ac9991122f53b80a6590c87a0930b72674ce462017d14e0cac9ec4f586`.

`manifest-order-analysis/` retains the parsed log inventory and explicitly
derived reconstructions. The latter reproduce both exact hashes by changing
only peer key order; they are not recovered failed-run archives. That runner
deleted its temporary archive evidence before the workflow could upload it.
The preparation ZIP contained 51 source/ZIP command records, with no failed
package archives. Its identity and the large-input omissions are explicit in
[retention-index.json](retention-index.json).

## Cause and bounded correction

The pinned pnpm11.20.0 dependency transformer fills an object after each
asynchronous workspace-manifest read. Consequently, completion order changes
serialized manifest bytes. An isolated real-pnpm experiment used opposite
controlled read schedules: both produced different dependency key order in
all four dependency fields, with equal values. A typed `beforePacking` hook
made both outputs identical. [producer-originals.zip](producer-originals.zip) contains its original observations,
fixture, source excerpts and clearly derived report; this experiment is
separate from hosted release execution.

The release hook preserves pnpm's resolved names and values. Ordinary/catalog
entries precede workspace entries, with ordinal lexical order within each
group. The authored source supplies only workspace classification. It does
not reorder exports or other manifest fields, change source manifests, weaken
archive comparison or replace the retained M3 Core archive. A global lexical
sort would disagree with the published Effect manifest and was rejected.

[sibling-originals.zip](sibling-originals.zip) contains all six original sibling registry
archives, their verified SHA256/SRI, all seven original manifests, and separate
derived comparisons. The proposed ordering matches every original manifest
byte for all seven packages after pnpm's existing scripts normalization.

The actual candidate release hook then packed all six siblings. The unchanged
`qualifyRegistryArchive` owner accepted every complete fresh archive payload
against its downloaded original, including all member modes and byte hashes:

| Package | Members compared | Result |
| --- | ---: | --- |
| Assembly 0.8.0 | 44 | PASS |
| Resources 0.2.3 | 16 | PASS |
| Conformance 0.5.3 | 40 | PASS |
| Observation 0.2.2 | 40 | PASS |
| Effect 0.1.2 | 19 | PASS |
| Lifecycle Kernel 0.1.0 | 12 | PASS |

[Whole-cohort proof](local-pack-validation/whole-cohort-proof-derived.json)
binds the real commands, hook SHA256 and complete archive inventories.
Fresh outputs and command stdout are retained alongside it. Core was not
repacked. Focused release/mode tests passed 26/26 without skips before the
same permutation control was extended from peers to all four dependency
fields; that extended focused control and the strict native typecheck passed.
Final integration gates and hosted new-source qualification remain separate.

The evidence lifecycle correction copies original preparation evidence into
the existing always-upload path before workspace cleanup, on success or
failure. The successful capsule still retains the same evidence internally.
Missing evidence is allowed; invalid paths, copying failures and overwrites
remain errors. This observation does not produce publication readiness.

## Retention and claim boundaries

`retention-index.json` records copied-file origins, sizes and SHA256; absolute
observer paths remain provenance, not alternative files claimed present in
this Git record. Original API/log text is connector-decoded representation,
not an HTTP wire capture. Original archives retain exact binary bytes.
Derived proofs, reconstructions and local fixture observations are labeled
separately. `SHA256SUMS` covers the retained files except itself.

The repair requires its own integrated source checks, actual-main CI, fresh
M3, rehearsal, durable six-asset read-back and existing publisher transaction.
Final registry, installed-consumer and promotion originals must be retained
afterward. These historical S results cannot qualify a new commit. Public
`claim: not-claimed`, conformance `promotion: none`, budget dispositions and
the accepted exclusion of plugins/LMU/product adoption remain unchanged.
