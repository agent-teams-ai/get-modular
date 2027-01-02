---
id: QUAL-COMMUNICATION-C1-C3-2027-01
type: qualification
status: reviewed
owner: architecture
summary: Re-runs the communication C1.1–C1.3, C3.1 and C3.2 TEST observations on the current main and records the negative controls.
related:
  - ARCH-MODULAR-ADOPTION-COMMUNICATION
---

# Communication C1.1–C3.2 on the current cohort

This record re-runs the synthetic communication TESTs that previously existed
only as historical results. Nothing in the library or fixture code changed:
all observations passed and every card below has a negative control that fails
when the guarded behavior is removed. C2.3 and C3.3 are out of scope.

## Inputs

- Get Modular `main`: `cf327303042948dd8b5381739b3c99fe9d610c16` (three
  commits after `228e09846356a59b37e203a6912f0a10228c4dc1`: the `8fec4e85`
  release of `0.10.0`, `e8bc0536` fixing the fixture file rename after a
  stale snapshot read with its test, and `cf327303` adding a CLI plan
  document only).
- LMU `main`: `79aa84c3af1986b854a48eb3448deb9dfa414234`; no C1/C3 test
  imports LMU, so this revision is not exercised here.
- Installed packages: the canonical cohort `cohort-20270102-5303c6b7`
  archives stay the immutable installed `0.9.0`/`0.4.0` set. Since
  `8fec4e85` released `0.10.0`/`0.4.1`, the installed Effect gate repacks the
  archives from the current worktree instead: core
  `4cf60acc…`, assembly `4d874782…`, conformance
  `308a3d8d…`, effect `807db1e4…`, with resources
  `e53066c8…` and observation `bf5d0ff9…` unchanged from the
  cohort.
- Environment: macOS 15.6.1 arm64, Node `v26.15.1`, Bun `1.4.3`,
  Effect `4.2.2`, TypeScript `7.0.2`.

## Commands and results

| Card | Input and command | Expected → received | Negative control |
| --- | --- | --- | --- |
| C1.1 confirmed projection and observed roots | `node --test tests/assembly/projects-history-communication.test.ts` (observed memory and file state roots, tests 8–15) | readonly facet, one writer, both roots prepared and run: **28/28 pass**, 0 skipped/cancelled | Remove the projection lower-bound guard in `rename.module.ts.fixture` (`next.revision < requiredRevision`): tests 12 and 14 fail: the stale revision 5 is published after accepting 6, and the seed revision 4 after accepting 5 |
| C1.2 watch and latest query | same command, tests 16–22 | watch registered on the read snapshot, latest-only query, reload after failure/missed update, named listener failure: **pass** | Append instead of replace in `history.module.ts.fixture` onResult: tests 1, 4 and 19 fail with duplicated entries |
| C1.3 tabs without a reverse edge | same command, tests 23–28 | ordered Overview then History row, reversed row follows providers, History removal keeps rename and mandatory history, empty row `[]`: **pass** | Drop `graph.cycle` emission in `packages/core/src/features/composition-semantics/graph-diagnostics.ts`: test 28 fails (cycle no longer reported), 27/28 others stay green |
| C3.1 Promise history on two roots | `node --test tests/assembly/projects-history.test.ts` (79/79) plus the observed e2e tests 1–7 of the command above | rename 4→5 one entry, conflict on 4, unchanged on 5, invalid name, History closed 5→6 keeps both entries and file bytes, reopen reads authority, failed query and explicit refresh, forbidden sessions perform zero store reads/writes, module rejection of missing required History before any factory: **pass** | Remove mandatory history append from the memory store fixture: tests 1, 8, 12–13, 17–19, 22, 24–26 fail (record lost while the tab is closed) |
| C3.2 native Effect | `bun run effect:test` (source, **91/91**) and `bun run effect:pack` (installed: plain **21/21**, native **58/58**, NodeNext and Bundler types, 0.10.0/0.4.1 digests above) | shared native source, early subscriber exit, subscribe-before-publish, back-pressure and slow-reader retirement, P7 journey with bounded delivery and latest-state coalescing, late query interruption, typed failure and defect preserved: **pass** | Lazy subscribe in `tests/qualification/effect-communication/native.ts` (the mutant wraps the subscription in `Stream.unwrap`, the operator already used in `callback.ts`) loses the early fact: `communication: native subscribe acquires before first publication and does not replay old events` times out and fails; fire-and-forget `closeWatchScope` (release before settlement, no close report) fails `communication: incomplete bridge-owned Resources close remains visible and is not automatically retried` |

Additional observations:

- The C1.1–C1.3, C3.1 observations are source TEST fixtures: they assemble
  the observed variant from `tests/qualification/consumer-fixtures/projects-history/`
  and run it through the workspace packages, including
  `checkModuleLayout`, the TS strict typecheck of the assembled tree and the
  three observed tests. The installed Effect gate is the only installed
  observation here; the installed Projects/History replay on the canonical
  cohort is the separate live profile work.
- Cleanup: every observed test closes its scope and asserts zero live
  subscriptions and a complete, settled close report; file roots remove
  their directory only after the accepted read settles. The scope of the
  recorded runs is temporary directories under the system temp folder.
- Rollback: the variant is an overlay of composition files selected only by
  `tests/assembly/projects-history-communication.test.ts`; rolling back
  means stopping that test path. Base domain, application and store files
  are untouched.
- Mutants were applied to the worktree only, reverted immediately
  (`git checkout` and a rebuild of Core after the graph mutant), leaving no
  source diff beyond this record.

## What remains

- C2.3 stays unselected (no shared occurrence mechanism was justified by
  C2.1) and C3.3 stays with Extension Foundation.
- No library or fixture defect was found on these inputs, so no code change
  accompanies this record.
