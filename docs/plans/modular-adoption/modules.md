---
id: ARCH-MODULAR-ADOPTION-MODULES
type: architecture
status: active
owner: architecture
summary: Detailed work packages for module authoring, interchangeable providers, and complete contract maps.
related:
  - ARCH-COMMON-ASSEMBLY
  - ADR-0041
---

# Modules and authoring

This is the detailed M1–M3 track of the [master plan](../modular-adoption.md). It proposes work and does not itself alter the [Consumer Module Standard (CMS)](../../architecture/common-assembly.md#consumer-module-standard), accepted decisions, APIs, or adoption status. Read the [authoring guide](../../guides/module-authoring.md), [ADR-0041](../../decisions/0041-preserve-complete-feature-maps-with-descriptor-unions.md), current package contracts and the applicable consumer profile before implementation. Review the complete pinned CMS bytes against the exact upstream revision and migrate affected pins, retained evidence, documentation and rejecting checks together when a shared rule changes. Keep any unreviewed migration pending.

The reference baseline was Get Modular `f9b4a0e679505540c019cfe4a518c3af19698269` and Extension Foundation `78926ef95b1d43010e35e56cde8866566c834af1`. Record the actual source SHAs and review their deltas before using this plan. The [Projects fixture in candidate #305](https://github.com/agent-teams-ai/get-modular/tree/88e365818df82f15d8e3f6a027879929ec61d038/tests/qualification/consumer-fixtures/projects-history) is candidate evidence, not a claim that those bytes are on main; inspect the selected revision and reuse its fixture rather than creating a duplicate. All proposed paths below are subject to the actual tree.

Only synthetic, clean OSS TEST fixtures and the libraries' own TEST Hosts are in scope; product adoption is pending. M1 is owned upstream by Extension Foundation (EF); M2 and M3 are owned by Get Modular (GM). Keep domain and application independent of Assembly and executors. Use a lightweight Promise root for the simple example; retain native `@get-modular/effect` where the Host already owns Effect Scope, typed failure and interruption. Never create a second owner for a resource. Fixed helpers and private validation are not graph nodes. No service locator, new runtime manager, production data, or automatic product migration is proposed.

## M1.1 — Derive commands dependencies

After the baseline and pin review, inspect EF's `packages/host/src/features/commands/composition/wiring.ts`, declaration, consumer profile and lockfile. At the reference revision the declaration and hand-written `Dependencies` each describe 19 required slots. Preserve the existing `wire`, `pluginPorts`, `commandsOf` responsibilities and narrow application ports. Replace only the duplicate type, using type-only imports:

```ts
import type { FactoryDependencies } from "@get-modular/assembly"
import type { CommandsPorts } from "./commands.contracts.ts"
import type { commandsDeclaration } from "./commands.declaration.ts"

export type Dependencies = FactoryDependencies<CommandsPorts, typeof commandsDeclaration>
```

Remove only unused type imports and check all consumers. Do not hide mismatch with `any`, double casts, `Partial`, or a broad record. Add a type fixture to the existing strict test project with the previous 19 names and types as an independent oracle: check exact keys, bidirectional assignability and which properties are required. Missing `rights`, wrong `rights` type and an extra key must produce the expected TypeScript errors. In an isolated mutation, rename the declared `rights` slot and verify the specific failures in wiring and native isolate. Preserve independently specified provider and root pins and conflict rows: reversing conflicting rows must still reject, while a new unambiguous required relationship is valid under CMS. Do not derive expected values from the plan or `describeWiring`.

The earlier TEST experiment reported 78 to 42 lines and unchanged output in its type-only step, plus ten targeted tests; it did not establish full qualification. Compare generated JS for this step and run the current EF gates. Keep the existing native Effect isolates, both root smokes, partial failure and `commands.close` ordering; cleanup must retain one native lifetime owner. Stop on altered behavior, weakened oracle or mismatch; revert the bounded change without changing the lockfile.

## M1.2 — Use the descriptor identity

After M1.1, import `CommandsContract` as a value in `commands.module.ts` and return `capabilities: { [CommandsContract.id]: commands }`. Confirm the descriptor import is inert and assert actual public capability keys. A computed key may change emitted JS; retain and review the exact diff instead of asserting byte identity for this step. Add a short compiled recipe to the GM authoring guide showing a separate helper using `FactoryDependencies` and `[Contract.id]`. Applying the existing API alone creates no new CMS rule. If a shared rule does change, update current guidance, affected profiles and negative evidence without rewriting accepted ADR bytes.

Run the applicable EF commands, recording compiler and package versions and reusing results only when inputs match:

```sh
pnpm --filter @extension-foundation/host typecheck
pnpm --filter @extension-foundation/host build
pnpm --filter @extension-foundation/host test
pnpm architecture:host-profile
pnpm qualification:host-native:check
pnpm check:fast
pnpm check
```

The reference Host was `fixture-only`/`qualified-test`, with CMS commit `a89136533ee2fbb3072dcb116efcf25f920ebe2e` and full-document SHA-256 `2fd49347b46b6b32c57cf3c04021c66116bbfd21311ef7491e38601918920317`. Review the actual pin and delta rather than silently advancing it. The historical published cohort (GM 0.8.1, Effect adapter 0.3.0, Conformance 0.6.0, Resources 0.2.3) is not authorization to upgrade. Native failure, cleanup debt, incorrect capability keys or failed pin review blocks acceptance. Revert this bounded diff and preserve the lockfile and independent tests.

## M2.1 — Define rename and history

After baseline review, develop the canonical synthetic TEST under `tests/qualification/consumer-fixtures/projects-history/`. Projects owns its contracts, application ports, use cases and validation; memory store, file store and History are sibling features. Keep `contracts/projects.ts`, `contracts/project-history.ts`, `contracts/project-store.ts` and descriptor declarations as single sources. Application ports are structurally compatible internal types, with no imports of external contracts, GM, Effect or Node.

Define readonly `RenameInput { projectId, name, expectedRevision }`, `CallOptions { signal: AbortSignal }`, and a `RenameResult` of `applied` or `unchanged` with revision, or `rejected` with `invalid-name`, `not-found`, `revision-conflict` or `forbidden`. `readHistory({ projectId }, options)` returns `found` with project ID, revision and immutable entries, or `not-found`/`forbidden`. A history entry has project ID, previous name, name and revision. The store exposes one consistent `read` returning a snapshot or null and one atomic `renameProject` returning applied/unchanged/rejected; do not split the snapshot into separately read project and history records. Session holds readonly readable and writable ID lists.

Rename checks write permission, trims and validates name, then calls the store. History checks read permission before any store call. Under serialized store access check cancellation, existence, expected revision, then equality, in that order: stale unchanged is a conflict; current unchanged makes no write. Applied increments revision once and commits name and one history entry together. Before commit, cancellation rejects with `signal.reason`; technical I/O failures reject with the original cause. After confirmed commit, late cancellation does not turn applied into cancellation. No automatic retry or operation ID is implied.

Define r1 descriptors once: `example/projects/rename`, `example/projects/store`, `example/projects/history`, and `example/projects/session`; project revision is not contract revision. Write use-case tests using a counted stateful fake. Seed `p1`, `Alpha`, revision 1, empty history; rename `"  Beta  "` produces applied 2 and one `Alpha` → `Beta` record. Independently test forbidden with zero store calls, invalid name, unknown ID, stale revision, unchanged, found and forbidden history, and immutable copies. An equality-before-revision mutant must fail the stale unchanged case. Agree on this single history contract before downstream work.

## M2.2 — Compose the memory root

After M2.1, add the memory adapter, provider entry and `projects-memory.root.ts`; include all fixture sources in `tests/tsconfig.consumer-fixtures.json` and a real `tests/assembly/projects-history.test.ts` entry. Seed each store instance independently; copy seeds and freeze returned records and history arrays. Serialize operations with a per-instance Promise queue that continues after rejection. Under the queue commit the complete next state once, with no await after the final cancellation check.

The memory provider uses the complete Projects contract map, `ProjectStore.provide()`, no slots and a single-entry `storeMemoryGroup`. Rename provides Projects and ProjectHistory, with required store and session slots; its instance exposes only rename and history query. `projectsGroup` contains the single rename entry. Supply session through a declared slot-free input, not a captured singleton. Prepare `example/projects-memory` using static groups and root alias `projects`; check `prepared` before access and `succeeded` before calling roots. Missing session must produce `assembly.run.invalid-inputs` before any factory; a second run must start from its own seed. Verify a read-only session forbids rename and that the plain memory runtime does not require Effect.

Run the current build/typecheck commands and the actual new test entry, for example `bun run assembly:build`, `bun run resources:build`, `bun run conformance:build`, `bun run assembly:typecheck`, and `node --test tests/assembly/projects-history.test.ts`. Reuse the existing starter-test approach for public imports, not a second runner. Deliver the unchanged Projects group and borrowed inputs to later profiles; stop on shared mutable state or missing input enforcement.

## M2.3 — Add file and History

After M2.2, implement the file adapter beside Projects and expose it through its composition adapter. Each instance owns a temporary directory, one document and a serialized queue. Re-read after entering the queue; store projects and history in one document. Write the complete next document to an exclusively created sibling temporary file, close its descriptor, check cancellation, and replace the destination with the supported filesystem operation. Replacement is the TEST commit point on the verified platform; after replacement return applied even if cancellation arrives. Before replacement failure leaves previous bytes intact and cleans up only the owned temporary path. Inject write and replace failures through a typed internal filesystem port as well as testing a real temporary directory. Do not claim crash durability or multi-process coordination.

Use `implement` with the Resources `scoped` adapter and `resources.setup` for file acquisition; the returned close waits for queued work before deleting its own directory. The adapter itself cleans partial acquisitions before returning. No borrowed dependency is closed and there is one lifetime owner. Add History's narrow query port and required ProjectHistory slot. Keep `projectsGroup` unchanged. The static roots select `[projectsGroup, historyGroup, storeMemoryGroup]` or `[projectsGroup, historyGroup, storeFileGroup]`, with projects and history roots and session input. One store candidate needs no binding row.

Assert applied 2 and the exact history entry through both roots, including independent read/write permission checks. Hand-write provider and root expectations; use actual declarations only as input, never to derive expected pins. Run actual `checkWiring`, namespace/layout checks, Promise smoke with failure/abort and complete scope close. Verify file bytes after commit and failed write, and that memory never opens the file. Run M2.2 commands plus `bun run conformance:check`. A pending queue or incomplete close blocks acceptance; rollback removes the new sibling and root additions without changing Projects API.

## M2.4 — Prove interchangeability and reachability

After M2.3, run a single owner `ProjectStore` contract suite against the fake, memory and file providers, with fresh setup and close per case. Two concurrent renames at expected revision 1 must yield exactly one applied 2, one conflict and one record; block file write using its internal port to verify queue and cancellation behavior. Wait for settlement before cleanup.

In a disposable profile select both store groups. Without a binding, expect `assembly.prepare.unresolved-binding`; selecting memory while file is otherwise unreachable must produce `assembly.prepare.core-rejected` with `profile.unreachable-selection`, both before any factory. For a positive comparison expose both read-only stores as roots and bind rename's `store` slot explicitly to one implementation ID. After rename the selected store has Beta/2/one entry and the other Alpha/1/empty history; repeat with fresh data and the opposite binding. File remains scoped even when memory is selected. Hand-pin both providers, both store roots and the explicit row in the independent oracle; a binding-only mutant must fail `checkWiring`.

Negative type probes reject wrong token, foreign slot, missing query signal and writes through the read-only instance. Assert exact code, phase and empty created journal for adversarial input. Run the targeted M2 commands and `bun run assembly:test`; replay the same source in a disposable consumer using packed public packages, not workspace aliases. Do not add a fake client to bypass unreachable selection. Rollback removes the comparison profile, not the public contract or store evidence.

## M3.1 — Preserve complete maps

Independently of M1/M2, extend existing ADR-0041 compiled examples and type tests, including `tests/assembly/consumer-standard-examples.test.ts`. Define an own descriptor A, imported B with unused transitive C, and private child D. Check literal expected keys and compatibility tokens independently of the tested map. Compose a complete descriptor union and named interface from complete source unions and separate `CapabilitiesOf` bases; retain unused keys and private child where required. Test both the minimum supported and pinned TypeScript. Conflicting revisions for even an unused key must fail at the expected location. Do not change runtime, IDs, public exports or accepted ADR bytes. Restore full manual maps on rollback, keeping the negative probes.

## M3.2 — Add a bounded authoring transformation

After M3.1 and the CLI authoring contract, implement a pure TypeScript inspection/transformation in the agreed internal `features/authoring/` owner. The CLI owns input, changes and diagnostics; this algorithm must not execute or import the inspected project, write user files, add runtime imports or invent another public API. Resolve declarations, named interfaces, complete descriptor unions and imported bases from the supported static source shape. Preserve separate bases, user-authored bodies, comments and unrelated formatting. Add a missing descriptor or base once; a repeated add is a no-op. Return explicit incomplete/unsupported diagnostics for ambiguous, dynamic or unresolvable source rather than claiming complete analysis or guessing.

Test independent before/after fixtures for own and imported maps, unused transitive descriptors, conflicts, multiple bases, private children, aliases, unsupported and missing sources, existing additions and idempotence. Mutants that merge incompatible bases, alter manual code or repeat an addition must fail. Hand off verified transformations and limits to the CLI; rollback leaves the manual path and runtime untouched.

## M3.3 — Exercise the author workflow

After M3.2 and M2.4, apply the transformation to disposable copies of the canonical Projects TEST and compiled authoring examples. Starting with memory only, add the file provider using the same verified contracts and root expectations; compile and run the behavior and independent negative checks. Repeat the operation and assert zero further changes. Compare manual and automated paths, preserve full map keys and ensure the application never imports CLI tooling. A lost unused key, new resolver, modified manual body or dependency on the tool at runtime blocks acceptance. Restore the full manual maps on rollback while retaining regression fixtures.
