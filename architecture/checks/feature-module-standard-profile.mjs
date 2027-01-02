import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

import { LEAF_PACKAGES } from "./leaf-packages.ts";
import {
  ACCEPTED_PACKAGE_NAMES,
  assemblyManifestViolations,
  isProductionSourceArtifactPath,
  leafManifestViolations,
  PUBLICATION_FIELDS,
  productionArtifactPaths,
  productionArtifactSymlinkPaths,
  productionArtifactsOutsidePackages,
} from "./production-artifacts.mjs";
import { safeRepositoryPath } from "./tracked-file-custody.ts";
import { checkQualityTopology } from "../tooling/quality-topology.ts";

export const PROFILE_PATH = "architecture/feature-module-standard-profile.json";
export const PROFILE_DOCUMENT_PATH = "docs/architecture/feature-module-standard.md";
export const SOURCE_DEPENDENCY_POLICY_PATH =
  "architecture/foundation/source-dependencies.yaml";
export const QUALITY_SOURCE_COVERAGE_PATH =
  "architecture/foundation/quality-source-coverage.yaml";
export const SUPPRESSION_GOVERNANCE_PATH =
  "architecture/foundation/suppression-governance.yaml";
export const TRACEABILITY_PATH = "docs/traceability/module-system-v1.yaml";

const FOUNDATION_ADMISSION = Object.freeze({
  package: "@agent-teams/engineering-foundation",
  version: "4.4.0",
  command: "node architecture/tooling/runtime/command.ts tool agent-teams-foundation check",
  capability: "architecture.source-dependencies",
  policy: SOURCE_DEPENDENCY_POLICY_PATH,
});
const FOUNDATION_CHECK_SCRIPT =
  "node architecture/checks/compiler-floor.ts && node architecture/tooling/runtime/command.ts run foundation:migration:typecheck && node architecture/tooling/runtime/command.ts run foundation:migration:test && node architecture/checks/native-public-api-migration.ts && node architecture/tooling/runtime/command.ts run foundation:assert-dev-only && node architecture/tooling/runtime/command.ts run foundation:assert-registry && node --test tests/gm-cli-test/foundation-installed.test.ts";
// Leaf commands come first, so a table row can never replace a closed
// definition below; a colliding row leaves its own admission unsatisfiable.
const REQUIRED_SCRIPT_DEFINITIONS = Object.freeze({
  "quality:critical:test": "node architecture/checks/compiler-floor.ts && node architecture/tooling/runtime/command.ts tool architecture/checks/required-quality-tests.mjs && node node_modules/typescript/bin/tsc -p tests/tsconfig.repository-agent-workflow.json --noEmit && agent-teams-node-test --contract architecture/foundation/required-quality-tests.json -- tests/source-dependencies.test.mjs tests/quality-activation.test.mjs tests/repository-agent-workflow.test.ts",
  ...Object.fromEntries(LEAF_PACKAGES.flatMap(leaf => Object.entries(leaf.commands))),
  "architecture:feature-module-profile":
    "node architecture/tooling/runtime/command.ts tool architecture/checks/feature-module-standard-profile.mjs",
  "architecture:feature-module-profile:test":
    "node architecture/tooling/runtime/command.ts run quality:critical:test && node --test tests/feature-module-standard-profile.test.mjs tests/release-owned-files.test.mjs tests/public-api-compatibility.test.mjs tests/required-quality-tests.test.mjs tests/compiler-floor.test.ts tests/native-tooling.test.ts",
  "core:typecheck":
    "node architecture/tooling/generate-core.ts --typecheck",
  "core:typecheck:prepared":
    "node node_modules/typescript/bin/tsc -p packages/core/tsconfig.typecheck.json --noEmit",
  "core:build": "node architecture/tooling/build-core.ts",
  "core:test": 'node --test "packages/core/tests/**/*.test.mjs" "packages/core/tests/**/*.test.ts"',
  "assembly:build": "node architecture/tooling/runtime/command.ts run core:build && node architecture/tooling/build-assembly.ts",
  "assembly:typecheck": "node node_modules/typescript/bin/tsc -p packages/assembly/tsconfig.json --noEmit && node node_modules/typescript/bin/tsc -p tests/tsconfig.consumer-fixtures.json --noEmit && node node_modules/typescript/bin/tsc -p tests/tsconfig.assembly-tooling.json --noEmit",
  "assembly:test": "node --test \"tests/assembly/**/*.test.mjs\" \"packages/assembly/tests/**/*.test.mjs\" \"tests/assembly/**/*.test.ts\" \"packages/assembly/tests/**/*.test.ts\"",
  "contracts:check": "node architecture/tooling/runtime/command.ts tool architecture/checks/v1-contract.mjs",
  "contracts:test": "node --test tests/v1-contract.test.mjs tests/compiler-engineer-examples.test.mjs tests/implementation-clarifications.test.mjs tests/qualification/m2-candidate/generation-two-artifacts.test.mjs tests/qualification/m2-candidate/raw-carrier-oracle.test.mjs tests/qualification/m2-candidate/duplicate-record-cases.test.mjs tests/qualification/m2-candidate/duplicate-record-extended-overlaps.test.mjs tests/qualification/m2-candidate/duplicate-record-resources.test.mjs tests/qualification/m2-candidate/raw-document-cases.test.mjs tests/qualification/m2-candidate/mutation-evidence.test.mjs tests/qualification/m2-candidate/retained-object-descriptors.test.mjs tests/qualification/m2-candidate/combined-case-inventory.test.mjs tests/qualification/m2-candidate/boundary-source-mutations.test.mjs tests/assembly-admission-retained.test.mjs tests/m2-lock-witness.test.mjs && node --test --test-reporter=spec --test-reporter-destination=stderr tests/qualification/m2-candidate/raw-invocation-oracle.test.mjs",
  "docs:check": "node architecture/tooling/runtime/command.ts tool agent-teams-docs check --consumer . --profile architecture/foundation/docs-protocol.yaml",
  "docs:protocol:check": "node architecture/tooling/runtime/command.ts run docs:check && node architecture/tooling/runtime/command.ts run docs:quality",
  "docs:quality": "markdownlint-cli2 && cspell --config .cspell.json --no-progress",
  "foundation:assert-dev-only": "node architecture/checks/compiler-floor.ts && node architecture/tooling/runtime/command.ts tool agent-teams-foundation assert-dev-only",
  "foundation:assert-registry": "node architecture/checks/compiler-floor.ts && node architecture/tooling/runtime/command.ts tool agent-teams-foundation assert-registry",
  "foundation:check": FOUNDATION_CHECK_SCRIPT,
  "foundation:migration:typecheck": "node node_modules/typescript/bin/tsc -p tests/tsconfig.native-public-api-migration.json --noEmit",
  "foundation:migration:test": "node --test tests/native-public-api-migration.test.ts",
  "quality:coverage:scope":
    "node architecture/tooling/runtime/command.ts tool agent-teams-foundation quality check --consumer . --scope-only",
  "prequality:coverage:scope": "node architecture/checks/compiler-floor.ts",
  "lint:typed": "node architecture/tooling/runtime/command.ts tool agent-teams-foundation quality check --consumer .",
  "prelint:typed": "node architecture/checks/compiler-floor.ts",
  "governance:check": "node architecture/checks/governance.mjs",
  "governance:test": "node --test tests/governance.test.mjs tests/tracked-file-custody.test.ts tests/build-custody-contract.test.ts tests/construction-witness-projection.test.ts tests/node-runtime-compatibility.test.mjs tests/assembly-admission.test.mjs tests/private-core-start.test.mjs tests/m3-start.test.mjs tests/generated-production-source.test.ts tests/leaf-package-admission.test.mjs tests/ci-check-lanes.test.mjs tests/ci-workflow.test.ts tests/codemods/codemods.test.mjs tests/codemods/scope-migration.test.ts tests/cms-pin-review.test.ts tests/gm-cli-test/command.test.ts tests/gm-cli-test/authoring.test.ts tests/gm-cli-test/init.test.ts tests/gm-cli-test/add.test.ts tests/gm-cli-test/projects-file-provider.test.ts tests/gm-cli-test/private-package-builder.test.ts tests/gm-cli-test/projects-input-builder.test.ts tests/gm-cli-test/affected.test.ts tests/gm-cli-test/migrate.test.ts",
  "qualification:resource-profile": "node tests/qualification/v1-resource-profile.mjs",
  "qualification:foundation-source-graph": "node tests/gm-cli-test/foundation-installed.test.ts --required",
  "qualification:v1-diagnostics-protocol":
    "node --test tests/qualification/v1-diagnostics-protocol.mjs",
  "qualification:v1-graph-semantics":
    "node --test tests/qualification/v1-graph-semantics.mjs",
  "qualification:self-composition-templates":
    "node --test tests/self-composition-templates.test.mjs",
  "release-owned-files:check":
    "node architecture/tooling/runtime/command.ts tool architecture/checks/release-owned-files.mjs",
  "runtime:preflight": "node architecture/checks/node-version.mjs",
  "precheck:changed": "node architecture/tooling/runtime/command.ts run runtime:preflight && node architecture/checks/compiler-floor.ts",
  "lockfile:peers:check": "node architecture/tooling/runtime/dev.ts peers",
  "runtime:policy:typecheck": "node architecture/tooling/runtime/projection-check.ts && node architecture/tooling/runtime/command.ts run tooling:native:typecheck && node node_modules/typescript/bin/tsc -p tests/tsconfig.tooling-node-policy.json --noEmit && node node_modules/typescript/bin/tsc -p tests/tsconfig.repository-runtime.json --noEmit",
  "tooling:native:typecheck": "node architecture/tooling/construction-witness-projection.ts --check && node node_modules/typescript/bin/tsc -p tests/tsconfig.native-tooling.json --noEmit",
  "runtime:policy:test": "node --test tests/tooling-node-policy.test.ts tests/npm-release.test.ts tests/npm-retained-core.test.ts tests/npm-custody-transport.test.ts tests/npm-custody-github.test.ts tests/npm-custody-zip.test.ts tests/npm-custody-report.test.ts tests/npm-release-custody.test.ts tests/npm-release-custody-mode.test.ts tests/m3-custody-recovery.test.ts tests/m3-custody-context.test.ts tests/m3-custody-semantics.test.ts tests/repository-runtime.test.ts tests/runtime-projection-custody.test.ts tests/m3-runtime-collection.test.ts tests/m3-structural-counters.test.ts tests/release-candidate.test.ts && node architecture/tooling/release-candidate/run.ts check-pr",
  "release:version": "node architecture/tooling/release-candidate/run.ts version",
  "sdk-growth:check": "node architecture/checks/compiler-floor.ts && node architecture/tooling/runtime/command.ts run sdk-growth:typecheck && node architecture/checks/sdk-growth.mjs && node --test tests/sdk-growth.test.mjs && node tests/qualification/sdk-growth-admission.mjs && node tests/qualification/sdk-growth-packed-consumers.mjs && node tests/qualification/sdk-growth-registry-consumer.ts",
  "sdk-growth:typecheck": "node node_modules/typescript/bin/tsc -p tests/tsconfig.sdk-growth-registry.json --noEmit",
  "sdk-growth:admission": "node architecture/checks/compiler-floor.ts && node architecture/tooling/runtime/command.ts run sdk-growth:typecheck && node tests/qualification/sdk-growth-admission.mjs",
  "sdk-growth:test": "node architecture/checks/compiler-floor.ts && node --test tests/sdk-growth.test.mjs",
  "sdk-growth:pack": "node tests/qualification/sdk-growth-packed-consumers.mjs",
  "sdk-growth:registry": "node architecture/checks/compiler-floor.ts && node architecture/tooling/runtime/command.ts run sdk-growth:typecheck && node tests/qualification/sdk-growth-registry-consumer.ts",
});
const ROOT_SCRIPT_COMMANDS = Object.freeze({
  check: Object.freeze([
    "runtime:preflight",
    "lockfile:peers:check",
    "runtime:policy:typecheck",
    "runtime:policy:test",
    "governance:check",
    "release-owned-files:check",
    "assembly:build",
    ...LEAF_PACKAGES.map(leaf => leaf.gate),
    "foundation:check",
    "sdk-growth:check",
    "lint:typed",
    "docs:protocol:check",
    "architecture:feature-module-profile",
    "architecture:feature-module-profile:test",
    "core:typecheck:prepared",
    "core:test",
    "assembly:typecheck",
    "assembly:test",
    "contracts:check",
    "contracts:test",
    "qualification:resource-profile",
    "qualification:v1-diagnostics-protocol",
    "qualification:v1-graph-semantics",
    "qualification:self-composition-templates",
    "governance:test tests/gm-cli-test/migrate.test.ts",
  ]),
  "check:fast": Object.freeze([
    "runtime:preflight",
    "lockfile:peers:check",
    "runtime:policy:typecheck",
    "runtime:policy:test",
    "assembly:build",
    ...LEAF_PACKAGES.map(leaf => leaf.gate),
    "foundation:check",
    "sdk-growth:check",
    "quality:coverage:scope",
    "architecture:feature-module-profile",
    "quality:critical:test",
    "docs:check",
    "core:typecheck:prepared",
    "core:test",
    "assembly:typecheck",
    "assembly:test",
  ]),
});

const PACKAGE_MANIFEST = /^packages\/[^/]+\/package\.json$/u;

const EXPECTED_AUTHORITY = Object.freeze({
  id: "agent-teams.feature-module-standard",
  version: "v1",
  repository: "agent-teams-ai/.github",
  path: "docs/architecture/feature-module-standard/v1.md",
  gitBlob: "d0bfff2033faf544fe65268c1dcdfd524d093015",
  sha256: "851653f96643cf0466b67ab22963661976b00de44840fa3144a48a8c054f95fa",
});

const PRODUCTION_MODULES = Object.freeze([
  { id: "core", moduleRoot: "packages/core" },
  { id: "assembly", moduleRoot: "packages/assembly" },
  ...LEAF_PACKAGES.map(leaf => ({ id: leaf.id, moduleRoot: leaf.root })),
]);

const EXPECTED_SCOPE = Object.freeze({
  workspaceContainers: ["packages"],
  productionRoots: PRODUCTION_MODULES.map(({ moduleRoot }) => `${moduleRoot}/src`),
  productionModules: PRODUCTION_MODULES.map(({ id, moduleRoot }) => ({
    id, moduleRoot, sourceRoot: `${moduleRoot}/src`,
  })),
});

const EXPECTED_LAYOUT_MODULES = Object.freeze(PRODUCTION_MODULES.map(({ moduleRoot }) => ({
  moduleRoot,
  sourceRoot: `${moduleRoot}/src`,
  featuresRoot: `${moduleRoot}/src/features`,
  moduleComposition: `${moduleRoot}/src/composition`,
  publicEntrypoint: `${moduleRoot}/src/index.ts`,
  testRoot: `${moduleRoot}/tests`,
})));

const EXPECTED_EXTENSIONS = Object.freeze([
  {
    id: "typescript-module-composition",
    authority: "docs/requirements/module-system-v1.md",
  },
  {
    id: "package-identity-and-topology",
    authority: "docs/decisions/0003-select-public-package-identity-and-initial-topology.md",
  },
  {
    id: "repository-dependency-policy",
    authority: "architecture/foundation/dependency-declarations.yaml",
  },
  {
    id: "internal-self-composition",
    authority: "docs/decisions/0008-bounded-internal-engine-self-composition.md",
  },
  ...LEAF_PACKAGES.map(({ extension }) => ({ id: extension.id, authority: extension.authority })),
]);

const EXPECTED_ENFORCEMENT = Object.freeze([
  { command: "architecture:feature-module-profile", evidence: "profile-binding" },
  { command: "governance:check", evidence: "pre-production-artifact-guard" },
]);

const EXPECTED_STRUCTURAL_EVIDENCE = Object.freeze([
  "source-dependency policy and deterministic validator",
  "one valid fixture for every materialized module role",
  "rejection of production behavior outside a feature",
  "rejection of cross-feature deep imports",
  "rejection of undeclared dependency edges and cycles",
  "rejection of empty ceremonial layers",
  "rejection of undeclared module ownership exceptions",
  "accepted promotion decision binding the production subject and structural evidence",
]);

const EXPECTED_RUNTIME_EVIDENCE = Object.freeze([
  "packed artifact conformance on the supported runtime matrix",
  "accepted promotion decision binding the packed subject and runtime evidence",
]);

const CONFORMANCE_STATUSES = Object.freeze({
  structural: Object.freeze(["not-claimed", "structural-conformant"]),
  runtime: Object.freeze(["not-claimed", "runtime-conformant"]),
});

function assert(condition, message) {
  if (!condition) throw new Error(`FEATURE_MODULE_PROFILE_INVALID: ${message}`);
}

function exactKeys(value, expectedKeys, label) {
  assert(value !== null && typeof value === "object" && !Array.isArray(value),
    `${label} must be an object`);
  assert(
    JSON.stringify(Object.keys(value).toSorted()) === JSON.stringify([...expectedKeys].toSorted()),
    `${label} must contain exactly: ${expectedKeys.join(", ")}`,
  );
}

function equalJson(actual, expected, label) {
  assert(JSON.stringify(actual) === JSON.stringify(expected), `${label} does not match`);
}

function assertExplicitPath(value, label) {
  assert(typeof value === "string" && safeRepositoryPath(value) && !value.includes("*"),
    `${label} must be an explicit repository path without wildcards`);
}

function assertUniqueRecords(records, key, label) {
  assert(new Set(records.map(record => record[key])).size === records.length,
    `${label} must not contain duplicate ${key} records`);
}

function validateQualifiedTopology(profile) {
  exactKeys(profile.scope, Object.keys(EXPECTED_SCOPE), "scope");
  equalJson(profile.scope.workspaceContainers, EXPECTED_SCOPE.workspaceContainers,
    "scope workspace containers");
  equalJson(profile.scope.productionRoots, EXPECTED_SCOPE.productionRoots,
    "scope production roots");
  assert(Array.isArray(profile.scope.productionModules),
    "scope productionModules must be an array");
  for (const module of profile.scope.productionModules) {
    exactKeys(module, ["id", "moduleRoot", "sourceRoot"],
      `production module ${module?.id ?? "<unknown>"}`);
    assert(typeof module.id === "string" && /^[a-z][a-z0-9-]+$/u.test(module.id),
      "production module id must be a lower-case identifier");
    assertExplicitPath(module.moduleRoot, `production module ${module.id} moduleRoot`);
    assertExplicitPath(module.sourceRoot, `production module ${module.id} sourceRoot`);
  }
  assertUniqueRecords(profile.scope.productionModules, "id", "productionModules");
  assertUniqueRecords(profile.scope.productionModules, "moduleRoot", "productionModules");
  assertUniqueRecords(profile.scope.productionModules, "sourceRoot", "productionModules");
  equalJson(profile.scope.productionModules, EXPECTED_SCOPE.productionModules,
    "governed production module records");

  const adoption = profile.adoption;
  equalJson(adoption.applicationRoots, [], "application roots");
  equalJson(adoption.excludedRoots, ["architecture", "docs", "tests"], "excluded roots");
  exactKeys(adoption.abstractLayout, ["modules"], "abstractLayout");
  assert(Array.isArray(adoption.abstractLayout.modules),
    "abstractLayout modules must be an array");
  const layoutKeys = [
    "moduleRoot", "sourceRoot", "featuresRoot", "moduleComposition", "publicEntrypoint",
    "testRoot",
  ];
  for (const module of adoption.abstractLayout.modules) {
    exactKeys(module, layoutKeys, `abstract layout module ${module?.moduleRoot ?? "<unknown>"}`);
    for (const key of layoutKeys) {
      assertExplicitPath(module[key], `abstract layout ${module.moduleRoot ?? "<unknown>"} ${key}`);
    }
  }
  assertUniqueRecords(adoption.abstractLayout.modules, "moduleRoot", "abstractLayout modules");
  assertUniqueRecords(adoption.abstractLayout.modules, "sourceRoot", "abstractLayout modules");
  assertUniqueRecords(adoption.abstractLayout.modules, "testRoot", "abstractLayout modules");
  equalJson(adoption.abstractLayout.modules, EXPECTED_LAYOUT_MODULES,
    "governed abstract layout records");

  for (const productionModule of profile.scope.productionModules) {
    const layout = adoption.abstractLayout.modules.find(
      module => module.moduleRoot === productionModule.moduleRoot,
    );
    assert(layout !== undefined,
      `missing abstract layout record for ${productionModule.moduleRoot}`);
    assert(layout.sourceRoot === productionModule.sourceRoot,
      `sourceRoot mismatch for ${productionModule.moduleRoot}`);
  }
}

function scriptCommands(script) {
  if (typeof script !== "string") return [];
  const commands = script.split(" && ").map(command => command.replace(/^node architecture\/tooling\/runtime\/command\.ts run /u, ""));
  const canonicalScript = commands.map(command => `node architecture/tooling/runtime/command.ts run ${command}`).join(" && ");
  return script === canonicalScript
    && commands.every(command => /^[a-z0-9][a-z0-9:.-]*$/u.test(command))
    ? commands
    : [];
}

function assertRequiredScript(packageJson, command) {
  assert(Object.hasOwn(REQUIRED_SCRIPT_DEFINITIONS, command)
    && packageJson.scripts?.[command] === REQUIRED_SCRIPT_DEFINITIONS[command],
    `${command} must use its closed command definition`);
}

function assertRequiredScriptDefinitions(packageJson) {
  for (const command of Object.keys(REQUIRED_SCRIPT_DEFINITIONS)) {
    assertRequiredScript(packageJson, command);
  }
}

function closedScriptCommands(packageJson, scriptName) {
  const commands = scriptCommands(packageJson.scripts?.[scriptName]);
  assert(JSON.stringify(commands) === JSON.stringify(ROOT_SCRIPT_COMMANDS[scriptName]),
    `${scriptName} must use its exact closed node architecture/tooling/runtime/command.ts run command chain`);
  for (const command of commands) assertRequiredScript(packageJson, command);
  return commands;
}

export function publicationBlockers(traceability) {
  const declared = traceability?.publicationBlockers;
  assert(Array.isArray(declared)
    && declared.every(id => typeof id === "string" && id.length > 0),
  `${TRACEABILITY_PATH} must declare publicationBlockers as an array of open-decision ids`);
  return declared;
}

export function validateFirstProductionPackageAdmission({
  productionArtifacts,
  admission,
  foundationConfig,
  packageJson,
  sourceDependencyPolicyPresent,
  productionArtifactSymlinks = [],
  productionPackageManifests = new Map(),
  publicationBlockerIds,
}) {
  assert(publicationBlockerIds instanceof Set,
    "publication blockers must be supplied as a set");
  assert(Array.isArray(productionArtifacts)
    && productionArtifacts.every(path => safeRepositoryPath(path)),
  "production artifacts must be portable repository-relative paths");
  assert(Array.isArray(productionArtifactSymlinks)
    && productionArtifactSymlinks.length === 0,
  `production artifacts must not be symlinks: ${productionArtifactSymlinks.join(", ")}`);
  const misplacedArtifacts = productionArtifactsOutsidePackages(productionArtifacts);
  assert(misplacedArtifacts.length === 0,
    `production artifacts must be below packages: ${misplacedArtifacts.join(", ")}`);
  const misplacedManifests = productionArtifacts.filter(path => (
    path.endsWith("/package.json") && !PACKAGE_MANIFEST.test(path)
  ));
  assert(misplacedManifests.length === 0,
    `production package manifests must be direct package roots: ${misplacedManifests.join(", ")}`);
  assert(packageJson.devDependencies?.[FOUNDATION_ADMISSION.package]
    === FOUNDATION_ADMISSION.version,
  `${FOUNDATION_ADMISSION.package} must remain pinned to ${FOUNDATION_ADMISSION.version}`);
  assertRequiredScriptDefinitions(packageJson);
  assert(packageJson.scripts?.["foundation:check"] === FOUNDATION_CHECK_SCRIPT,
    "foundation:check must use the closed Foundation command chain");
  assertRequiredScript(packageJson, "foundation:assert-dev-only");
  assertRequiredScript(packageJson, "foundation:assert-registry");
  const completeCommands = closedScriptCommands(packageJson, "check");
  const fastCommands = closedScriptCommands(packageJson, "check:fast");
  assert(completeCommands.includes("foundation:check"),
    "complete gate must execute the Foundation source-dependency capability");
  assert(fastCommands.includes("foundation:check"),
    "fast gate must execute the Foundation source-dependency capability");
  if (productionArtifacts.length === 0) {
    assert(admission?.status === "pre-production",
      "an empty production inventory must remain pre-production");
    return undefined;
  }

  assert(admission?.status === "source-admitted",
    "the first production package must declare source-admitted status");
  equalJson(admission.foundation, FOUNDATION_ADMISSION, "Foundation admission binding");

  const capability = foundationConfig?.capabilities?.[FOUNDATION_ADMISSION.capability];
  exactKeys(capability, ["configPath"], `${FOUNDATION_ADMISSION.capability} capability`);
  assert(capability.configPath === SOURCE_DEPENDENCY_POLICY_PATH,
    `${FOUNDATION_ADMISSION.capability} must use ${SOURCE_DEPENDENCY_POLICY_PATH}`);
  const qualityCapability = foundationConfig?.capabilities?.["quality.source-coverage"];
  assert(qualityCapability !== undefined, "quality.source-coverage capability is required");
  exactKeys(qualityCapability, ["configPath"], "quality.source-coverage capability");
  assert(qualityCapability.configPath === QUALITY_SOURCE_COVERAGE_PATH,
    `quality.source-coverage must use ${QUALITY_SOURCE_COVERAGE_PATH}`);
  const suppressionCapability =
    foundationConfig?.capabilities?.["quality.suppression-governance"];
  assert(suppressionCapability !== undefined,
    "quality.suppression-governance capability is required");
  exactKeys(suppressionCapability, ["configPath"], "quality.suppression-governance capability");
  assert(suppressionCapability.configPath === SUPPRESSION_GOVERNANCE_PATH,
    `quality.suppression-governance must use ${SUPPRESSION_GOVERNANCE_PATH}`);
  assert(sourceDependencyPolicyPresent,
    `first production package requires ${SOURCE_DEPENDENCY_POLICY_PATH}`);

  const manifestPaths = productionArtifacts.filter(path => PACKAGE_MANIFEST.test(path));
  assert(manifestPaths.length > 0,
    "first production package requires a package.json manifest");
  const packageRoots = new Set(manifestPaths.map(path => path.slice(0, -"/package.json".length)));
  const sourcePaths = productionArtifacts.filter(isProductionSourceArtifactPath);
  for (const packageRoot of packageRoots) {
    assert(sourcePaths.some(path => path.startsWith(`${packageRoot}/src/`)),
      `production package requires substantive source below ${packageRoot}/src`);
  }
  for (const artifact of productionArtifacts) {
    const [, packageName] = artifact.split("/");
    if (packageName !== undefined) {
      const packageRoot = `packages/${packageName}`;
      assert(packageRoots.has(packageRoot),
        `every production package root requires a manifest: ${packageRoot}/package.json`);
    }
  }
  assert(productionPackageManifests instanceof Map,
    "production package manifests must be supplied as a map");
  for (const manifestPath of manifestPaths) {
    const manifest = productionPackageManifests.get(manifestPath);
    assert(manifest !== undefined,
      `missing production package manifest: ${manifestPath}`);
    // ADR-0003 identity, extended by ADR-0023 and each leaf decision, holds regardless of open decisions.
    assert(ACCEPTED_PACKAGE_NAMES.has(manifest?.name),
      `${manifestPath} must use an accepted package identity`);
    const assemblyViolations = assemblyManifestViolations(manifest);
    assert(assemblyViolations.length === 0,
      `${manifestPath}: ${assemblyViolations.join("; ")}`);
    const leafViolations = leafManifestViolations(manifest);
    assert(leafViolations.length === 0,
      `${manifestPath}: ${leafViolations.join("; ")}`);
    // ADR-0017 blocks the publication surface only through the publication
    // blockers recorded in the traceability catalog.
    if (publicationBlockerIds.size > 0) {
      const blockers = [...publicationBlockerIds].sort().join(", ");
      assert(manifest.private === true,
        `${manifestPath} must remain private while publication is blocked: ${blockers}`);
      const publicationFields = PUBLICATION_FIELDS.filter(field => manifest?.[field] !== undefined);
      assert(publicationFields.length === 0,
        `${manifestPath} must not declare publication fields while publication is `
        + `blocked by ${blockers}: ${publicationFields.join(", ")}`);
    }
  }

  return capability.configPath;
}

export function validateFeatureModuleStandardProfile({
  profile,
  document,
  docsIndex,
  agentInstructions,
  packageJson,
}) {
  exactKeys(profile, ["schemaVersion", "authority", "scope", "adoption"], "profile");
  assert(profile.schemaVersion === 1, "schemaVersion must be 1");
  exactKeys(profile.authority, Object.keys(EXPECTED_AUTHORITY), "authority");
  equalJson(profile.authority, EXPECTED_AUTHORITY, "authority binding");

  const adoption = profile.adoption;
  exactKeys(adoption, [
    "status",
    "owner",
    "profileDocument",
    "decision",
    "applicationRoots",
    "excludedRoots",
    "abstractLayout",
    "extensions",
    "deviations",
    "enforcement",
    "admission",
    "conformance",
  ], "adoption");
  assert(adoption.status === "adopted", "adoption status must be adopted");
  assert(adoption.owner === "architecture", "adoption owner must be architecture");
  assert(adoption.profileDocument === "ARCH-FEATURE-MODULE-STANDARD",
    "profile document must be ARCH-FEATURE-MODULE-STANDARD");
  assert(adoption.decision === "ADR-0002", "decision must be ADR-0002");
  validateQualifiedTopology(profile);

  equalJson(adoption.extensions, EXPECTED_EXTENSIONS, "extensions");
  for (const extension of adoption.extensions) {
    exactKeys(extension, ["id", "authority"], `extension ${extension?.id ?? "<unknown>"}`);
    assert(/^[a-z][a-z0-9-]+$/u.test(extension.id), `invalid extension ID ${extension.id}`);
    assert(safeRepositoryPath(extension.authority),
      `${extension.id} has an unsafe authority path`);
  }

  assert(Array.isArray(adoption.deviations), "deviations must be an array");
  for (const deviation of adoption.deviations) {
    exactKeys(deviation, [
      "clause", "scope", "rationale", "owner", "decision", "reviewTrigger",
    ], `deviation ${deviation?.clause ?? "<unknown>"}`);
    for (const key of ["clause", "scope", "rationale", "owner", "decision", "reviewTrigger"]) {
      assert(typeof deviation[key] === "string" && deviation[key].length > 0,
        `deviation ${key} must be non-empty`);
    }
    assert(/^ADR-[0-9]{4}$/u.test(deviation.decision),
      "deviation decision must reference an ADR");
  }

  equalJson(adoption.enforcement, EXPECTED_ENFORCEMENT, "enforcement");
  assertRequiredScriptDefinitions(packageJson);
  const completeCommands = closedScriptCommands(packageJson, "check");
  const fastCommands = closedScriptCommands(packageJson, "check:fast");
  for (const gate of adoption.enforcement) {
    exactKeys(gate, ["command", "evidence"], `enforcement ${gate?.command ?? "<unknown>"}`);
    assertRequiredScript(packageJson, gate.command);
    assert(completeCommands.includes(gate.command),
      `complete gate must include ${gate.command}`);
  }
  assert(completeCommands.includes("architecture:feature-module-profile:test"),
    "complete gate must include profile tests");
  assertRequiredScript(packageJson, "architecture:feature-module-profile:test");
  assert(completeCommands.includes("governance:test tests/gm-cli-test/migrate.test.ts"),
    "complete gate must include governance tests");
  assertRequiredScript(packageJson, "governance:test tests/gm-cli-test/migrate.test.ts");
  assert(fastCommands.includes("architecture:feature-module-profile"),
    "fast gate must include profile binding");

  exactKeys(adoption.admission, ["status", "productionRoot", "foundation"], "admission");
  assert(["pre-production", "source-admitted"].includes(adoption.admission.status),
    "admission status must be pre-production or source-admitted");
  assert(adoption.admission.productionRoot === "packages",
    "admission production root must be packages");
  exactKeys(adoption.admission.foundation, Object.keys(FOUNDATION_ADMISSION),
    "Foundation admission binding");
  equalJson(adoption.admission.foundation, FOUNDATION_ADMISSION, "Foundation admission binding");

  exactKeys(adoption.conformance, ["structural", "runtime"], "conformance");
  for (const [claim, expectedEvidence] of [
    ["structural", EXPECTED_STRUCTURAL_EVIDENCE],
    ["runtime", EXPECTED_RUNTIME_EVIDENCE],
  ]) {
    const state = adoption.conformance[claim];
    exactKeys(state, ["status", "rationale", "requiredEvidence"], `${claim} conformance`);
    assert(CONFORMANCE_STATUSES[claim].includes(state.status),
      `${claim} conformance has an unsupported status: ${state.status}`);
    assert(typeof state.rationale === "string" && state.rationale.length > 0,
      `${claim} conformance rationale must be non-empty`);
    equalJson(state.requiredEvidence, expectedEvidence, `${claim} conformance evidence`);
  }
  assert(adoption.conformance.runtime.status !== "runtime-conformant"
    || adoption.conformance.structural.status === "structural-conformant",
  "runtime conformance requires structural conformance state");
  assert(adoption.conformance.structural.status !== "structural-conformant"
    || adoption.admission.status === "source-admitted",
  "structural conformance requires source-admitted status");

  const canonicalUrl = `https://github.com/${EXPECTED_AUTHORITY.repository}/blob/`
    + `eef92e7fd40f538b4e9ba03e01bbd4e2d23f12f2/${EXPECTED_AUTHORITY.path}`;
  for (const marker of [
    "id: ARCH-FEATURE-MODULE-STANDARD",
    "# Get Modular Feature Module Standard Profile",
    "## Scope mapping",
    "## Local extensions",
    "## Qualification states",
    EXPECTED_AUTHORITY.id,
    EXPECTED_AUTHORITY.sha256,
    canonicalUrl,
    "ADR-0002",
    "OD-001",
  ]) {
    assert(document.includes(marker), `profile document is missing marker: ${marker}`);
  }
  assert(docsIndex.includes("architecture/feature-module-standard.md"),
    "documentation index must route to the local profile");
  assert(agentInstructions.includes("docs/architecture/feature-module-standard.md"),
    "agent navigation must route to the local profile");

  return adoption.extensions.map(({ authority }) => authority);
}

export async function checkFeatureModuleStandardProfile(repositoryRoot = process.cwd()) {
  const [
    profileSource,
    document,
    docsIndex,
    agentInstructions,
    packageSource,
    foundationConfigSource,
    productionArtifacts,
    productionArtifactSymlinks,
  ] = await Promise.all([
    readFile(resolve(repositoryRoot, PROFILE_PATH), "utf8"),
    readFile(resolve(repositoryRoot, PROFILE_DOCUMENT_PATH), "utf8"),
    readFile(resolve(repositoryRoot, "docs/README.md"), "utf8"),
    readFile(resolve(repositoryRoot, "AGENTS.md"), "utf8"),
    readFile(resolve(repositoryRoot, "package.json"), "utf8"),
    readFile(resolve(repositoryRoot, "foundation.config.yaml"), "utf8"),
    productionArtifactPaths(repositoryRoot),
    productionArtifactSymlinkPaths(repositoryRoot),
  ]);
  const profile = JSON.parse(profileSource);
  const packageJson = JSON.parse(packageSource);
  const authorities = validateFeatureModuleStandardProfile({
    profile,
    document,
    docsIndex,
    agentInstructions,
    packageJson,
  });
  const policyPresent = await access(resolve(repositoryRoot, SOURCE_DEPENDENCY_POLICY_PATH))
    .then(() => true, error => {
      if (error?.code === "ENOENT") return false;
      throw error;
    });
  validateFirstProductionPackageAdmission({
    productionArtifacts,
    admission: profile.adoption.admission,
    foundationConfig: parse(foundationConfigSource),
    packageJson,
    sourceDependencyPolicyPresent: policyPresent,
    productionArtifactSymlinks,
    productionPackageManifests: new Map(await Promise.all(
      productionArtifacts
        .filter(path => PACKAGE_MANIFEST.test(path))
        .map(async path => {
          const source = await readFile(resolve(repositoryRoot, path), "utf8");
          try {
            return [path, JSON.parse(source)];
          } catch {
            throw new Error(`FEATURE_MODULE_PROFILE_INVALID: `
              + `package manifest is not valid JSON: ${path}`);
          }
        }),
    )),
    publicationBlockerIds: new Set(publicationBlockers(
      parse(await readFile(resolve(repositoryRoot, TRACEABILITY_PATH), "utf8")),
    )),
  });
  await Promise.all(authorities.map(authority => access(resolve(repositoryRoot, authority))));
  await checkQualityTopology(repositoryRoot);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await checkFeatureModuleStandardProfile();
  process.stdout.write("Get Modular Feature Module Standard v1 profile is valid.\n");
}
