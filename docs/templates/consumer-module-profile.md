# Consumer module profile template

Copy this outline into the consumer repository and adapt it to that repository's
accepted decision and existing architecture checks. It is an authoring aid, not
a shared schema or proof of adoption.

The illustrative package cohort below follows the maintained
[consumer quickstart](../guides/consumer-quickstart.md#discover-then-pin-a-compatible-cohort).
Discover and review exact compatible artifacts and peers before copying it;
an existing consumer keeps its accepted pins until its own reviewed migration.
Keep the standard commit/hash and accepting-decision placeholders pending until
that consumer records its actual reviewed adoption.

```yaml
schemaVersion: 1
status: pending
owner: replace-with-consumer-owner

standard:
  repository: agent-teams-ai/get-modular
  path: docs/architecture/common-assembly.md
  anchor: consumer-module-standard
  commit: replace-with-reviewed-commit
  sha256: replace-with-complete-document-sha256
  acceptedBy: replace-with-local-adr-id

packages:
  core: 0.8.0
  assembly: 0.8.0
  resources: 0.2.2 # when the selected profile owns resources
  observation: 0.2.1 # when following replaceable latest state
  conformance: 0.5.2 # development-only module and composition checks

identity:
  namespaces: [] # namespaces this consumer owns; see "Identity and namespaces" in the standard

scope:
  roots:
    - replace-with-production-root
  compositionOwner: replace-with-owner
  entrypoint: replace-with-materialized-entrypoint
  declarations: replace-with-path
  compositionProfile: replace-with-path
  factories: replace-with-path

boundaries:
  adopted: []
  notAdopted: []
  exceptions: []

verification:
  fast: replace-with-real-fast-command
  full: replace-with-real-full-command
  tests:
    - replace-with-positive-and-rejecting-test
```

Before changing `status` to `active`, inventory existing boundaries, describe
every `notAdopted` entry with its owner and review trigger, and add rejecting
tests for pin drift, unknown boundaries, forbidden layer imports, incomplete
factory mappings, and invalid exceptions. Do not use wildcard exceptions or a
no-op verification command.

## Prepare an explicit standard-pin comparison

From an installed Get Modular checkout, prepare retained review inputs with two full
commit SHAs. Take `--from` and `--from-sha256` from the consumer's accepted pin,
and choose `--to` explicitly after inspecting upstream. This example uses the
pin selected by Extension Foundation's `standard.revision` profile and a later
observed Get Modular commit; it does not migrate that consumer:

```sh
node architecture/tooling/cms-pin-review.ts \
  --repo /absolute/get-modular \
  --from 276c5d68330c85a8217bea8ed3b2565c5915d5cc \
  --from-sha256 c54d74ee921f892c0982c7551402e4dcc9b17b5ec10e0d8e5ea191b8756df7e3 \
  --to 053f0577e363ffce7dfd0375d5aefe8824ab6ec5 \
  --out /absolute/new-review-directory
```

The source checkout must already contain both commits. The helper does not
fetch, select a moving branch, or change consumer files or Git refs. Use the
repository's normal `node architecture/tooling/runtime/dev.ts install` first.
Finite Git commands use the pinned `node-or-bun` Node adapter with strict UTF-8
capture that preserves BOM and original line endings. Supply `--to-sha256` too when the target's expected
digest is already known. Digests are lowercase hex SHA-256 of the **complete
document bytes**, without a `sha256:` prefix. Either optional expected digest is
verified before output is created; an omitted digest is recorded as `null`.
For another profile shape, such as Get Modular's SDK growth review JSON, use its
`acceptedCurrent.commit` and `acceptedCurrent.sha256` as the same two inputs.
No new pin schema or format conversion is required.

The new output directory contains both complete documents, both CMS excerpts,
`document.diff`, `section.diff` and `comparison.json`. Output is deterministic
for the same inputs and Git version. The manifest includes exact commits, Git
blobs, full-document and section digests, and hashes of every retained file.
It always says `review: pending`. Existing output directories are refused;
preserve partial output after an I/O failure and select a fresh directory.

Inspect the full-document diff first, even if the section diff is empty. In the
example the CMS excerpt is unchanged, but the full document digest changes from
`c54d74ee...` to `10ab5f59...`. The complete digest remains the pin identity.
Review applicability, record the consumer's decision and outstanding work,
update its existing profile and rejecting checks together, and run its actual
verification command. This helper supplies evidence only; it cannot accept a
pin, change an ADR, certify adoption or replace the consumer's enforcement gate.
Its disposable Git controls run under `governance:test`; its strict typecheck
is part of `tooling:native:typecheck`.

For a native Effect profile, follow the
[Effect package contract](../../packages/effect/README.md) and
[integration practices](../../packages/effect/docs/practices.md) for the actual
adapter and Effect peer cohort, native construction and lifetime evidence.
The ordinary package rows above do not qualify that profile or make Effect a
dependency of every consumer. Do not list the private lifecycle candidate as a
released package; its separate source/adoption route remains with its owner.
