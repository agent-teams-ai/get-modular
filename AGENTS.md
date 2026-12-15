# Agent navigation

**Live-update-first:** before applicable module design, implementation or review, read the [organization rule and maintained executable examples](https://github.com/agent-teams-ai/.github/blob/main/docs/engineering-quality-standard.md#live-update-first-start-here). Check the current example sources and qualification status before copying them; use LMU only for qualified target profiles and keep any temporary fallback explicit in the owning plan/ADR.

Read these sources before changing this repository:

1. [System boundary](docs/architecture/system-boundary.md)
2. [Universal SDK engineering standard](https://github.com/agent-teams-ai/.github/blob/main/docs/universal-sdk-standard.md) — this repository's Embedded profile and installed-consumer evidence.
3. [Current implementation contract](docs/architecture/current-contract.md)
4. [MVP implementation roadmap](docs/architecture/mvp-implementation-roadmap.md)
5. [Self-composition implementation guide](docs/architecture/self-composition-implementation-guide.md)
6. [Feature Module Standard profile](docs/architecture/feature-module-standard.md)
7. [Accepted decisions](docs/decisions/README.md)
8. [Open decisions](docs/open-decisions/README.md)
9. [Normative requirements](docs/requirements/module-system-v1.md)
10. [Provenance map](docs/provenance/source-map.yaml)

For implementation tasks, follow the [agent execution route](docs/architecture/mvp-implementation-roadmap.md#agent-execution-route) and phase reading map before editing.
For admission, graph or diagnostic work, also read the [compiler engineer handbook](docs/qualification/compiler-engineer-handbook.md) and its linked complete examples.
Task ownership and the milestone callable surface are explicit; the full roadmap does not authorize implementing every phase.
For consumer composition work, read the [Consumer module standard](docs/architecture/common-assembly.md#consumer-module-standard).
For module authoring, read docs/guides/module-authoring.md.
For event or stream links between modules, read the
[current communication reconciliation](research/module-communication-2026-10/reconciliation-2026-11-24.md)
and its retained industry and adversarial evidence. The accepted CMS remains
authoritative; these records do not add an event runtime.
For a new application foundation or portable headless component, begin with the
[foundation starting route](docs/guides/consumer-quickstart.md#qualify-the-foundation-before-an-application)
and [task map](docs/README.md#choose-a-task). They route to the existing CMS,
package contracts and separately owned plugin/update research; they do not
replace implementation prerequisites, qualify a consumer or admit a new SPI.
Use representative fixtures and independently wired test Hosts to qualify the
foundation before real applications. Browser, Desktop and untrusted extensions
are required architecture targets; their execution and isolation claims need
separate evidence. Discover releases, review peers and pin an exact cohort before
qualification; a moving release tag never migrates an accepted consumer pin.
For Effect integration or Effect-native consumer work, read the
[Effect integration practices](packages/effect/docs/practices.md)
and their linked accepted decision and qualification evidence. Read the package
README for its candidate/release and exact Effect peer status. Core/Assembly stay
independent of Effect; native and Promise execution are different contracts.
Keep usage rules in that one packaged guide. This integration does not authorize
plugin lifecycle work or imply a named product has adopted it.
For dynamic plugin lifecycle work, read its [lifecycle-kernel decision boundary](docs/architecture/common-assembly.md#optional-dynamic-host-lifecycle-candidate) and the [candidate package contract](packages/lifecycle-kernel/README.md) before selecting a package. Static composition and passive setup do not require this candidate; product adoption and public release remain separate decisions.

CI cadence is declared in `architecture/foundation/ci-workflows.yaml`; installed
Foundation owns the shared event, concurrency and qualification guard rules.
After changing that declaration, render with
`node architecture/tooling/runtime/command.ts tool agent-teams-foundation ci render ci --consumer .` and review
the output before updating `.github/workflows/ci.yml`. The ordinary Foundation
gate rejects drift. Keep the repository's impact selector, lane payloads,
runtime profiles and release checks in their existing owners.

Draft PR opened, synchronize and reopened events run impact
and contract feedback without the native matrix. Request the applicable native
matrix by adding `ci:full` or a fresh `ci:full:<request-id>` label, even while
Draft. The server-evaluated run name records the PR, head, base and synthetic
candidate SHA; inspect these identities and the actual run before requesting.
Do not re-request matching successful or in-flight evidence. This is an
operator instruction, not a server-side deduplication guarantee. The
ready-for-review event does not trigger another matrix. Non-draft pushes,
the release-candidate branch and main retain automatic applicable CI.
An actual base retarget or unclassified edited event requests qualification;
known title/body-only edits and unrelated labels do not start native work
or cancel candidate work. Deferred/unknown evidence is not a required PASS.
Require successful applicable current-head/base gates and independent review;
if evidence or the request route is unavailable, keep the PR unmergeable.

Use `bun run check:changed` while editing, `bun run check:fast` before handoff, and
`bun run check` as the complete gate, including the installed
`architecture.source-dependencies` schema v3 gate (`rootPackage: true` and
`packageRoots` for Core/Assembly) and `bun run release-owned-files:check`.
Install with `node architecture/tooling/runtime/dev.ts install`. Bun 1.4.3 is the
default manager and selected development-tool runtime. Explicit Node commands
retain tests, native compiler controls, packed qualification and releases.
For rollback, create a clean isolated checkout with
`node architecture/tooling/runtime/dev.ts prepare-node /absolute/new/path`,
then run that checkout's `dev.ts install` and `dev.ts run check`. Never mix managers
in one installation. The [runtime mapping](docs/architecture/feature-module-standard.md#repository-runtime-profiles)
owns the classification and current pending qualification.

`runtime:preflight` remains the dependency-free Node version guard.
`precheck:changed` runs that guard, then the compiler metadata preflight.
The quality scope and typed commands use their own compiler guard hooks; `.npmrc`
explicitly enables pnpm rollback hooks; Bun user-script hooks are exercised by the
compiler-floor regressions. Installation scripts stay disabled in both profiles.
Full and fast gates explicitly run
`lockfile:peers:check`, `runtime:policy:typecheck` and `runtime:policy:test`
before preparation.

When `package.public-api-compatibility` or `bun run release-owned-files:check`
fails, fix the source. Do not shrink yaml entrypoints, retarget
`releasedBaselinePath`, or edit `architecture/public-api/` on a feature PR.
First adoption may create `architecture/public-api/core.json` and
`architecture/public-api/assembly.json` (`A`). Later baseline writes are only
`agent-teams-foundation public-api-promote-release` on trusted
`changeset-release/main` in this repository.

When that gate reports a boundary violation, fix the source rather than
shrinking governed roots or adding a baseline:

- forbidden domain/tooling dependency -> consumer-owned port and adapter;
- deep import -> the declared public entrypoint for that boundary;
- new root or package -> owner, `packageRoots`/`rootPackage`, and a
  non-overlapping boundary, never an exclusion;
- `includeRootPackage` in YAML is invalid; public v3 uses `rootPackage: true`;
- generated `dist-*` trees are governed development output, not a reason to
  drop package scope;
- qualification helpers stay in `tests/qualification` (root) or
  `packages/core/tests/qualification-support` (Core-local test copies), not a
  third production or Host composition package. ADR-0009 still forbids those
  generation-suffixed evidence names in published/implementation source.
- CI greening by narrowing scope or pending a root silently is forbidden.

<!-- agent-teams-docs:route/v1 begin -->
Use [.agents/skills/docs-authoring/SKILL.md](.agents/skills/docs-authoring/SKILL.md) for documentation.
<!-- agent-teams-docs:route/v1 end -->

Documentation is governed by the Agent Teams Docs Protocol. Create ADR and
open-decision records through `bun run docs:new`; qualification records are
hand-written and validated by `docs:check` and `governance:check`. Do not edit
accepted decisions retroactively.

Production code must remain independent from Engineering Foundation, Docs
Protocol, Extension Foundation, DI containers, product types, and plugin
runtime types. These dependencies are allowed only in development tooling or
product-owned adapters outside this repository.

A changeset that ships a breaking minor of a `@get-modular/*` package ends with
a "Migration (0.N -> 0.N+1)" block: `Better:` (what the new form gives),
`Codemod:` (`node <absolute-get-modular>/architecture/tooling/codemods/run.mjs 0.N-0.N+1 <absolute-consumer-repo> --write`, or
`none - <reason>`), `By hand:` and `Check:` (typecheck, then the composition
smoke tests). Write a codemod under `architecture/tooling/codemods/` with
fixtures in `tests/codemods/` for a rename, a moved import, a changed call shape
or a type-argument change; say `none` for a pure addition, a new union member or
a change that needs a semantic decision. The codemod lands in the same PR as the
break. A consumer runs it on a clean Git tree (`--dry` lists the edits,
`--check` exits 1 while edits remain, `--write` applies them), then runs its typecheck;
anything it cannot change is printed under "fix by hand".

Get Modular compiles composition semantics. It does not own artifact trust,
authorization, executable discovery, desired state, readiness, generations,
routing, drain, recovery, or retirement.

<!-- agent-teams:quality-standard:start -->
Before planning, implementing, or reviewing changes, read and follow the
[organization Engineering Quality Standard](https://github.com/agent-teams-ai/.github/blob/main/docs/engineering-quality-standard.md).
Apply it with this repository's instructions, accepted decisions and local
adoption profiles. This reference does not change pinned architecture contracts
or certify existing code as conformant.
<!-- agent-teams:quality-standard:end -->

## Consumer Module Standard maintenance

Mandatory for every change to module boundaries, capability contracts, composition, lifecycle ownership, adoption profiles or their gates: read the canonical Get Modular Consumer Module Standard (`docs/architecture/common-assembly.md#consumer-module-standard` in agent-teams-ai/get-modular). Update its current guidance/examples when shared behavior changes, and update affected consumer profiles, documentation and rejecting tests in the same delivery. Do not duplicate the standard or silently replace accepted ADR bytes.

Before implementation, compare the consumer's pinned revision with the current upstream standard; review the delta and migrate the pin with its retained evidence and checks. Never silently follow a moving main revision. If migration is not yet complete, record the exact outstanding work and keep adoption pending. A task is not done with stale guidance, an unreviewed pin, or a no-op/missing enforcement command. New meaningful composition boundaries must be adopted or explicitly classified; feature-local helpers are not separate graph nodes.

## TypeScript authoring

Write new maintained source, tests and tooling in TypeScript 7.0.2 or newer;
use `.ts` with the owning package's `"type": "module"` for ESM. Include that source
in the owning strict typecheck and normal verification command. Running a file
through Node's type stripping is not type checking.

Follow the organization standard's
[TypeScript rule](https://github.com/agent-teams-ai/.github/blob/main/docs/engineering-quality-standard.md#typescript-for-javascript-runtimes)
for scope, migration and necessary JavaScript exceptions. Preserve generated
package output and immutable evidence in their required formats.
