# Private `gm` CLI

## Foundation analysis

Use the Foundation adapter with the tool's separately qualified Foundation and FMS installation. The adapter receives the canonical project, the FMS profile decoded for that project and the records mapped from the selected production scope. It reads source data without loading consumer modules or running commands in the consumer.

| Check | Owner |
| --- | --- |
| Layers, visibility, deep imports and feature cycles | FMS `checkFeatureModuleOnDisk` |
| Declarations, groups, module entries and use-case exports | Conformance `checkModuleLayout` |
| Selected providers and roots | Conformance `checkWiring` in trusted root tests |
| Accepted standard pin and static consumer profile | CMS profile handler |
| Script execution, plugin permissions and product claims | Consumer gate |

FMS reads its declared test roots when the profile maps them to features. Conformance receives production files and runs only when source, direct exports and CMS layout coverage are complete. FMS findings remain available when Conformance must skip. The Foundation JSON report includes each checker outcome, warnings and the limit on empty directories. Check empty directory rules in the consumer's tree check.

Foundation 4.5.0 leaves bare references ambiguous without an owner-supplied resolution. The adapter preserves those references and reports incomplete coverage. Source analysis does not prove that a command ran, a provider was selected or a write was authorized.

The optional CLI integration consumes the Foundation observation through the existing check formatter. A bare check does not require Foundation or FMS.

`gm check --snapshot <file>` also checks one explicit composition snapshot's
internal consistency. Its path is relative to the invocation directory, just
like `gm explain --snapshot`. The result reports snapshot coverage separately
from installation, CMS and Foundation findings. A valid snapshot does not
prove that it came from the current build or that any factory ran; use the
consumer's trusted current-root test to establish that relationship.

Run `gm check --foundation --project <dir> --json` from the qualified tool installation.
The source roots come from the selected project's canonical
`architecture/feature-module-standard.json`. The report gives installation,
CMS profile and Foundation outcomes separately in `data.coverage`. The Foundation
section reports which analysis checks were skipped. Its CMS layout result records
Conformance only. Use the CMS option pair to request the separate static profile check.

The regular checkout's development dependency links do not qualify as a frozen tool
installation. Run `bun run qualification:foundation-source-graph` with
`GM_CLI_FOUNDATION_NPM_CACHE` set to the provisioned cache to rehearse the installed
CLI. Bare `gm check` needs no Foundation installation.

## Installed portability and consumer rollout

The CLI is a private TEST artifact. The npm and pnpm fixtures use the same
tool source. Bare check works with a separately installed pnpm consumer and
without Foundation or FMS in the tool. Use Node with
`--experimental-import-meta-resolve` and a supported ESM entry when checking
installed dependency identities. The full Foundation mode currently requires
the separately frozen npm installation described by the [qualification
fixture](../../../tests/qualification/gm-cli-foundation/README.md). The tool
does not take a Foundation package from the consumer. Requesting Foundation
without a trusted installation returns exit 2.

Use the consumer-owned CMS gate to qualify the actual profile and native
roots. In a TEST rollout, keep that gate active while comparing CLI findings
with its current checks. Compare the diagnostic code and source path before
replacing any duplicate rule. An incomplete Foundation report, such as an
unverified bare reference or a consumer FMS profile outside the supported
format or path, keeps the corresponding coverage pending. Revert the TEST
change and rerun the original gate to confirm recovery. Product admission,
native Effect scope, and cleanup stay with the Host.
