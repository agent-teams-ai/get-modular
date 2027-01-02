# Diagnostic codes

Every diagnostic code this CLI version can emit, grouped by family. The code set is
part of the 0.x contract: a code keeps its meaning within 0.x and is only renamed
with a changeset and migration note. Issue text, paths and ordering are not stable.

## `add`

- `add.applied-file-changed`
- `add.authored-module-required`
- `add.before-changed`
- `add.changes-required`
- `add.contract-id-collision`
- `add.contract-id-not-found`
- `add.descriptor-not-in-public-union`
- `add.feature-occupied`
- `add.identity-collision`
- `add.implementation-id-collision`
- `add.implementation-owned-elsewhere`
- `add.manual-contract-id`
- `add.manual-implementation-id`
- `add.manual-module`
- `add.manual-module-id`
- `add.overlapping-edits`
- `add.possible-parameterized-export`
- `add.project-changed`
- `add.project-unreadable`
- `add.public-descriptor-required`
- `add.stage-changed`
- `add.stage-record-failed`
- `add.stage-retained`
- `add.staged-file-changed`
- `add.unsafe-directory`
- `add.unstable-file-provider-plan`
- `add.unstable-plan`
- `add.write-failed`

## `authoring`

- `authoring.ambiguous-comment`
- `authoring.ambiguous-import`
- `authoring.ambiguous-import-style`
- `authoring.ambiguous-symbol`
- `authoring.capabilities-import-required`
- `authoring.duplicate-export`
- `authoring.duplicate-membership`
- `authoring.duplicate-path`
- `authoring.duplicate-source`
- `authoring.empty-input`
- `authoring.entry-missing`
- `authoring.entry-owned-elsewhere`
- `authoring.export-cycle`
- `authoring.invalid-path`
- `authoring.manual-entry`
- `authoring.manual-group`
- `authoring.manual-group-member`
- `authoring.manual-map`
- `authoring.map-diverges`
- `authoring.outside-input`
- `authoring.overlapping-edits`
- `authoring.parse-error`
- `authoring.separate-bases-required`
- `authoring.union-cycle`
- `authoring.unresolved-export`
- `authoring.unresolved-import`
- `authoring.unresolved-source`
- `authoring.unresolved-symbol`
- `authoring.unsorted-group`
- `authoring.unstable-plan`
- `authoring.unsupported-descriptor`
- `authoring.unsupported-export`
- `authoring.unsupported-import-block`
- `authoring.unsupported-name`
- `authoring.unsupported-own-alias`
- `authoring.unsupported-union`

## `cms`

- `cms.enforcement-declaration-unsupported`
- `cms.enforcement-manifest-unavailable`
- `cms.enforcement-script-missing`
- `cms.evidence-digest-mismatch`
- `cms.evidence-unreadable`
- `cms.profile-invalid`
- `cms.profile-invalid-json`
- `cms.profile-missing`
- `cms.profile-outside`
- `cms.profile-unreadable`
- `cms.project-unreadable`
- `cms.reviewed-identity-mismatch`
- `cms.root-outside-scope`
- `cms.unsupported-format`
- `cms.unsupported-schema`

## `create`

- `create.case-collision`
- `create.destination-changed`
- `create.destination-occupied`
- `create.file-changed`
- `create.invalid-root`
- `create.invalid-text`
- `create.parent-missing`
- `create.path-collision`
- `create.replacement-not-allowed`
- `create.rollback-incomplete`
- `create.stage-write-failed`
- `create.unsafe-directory`
- `create.unsafe-file`
- `create.unsafe-path`

## `explain`

- `explain.implementation-not-selected`
- `explain.slot-not-declared`
- `explain.unavailable`

## `failure`

- `failure.byte-limit`
- `failure.invalid-json`
- `failure.not-file`
- `failure.unreadable`
- `failure.unsupported-schema`

## `foundation`

- `foundation.package-incompatible`
- `foundation.package-missing`
- `foundation.package-unverified`
- `foundation.unavailable`

## `graph`

- `graph.dependency-`
- `graph.dependency-missing`
- `graph.host-entry-unknown`
- `graph.import-context-unavailable`
- `graph.invalid-declarations`
- `graph.manifest-unreadable`
- `graph.package-name-mismatch`
- `graph.range-mismatch`
- `graph.range-unverified`
- `graph.shared-identity-diverged`
- `graph.shared-identity-participant-unknown`
- `graph.unsupported-loader`

## `init`

- `init.destination-occupied`
- `init.files-unreadable`
- `init.write-failed`

## `manifest`

- `manifest.invalid-json`
- `manifest.missing`
- `manifest.not-object`
- `manifest.unreadable`

## `migrate`

- `migrate.analysis-failed`
- `migrate.before-changed`
- `migrate.clean-tree-required`
- `migrate.drift`
- `migrate.git-unavailable`
- `migrate.journal-backup-mismatch`
- `migrate.journal-failed`
- `migrate.journal-pair-mismatch`
- `migrate.journal-unreadable`
- `migrate.journal-unsupported`
- `migrate.manual-work`
- `migrate.no-journal`
- `migrate.parse-error`
- `migrate.project-missing`
- `migrate.recovery-conflict`
- `migrate.recovery-failed`
- `migrate.recovery-pending`
- `migrate.recovery-target-missing`
- `migrate.recovery-unreadable`
- `migrate.stage-missing`
- `migrate.tracked-files-unavailable`
- `migrate.unexamined-symlink`
- `migrate.untracked-source`
- `migrate.write-failed`
- `migrate.write-incomplete`

## `profile`

- `profile.unreachable-selection`

## `snapshot`

- `snapshot.compiler-unavailable`
- `snapshot.core-limit`
- `snapshot.core-rejected`
- `snapshot.declaration-census`
- `snapshot.plan-mismatch`
- `snapshot.unavailable`
- `snapshot.unsupported-schema`

## `usage`

- `usage.add-invalid-id-pair`
- `usage.add-invalid-selection`
- `usage.add-mode-conflict`
- `usage.add-option-value-required`
- `usage.add-target-required`
- `usage.cms-option-pair-required`
- `usage.cms-option-value-required`
- `usage.cms-profile-relative`
- `usage.command-required`
- `usage.duplicate-option`
- `usage.duplicate-shared-identity`
- `usage.explain-implementation`
- `usage.explain-required`
- `usage.explain-target`
- `usage.explain-value`
- `usage.init-directory-required`
- `usage.invalid-shared-identity`
- `usage.migrate-mode-conflict`
- `usage.migrate-pair-required`
- `usage.migrate-pair-unknown`
- `usage.project-directory-required`
- `usage.snapshot-value-required`
- `usage.unknown-command`
- `usage.unsupported-option`
