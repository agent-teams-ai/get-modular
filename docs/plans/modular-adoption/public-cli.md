---
id: ARCH-MODULAR-ADOPTION-PUBLIC-CLI
type: architecture
status: active
owner: architecture
summary: Minimal public path for the gm CLI and the owner decisions required before package admission.
---

# Public `gm` CLI: minimal path and open decisions

This is a proposal for an owner decision, not a claim that `gm` is published or
admitted. Use only synthetic TEST projects. The private TEST CLI stays in place
and must keep working while any public path is prepared.

## Current state (main `8fec4e85`, 2027-01-02)

- There is no public CLI package. The only artifact is the private
  `@get-modular/private-cli-test@0.0.0-test.0` (`private: true`, bin `gm-test`),
  built by `tests/qualification/gm-cli-package/build.ts` from
  `architecture/tooling/gm-cli-test/` (41 source files). Its tests are
  `tests/gm-cli-test/` (14 files) and the builder qualification is described in
  `tests/qualification/gm-cli-package/README.md`.
- The installed private qualification passed on Linux (archive, install
  outside the checkout, init starter, `npm start`, `npm test`, doctor,
  `graph.dependency-missing`, a corrupted archive or lock refusal, and
  `check --foundation` incomplete).
  Windows was not qualified (no Windows host).
- Commands are `doctor`, `check`, `explain`, `init`, `add`, `migrate` plus
  global and per-command `--help` and `--json`. One report shape is used for
  text and JSON: `{version: 1, command, status, checks, issues, data?}`; exit
  codes are 0 (ok/preview), 1 (violations or `--check` drift), 2 (incomplete or
  technical failure), 64 (invalid arguments), precedence 64 > 2 > 1 > 0.
  Diagnostic codes are path-prefixed (`usage.*`, `add.*`, `authoring.*`,
  `migrate.*`, `init.*`, `graph.*`, `cms.*`, `snapshot.*`, `foundation.*`,
  `explain.*`, `profile.*`); 190 code literals exist in the source today.
- The built package resolves `@get-modular/core`, `semver` and `typescript`
  from a frozen lockfile copied from the Foundation qualification fixture
  (`tests/qualification/gm-cli-foundation/package-lock.json`) at exact versions
  `@get-modular/core@0.9.0`, `semver@7.8.5`, `typescript@7.0.2` (with the 20
  platform packages of the native compiler). Published Core/Assembly are
  `0.10.0`.
- The archive ships `init` starter bytes copied from
  `tests/qualification/consumer-fixtures/typescript-starter/` (those files
  still pin `@get-modular/core`/`assembly` 0.8.0 and `resources` 0.2.3) and the
  codemod sources from `architecture/tooling/codemods/` used by `migrate`.
- In the built artifact, `foundation-mode.mjs` is replaced by a TEST stub that
  always reports incomplete `foundation.private-tool-unsupported`; the real
  adapter needs a separately trusted installation of
  `@agent-teams/engineering-foundation@4.5.0` and
  `@agent-teams/feature-module-standard@0.5.0` inside the tool's own tree.

## What a minimal public `gm` needs

| Area | Required for a public package | Gap today |
| --- | --- | --- |
| Package name | An npm identity whose scope the owner controls; proposed `@get-modular/cli`, bin `gm` | Name is undecided; `@get-modular/cli` is unclaimed on npm (404 on 2027-01-02); an unrelated npm package named `gm` (1.25.1) exists, so a global install collides with that bin. Document local install / `npx @get-modular/cli` |
| Admission | An accepted ADR and a `LEAF_PACKAGES` row (or another explicitly accepted distribution class) | `architecture/checks/leaf-package-admission.mjs` currently rejects `bin`, `dependencies`, `optionalDependencies` and `devDependencies` for public leaves, and requires a root-only export plus source under `packages/<id>/src`. A CLI needs `bin` and a runtime closure, so the package class or the gate must be changed by decision |
| Release | Changeset for the new 0.x package, CHANGELOG, LICENSE, `publishConfig`, and publication only through the existing release owner | None exists; publication is the owner's decision and must not be done by this work |
| Dependencies | A declared policy for `@get-modular/core` (dependency or peer and its range), `semver` and `typescript` (bundled dependency or peer), and a cohort aligned with the current public release (0.10.0 today) | Exact `0.9.0` version and the test lockfile are qualification inputs, not a public dependency policy |
| No TEST couplings | Move/copy CLI source, starter bytes and codemod imports into the package's own files; drop the frozen test lockfile, the `private`/`0.0.0-test.0`/`gm-test` identity, and the `foundation.private-tool-unsupported` stub | Source lives under `architecture/tooling`, starter under `tests/qualification`, and the built package uses a TEST stub |
| Public API | CLI-only surface is enough: command names, flags, report v1 JSON shape, exit codes and diagnostic codes. No programmatic export is needed unless one is decided | No written stability contract or exported schema for these surfaces yet |
| Diagnostics | A published catalog of the stable codes (all 190 today, grouped by family) and a stability rule: codes are stable within 0.x; renaming needs a changeset with a migration note; human text and issue order are not stable | Codes exist only in source; no catalog, no test that an emitted code is catalogued |
| README and help | Public README (install, commands, flags, exit codes, JSON schema, diagnostics, Node/npm ranges, limits, Foundation status), consistent `--help`, and updates to `docs/guides/module-authoring.md` where it waits for a private CLI | No CLI README; the authoring guide and the Projects example describe the CLI only conditionally |
| Foundation status | Honest incomplete status when Foundation is not installed in the CLI's own trusted tree (exit 2, `status: "incomplete"`, skipped list), while bare `doctor`/`check` work without it. Do not ship the TEST stub | The public behavior is not decided; the real adapter returns `foundation.package-missing`/`foundation.package-unverified` and friends when the pins are absent |
| Starter cohort | The starter that `init` writes should pin a current published cohort (Core/Assembly 0.10.0 and peers) and be qualified with `npm ci` + `npm start` + `npm test` | Starter fixture still pins 0.8.0/0.2.3 from the private qualification input |
| Installed qualification | Its own builder/qualification on the final public archive bytes, Node/npm matrix and no checkout in resolution ancestry; Linux/macOS runs plus the existing missing-peer and integrity controls | Private receipts are not public evidence; Windows has no host |

Honest Foundation behavior is the default proposal: `gm check --foundation`
without the pinned Foundation/FMS installation returns exit 2 with
`status: "incomplete"` and lists the skipped checks
(`source-coverage`, `export-coverage`, `fms.on-disk`,
`conformance.module-layout`). It never loads Foundation from the checked
project and never returns success for coverage it did not run. A first public
release could also omit `--foundation` altogether; that is a decision.

## Owner decisions required

1. **Identity and admission.** Accept `@get-modular/cli` with bin `gm` as a
   public 0.x package, and accept the admission change needed for a package
   with a bin and runtime dependencies (today's public leaf rule forbids
   both). Alternatively choose another distribution class or name.
2. **First public command set.** Proposal: ship the implemented commands as
   they are (`doctor`, `check`, `explain`, `init`, `migrate`, `add`) with the
   report v1 and exit-code contract, or defer the authoring command `add` to a
   later minor.
3. **Dependency and cohort policy.** Whether `@get-modular/core` is a
   dependency or a peer with a 0.10-compatible range, whether `semver` and
   `typescript` (native compiler and platform packages) ship as dependencies,
   and which published cohort the package is qualified against.
4. **Foundation in public installs.** Keep the honest incomplete result above
   or remove `--foundation` from the first public release.
5. **Starter cohort.** Whether `init` keeps the current 0.8.0 fixture pins
   for the first public release or moves to the current published cohort in a
   separate qualified change.
6. **Release path.** Confirm the public package is released only through the
   existing Changesets pipeline by the release owner, and that this
   task adds only the changeset, not a publication.
7. **Platforms.** Whether 0.1.0 may be released with Linux/macOS qualification
   and no Windows receipt.

## Proposed minimal implementation after the decisions

1. **Admission PR.** Accepted ADR for the CLI package class and name, the
   `LEAF_PACKAGES` row (or extended admission rule) with the real required
   tests, commands and gate.
2. **Package move.** Put the CLI source under the admitted package root, keep
   `architecture/tooling/gm-cli-test` building the same private TEST artifact
   until the public path replaces it, and import the starter bytes and
   codemod modules from package-owned files.
3. **Remove TEST couplings.** Public manifest without `private` or
   `0.0.0-test.0`, bin `gm`, real Foundation loading with the honest
   incomplete result instead of the stub, current cohort pins, README,
   CHANGELOG, LICENSE, changeset.
4. **Contract and diagnostics.** Publish the report schema, exit-code
   precedence and diagnostic catalog (grouped by family) in the package README
   and add a test that every emitted code is in the catalog.
5. **Tests and qualification.** Move the existing CLI tests to the new package
   ownership, add the installed public archive qualification (outside the
   checkout, `npm ci --offline`, `--help`, `init`, `npm start`, `npm test`,
   `doctor`, missing peer, a corrupted archive or lock refusal,
   `check --foundation` incomplete), and
   keep the private builder test green.
6. **Documentation.** Update `docs/guides/module-authoring.md` and the Projects
   example text that currently says the CLI is unavailable unless supplied;
   link the public README from the package and the consumer quickstart.

## Constraints checked

- npm publication is the owner's decision; this task only prepares changes and
  a changeset for the release owner, and does not publish.
- Scope stays synthetic TEST; the Agent Runtime is untouched; existing gates
  are not weakened; the private TEST CLI and its qualification remain working.
- A new public package needs its accepted decision bytes bound in the leaf
  admission table and a boundary declaration (`rootPackage`/`packageRoots`),
  so it cannot be completed without the decisions above.
