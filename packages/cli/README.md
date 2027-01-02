# @get-modular/cli

Command-line diagnostics and authoring tools for Get Modular projects: `gm`.
Use it only on synthetic TEST projects until a consumer is qualified. The CLI
reads project files and installed package metadata; it never executes project
code.

## Install

```sh
npm install --save-dev @get-modular/cli@0.1.0
npx gm --help
```

`npx @get-modular/cli` works as well. The binary is named `gm`, and an
unrelated package named `gm` exists on npm: a global `npm install -g
@get-modular/cli` replaces that binary. Prefer a local install or
`./node_modules/.bin/gm`.

Supported Node.js: `>=24.18.0 <25 || >=26.10.0 <27`. The CLI is ESM only.

## Commands

```text
gm doctor [--project <dir>] [--shared-identity <package>:<importer-a>:<importer-b>] [--json] [--help]
gm check [--project <dir>] [--shared-identity <package>:<importer-a>:<importer-b>]
         [--cms-profile <relative path> --cms-format ef-host-v1] [--foundation]
         [--snapshot <file>] [--json] [--help]
gm explain <implementation-id> (--slot <slot-id> | --reverse) --snapshot <file> [--json]
gm explain --failure <file> [--json]
gm init <directory> [--write] [--json] [--help]
gm add feature <name> --namespace <name> [--first-module <name>] [--project <dir>] [--write | --check] [--json]
gm add module <feature>/<file> --provides <contract-id> [--module-id <id> --implementation-id <id>] [--project <dir>] [--write | --check] [--json]
gm migrate <pair> [--project <dir>] [--dry | --check | --write | --recover] [--json] [--help]
```

- `doctor` checks a project's manifest, installed dependency graph and declared
  shared identities.
- `check` adds optional CMS profile, Foundation coverage and snapshot checks.
- `explain` traces static bindings in a saved snapshot or explains a prepare
  refusal file.
- `init` previews (`--write` applies) a TypeScript starter whose pins match the
  current public cohort: Core and Assembly `0.10.1`, Resources `0.3.2`,
  TypeScript `7.0.2` and `@types/node` `24.19.1`. Run `npm ci`, `npm start` and
  `npm test` inside the created directory.
- `add` previews or applies one authored feature or module change to a project.
- `migrate` prepares or applies a qualified source migration pair, for example
  `0.8-0.9`. `--dry` previews, `--check` reports drift without writing,
  `--write` applies, `--recover` finishes or rolls back an interrupted journal.

Every command accepts `--json` and `--help`. Without `--json` the CLI prints a
short human report; the text is not a stable machine interface.

## Report and exit codes

Both output modes describe one report object:

```json
{
  "version": 1,
  "command": "doctor",
  "status": "ok",
  "checks": ["project-manifest"],
  "issues": [],
  "data": {}
}
```

`version` is `1`, `status` is one of `ok`, `failed`, `incomplete`, `usage`;
`issues` is a list of `{ "code": string, "path"?: string, "subject"?: string,
"details"?: object }`. `data` is command-specific.

Exit codes:

| Code | Meaning |
| --- | --- |
| 0 | `ok` (or a preview without drift) |
| 1 | `failed`: violations found, or `--check` drift |
| 2 | `incomplete` or a technical failure: a check could not run |
| 64 | `usage`: invalid arguments |

Precedence is 64 > 2 > 1 > 0.

## Diagnostics

Every diagnostic code belongs to a steady family (`usage`, `add`, `authoring`,
`create`, `migrate`, `init`, `graph`, `cms`, `snapshot`, `manifest`,
`foundation`, `explain`, `profile`, `failure`). The complete catalog of this
version (181 codes) is in
[docs/diagnostics.md](docs/diagnostics.md) and is exported as
`DIAGNOSTIC_CODES` from the package root.

Codes are stable within 0.x: a code keeps its meaning, and a rename ships with
a changeset and migration note. Human text, issue paths and issue order are not
stable.

## Foundation

`gm check --foundation` requires a separately trusted installation of
`@agent-teams/engineering-foundation@4.5.0` and
`@agent-teams/feature-module-standard@0.5.0` in the CLI's own tree. Without it
the command exits 2 with `status: "incomplete"`, reports
`foundation.package-missing`, and lists the skipped checks
(`source-coverage`, `export-coverage`, `fms.on-disk`,
`conformance.module-layout`). This 0.1.0 release does not ship the Foundation
adapter, so `--foundation` always reports `incomplete`; it never loads
Foundation from the checked project and never returns success for coverage it
did not run. Bare `doctor` and `check` work without Foundation.

## Limits

- Snapshot and prepare-failure inputs are limited to 16 KiB.
- The CLI reads only the selected project directory, installed package
  metadata and, for `migrate`, local Git state.
- A `gm` run never runs the project's scripts, tests or exported code.

## Programmatic surface

The package is CLI-first. Its only programmatic exports are the contract
constants `REPORT_VERSION` and `EXIT_CODES`, the diagnostic catalog
`DIAGNOSTIC_CODES` and `DIAGNOSTIC_FAMILIES`, and the report types. Deep
imports are not exported.

## License

Apache-2.0. Admitted by ADR-0051.
