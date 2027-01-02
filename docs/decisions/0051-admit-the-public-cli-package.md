---
id: ADR-0051
type: adr
status: accepted
approved_by: product-owner
accepted_at: 2027-01-02
owner: architecture
summary: Admit the public @get-modular/cli package with a gm binary and pinned runtime dependencies.
related:
  - ADR-0003
  - ADR-0012
  - ADR-0044
  - ADR-0045
---

# ADR-0051: Admit the public CLI package

## Context

The owner selected a public command-line path: a package `@get-modular/cli`
with binary `gm`, version 0.1.0, and six commands (`doctor`, `check`,
`explain`, `init`, `migrate`, `add`). Until now the public leaf rule of
`architecture/checks/leaf-package-admission.mjs` admitted only packages without
`bin`, `dependencies`, `optionalDependencies` or `devDependencies`, because a
library leaf resolves exactly its declared peers from the Host. A command-line
tool differs: it is installed as an executable, it must carry its own runtime
closure instead of asking the consumer to install peers, and its only stable
surface is the process contract (commands, flags, report v1 JSON and exit
codes).

The CLI implementation existed only as a private TEST artifact built from
`architecture/tooling/gm-cli-test`. A public package needs a decision that
admits the package class, not only a different manifest.

## Decision

Admit `@get-modular/cli` as a public 0.x package whose admitted
distribution is an executable (`cli` row class in `LEAF_PACKAGES`). This class,
and only this class, may declare:

- one `bin` entry `gm` that points into the package's own `dist` directory;
- runtime `dependencies` listed in its admission row: Get Modular packages
  only through the workspace 0.10 minor range, and catalog-pinned registry
  packages at their exact workspace catalog versions, together with the exact
  dependency subpaths its source imports.

The CLI's pinned closure for 0.1.0 is `@get-modular/core` on the 0.10 minor,
`semver@7.8.5` (the qualified semver parser) and `typescript@7.0.2` (the exact
compiler the qualified codemods inspect). The workspace and catalog protocols
resolve these to exact published versions, keeping a CLI release deterministic;
a newer cohort ships as a new CLI release. The CLI declares no peers, no
optional dependencies, no install-time scripts and no dev dependencies.

Every other leaf row keeps the existing rule: a leaf that is not admitted as a
CLI remains rejected if its manifest declares `bin`, `dependencies`, or if its
row claims the CLI class without the exact admitted bin and dependency set.
The rule stays table-driven and authenticated by this decision's bytes.

The CLI publishes its diagnostic code catalog and report v1 contract as its
public API. Codes are stable within 0.x; a rename requires a changeset and a
migration note. `check --foundation` is honest: without a separately trusted
installation of `@agent-teams/engineering-foundation@4.5.0` and
`@agent-teams/feature-module-standard@0.5.0` in the CLI's own tree it returns
exit 2 with `status: "incomplete"` and never claims coverage it did not run.
Version 0.1.0 is qualified on Linux and macOS; Windows has no receipt.

## Consequences

- The CLI source lives under `packages/cli/src` and is built by the existing
  leaf package builder; the private TEST CLI remains the private qualification
  artifact until the public path replaces it.
- Admission, manifest and production-artifact checks read the new row field
  and allow exactly its declared bin and dependency names in source edges.
- Publication stays in the existing release route; this decision adds no
  publication of its own.
- A CLI dependency upgrade is a CLI release with the usual qualification.

## Rejected alternatives

- Keeping the CLI private only, or shipping it outside the admitted package
  topology.
- Shipping `@get-modular/core` as a peer so a CLI user must install the library
  by hand.
- A generic exception that allows any leaf to declare `bin` and dependencies.
- Reporting Foundation success from the TEST stub or loading Foundation from
  the checked project.
