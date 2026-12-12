# Custody preparation attempts on 2026-12-12

This historical checkpoint retains three terminal npm release dispatches on
source `f83823ad0f3ef2ed5cebbb1f5dfb34711d9651ed` (`S`). Each used `main`,
attempt 1 and actor `777genius`. The active
[custody plan](../../../docs/plans/2026-12-10-release-custody-options.md)
owns the remaining execution. These attempts establish no completed rehearsal,
custody key, attestation digest, durable six-asset Release or Exit B transaction.
The public claim remains `not-claimed`; conformance promotion remains `none`.

## Observed attempts

All timestamps below are UTC on 2026-12-12. Run numbers identify the original
workflow executions, not retries performed by the observer.

| Execution | Terminal observation | Retained evidence |
| --- | --- | --- |
| [#94: 48993524690, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48993524690/attempts/1) | Cancelled at 15:47:39; three jobs cancelled and two skipped. Preparation stopped during `install-node-qualification`. The custody-input step was skipped, so its inputs, cancellation cause and cancellation initiator are unknown. | [Original observations and proof](failed-launches-94-95/48993524690/observation-proof.json) |
| [#95: 48993567373, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48993567373/attempts/1) | Failed at 15:48:07; prepare failed and four downstream jobs were skipped. `custody-rehearse` was selected, but both M3 inputs were empty. The first guard rejected the empty run ID before output writes, API queries or preparation. | [Original observations and proof](failed-launches-94-95/48993567373/observation-proof.json) |
| [#96: 48995085142, attempt 1](https://github.com/agent-teams-ai/get-modular/actions/runs/48995085142/attempts/1) | Failed at 16:03:33; prepare failed and four downstream jobs were skipped. Inputs were `custody-rehearse`, M3 run `48916840390`, attempt `1`. M3 artifact download returned HTTP 415 where the owner required 200. | [Terminal proof](rehearsal-96/terminal-proof.json) and [complete prepare log](rehearsal-96/prepare-job-150698257082.log) |

Empty evidence-key and attestation-digest inputs are expected for rehearsal;
they were not additional errors in #95 or #96. The #95 attempt guard was not
reached because the run-ID guard failed first. Its API lists no artifacts, as
does #94. Actor metadata does not establish who cancelled #94.

For #96, the failure stack is `download` in `custody-github.ts:164`,
`downloadM3` at line 218 and `runCustody` in `custody-run.ts:259`. It occurred
before matrix replay and release preparation. No candidate or retention
artifact was produced, and no K/D output was observed. Custody retention,
publication, installed-consumer verification and npm promotion jobs were
skipped. This is a failed preparation, not a qualified custody transaction.

## Diagnostic artifact and HTTP inference

The only #96 artifact is
[16624474333: preparation](https://github.com/agent-teams-ai/get-modular/actions/runs/48995085142/artifacts/16624474333).
Its [original ZIP](rehearsal-96/preparation-diagnostic/artifact-16624474333.zip)
is 1,527 bytes with SHA256
`a7da926b249f39ebf29ca57607364fbf076f8ff2aa43fe65feac58cca2c74e90`, matching
both the original API metadata and upload log. The separate
[diagnostic read-back](rehearsal-96/preparation-diagnostic/readback-proof.json)
retains all three original command records, totaling 1,584 bytes:

- `git rev-parse HEAD` returned S.
- `git status --porcelain=v1 --untracked-files=all --ignore-submodules=none`
  returned empty stdout.
- `gh api .../git/ref/heads/main` returned S.

All three commands finished with status zero, no signal and no execution error
between 16:03:15.207 and 16:03:17.318. Their stderr policy captures failures
only; null stderr does not establish that successful commands emitted none.
These observations establish the checked-out source, clean status and current
main at preparation time. They do not contain the failed HTTP response body,
download URL or redirect hop, and they do not establish M3 archive custody.

The exact [source-S download owner](https://github.com/agent-teams-ai/get-modular/blob/f83823ad0f3ef2ed5cebbb1f5dfb34711d9651ed/architecture/tooling/npm-release/custody-github.ts#L154-L164)
uses `Accept: application/octet-stream` for the initial Actions artifact API
request. GitHub's [Actions artifact download contract](https://docs.github.com/en/rest/actions/artifacts?apiVersion=2022-11-28#download-an-artifact)
recommends `application/vnd.github+json` and documents the archive redirect.
The [Release asset download contract](https://docs.github.com/en/rest/releases/assets?apiVersion=2022-11-28#get-a-release-asset)
uses `application/octet-stream` to request binary content. A header mismatch is
therefore an inference supported by the source and endpoint contracts. The
retained response evidence does not independently establish which request or
redirect hop produced 415, or its response-body explanation.

## Retained bytes and continuation

The 32 copied files preserve the original API bodies, decoded job logs,
immutable source snapshots, observer proofs and small diagnostic ZIP/member
bytes without rewriting them. The
[launch manifest](failed-launches-94-95/evidence-manifest.json),
[terminal observation manifest](rehearsal-96/evidence-manifest.json) and
[diagnostic manifest](rehearsal-96/preparation-diagnostic/evidence-manifest.json)
retain their original observation scopes. The terminal proof predates the
diagnostic download; its original no-download statement remains unchanged.
Absolute observer paths identify the collection workspace. Relative paths and
digests retain their original observation meaning; the three source snapshot
names resolve through the mapping below. No helper scripts or temporary signed
download references are included.

### Historical source snapshots

The three source snapshots are retained as inert `.ts.txt` data. Their complete
bytes are unchanged and equal the immutable source-S
[download owner](https://github.com/agent-teams-ai/get-modular/blob/f83823ad0f3ef2ed5cebbb1f5dfb34711d9651ed/architecture/tooling/npm-release/custody-github.ts)
and [custody runner](https://github.com/agent-teams-ai/get-modular/blob/f83823ad0f3ef2ed5cebbb1f5dfb34711d9651ed/architecture/tooling/npm-release/custody-run.ts).
These copies document the historical failure; executable owners remain in
`architecture/tooling/npm-release/`.

Original JSON manifests and proofs preserve their bytes, hashes and observed
filenames. Resolve their source-file references using this exact mapping, then
verify the original byte count and digest against the retained text file. The
first column is relative to this checkpoint; the second is relative to that
directory, as recorded by its manifest or proof.

| Evidence directory | Original manifest/proof path | Retained inert file |
| --- | --- | --- |
| `failed-launches-94-95/` | `custody-run-owner-source-S.ts` | [custody-run-owner-source-S.ts.txt](failed-launches-94-95/custody-run-owner-source-S.ts.txt) |
| `rehearsal-96/` | `custody-github-owner-source-S.ts` | [custody-github-owner-source-S.ts.txt](rehearsal-96/custody-github-owner-source-S.ts.txt) |
| `rehearsal-96/` | `custody-run-owner-source-S.ts` | [custody-run-owner-source-S.ts.txt](rehearsal-96/custody-run-owner-source-S.ts.txt) |

[SHA256SUMS](SHA256SUMS) covers every file in this checkpoint except itself,
using the retained names above.
The narrow local attributes preserve original bytes during staging. No
additional retention index duplicates the nested manifests and checksum list.

The transport repair changes the source. Its eventual actual-main revision
must receive fresh exact-source CI and M3 qualification before a new rehearsal.
That rehearsal must establish the candidate, real K/D and verified durable
six-asset barrier; `custody-publish` must then use that same qualified source
and actual K/D. Its own registry, installed-consumer and promotion results and
original final receipts must be retained through the owning plan. Historical
S evidence, the separate [ordinary reconciliation](../ordinary-2026-12-12/README.md),
or a passing local transport regression cannot substitute for that transaction.
