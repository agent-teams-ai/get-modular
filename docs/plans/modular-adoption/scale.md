---
id: ARCH-MODULAR-ADOPTION-SCALE
type: architecture
status: active
owner: architecture
summary: Measure authoring, graph scale, and safe selection of affected checks.
---

# Scale and affected checks

[Master plan](../modular-adoption.md) · [CLI plan](cli.md). These are proposed experiments, not performance guarantees or production adoption. Use only purpose-built synthetic TEST projects and independent test authors; do not inspect real consumer projects or templates. Use the accepted [Consumer Module Standard](../../architecture/common-assembly.md#consumer-module-standard) and the existing [fixture plan](../../qualification/module-fixture-plan.md) and [scenarios](../../qualification/module-fixture-scenarios.md). Keep historical evidence immutable. Compare exact pinned inputs and current upstream before any future consumer migration; TEST evidence does not qualify a real consumer.

The [CLI candidate #305](https://github.com/agent-teams-ai/get-modular/tree/88e365818df82f15d8e3f6a027879929ec61d038/architecture/tooling/gm-cli-test) is not main or a released tool. Use its single implementation or accepted successor by explicit trusted path. Extend authoring only for a measured need. An affected selector starts as a recommendation; independent completeness and value evidence precede activation. Full release and CI gates remain mandatory. Keep portable domain packages executor-independent; where interruption or scoped acquisition matters, evaluate native `@get-modular/effect` and test its actual Layer/Scope execution without a second resource owner.

## S1.1 — Blind manual changes

After the Projects/History synthetic fixture is accepted, verify its documented install and tests first; stop on a broken starting point. Prepare separate copies and an independent handwritten oracle. Reset `p1` to `Alpha`, data revision 3, empty history for every case. A permitted session renames `"  Beta  "` to `Beta`, returns applied revision 4 and exactly one history record; `" Alpha "` returns unchanged revision 3 and no record. Three spaces produce `invalid-name`, expected revision 2 produces `revision-conflict`, a missing `p404` produces `not-found`, and an unauthorized session produces `forbidden`; all preserve state and history. Use fixed fixture clock/IDs where needed and assert actual contract fields and order.

Give an independent author only the starting source, lockfile, public instructions, tasks and result table, without an answer patch or file list. First change private name normalization while preserving the table. Separately rename public `ProjectHistory.readHistory` to `listHistory`, raise capability revision 1→2, and adapt provider and History mapping; the local History port may retain its name through explicit mapping. Record expected changed sites independently before the attempt. Both memory and file roots are affected even if their source files need no edits. An intentionally incomplete patch must fail typecheck at the old public call. Independently mutate only the consumer slot compatibility in copied wire declarations back to r1; public `compileComposition` must return `binding.compatibility-mismatch` and zero factories, then succeed with the coherent pair. Do not confuse capability revision and data revision. Close resources using the actual fixture owner; do not wrap a Promise example in Effect for comparison.

Record install, first useful result, first useful error and passing-check times, questions, prompts, manual synchronization and affected roots. Mark editor response `not-collected` if absent. A hint or broken fixture invalidates blindness and remains a separate observation.

## S1.2 — Compare adding a provider

After S1.1 and D3.3, prepare two identical external copies: memory root works, the verified file adapter and its Projects composition entry exist, while file-provider composition and file root are absent. The author independently lists declaration, module, group, complete contracts map and file root as the expected work. Implement A manually and B with the trusted candidate's preview and supported explicit IDs; both authors manually select the root and retain an independent wiring oracle. If scoped factory/cleanup is unsupported, enter it manually and count that time. Do not attribute arbitrary factory discovery to the tool.

Run the S1.1 behavior table and `checkWiring` on both roots, then repeat `add` after adding a comment and manual factory body: expect zero destructive diff and no duplicated group entry. In a controlled file adapter mutate a target between reading and final pre-write comparison inside one write: require refusal without overwriting it. In a separate copy include both compatible store groups without a binding row: require `assembly.prepare.unresolved-binding`, two candidates and zero factory calls. Installation failure is not a generation control. Compare time to the first working file root and mechanical versus substantive work.

## S1.3 — Decide whether authoring helps

Compare private and public changes separately, and measure second-provider creation independently of the name refactor. Repeat on fresh copies with another independent synthetic author and reversed A/B order; do not average a failed attempt into a successful one. A different operating system requires its own run. First require behavior, negative controls, no hidden manual work, preservation and repeatability. Then ask whether dangerous duplicated knowledge was removed or a reproducible meaningful saving achieved. If not, retain a check and example instead of expanding or publishing the generator. Record failed attempts and limits, not only the winning result.

## S2.1 — Establish the existing growth subject

Before generation record the exact SHA and lockfile, Node and compiler
versions, machine, OS, available memory, disk and concurrency, command,
cache state, output directory and cleanup owner. Select a matching baseline
and the time, memory and regression limits for the intended decision before
running the candidate. The existing runner caps are safety limits. A lower
budget may stop the experiment. Without an agreed baseline and budget retain
exploratory measurements only. Save the reports, source and output hashes
and actual commands. Distinguish single samples from repeated measurements.

Read `tests/qualification/consumer-fixtures/growth/{measure.mjs,generate.ts,patches.mjs,worker.mjs,source.ts}` and the fixture documents at the selected SHA. The existing sizes are 8, 100, 500 and 1000; do not pass 2000 or 3000 to this runner. Derive the following oracle from the recipe, independently of the generator:

| N | TS files | declarations including input | modules + groups | edges | full smoke attempts | factory calls |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 8 | 59 | 9 | 16 | 13 | 17 | 80 |
| 100 | 703 | 101 | 200 | 197 | 201 | 10,200 |
| 500 | 3,503 | 501 | 1,000 | 997 | 1,001 | 251,000 |
| 1000 | 7,003 | 1,001 | 2,000 | 1,997 | 2,001 | 1,002,000 |

Input is outside groups and has no factory; the final provider is root and the longest path contains N+1 nodes including input. Smoke formulas are `1 + 2N` and `N(N + 2)`. A separate readiness subject has a root factory and 1,004,000 calls at N1000: do not mix subjects. For N8 seed 17 assert `[528, 562, 1175, 4717, 22478, 116017, 715089, 24612]`; seed 23 root is 603377. A compatible wrong provider must violate independent pins and result, not merely exit nonzero. Leaf patch increments the root by one modulo 1000003; shared patch changes the public f003 port, revision and provider plus f004/f006/f007 mappings. Preserve complete capability bases and unused transitive keys.

Record the actual pinned limits separately: tree 4096 counts modules and groups; selections 4096 count modules and inputs; residual path 2048; group nesting 16. Also record the contract's separate slot, provides, root and provider-occurrence caps. Stop if census or complete maps differ.

## S2.2 — Measure the unchanged subject

Prepare one normal build; the existing runner does not install or build packages. On supported Linux run `node --test tests/assembly/consumer-growth.test.mjs`, then sequentially run `node tests/qualification/consumer-fixtures/growth/measure.mjs --size 100`, 500 and 1000 only after accepting each preceding report and supervisor receipt. Confirm worker completion and child reaping. Check eight stages: cold, runtime, unchanged-incremental, leaf-edit, verify-leaf, baseline-rewarm, shared-contract-edit, verify-shared-contract. Keep generation, copies and hashes separate; rewarm is setup. Full smoke runs once in runtime; subsequent edit checks are lighter independent checks. Check unchanged source/output identity, census, pins, seeds and counters; N1000 expects 1,998,003 dependency reads.

Record only collected prepare, compiler, smoke, aggregate and memory metrics; compiler memory is not process RSS, and historical pre-smoke RSS is not smoke memory. Compare baseline and candidate on the same environment, compiler, seeds, outputs and cache policy, cold separately from warm. Stop at the first ceiling, timeout, watchdog or oracle mismatch. Existing compiler/runtime/aggregate caps are 180/120/600 seconds; do not raise them or shrink smoke to pass. An observer timeout does not prove process completion. Retain failures and leave unmeasured sizes unproved.

Keep full tests and incremental development separate. For process-tree
peak RSS report the observer, stage, children and units, including smoke
where available. Otherwise record `not-collected`. Report live resources
and cleanup only where directly observed. An exceeded budget, child still
running after shutdown, failed cleanup or unknown completion stops the
next size. Retain the stage logs and receipt.

## S2.3 — Verify source and negative type controls on Linux

Read the source runner and README, then run `node tests/qualification/consumer-fixtures/growth/measure-source.ts --directory "$NEW_SOURCE_RESULTS"` with a new result directory and supported installed source runner. It does not run compiler or runtime. Compare source bytes, SHA-256 and census against the S2.2 cold subject; independently require `7N + 3` files and expected predecessor imports. Different bytes mean different subjects.

Run the N8 source scenarios: public predecessor succeeds; private sibling gives `deep-import`; application-to-descriptor gives `composition-contract-layer` and `forbidden-boundary-dependency`; missing input declaration gives `orphan-declaration`; type-only back edge gives `use-undeclared` and `feature-cycle`, not `load-cycle`; extra runtime export gives `use-case-export`; application-to-Assembly gives `forbidden-package-dependency`. Assert the owning verdict and specific code. Check conflicting unused transitive descriptors using separate `CapabilitiesOf` bases: differing revision or value type must give TS2320; matching intersections pass, and replacing bases with a union must not hide the conflict. Run small negative probes with minimum and pinned TypeScript under NodeNext and Bundler; verify source identity after mutations. Source/aggregate caps remain 60/600 seconds. Unsupported coverage stays open rather than being inferred from compiler success.

## S2.4 — Answer one additional scale question only if needed

If N1000 leaves a concrete width, independent-lifetime or editor-latency question, choose exactly one separate experiment; otherwise skip without blocking S2.5. Never present a new subject as the existing growth recipe.

For width, define 3000 factories in 30 static groups of 100 and one borrowed seed input. Module 0 reads seed; each later module reads its predecessor within its hundred, every positive multiple of 10 also reads module 0, deduplicating edges; module 2999 additionally reads terminals 99, 199, …, 2899 and is the only root. Independent census: 3030 tree nodes, 3001 selections, 3299 edges including seed, longest path 103 including input, 300 direct clients of module 0, and at most 30 slots. No ordered-many claim follows. Compute scalar values modulo 1000003 with seeds 17/23 in an oracle independent of generator and factories; retain full predecessor aggregates and independent provider pins. Start with two groups of 10 and prove wrong-provider and missing-terminal-edge controls before the target. Use explicit external stage caps starting at 180/120/600 seconds, never raising them after timeout. A proposed new runner gets its own documented argv; `measure.mjs --size 3000` is not supported.

For separate lifetimes use existing W-01/02/03: hold the left run, close the right, cancel and close the left, then obtain a new right result. Check IDs without deduplication, peak concurrency, cleanup attempts and physical releases. For native interruption use `@get-modular/effect/testing` and the owning Scope/Layer, not a second Resources owner. For project references retain the same complete-map surface and S1.1 changes, test stale declarations before comparing cold, unchanged, private and public edits. Select a variant only for measured benefit and a maintainable cost; keep a narrow reusable test-owned runner, not product policy or storage.

## S2.5 — Decide limits and scale

For maintenance use S2.6 on a disposable copy. Start with the fixed G-03
edits and H-02 blind diagnosis. For additional affected clients, independently
list the expected provider, declaration, binding and client edits before the
trial. If trying a bulk change, compare the diff with that list and the manual
baseline. Require preservation and a second application with no changes.
Report any separate script and budget. Keep the original `measure.mjs`
results identifiable.

Compare compiler, source, construction, smoke and editor results separately by subject identity; write `not-collected` for missing metrics. State explicitly whether S2.4 was skipped and the question remains open. In existing preparation tests check exactly 4096 versus 4097 tree nodes, exactly 4096 versus 4097 selections including input, and path 2048 versus 2049. Tree and selection overflow must produce `assembly.prepare.limit` with zero factories; depth must produce the normal Core diagnostic with saturated actual 2049 and no successful plan. Invalid argv is not a limit control. Choose static recipe, separate lifetimes or references according to the actual question, not the largest count; the old growth N3500 rejection is expected from its tree/depth envelope. Do not raise limits or amend accepted ADRs. Report observed limits without a universal SLA; unmatched bytes or unconfirmed process completion leave the claim pending.

On any failed budget, oracle, diagnostic or cleanup, preserve the failing
diff, logs and baseline. Restore the TEST source and lockfile checkpoint,
then rerun the previous control and confirm cleanup before another attempt.
This evidence cannot authorize a real migration or activate a selector.

## S2.6 — Decide which fleet size an author can maintain

Use S2.2 measurements for 100, 500 and 1000 modules in sequence. For a
thousand-module recommendation, require the lower tiers and a maintenance
trial at the target. Reuse S2.5 on the largest completed tier. If that trial
fails, qualify a smaller tier only when it has its own passing trial. No
extra 3000-module run or affected-check selector is required.

1. Keep a clean baseline, lock and independent expected site list. Use the
   existing leaf and shared edits as controls. Hand an author the failing
   shared edit with one stale client and no answer patch. Ask for the owner,
   incompatible edge, other affected roots and smallest correct change.
   Require the expected type or preparation error at the stale site.
2. Compare reported sites with the oracle. Record wrong leads, manual edits,
   time to first useful error and time to recovery. Verify unchanged clients
   outside the affected set. If an editor claim is made, separately measure
   time to the first accurate diagnostic and its removal after the repair.
3. Verify the repaired result, independent provider pins and closure. Use
   the existing full check when impact is unknown. Replay an unchanged
   check and restore the baseline as in S2.5. Record residual work, any
   hidden producer assistance and whether a clean consumer can repeat it.
4. Return the exact graph, tier and profile with separate outcomes for
   generation, compilation, runtime, maintenance and editor use. Retain the
   first failed tier and the responsible limit. Missing editor evidence
   leaves that claim open. A module count says nothing about simultaneous
   plugin instances, real products or different graph shapes.

## S3.1 — Build explainable selection

After D4.2, the Foundation source adapter and S1.1, read the actual `check:changed` contract. Initially add a recommendation alongside it, without changing mandatory gates. Input consists of base/head SHA, complete diff including deletes and renames, source graphs and verified GM snapshots for both states, file→module→root and check mappings, and completeness markers. Read data only, never execute project JS. A trusted integration test establishes snapshot freshness; a matching digest alone cannot.

Build reverse source edges with type/value and reverse binding edges with contract/slot. Resolve deletions in base, additions in head and renames in both; compare root selections in both plans. Unknown paths, multiple owners, missing roots, unresolved internal aliases, computed loads and parse failures mean incomplete: select the entire known mandatory scope and preserve reasons. For private changes select owner tests, source gate, all reaching roots and observable behavior checks. For public contracts, descriptors, entries, groups or bindings, run iterative BFS to a fixed point over the union of reverse graphs, selecting dependent tests, provider/client contract suites, type probes and root smoke. Use stable identities and one witness path, not every diamond path. Add owner and transitive lifetime checks for resources, subscriptions, cancellation, executor or generation changes; shared Core/Assembly, selector or mapping changes select full scope. If private/public cannot be determined reliably, choose public scope.

Output selected and excluded checks with reasons, gaps and witnesses; sort check IDs, never ordered-many rows. Verify each mandatory command is real and every root covered. Strengthen command enforcement against missing reports, `true` and unknown mappings. Mandatory proposed CLI mode returns 2 on incomplete coverage; the existing `check:changed` keeps its actual contract. No arbitrary scripts are executed by the selector.

## S3.2 — Find false negatives independently

Before mutations write an independent detector map from accepted fixture behavior, not selector output. A trusted integrator supplies exact base/head, actual inspected files, both source graphs, both snapshots and a separate check mapping. A claimed `diff.complete` is insufficient: mutate only a validator body and prove the collector includes it; a forged empty diff or old internally consistent snapshot must trigger recomputation or incomplete/full fallback. A reader limited to commit trees must not claim uncommitted coverage.

For each mutant use a fresh copy, obtain selection, and run the independent full control on the same exact head. Verify the specific cause, not merely a nonzero exit:

| Mutant | Required detector and selector coverage |
| --- | --- |
| Public History rename with stale mapping | Old call type error; select History typecheck and both roots |
| Unused transitive descriptor revision conflict | Complete-map conflict check even without a direct slot |
| History imports private Projects use case | FMS `deep-import`; select source gate |
| Remove file provider or change selection | Preparation or independent wiring refusal; compare both graph states and root test |
| File cleanup fails outside focused checks | Full smoke reports debt; select provider lifetime check |
| Remove file→module mapping | Unknown owner, incomplete and full known scope |
| Unresolved internal alias | Explicit incomplete source coverage and broad fallback |
| Remove root coverage or replace command with `true` | Enforcement refuses or required evidence is missing; no activation |

For each mandatory invariant require at least one sufficient actual detector, retaining irreplaceable platform and lifetime detectors; arbitrary intersection with a failing test is insufficient. Test a comment-only change separately from a behavior change, recording excess scope honestly. Retain a case where three focused checks pass but full smoke catches cleanup debt. One always-selected repository check proves integration, not useful selection: require distinct independent detectors, at least one justified exclusion and comparison to a full run. Any false negative blocks activation in that scope.

## S3.3 — Compare cost and enable a reversible route

On one exact candidate compare the selected and existing full routes, including `bun run check:changed`, `bun run check:fast` and `bun run check` as applicable. Record selection, preparation, test and full-suite time separately; for CI also queue and runner time. Record tested SHA, expected checks and actual outcomes; pending, cancelled, skipped or absent jobs are not passes. Reuse a proven full run unless input or risk changes. Shared changes may correctly remain broad; private changes need measured savings or useful explanations without reduced detection. If benefit is absent retain the existing route.

Save the prior binding and lockfile checkpoint before an independently reversible TEST change. Keep the full gate as control. On a false negative, lost root/lifetime coverage, pin drift or no-op, revert only the owned checkpoint and run the previous control command, preserving failure evidence and user changes. Unknown mandatory coverage blocks activation. Coordinate any shared CMS behavior change with its canonical guidance, consumer profiles and rejecting tests. TEST success neither qualifies production adoption nor replaces release CI.
