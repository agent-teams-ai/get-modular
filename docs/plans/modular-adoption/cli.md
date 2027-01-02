---
id: ARCH-MODULAR-ADOPTION-CLI
type: architecture
status: active
owner: architecture
summary: Plan for safe external-project diagnostics, authoring, and migration tooling.
---

# CLI and external-project tooling

[Master plan](../modular-adoption.md). This is a proposed implementation, not a claim that `gm` is published. Use only synthetic TEST projects, fixtures and templates. Real consumer qualification and pin migration remain pending. The [Consumer Module Standard](../../architecture/common-assembly.md#consumer-module-standard) remains authoritative; changes to shared behavior require coordinated guidance, profiles and rejecting tests. Consider the native `@get-modular/effect` adapter where scoped acquisition, typed failure or interruption is useful; test its actual Layer/Scope model and never give one resource two lifetime owners. Keep simple Promise roots and portable domain code independent of Effect.

The [candidate #305](https://github.com/agent-teams-ai/get-modular/tree/88e365818df82f15d8e3f6a027879929ec61d038/architecture/tooling/gm-cli-test) has a private implementation in `architecture/tooling/gm-cli-test/` and tests in `tests/gm-cli-test/`; it is not current main or a released CLI. Continue one implementation on the selected revision; `packages/cli/` is only a possible destination. Before package admission check the package name, bin collision, `architecture/checks/leaf-packages.ts`, adjacent admission and packaging rules. Do not weaken other packages' checks or publish empty commands. Run a trusted candidate by explicit path, never an arbitrary global `gm` or a same-named download. No daemon, CLI plugin SDK, project JS execution, implicit installation, product policy or second runtime is in scope.

## D0.1 — Make one installed author route reviewable

The Get Modular tooling owner supplies the entry and guide. The packaging
owner verifies the artifact with R2. Start with the selected candidate's help,
package manifest and implementation. List which inputs work for `doctor`,
`check`, `init`, `add` and `explain`. Keep D5.3 migration separate. Choose
one project-local invocation for the supported runtime. Inspect the packed
executable, its declared name, executable permission, required peers and
resolved installation. An available private source path proves only the
private TEST case. Record an absent package entry as a gap and continue
package admission and author trials separately. No publication in this card.

1. Give an independent author a new synthetic directory, the selected
   archives, lock inputs and the proposed public instructions. Keep the
   producer checkout, global commands and source aliases out of resolution.
   Install using only the documented route. Run installed help and record
   the resolved executable and version before using it.
2. Initialize the supported starter and run its documented action. If
   Projects is a separate example, install it from the documented inputs
   separately. Do not attribute its behavior to starter generation. Use
   the same local tool and D3.3 to add the file provider beside the working
   memory example. Identify handwritten factory, group and binding work.
   A check plus example is sufficient where S1.3 found no value in generation.
3. Run the S1.1 rename and independent History read. Verify the file root
   preserves the result after close and reopen. The memory root opens no
   file. Compare client sources and unrelated files before and after. Remove
   one required binding in a copy. Have the author locate the owner and fix
   the binding using public diagnostics. Assert zero acquisitions on refusal
   and repeat the successful action from its original fixture state.
4. Withhold the local executable, omit a required peer and place a different
   same-name executable on the search path in separate TEST cases. Require
   the expected local entry or a clear refusal before edits. No automatic
   download or fallback. Repeat the documented check on the repaired copy
   and require no unplanned change.

Reuse matching S1 receipts. Record commands, first obstacle, author assistance,
manual edits and observed behavior. Fix missing steps once in the owning guide
or package. Repeat the affected task on a fresh copy without hints. Keep the
first failed attempt. Report private source, installed TEST archive and
registry availability separately.

## D0.2 — Make upgrade and recovery usable without source

Give a second independent author a separate synthetic project on the earlier
supported **project dependency set**, its lockfile, a user change and the
proposed upgrade guide. A prior CLI release is needed only for a CLI upgrade
claim. Use R2 and R3 to identify the old and new packages, annotated user edit,
stored state and checkpoint. Verify the old action before changing anything.

1. Identify the installed migration entry and any manual steps. If D5.3
   requires a checkout, exercise the documented manual route or record
   missing instructions. Leave installed automation pending. Do not create
   a second migration implementation.
2. Preview the affected sites, compare with the independent edit list and
   apply reviewed changes. Run the documented type and behavior checks.
   Repeat the check and require no remaining edits. Verify the user change,
   unrelated file and stored result survive.
3. Separately introduce an ambiguous edit and an incompatible peer. Identify
   the manual site or conflicting range before writing. Use D5.3 controls
   for any automated path. Interrupt a supported multi-file write after
   one change. Report applied and remaining edits. Restore only matching
   owned bytes and preserve subsequent user changes.
4. Restore the previous installation and checkpoint. Reopen the data and
   demonstrate its useful action. If an older version cannot safely read
   changed state, refuse the downgrade before writing and demonstrate
   recovery from the compatible checkpoint on a disposable copy.

Record the exact route that the author completed. Keep missing migration
automation distinct from a verified manual upgrade. Reuse S1 author evidence
and R3 recovery results when they cover these same inputs and observations.

## D1.1 — Identify the installation mismatch

Inspect `packages/effect/tests/packed-root.test.ts` and the packed manifest and documentation, comparing current installation instructions by exact peer name and version, excluding historical examples. In the known adapter 0.4.0 case, distinguish `@get-modular/effect@0.4.0` from `effect@4.2.2`: Core and Assembly 0.8.0 do not satisfy `^0.9.0`. Report each file, package, stated and required version. In a TEST copy change only Assembly back to 0.8.0 and require precisely that mismatch; a network failure is not evidence. Reuse an existing passing drift control if it already detects the mutant.

## D1.2 — Prove the packed installation

Maintain one executable installation example, with short references from the packaged README and practices guide. For the verified cohort use Core/Assembly 0.9.0, adapter 0.4.0 and Effect 4.2.2; `/testing` also needs Conformance 0.7.0 and its peers. Re-read the actual candidate manifest for any other cohort. Test in two independent external directories: production without optional Conformance, with real Layer acquire/use/release; and testing with its peers and `/testing` import. Ensure neither finds the other's packages through parent `node_modules`. Check packed bytes and test execution with `bun run effect:check`; useful prerequisites include `bun run assembly:build`, `bun run resources:build`, and `bun run conformance:build`. Negative controls remove a required peer and widen the documented range beyond an independently recorded release boundary. Correct current instructions and separately record main and published-package status; do not rewrite archives or silently upgrade a historical starter.

## D2.1 — Establish the process contract

Start with a private TEST tool, moving its single implementation if admitted. Separate argument parsing, operation, and rendering. A lightweight Promise root suffices. Resolve `--project` once, without changing cwd or importing the subject. Support `--help`, `--json` and only implemented commands. Use one result `{version: 1, command, status, checks, issues, data?}` for text and JSON; one JSON object on stdout, process messages on stderr, no secrets, input values, raw exceptions or database contents. Sort diagnostics by code/path/subject but preserve provider order. Return 64 for invalid arguments, 2 for incomplete coverage or technical failure, 1 for violations or `--check` drift, 0 for success or a valid preview; precedence is 64 > 2 > 1 > 0. Preserve all causes and GM codes. Verify real process stdout, stderr and exit codes, including invalid argv before project reads.

The internal static-edit interface takes `{relativePath, text}[]` and returns `{complete, edits, diagnostics}`; edits contain full `{path, before, after}` strings (`before: null` means new), diagnostics contain code, path and UTF-16 `[start,end)` offsets. Paths are project-relative with `/`; calculate one-based line and column only for display. These are tooling types, not a product runtime API.

## D2.2 — Traverse one installed Host

Doctor reads the selected manifest and installed tree, distinguishing declared, installed and resolvable from each importer. Start with npm/Node, then pnpm symlinks, using ESM import conditions without executing modules. If exports hides a manifest, search upward from the resolved entry and verify its name. Traverse runtime dependencies and selected peers, excluding dev-only test packages from production. Check each incoming edge before deduplicating by real package, resolution point and conditions; terminate cycles and retain a shortest chain per conflicting importer. An optional peer may be absent only when neither the importer nor requested scenario requires it; check it when present. Unknown loaders, PnP or bundler conditions yield incomplete status, not a guess. Test a diamond with a broken second incoming constraint, and two neighboring applications where only the selected Host appears.

## D2.3 — Distinguish peer ranges from object identity

Use a standard SemVer implementation, not a custom range parser. Compare physical resolved entrypoints and conditions only for objects that actually cross a boundary, such as entry and Resources between SDK and Host. Two ordinary symlinks to the same file are not duplicate instances; two physical copies of the same version may be. Report both short package chains and constraints without personal absolute paths. Verify true and false duplicates, peer mismatch, unknown loader (exit 2), and strict-install refusal separately from a controlled diagnostic tree. A trusted installed Host test must actually pass entry and Resources across the boundary; doctor itself does not execute factories or prove interoperability. Compare text and JSON and byte-compare project files before and after.

## D3.1 — Create a first working directory

Build a synthetic starter from one source and an independent allowlist with matching manifest and lockfile. Preview by default; `--write` creates only a new or empty explicitly selected directory. Existing initialized projects are checked and differences explained, never reset or upgraded. Validate normalized paths, case collisions, duplicate destinations, and symlink escape; do not copy build output or dependencies. The supported initial safety model is one writer on a dedicated TEST, not adversarial concurrent replacement. Verify the starter separately with `npm ci`, `npm start`, `npm test`, and `npm run diagnose`, including a specific binding error and no hidden monorepo paths. Init installs and runs nothing itself. Test occupied targets and partial failures.

## D3.2 — Add one feature or module safely

Bare `add feature` explains the decision; an explicitly requested first module may produce an isolated educational, compile-ready example with a named port, descriptor, declaration, entry, group and test, never a fabricated business result or production wiring. Resolve namespace, module and implementation IDs explicitly; `--provides` refers to an existing descriptor by ID. Preserve real bodies and require author input for unknown implementations: no `throw`, empty service or cast masquerading as completion. Parse only supported static forms including renamed imports and comments, preserve complete descriptor unions and group membership, and return precise manual edits for dynamic forms without executing TS. Compute all edits in memory, detect overlapping ranges, reparse, check on a temporary copy, and re-read original bytes before writing via neighboring temporary files. Multiple replacements are not jointly atomic: report applied and unapplied files, and reverse only matching written bytes. `--check` returns 1 for structural drift, 2 for incomplete analysis; reject combining it with `--write`. Repeat must preserve user bodies and comments. Test CRLF, non-BMP offsets, unknown AST, ID collisions and failure between replacements.

## D3.3 — Add a second provider without inventing policy

In the shared Projects TEST starting state, retain the working memory root and verified `projects/composition/store-file-adapter.ts`; omit file-provider composition and its root. The author supplies the actual scoped file factory calling `openFileProjectStore` with signal and cleanup of that same instance. The proposed tool prepares only the full contracts map, declaration and group; the author selects the file group in a separate root and writes independent wiring expectations. Preview must explain missing work and refuse writing until the real factory exists. Mutate the imported function or remove cleanup and require refusal before any generated file changes. Never infer acquisition from a function name or put both providers in a root to hide an unreachable selection.

```sh
"$GM_BIN" add module store-file/project-store-file \
  --provides example/projects/store --module-id example/projects/store-file \
  --implementation-id example/projects/store-file/default --project "$SUBJECT"
```

Check preview, `--check` drift, `--write`, and a second zero-diff `--check`; preserve the factory and comments on repeat. Independently exercise both roots, proving the memory root does not open the file resource and the file root performs the operation. If no meaningful repetition is removed, retain the check and example rather than release a generator by default.

## D4.1 — Export actual preparation snapshots

A trusted synthetic Host calls actual `prepare`, without `run` or factories, and exports `composition.plan`, `composition.digest`, and original wire declarations for selected entries and inputs. Version 1 envelope: `kind: composition-snapshot`, build ID, exact package versions, declarations, plan, digest, and optional origin metadata keyed by implementation and slot. Do not serialize inputs, extra entry properties or secrets. Require a bijection between selections and declarations, including input; a missing declaration must fail. Export memory and file roots to a new directory and independently verify expected bindings and freshness against the current build. A snapshot's own digest does not establish provenance. Native preparation, when supported, is tested without building a Layer.

## D4.2 — Explain direct and reverse dependencies

Bound input bytes before allocation and document the measured limit; enforce version-specific graph limits. Reconstruct only `CompositionProfile` fields, call public `compileComposition`, and compare all semantic plan fields and digest. A semantic mismatch returns 1 with the first coordinate; unknown schema, unreadable input or budget overflow returns 2. `plan.roots` are module IDs: map them to implementation IDs via selections. Index ordered binding providers and retain empty rows. Use iterative BFS with visited-on-enqueue and one deterministic shortest witness; reverse traversal reports direct clients and transitive roots without enumerating diamond paths. Preserve provider order, label truncated results, and never infer execution from a static edge or claim selection origin that was not exported. Test memory/file provider difference, missing implementation, tied paths and provider reordering. Connect the same reader to `check --snapshot` when D5.1 is ready.

## D4.3 — Explain failure before factory invocation

Export real `prepare` failures using Assembly's `derive-profile.ts` and `format-failure.ts`; never fabricate a graph. Remove the provider, include both providers, select one with another unreachable, and change the selected revision. The first two must report `assembly.prepare.unresolved-binding` with consumer, slot, capability, cardinality, group path and candidates when present; distinguish absent fields from empty arrays. The others report `assembly.prepare.core-rejected` with `profile.unreachable-selection` or `binding.compatibility-mismatch`, preserving safe coordinates. All four have zero factory calls; a corrected binding succeeds. `explain --failure` recommends the appropriate selection or compatibility action without claiming prepare succeeded. A failure passed as a snapshot returns 2; conflicting arguments return 64. Repeat missing-slot and revision cases on the actual backend TEST prepare when available.

## D5.1 — Check an explicitly selected scope

Default `check` runs the installed-tree checks only and does not claim CMS adoption. Require `--cms-profile` and `--cms-format` together; support only a deliberately selected known format such as `ef-host-v1`, with paths inside the subject. Validate standard, scope, cohort, roots, enforcement and evidence shape, root files and declared script existence. A script name does not prove execution; compare evidence with independently reviewed pinned data, and report structural-only coverage when unavailable. In independent TEST copies require distinct outcomes: missing required profile 1, unknown schema 2, missing root 1, demonstrated checksum mismatch 1. Incompleteness takes precedence while retaining known violations.

## D5.2 — Combine results without repeating checks

Build the requested list of checks, retain each owner's codes and coverage, and combine once using D2 precedence. Reuse D4's snapshot reader and trusted Foundation source-graph results when present; unsupported requested coverage is incomplete. Test a peer violation alongside an unresolved alias, and separately an incompatible or stale snapshot. Source imports, composition bindings and actual execution are distinct facts; an empty source graph does not disprove a binding. Freshness requires a trusted current export, not a self-consistent old digest. Never run arbitrary project scripts as part of analysis.

## D5.3 — Separate codemod analysis from writes

For a requested 0.8→0.9 migration, retain `architecture/tooling/codemods/run.mjs` as the entry and inspect the existing symbol analysis in `scope-preflight.ts`. Parse all files and compute edits in memory, then analyze again manual cases before deciding whether to write; close the compiler project on every exit. Only a proven same declaration, imported `scoped` and inert factory permit transforming `implement<C>()(decl, scoped(decl.implementationId, make))` into `implement<C>()(decl, make, scoped)`. Computed names, getters, comments in removed text and ambiguous annotations require manual work. Label positions in transformed preview and retain original parse-error positions. A mixed automatic/manual/broken input returns 2 without writes; after parse repair `--check` returns 1 for manual work, still without partial writes. Once resolved, preview/write/repeat yields zero diff. Test aliases and shadowing, then typecheck and verify signal and release. Run `node --test tests/codemods/codemods.test.mjs`; do not publish a bin that depends on a private checkout.
