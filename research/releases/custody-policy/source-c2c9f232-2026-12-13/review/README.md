# Pack ordering correction review

Read-only review of the working correction based on source
`c2c9f2329c35df17568bd61f16798275fe24bf4d`, with exact observed file identities
in [census-derived.json](census-derived.json). This is a working-file snapshot,
not a committed tree or hosted qualification result. No repository, index,
HEAD or remote writes and no tests/gates were performed by this review.

## Finding

No blocking correctness or portability issue was found in the reviewed
`pack-manifest.ts`, `run.ts` wiring, new `npm-release.test.ts` cases or strict
compiler inclusion, within the existing pinned pnpm/current-cohort scope.

- The explicit `--config.pnpmfile=<absolute .ts path>` is passed as one argv
  element. `fileURLToPath` and `join` preserve native paths; the regression
  invokes the installed pinned pnpm entry through the Node controller.
- The pinned pnpm owner invokes `beforePacking` after workspace/catalog
  conversion. The helper sorts only the four dependency maps, putting
  ordinary/catalog entries before workspace entries and using ordinal name
  order within each group. It copies pnpm's resolved keys/values; source
  values supply only the group classification.
- The top-level object spread preserves positions of existing fields.
  Conditional `exports`, scripts, metadata and non-manifest members are not
  recursively canonicalized. Authored source files are not rewritten.
- The ordinary release pack branch calls the same `packArguments` helper as
  the real-package regression. Retained Core selection still bypasses pack.
  Original registry archive selection retains the existing full inventory,
  member byte and SRI comparison. No version changes or weaker comparator
  were introduced.
- The real fixture has deliberately unsorted ordinary dependency names, so
  its expected literal order cannot pass without the hook merely because
  workspace I/O happened to finish in a favorable order. Six explicit peer
  permutations cover the observed race. A separate rejecting case requires
  equal parsed JSON with different serialized order to remain rejected.
- The new source is included in the existing strict native-tooling compiler
  project, and the suite remains in `runtime:policy:test` through the existing
  required commands. No new test runner or CI workflow is needed.

The integration owner and finder separately report real pinned-pack and
seven-original-manifest compatibility observations; this review does not
relabel their results as its own execution. Full sibling archive comparison
was still owned by the integration owner at this observation.

## Small nonblocking coverage observation

The maintained six-permutation unit currently covers `peerDependencies`.
The helper declares all four dependency maps. Reusing that same finite case
table across all four fields would cheaply protect against a missing field
in the helper loop. The existing real-pnpm fixture and byte-comparison
rejection remain useful unchanged. No additional concurrency framework,
repeated random packing or broad integration suite is proposed.

## Measured source delta

| Category, against c2c9f232 | Files | Added | Removed | Net |
| --- | ---: | ---: | ---: | ---: |
| Private release integration | 3 | 55 | 11 | 44 |
| Qualification tests | 2 | 116 | 2 | 114 |
| Strict compiler configuration, separate | 1 | 1 | 0 | 1 |

The new pack owner is 30 physical lines. Cumulative F against the original
`9ead0ae89e8907486f75cf55c8da532fbb235db3` baseline is private net +1,778 and
qualification net +3,660: +944 helpers/owners and +2,716 focused tests.

The immutable prior census bytes remain SHA256
`2b8c561ede3b945936bb493b76ca51690d5e60bf757a4236114e4029c50278d1`.
All fixed 23 production and 52 qualification files were read again and
matched both exact S and that prior census by bytes/hash. Fixed P/T remains
1,210/13,361, with the existing 42-line qualification overlap unchanged;
the F qualification increment outside fixed scope is 3,618. No path was
added to the denominator.

These are physical-line measurements, including blanks/comments. Generated
output, dependencies, archived evidence, immutable `.ts.txt` snapshots,
documentation and configuration do not enter maintained source categories.
The 2x review trigger remains exceeded; runtime 5% compliance remains
inconclusive and daily/promotion measurements remain unavailable. This review
does not make a budget, release, custody or public conformance PASS claim.
