import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parse } from "yaml";

import {
  PROFILE_DOCUMENT_PATH,
  PROFILE_PATH,
  QUALITY_SOURCE_COVERAGE_PATH,
  SOURCE_DEPENDENCY_POLICY_PATH,
  SUPPRESSION_GOVERNANCE_PATH,
  validateFeatureModuleStandardProfile,
  publicationBlockers,
  validateFirstProductionPackageAdmission,
} from "../architecture/checks/feature-module-standard-profile.mjs";
import { LEAF_PACKAGES, leafManifestPath, PUBLIC } from "../architecture/checks/leaf-packages.ts";
import {
  manifestCarrierViolations,
  packageIdentityViolations,
  packageManifestInventory,
  productionArtifactPaths,
  productionArtifactSymlinkPaths,
} from "../architecture/checks/production-artifacts.mjs";

const profile = JSON.parse(await readFile(PROFILE_PATH, "utf8"));
const document = await readFile(PROFILE_DOCUMENT_PATH, "utf8");
const docsIndex = await readFile("docs/README.md", "utf8");
const agentInstructions = await readFile("AGENTS.md", "utf8");
const packageJson = JSON.parse(await readFile("package.json", "utf8"));
const clone = value => structuredClone(value);
const foundationCapabilities = () => ({
  "architecture.source-dependencies": { configPath: SOURCE_DEPENDENCY_POLICY_PATH },
  "quality.source-coverage": { configPath: QUALITY_SOURCE_COVERAGE_PATH },
  "quality.suppression-governance": { configPath: SUPPRESSION_GOVERNANCE_PATH },
});
const coreManifest = new Map([
  ["packages/core/package.json", { name: "@get-modular/core", private: true }],
]);

function validate(overrides = {}) {
  return validateFeatureModuleStandardProfile({
    profile,
    document,
    docsIndex,
    agentInstructions,
    packageJson,
    ...overrides,
  });
}

test("accepts the checked-in Get Modular adoption profile", () => {
  assert.doesNotThrow(() => validate());
});

test("rejects the retired snake-case consumer profile schema", () => {
  const legacy = clone(profile);
  legacy.schema_version = legacy.schemaVersion;
  delete legacy.schemaVersion;
  assert.throws(() => validate({ profile: legacy }),
    /profile must contain exactly: schemaVersion, authority, scope, adoption/u);
});

test("exposes the qualified nested FMS v1 topology consumed by Foundation", () => {
  assert.deepEqual(
    {
      authority: [profile.authority.id, profile.authority.version],
      workspaceContainers: profile.scope.workspaceContainers,
      productionRoots: profile.scope.productionRoots,
      modules: profile.scope.productionModules.map(({ moduleRoot, sourceRoot }) => ({
        moduleRoot,
        sourceRoot,
        testRoot: profile.adoption.abstractLayout.modules.find(
          layout => layout.moduleRoot === moduleRoot && layout.sourceRoot === sourceRoot,
        )?.testRoot,
      })),
    },
    {
      authority: ["agent-teams.feature-module-standard", "v1"],
      workspaceContainers: ["packages"],
      productionRoots: [
        "packages/core/src", "packages/assembly/src", "packages/lifecycle-kernel/src", "packages/resources/src",
        "packages/conformance/src", "packages/observation/src", "packages/effect/src", "packages/cli/src",
      ],
      modules: [
        {
          moduleRoot: "packages/core",
          sourceRoot: "packages/core/src",
          testRoot: "packages/core/tests",
        },
        {
          moduleRoot: "packages/assembly",
          sourceRoot: "packages/assembly/src",
          testRoot: "packages/assembly/tests",
        },
        {
          moduleRoot: "packages/lifecycle-kernel",
          sourceRoot: "packages/lifecycle-kernel/src",
          testRoot: "packages/lifecycle-kernel/tests",
        },
        {
          moduleRoot: "packages/resources",
          sourceRoot: "packages/resources/src",
          testRoot: "packages/resources/tests",
        },
        {
          moduleRoot: "packages/conformance",
          sourceRoot: "packages/conformance/src",
          testRoot: "packages/conformance/tests",
        },
        {
          moduleRoot: "packages/observation",
          sourceRoot: "packages/observation/src",
          testRoot: "packages/observation/tests",
        },
        {
          moduleRoot: "packages/effect",
          sourceRoot: "packages/effect/src",
          testRoot: "packages/effect/tests",
        },
        {
          moduleRoot: "packages/cli",
          sourceRoot: "packages/cli/src",
          testRoot: "packages/cli/tests",
        },
      ],
    },
  );
});

test("rejects missing and duplicate governed module records", () => {
  const missingProduction = clone(profile);
  missingProduction.scope.productionModules.pop();
  assert.throws(() => validate({ profile: missingProduction }),
    /governed production module records does not match/u);

  const missingLayout = clone(profile);
  missingLayout.adoption.abstractLayout.modules.pop();
  assert.throws(() => validate({ profile: missingLayout }),
    /governed abstract layout records does not match/u);

  const duplicateProduction = clone(profile);
  duplicateProduction.scope.productionModules[1] =
    clone(duplicateProduction.scope.productionModules[0]);
  assert.throws(() => validate({ profile: duplicateProduction }),
    /productionModules must not contain duplicate id records/u);

  for (const key of ["moduleRoot", "sourceRoot", "testRoot"]) {
    const duplicateLayout = clone(profile);
    duplicateLayout.adoption.abstractLayout.modules[1][key] =
      duplicateLayout.adoption.abstractLayout.modules[0][key];
    assert.throws(() => validate({ profile: duplicateLayout }),
      new RegExp(`abstractLayout modules must not contain duplicate ${key} records`, "u"),
      key);
  }
});

test("rejects wildcard and mismatched module, source, and test roots", () => {
  const wildcard = clone(profile);
  wildcard.scope.productionModules[0].sourceRoot = "packages/*/src";
  assert.throws(() => validate({ profile: wildcard }),
    /explicit repository path without wildcards/u);

  for (const [key, value] of [
    ["moduleRoot", "packages/not-core"],
    ["sourceRoot", "packages/core/not-src"],
    ["testRoot", "packages/core/not-tests"],
  ]) {
    const mismatch = clone(profile);
    mismatch.adoption.abstractLayout.modules[0][key] = value;
    assert.throws(() => validate({ profile: mismatch }),
      /governed abstract layout records does not match/u,
      key);
  }
});

// Accepted source pins; the profile gate verifies the final published archive binding.
test("pins the accepted Foundation, FMS and Docs versions without age exclusions", async () => {
  const workspace = parse(await readFile("pnpm-workspace.yaml", "utf8"));
  assert.equal(packageJson.devDependencies["@agent-teams/engineering-foundation"], "4.4.0");
  assert.equal(packageJson.devDependencies["@agent-teams/docs-protocol"], "0.6.6");
  assert.equal(packageJson.devDependencies["@agent-teams/feature-module-standard"], "0.4.12");
  assert.equal(profile.adoption.admission.foundation.version, "4.4.0");
  assert.equal(workspace.minimumReleaseAge, 0);
  assert.equal(workspace.minimumReleaseAgeStrict, undefined);
  assert.equal(workspace.minimumReleaseAgeExclude, undefined);
});

// Synthetic Core-only scenarios retain the empty/pre-production guard coverage.
function versionAdmissionInput() {
  return {
    publicationBlockerIds: new Set(["OD-005"]),
    productionArtifacts: ["packages/core/package.json", "packages/core/src/index.ts"],
    productionPackageManifests: coreManifest,
    admission: clone(profile.adoption.admission),
    foundationConfig: {
      capabilities: foundationCapabilities(),
    },
    packageJson: clone(packageJson),
    sourceDependencyPolicyPresent: true,
  };
}

test("runtime policy test roster retains every reviewed test entry", () => {
  const entries = ["tests/tooling-node-policy.test.ts", "tests/npm-release.test.ts",
    "tests/npm-retained-core.test.ts", "tests/npm-custody-transport.test.ts",
    "tests/npm-custody-github.test.ts", "tests/npm-custody-zip.test.ts",
    "tests/npm-custody-report.test.ts", "tests/npm-release-custody.test.ts",
    "tests/npm-release-custody-mode.test.ts", "tests/m3-custody-recovery.test.ts",
    "tests/m3-custody-context.test.ts", "tests/m3-custody-semantics.test.ts",
    "tests/repository-runtime.test.ts", "tests/runtime-projection-custody.test.ts",
    "tests/m3-runtime-collection.test.ts", "tests/m3-structural-counters.test.ts", "tests/release-candidate.test.ts"];
  const replay = " && node architecture/tooling/release-candidate/run.ts check-pr";
  assert.equal(packageJson.scripts["runtime:policy:test"], `node --test ${entries.join(" ")}${replay}`);
  assert.doesNotThrow(() => validate());
  for (const missing of entries) {
    const changed = clone(packageJson);
    changed.scripts["runtime:policy:test"] = `node --test ${entries.filter(path => path !== missing).join(" ")}${replay}`;
    assert.throws(() => validate({ packageJson: changed }),
      /runtime:policy:test must use its closed command definition/u, missing);
  }
  const withoutReplay = clone(packageJson);
  withoutReplay.scripts["runtime:policy:test"] = `node --test ${entries.join(" ")}`;
  assert.throws(() => validate({ packageJson: withoutReplay }),
    /runtime:policy:test must use its closed command definition/u);
});

// Literal counterexamples must not follow the checker or an installed package's version.
const rejectedFoundationPins = [
  "0.21.0", "1.0.1", "1.1.0", "1.1.1", "1.2.0", "1.4.0", "1.4.1", "1.4.2", "1.5.0", "1.5.1", "1.6.1", "1.7.0", "1.7.1", "1.10.0",
  // Historical exact pins and all ranges remain rejected beside the current exact native pin.
  "1.7.2", "1.7.3", "1.7.4", "1.8.0", "1.9.0", "2.0.0", "2.0.1", "1.10.1", "1.10.2", "2.1.0",
  "^1.7.1", "~1.7.1", "^1.7.2", "~1.7.2", "^1.7.4", "~1.7.4", "^1.10.0", "~1.10.0", "^2.0.0", "~2.0.0", "^2.0.1", "~2.0.1",
  "2.1.1", "2.1.2", "^3.0.0", "~3.0.0", "^2.1.0", "~2.1.0", "^2.1.1", "~2.1.1",
  "3.0.0", "3.0.1", "3.1.0", "4.0.0", "4.2.3", "4.2.4", "^4.2.5", "~4.2.5",
  "4.2.5", "^4.4.0", "~4.4.0",
  "*", undefined,
];

test("accepts exactly Foundation 4.4.0 for source and empty pre-production guard inputs", () => {
  const input = versionAdmissionInput();
  input.packageJson.devDependencies["@agent-teams/engineering-foundation"] = "4.4.0";
  input.admission.foundation.version = "4.4.0";
  assert.equal(validateFirstProductionPackageAdmission(input), SOURCE_DEPENDENCY_POLICY_PATH);
  input.productionArtifacts = [];
  input.admission.status = "pre-production";
  assert.equal(validateFirstProductionPackageAdmission(input), undefined);
});

test("rejects stale, mismatched, ranged and missing Foundation manifest pins before admission", () => {
  for (const version of rejectedFoundationPins) {
    for (const empty of [false, true]) {
      const input = versionAdmissionInput();
      input.packageJson.devDependencies["@agent-teams/engineering-foundation"] = version;
      if (empty) {
        input.productionArtifacts = [];
        input.admission.status = "pre-production";
      }
      assert.throws(() => validateFirstProductionPackageAdmission(input),
        /@agent-teams\/engineering-foundation must remain pinned to 4\.4\.0/u,
        `manifest ${String(version)}, empty inventory ${empty}`);
    }
  }
});

test("rejects stale and mismatched profile bindings even with the correct manifest", () => {
  for (const version of rejectedFoundationPins) {
    const changed = clone(profile);
    changed.adoption.admission.foundation.version = version;
    assert.throws(() => validate({ profile: changed }), /Foundation admission binding does not match/u);
    const input = versionAdmissionInput();
    input.admission = changed.adoption.admission;
    assert.throws(() => validateFirstProductionPackageAdmission(input),
      /Foundation admission binding does not match/u);
  }
});

test("matching manifest and profile versions cannot replace the exact Foundation candidate", () => {
  for (const version of rejectedFoundationPins) {
    const input = versionAdmissionInput();
    input.packageJson.devDependencies["@agent-teams/engineering-foundation"] = version;
    input.admission.foundation.version = version;
    assert.throws(() => validateFirstProductionPackageAdmission(input),
      /@agent-teams\/engineering-foundation must remain pinned to 4\.4\.0/u);
    const changed = clone(profile);
    changed.adoption.admission = input.admission;
    assert.throws(() => validate({ profile: changed, packageJson: input.packageJson }),
      /Foundation admission binding does not match/u);
  }
});

test("admits current Core and Assembly only with the exact Foundation 4.4.0 binding", async () => {
  const manifests = new Map(await Promise.all([
    "packages/core/package.json", "packages/assembly/package.json",
  ].map(async path => [path, JSON.parse(await readFile(path, "utf8"))])));
  const input = {
    ...versionAdmissionInput(),
    publicationBlockerIds: new Set(),
    productionArtifacts: [
      ...manifests.keys(),
      "packages/core/src/index.ts", "packages/assembly/src/index.ts",
      "packages/assembly/src/composition/root.ts",
      "packages/assembly/src/features/construction/types.ts",
      "packages/assembly/src/features/construction/factory.ts",
    ],
    productionPackageManifests: manifests,
  };
  assert.deepEqual(manifests.get("packages/core/package.json").dependencies ?? {}, {});
  assert.deepEqual(manifests.get("packages/assembly/package.json").dependencies,
    { "@get-modular/core": "workspace:*" });
  assert.equal(validateFirstProductionPackageAdmission(input), SOURCE_DEPENDENCY_POLICY_PATH);
  for (const version of rejectedFoundationPins) {
    for (const binding of ["manifest", "profile", "both"]) {
      const changed = clone(input);
      if (binding !== "profile") {
        changed.packageJson.devDependencies["@agent-teams/engineering-foundation"] = version;
      }
      if (binding !== "manifest") changed.admission.foundation.version = version;
      assert.throws(() => validateFirstProductionPackageAdmission(changed),
        binding === "profile" ? /Foundation admission binding does not match/u
          : /@agent-teams\/engineering-foundation must remain pinned to 4\.4\.0/u,
        `Core+Assembly ${binding} ${String(version)}`);
    }
  }
});

test("rejects central identity and digest drift", () => {
  for (const [key, value] of [
    ["version", "v2"],
    ["repository", "agent-teams-ai/other"],
    ["gitBlob", "0".repeat(40)],
    ["sha256", "0".repeat(64)],
  ]) {
    const changed = clone(profile);
    changed.authority[key] = value;
    assert.throws(() => validate({ profile: changed }), /authority binding does not match/u);
  }
});

test("rejects silent scope and extension-authority drift", () => {
  const changedScope = clone(profile);
  changedScope.scope.productionRoots = ["src"];
  assert.throws(() => validate({ profile: changedScope }), /scope production roots does not match/u);

  const changedAuthority = clone(profile);
  changedAuthority.adoption.extensions[0].authority = "../outside.md";
  assert.throws(() => validate({ profile: changedAuthority }), /extensions does not match/u);
});

test("accepts ordered conformance states and rejects unsupported status values", () => {
  const premature = clone(profile);
  premature.adoption.admission.status = "pre-production";
  premature.adoption.conformance.structural.status = "structural-conformant";
  assert.throws(() => validate({ profile: premature }), /requires source-admitted status/u);

  const structural = clone(profile);
  structural.adoption.admission.status = "source-admitted";
  structural.adoption.conformance.structural.status = "structural-conformant";
  assert.doesNotThrow(() => validate({ profile: structural }));

  const runtime = clone(structural);
  runtime.adoption.conformance.runtime.status = "runtime-conformant";
  assert.doesNotThrow(() => validate({ profile: runtime }));

  for (const claim of ["structural", "runtime"]) {
    const invalid = clone(profile);
    invalid.adoption.conformance[claim].status = "promoted-without-evidence";
    assert.throws(() => validate({ profile: invalid }),
      new RegExp(`${claim} conformance has an unsupported status`, "u"));
  }

  const missingEvidence = clone(profile);
  missingEvidence.adoption.conformance.structural.requiredEvidence.pop();
  assert.throws(() => validate({ profile: missingEvidence }),
    /structural conformance evidence does not match/u);
});

test("keeps source admission distinct from structural and runtime conformance", () => {
  const changed = clone(profile);
  changed.adoption.admission.status = "source-admitted";
  assert.doesNotThrow(() => validate({ profile: changed }));
  assert.equal(changed.adoption.conformance.structural.status, "not-claimed");
  assert.equal(changed.adoption.conformance.runtime.status, "not-claimed");

  changed.adoption.admission.foundation.command = "node -e 'process.exit(0)'";
  assert.throws(() => validate({ profile: changed }), /Foundation admission binding/u);
});

test("requires explicit owned deviation records", () => {
  const changed = clone(profile);
  changed.adoption.deviations.push({
    clause: "universal-feature-ownership",
    scope: "packages/example",
    rationale: "",
    owner: "architecture",
    decision: "ADR-0003",
    reviewTrigger: "first production module",
  });
  assert.throws(() => validate({ profile: changed }), /deviation rationale must be non-empty/u);

  changed.adoption.deviations[0].rationale = "Temporary migration boundary";
  changed.adoption.deviations[0].decision = "issue-3";
  assert.throws(() => validate({ profile: changed }), /must reference an ADR/u);
});

test("requires profile enforcement in complete and fast gates", () => {
  const missingComplete = clone(packageJson);
  missingComplete.scripts.check = missingComplete.scripts.check.replace(
    " && node architecture/tooling/runtime/command.ts run architecture:feature-module-profile",
    "",
  );
  assert.throws(() => validate({ packageJson: missingComplete }),
    /check must use its exact closed node architecture\/tooling\/runtime\/command\.ts run command chain/u);

  const missingFast = clone(packageJson);
  missingFast.scripts["check:fast"] = "node architecture/tooling/runtime/command.ts run foundation:check && node architecture/tooling/runtime/command.ts run docs:check";
  assert.throws(() => validate({ packageJson: missingFast }),
    /check:fast must use its exact closed node architecture\/tooling\/runtime\/command\.ts run command chain/u);

  for (const scriptName of ["check", "check:fast"]) {
    for (const prefix of [": # && ", ":; ", ": || ", ": | ", ":\n"]) {
      const bypass = clone(packageJson);
      bypass.scripts[scriptName] = `${prefix}${bypass.scripts[scriptName]}`;
      assert.throws(() => validate({ packageJson: bypass }),
        /must use its exact closed node architecture\/tooling\/runtime\/command\.ts run command chain/u);
    }
    const commands = packageJson.scripts[scriptName].split(" && ");
    for (const removed of commands) {
      const incomplete = clone(packageJson);
      incomplete.scripts[scriptName] = commands
        .filter(command => command !== removed)
        .join(" && ");
      assert.throws(() => validate({ packageJson: incomplete }),
        /must use its exact closed node architecture\/tooling\/runtime\/command\.ts run command chain/u);
    }
  }

  for (const scriptName of [
    "core:build",
    "core:typecheck",
    "core:typecheck:prepared",
    "core:test",
    "assembly:build",
    "assembly:typecheck",
    "assembly:test",
    "architecture:feature-module-profile",
    "architecture:feature-module-profile:test",
    "contracts:check",
    "contracts:test",
    "docs:check",
    "docs:protocol:check",
    "docs:quality",
    "foundation:check",
    "foundation:assert-dev-only",
    "foundation:assert-registry",
    "quality:coverage:scope",
    "prequality:coverage:scope",
    "lint:typed",
    "prelint:typed",
    "governance:check",
    "governance:test",
    "qualification:resource-profile",
    "qualification:v1-diagnostics-protocol",
    "qualification:v1-graph-semantics",
    "qualification:self-composition-templates",
    "runtime:preflight",
    "precheck:changed",
    "lockfile:peers:check",
    "runtime:policy:typecheck",
    "runtime:policy:test",
  ]) {
    const noOp = clone(packageJson);
    noOp.scripts[scriptName] = ":";
    assert.throws(() => validate({ packageJson: noOp }),
      new RegExp(`${scriptName} must use its closed command definition`, "u"));
  }

  const withoutScopeMigration = clone(packageJson);
  withoutScopeMigration.scripts["governance:test"] = withoutScopeMigration.scripts["governance:test"]
    .replace(" tests/codemods/scope-migration.test.ts", "");
  assert.throws(() => validate({ packageJson: withoutScopeMigration }),
    /governance:test must use its closed command definition/u);

  const withoutPrivatePackageBuilder = clone(packageJson);
  withoutPrivatePackageBuilder.scripts["governance:test"] = withoutPrivatePackageBuilder.scripts["governance:test"]
    .replace(" tests/gm-cli-test/private-package-builder.test.ts", "");
  assert.notEqual(withoutPrivatePackageBuilder.scripts["governance:test"], packageJson.scripts["governance:test"]);
  assert.throws(() => validate({ packageJson: withoutPrivatePackageBuilder }),
    /governance:test must use its closed command definition/u);

  for (const installedGate of [
    "lockfile:peers:check", "runtime:policy:typecheck", "runtime:policy:test",
  ]) {
    for (const scriptName of ["runtime:preflight", "precheck:changed"]) {
      const nested = clone(packageJson);
      nested.scripts[scriptName] += ` && node architecture/tooling/runtime/command.ts run ${installedGate}`;
      assert.throws(() => validate({ packageJson: nested }),
        new RegExp(`${scriptName} must use its closed command definition`, "u"));
    }
  }

  for (const scriptName of ["check", "check:fast"]) {
    const commands = packageJson.scripts[scriptName].split(" && ");
    assert.deepEqual(commands.slice(0, 4), [
      "node architecture/tooling/runtime/command.ts run runtime:preflight", "node architecture/tooling/runtime/command.ts run lockfile:peers:check",
      "node architecture/tooling/runtime/command.ts run runtime:policy:typecheck", "node architecture/tooling/runtime/command.ts run runtime:policy:test",
    ]);
    for (const index of [1, 2, 3]) {
      const reordered = clone(packageJson);
      const candidate = [...commands];
      [candidate[0], candidate[index]] = [candidate[index], candidate[0]];
      reordered.scripts[scriptName] = candidate.join(" && ");
      assert.throws(() => validate({ packageJson: reordered }),
        /must use its exact closed node architecture\/tooling\/runtime\/command\.ts run command chain/u);
    }
    const testsBeforeCompiler = clone(packageJson);
    [commands[2], commands[3]] = [commands[3], commands[2]];
    testsBeforeCompiler.scripts[scriptName] = commands.join(" && ");
    assert.throws(() => validate({ packageJson: testsBeforeCompiler }),
      /must use its exact closed node architecture\/tooling\/runtime\/command\.ts run command chain/u);
  }
});

test("docs quality ignores nested workspace node_modules, not only the root tree", async () => {
  const markdownlint = JSON.parse(await readFile(".markdownlint-cli2.jsonc", "utf8"));
  assert.deepEqual(markdownlint.globs, ["**/*.md", "!**/node_modules/**"]);
  const cspell = JSON.parse(await readFile(".cspell.json", "utf8"));
  assert.ok(cspell.ignorePaths.includes("**/node_modules/**"));
});

test("rejects Foundation before generation and redundant aggregate preparation", () => {
  for (const scriptName of ["check", "check:fast"]) {
    const reordered = clone(packageJson);
    const commands = reordered.scripts[scriptName].split(" && ");
    const preparation = scriptName === "check" ? "governance:check" : "assembly:build";
    const build = commands.indexOf(`node architecture/tooling/runtime/command.ts run ${preparation}`);
    assert.notEqual(build, -1);
    const foundation = commands.indexOf("node architecture/tooling/runtime/command.ts run foundation:check");
    [commands[build], commands[foundation]] = [commands[foundation], commands[build]];
    reordered.scripts[scriptName] = commands.join(" && ");
    assert.throws(() => validate({ packageJson: reordered }),
      /must use its exact closed node architecture\/tooling\/runtime\/command\.ts run command chain/u);
    const redundant = clone(packageJson);
    redundant.scripts[scriptName] = redundant.scripts[scriptName].replace(
      "node architecture/tooling/runtime/command.ts run core:typecheck:prepared", "node architecture/tooling/runtime/command.ts run core:typecheck",
    );
    assert.throws(() => validate({ packageJson: redundant }),
      /must use its exact closed node architecture\/tooling\/runtime\/command\.ts run command chain/u);
  }
});

test("keeps the profile reachable for humans and agents", () => {
  assert.throws(() => validate({
    docsIndex: docsIndex.replace("architecture/feature-module-standard.md", "architecture/other.md"),
  }), /documentation index must route/u);
  const withoutAgentRoute = agentInstructions.replaceAll(
    "docs/architecture/feature-module-standard.md", "docs/architecture/other.md",
  );
  assert.equal(withoutAgentRoute.includes("docs/architecture/feature-module-standard.md"), false);
  assert.throws(() => validate({ agentInstructions: withoutAgentRoute }), /agent navigation must route/u);
});

test("keeps an empty pre-production repository honestly not-claimed", () => {
  assert.equal(validateFirstProductionPackageAdmission({
    publicationBlockerIds: new Set(["OD-005"]),
    productionArtifacts: [],
    admission: { ...profile.adoption.admission, status: "pre-production" },
    foundationConfig: { schemaVersion: 1 },
    packageJson,
    sourceDependencyPolicyPresent: false,
  }), undefined);

  for (const scriptName of [
    "foundation:check",
    "foundation:assert-dev-only",
    "foundation:assert-registry",
  ]) {
    const noOp = clone(packageJson);
    noOp.scripts[scriptName] = ":";
    assert.throws(() => validateFirstProductionPackageAdmission({
      publicationBlockerIds: new Set(["OD-005"]),
      productionArtifacts: [],
      admission: profile.adoption.admission,
      foundationConfig: { schemaVersion: 1 },
      packageJson: noOp,
      sourceDependencyPolicyPresent: false,
    }), /closed/u);
  }
});

test("first production package requires the Foundation source-dependency gate", () => {
  const input = {
    publicationBlockerIds: new Set(["OD-005"]),
    productionArtifacts: ["packages/core/src/index.ts"],
    admission: {
      ...profile.adoption.admission,
      status: "source-admitted",
    },
    foundationConfig: { schemaVersion: 1 },
    packageJson,
    sourceDependencyPolicyPresent: false,
  };
  assert.throws(() => validateFirstProductionPackageAdmission(input),
    /architecture\.source-dependencies capability/u);

  for (const path of [
    "/packages/core/src/index.ts",
    "packages\\core\\src\\index.ts",
    "C:/packages/core/src/index.ts",
    "packages//core/src/index.ts",
    "packages/./core/src/index.ts",
    "packages/core/../core/src/index.ts",
    "packages/core:/src/index.ts",
    "packages/core./src/index.ts",
    "packages/con/src/index.ts",
    "packages/core /src/index.ts",
    "packages/core/src/index\n.ts",
    "packages/COM¹/src/index.ts",
    "packages/LPT².txt/src/index.ts",
    "packages/core\u007f/src/index.ts",
    "packages/core\u0085/src/index.ts",
    "packages/core\u200e/src/index.ts",
    "packages/core\u202e/src/index.ts",
    "packages/core\u2066/src/index.ts",
    "packages/core\u2069/src/index.ts",
    "packages/CONIN$/src/index.ts",
    "packages/CONOUT$/src/index.ts",
  ]) {
    assert.throws(() => validateFirstProductionPackageAdmission({
      ...input,
      productionArtifacts: [path],
    }), /portable repository-relative paths/u);
  }

  const configured = clone(input);
  configured.foundationConfig.capabilities = foundationCapabilities();
  assert.throws(() => validateFirstProductionPackageAdmission(configured),
    /first production package requires/u);

  configured.sourceDependencyPolicyPresent = true;
  configured.productionArtifacts = ["packages/core/package.json"];
  configured.productionPackageManifests = coreManifest;
  assert.throws(() => validateFirstProductionPackageAdmission(configured),
    /requires substantive source below packages\/core\/src/u);
  configured.productionArtifacts = ["packages/core/package.json", "packages/core/README.md"];
  assert.throws(() => validateFirstProductionPackageAdmission(configured),
    /requires substantive source below packages\/core\/src/u);
  for (const extension of ["cjsx", "mjsx", "ctsx", "mtsx"]) {
    configured.productionArtifacts = [
      "packages/core/package.json",
      `packages/core/src/not-source.${extension}`,
    ];
    assert.throws(() => validateFirstProductionPackageAdmission(configured),
      /requires substantive source below packages\/core\/src/u);
  }
  configured.productionArtifacts = [
    "packages/core/package.json",
    "packages/core/tests/smoke.test.ts",
  ];
  assert.throws(() => validateFirstProductionPackageAdmission(configured),
    /requires substantive source below packages\/core\/src/u);
  configured.productionArtifacts = [
    "packages/core/package.json",
    "packages/core/src/index.ts",
    "packages/conformance/package.json",
  ];
  configured.productionPackageManifests = new Map([
    ...coreManifest,
    ["packages/conformance/package.json", {
      name: "@get-modular/conformance",
      private: true,
    }],
  ]);
  assert.throws(() => validateFirstProductionPackageAdmission(configured),
    /requires substantive source below packages\/conformance\/src/u);

  configured.productionArtifacts = ["packages/core/package.json", "packages/core/src/index.ts"];
  configured.productionPackageManifests = coreManifest;
  assert.equal(
    validateFirstProductionPackageAdmission(configured),
    SOURCE_DEPENDENCY_POLICY_PATH,
  );

  const missingFastGate = clone(configured);
  missingFastGate.packageJson.scripts["check:fast"] = "node architecture/tooling/runtime/command.ts run docs:check";
  assert.throws(() => validateFirstProductionPackageAdmission(missingFastGate),
    /check:fast must use its exact closed node architecture\/tooling\/runtime\/command\.ts run command chain/u);
});

test("first production package cannot use a no-op Foundation alias", () => {
  const packageWithNoOp = clone(packageJson);
  packageWithNoOp.scripts["foundation:check"] = "node -e 'process.exit(0)'";
  assert.throws(() => validateFirstProductionPackageAdmission({
    publicationBlockerIds: new Set(["OD-005"]),
    productionArtifacts: ["packages/core/package.json", "packages/core/src/index.ts"],
    admission: { ...profile.adoption.admission, status: "source-admitted" },
    foundationConfig: {
      capabilities: foundationCapabilities(),
    },
    packageJson: packageWithNoOp,
    sourceDependencyPolicyPresent: true,
    productionPackageManifests: coreManifest,
  }), /foundation:check must use its closed command definition/u);

  const commented = clone(packageJson);
  commented.scripts["foundation:check"] = ": # && node architecture/tooling/runtime/command.ts tool agent-teams-foundation check";
  assert.throws(() => validateFirstProductionPackageAdmission({
    publicationBlockerIds: new Set(["OD-005"]),
    productionArtifacts: ["packages/core/package.json", "packages/core/src/index.ts"],
    admission: { ...profile.adoption.admission, status: "source-admitted" },
    foundationConfig: {
      capabilities: foundationCapabilities(),
    },
    packageJson: commented,
    sourceDependencyPolicyPresent: true,
    productionPackageManifests: coreManifest,
  }), /foundation:check must use its closed command definition/u);

  for (const scriptName of ["foundation:assert-dev-only", "foundation:assert-registry"]) {
    const noOp = clone(packageJson);
    noOp.scripts[scriptName] = ":";
    assert.throws(() => validateFirstProductionPackageAdmission({
      publicationBlockerIds: new Set(["OD-005"]),
      productionArtifacts: ["packages/core/package.json", "packages/core/src/index.ts"],
      admission: { ...profile.adoption.admission, status: "source-admitted" },
      foundationConfig: {
        capabilities: foundationCapabilities(),
      },
      packageJson: noOp,
      sourceDependencyPolicyPresent: true,
      productionPackageManifests: coreManifest,
    }), new RegExp(`${scriptName} must use its closed command definition`, "u"));
  }
});

test("rejects unknown package identities even with no active publication blockers", () => {
  assert.throws(() => validateFirstProductionPackageAdmission({
    publicationBlockerIds: new Set(["OD-005"]),
    productionArtifacts: ["packages/rogue/package.json", "packages/rogue/src/index.ts"],
    productionPackageManifests: new Map([
      ["packages/rogue/package.json", { name: "@example/rogue", private: true }],
    ]),
    admission: { ...profile.adoption.admission, status: "source-admitted" },
    foundationConfig: {
      capabilities: foundationCapabilities(),
    },
    packageJson,
    sourceDependencyPolicyPresent: true,
  }), /must use an accepted package identity/u);
});

test("rejects publication fields on an otherwise accepted private package", () => {
  assert.throws(() => validateFirstProductionPackageAdmission({
    publicationBlockerIds: new Set(["OD-005"]),
    productionArtifacts: ["packages/core/package.json", "packages/core/src/index.ts"],
    productionPackageManifests: new Map([
      ["packages/core/package.json", {
        name: "@get-modular/core", private: true, exports: { ".": "./src/index.js" },
      }],
    ]),
    admission: { ...profile.adoption.admission, status: "source-admitted" },
    foundationConfig: {
      capabilities: foundationCapabilities(),
    },
    packageJson,
    sourceDependencyPolicyPresent: true,
  }), /must not declare publication fields/u);
});

test("rejects an unmanifested or nested production package root", () => {
  const baseInput = {
    publicationBlockerIds: new Set(["OD-005"]),
    admission: { ...profile.adoption.admission, status: "source-admitted" },
    foundationConfig: {
      capabilities: foundationCapabilities(),
    },
    packageJson,
    sourceDependencyPolicyPresent: true,
    productionPackageManifests: coreManifest,
  };
  assert.throws(() => validateFirstProductionPackageAdmission({
    ...baseInput,
    productionArtifacts: ["packages/core/package.json", "packages/core/src/index.ts", "packages/other/src/index.ts"],
  }), /every production package root requires a manifest/u);
  assert.throws(() => validateFirstProductionPackageAdmission({
    ...baseInput,
    productionArtifacts: ["packages/group/core/package.json", "packages/group/core/src/index.ts"],
    productionPackageManifests: new Map([
      ["packages/group/core/package.json", { name: "@get-modular/core", private: true }],
    ]),
  }), /production package manifests must be direct package roots/u);
});

test("first production package rejects a package symlink", () => {
  assert.throws(() => validateFirstProductionPackageAdmission({
    publicationBlockerIds: new Set(["OD-005"]),
    productionArtifacts: ["packages/core/linked"],
    productionArtifactSymlinks: ["packages/core/linked"],
    admission: { ...profile.adoption.admission, status: "source-admitted" },
    foundationConfig: { schemaVersion: 1 },
    packageJson,
    sourceDependencyPolicyPresent: true,
  }), /must not be symlinks/u);
});

test("production source outside packages cannot bypass first-package admission", () => {
  assert.throws(() => validateFirstProductionPackageAdmission({
    publicationBlockerIds: new Set(["OD-005"]),
    productionArtifacts: ["src/compiler.ts"],
    admission: { ...profile.adoption.admission, status: "source-admitted" },
    foundationConfig: { schemaVersion: 1 },
    packageJson,
    sourceDependencyPolicyPresent: false,
  }), /production artifacts must be below packages: src\/compiler\.ts/u);
});

test("production artifact discovery is repository-wide and deterministic",
  async () => {
    const fixture = await mkdtemp(join(tmpdir(), "get-modular-profile-"));
    try {
      await writeFile(join(fixture, "package.json"), "{\"private\":true}\n");
      assert.deepEqual(await productionArtifactPaths(fixture), []);
      await mkdir(join(fixture, "packages", "core", "src"), { recursive: true });
      await writeFile(join(fixture, "packages", "core", "package.json"), "{}\n");
      await writeFile(join(fixture, "packages", "core", "src", "index.ts"), "export {};\n");
      await writeFile(join(fixture, "packages", "core", "src", "not-source.mtsx"), "ignored\n");
      await mkdir(join(fixture, "src"));
      await writeFile(join(fixture, "src", "compiler.ts"), "export {};\n");
      assert.deepEqual(await productionArtifactPaths(fixture), [
        "packages/core/package.json",
        "packages/core/src/index.ts",
        "src/compiler.ts",
      ]);
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
});

test("production package symlink discovery does not follow targets", async () => {
  const fixture = await mkdtemp(join(tmpdir(), "get-modular-profile-symlink-"));
  try {
    await writeFile(join(fixture, "package.json"), "{\"private\":true}\n");
    await mkdir(join(fixture, "packages", "core"), { recursive: true });
    await mkdir(join(fixture, "docs", "target"), { recursive: true });
    await writeFile(join(fixture, "docs", "target", "index.ts"), "export {};\n");
    await symlink("../../docs/target", join(fixture, "packages", "core", "linked"), "dir");
    assert.deepEqual(await productionArtifactSymlinkPaths(fixture), ["packages/core/linked"]);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("admits the accepted export map once no publication blocker remains", () => {
  const publicManifest = new Map([
    ["packages/core/package.json", {
      name: "@get-modular/core",
      type: "module",
      exports: {
        ".": {
          import: { types: "./dist/index.d.ts", default: "./dist/index.js" },
          default: "./dist/index.js",
        },
      },
    }],
  ]);
  const input = {
    productionArtifacts: ["packages/core/package.json", "packages/core/src/index.ts"],
    productionPackageManifests: publicManifest,
    admission: { ...profile.adoption.admission, status: "source-admitted" },
    foundationConfig: {
      schemaVersion: 1,
      capabilities: foundationCapabilities(),
    },
    packageJson,
    sourceDependencyPolicyPresent: true,
  };

  assert.equal(
    validateFirstProductionPackageAdmission({ ...input, publicationBlockerIds: new Set() }),
    SOURCE_DEPENDENCY_POLICY_PATH,
  );

  assert.throws(() => validateFirstProductionPackageAdmission({
    ...input,
    publicationBlockerIds: new Set(["OD-005"]),
  }), /must remain private while publication is blocked: OD-005/u);

  assert.throws(() => validateFirstProductionPackageAdmission({
    ...input,
    productionPackageManifests: new Map([
      ["packages/core/package.json", { name: "@evil/thing", private: true }],
    ]),
    publicationBlockerIds: new Set(),
  }), /must use an accepted package identity/u);

  assert.throws(() => validateFirstProductionPackageAdmission({ ...input }),
    /publication blockers must be supplied as a set/u);
});

test("publication blockers come from the traceability catalog", () => {
  assert.deepEqual(publicationBlockers({ publicationBlockers: [] }), []);
  assert.deepEqual(publicationBlockers({ publicationBlockers: ["OD-005"] }), ["OD-005"]);
  for (const traceability of [
    {},
    { publicationBlockers: null },
    { publicationBlockers: "OD-005" },
    { publicationBlockers: [""] },
    { publicationBlockers: [5] },
  ]) {
    assert.throws(() => publicationBlockers(traceability),
      /must declare publicationBlockers as an array of open-decision ids/u);
  }
});

test("requires the Assembly gates in dependency order in both root commands", () => {
  const required = ["node architecture/tooling/runtime/command.ts run assembly:build", "node architecture/tooling/runtime/command.ts run assembly:typecheck", "node architecture/tooling/runtime/command.ts run assembly:test"];
  for (const scriptName of ["check", "check:fast"]) {
    const commands = packageJson.scripts[scriptName].split(" && ");
    assert.deepEqual(commands.filter(command => required.includes(command)), required);
    for (const removed of required) {
      const changed = clone(packageJson);
      changed.scripts[scriptName] = commands.filter(command => command !== removed).join(" && ");
      assert.throws(() => validate({ packageJson: changed }),
        /must use its exact closed node architecture\/tooling\/runtime\/command\.ts run command chain/u);
    }
    const reordered = clone(packageJson);
    const build = commands.indexOf(required[0]);
    const typecheck = commands.indexOf(required[1]);
    [commands[build], commands[typecheck]] = [commands[typecheck], commands[build]];
    reordered.scripts[scriptName] = commands.join(" && ");
    assert.throws(() => validate({ packageJson: reordered }),
      /must use its exact closed node architecture\/tooling\/runtime\/command\.ts run command chain/u);
  }
});

test("ADR-0023 and ADR-0025 admit historical private and canonical public Assembly shapes", async () => {
  const manifestPath = "packages/assembly/package.json";
  const manifest = {
    name: "@get-modular/assembly",
    version: "0.1.0",
    private: true,
    type: "module",
    dependencies: { "@get-modular/core": "workspace:*" },
  };
  const input = {
    publicationBlockerIds: new Set(),
    productionArtifacts: [
      "packages/core/package.json", "packages/core/src/index.ts",
      manifestPath, "packages/assembly/src/index.ts",
      "packages/assembly/src/composition/root.ts",
      "packages/assembly/src/features/construction/types.ts",
      "packages/assembly/src/features/construction/factory.ts",
    ],
    productionPackageManifests: new Map([...coreManifest, [manifestPath, manifest]]),
    admission: { ...profile.adoption.admission, status: "source-admitted" },
    foundationConfig: {
      capabilities: foundationCapabilities(),
    },
    packageJson,
    sourceDependencyPolicyPresent: true,
  };
  const inventory = async (value, path = manifestPath) => packageManifestInventory([path], {
    readPackageManifest: async () => value,
  });
  const publicManifest = {
    ...manifest,
    publishConfig: { access: "public", registry: "https://registry.npmjs.org/" },
    repository: { type: "git", url: "git+https://github.com/agent-teams-ai/get-modular.git",
      directory: "packages/assembly" },
  };
  delete publicManifest.private;
  // These profile/carrier checks establish shape only. Captured-reader authority
  // authentication remains covered by assembly-admission.test.mjs.
  for (const admitted of [manifest, publicManifest]) {
    assert.equal(validateFirstProductionPackageAdmission({ ...input,
      productionPackageManifests: new Map([...coreManifest, [manifestPath, admitted]]),
    }), SOURCE_DEPENDENCY_POLICY_PATH);
    assert.deepEqual(packageIdentityViolations(await inventory(admitted)), []);
    assert.deepEqual(manifestCarrierViolations(await inventory(admitted)), []);
  }

  for (const [change, message] of [
    ...[false, null, undefined, "true"].map(value => [{ private: value }, /must omit private/u]),
    ...[undefined, null, {}, { access: "restricted", registry: "https://registry.npmjs.org/" },
      { access: "public", registry: "https://example.com/" },
      { ...publicManifest.publishConfig, tag: "latest" }]
      .map(value => [{ publishConfig: value }, /requires exact publishConfig/u]),
    ...[undefined, null, {}, { ...publicManifest.repository, directory: "packages/other" }]
      .map(value => [{ repository: value }, /requires exact repository/u]),
  ]) {
    const changed = { ...publicManifest, ...change };
    assert.throws(() => validateFirstProductionPackageAdmission({ ...input,
      productionPackageManifests: new Map([...coreManifest, [manifestPath, changed]]),
    }), message);
    const violations = manifestCarrierViolations(await inventory(changed));
    assert.equal(violations.length, 1);
    assert.match(violations[0].scripts.join("\n"), message);
  }

  // Shape validation does not confer the separately authenticated successor authority.
  for (const version of ["0.2.0", "0.3.0", "0.4.0", "0.5.0", "0.6.0", "0.7.0", "0.7.1", "0.8.0", "0.8.1", "0.9.0", "0.10.0"]) {
    assert.deepEqual(manifestCarrierViolations(await inventory({ ...publicManifest, version })), []);
    const privateNext = manifestCarrierViolations(await inventory({ ...manifest, version }));
    assert.equal(privateNext.length, 1);
    assert.match(privateNext[0].scripts.join("\n"), /version requires historical/u);
  }

  for (const [change, message] of [
    ...["0.7.2", "0.8.0-rc.0", "0.08.0", "0.8.01", "1.0.0"].map(version =>
      [{ version }, /version requires historical/u]),
    [{ dependencies: {} }, /dependencies must contain only/u],
    [{ dependencies: { "@get-modular/core": "^0.1.0" } }, /dependencies must contain only/u],
    [{ dependencies: { ...manifest.dependencies, "@example/extra": "1.0.0" } },
      /dependencies must contain only/u],
    [{ devDependencies: { typescript: "catalog:" } }, /devDependencies must be absent or empty/u],
    [{ optionalDependencies: { "@example/extra": "1.0.0" } },
      /optionalDependencies must be absent or empty/u],
    [{ peerDependencies: { "@get-modular/core": "*" } },
      /peerDependencies must be absent or empty/u],
  ]) {
    for (const admitted of [manifest, publicManifest]) {
      const changed = { ...admitted, ...change };
      assert.throws(() => validateFirstProductionPackageAdmission({
        ...input,
        productionPackageManifests: new Map([...coreManifest, [manifestPath, changed]]),
      }), message);
      const violations = manifestCarrierViolations(await inventory(changed));
      assert.equal(violations.length, 1);
      assert.match(violations[0].scripts.join("\n"), message);
    }
  }

  const unknown = { ...manifest, name: "@get-modular/arbitrary" };
  assert.deepEqual(packageIdentityViolations(await inventory(unknown)), [manifestPath]);
  const nested = "packages/assembly/nested/package.json";
  assert.deepEqual(packageIdentityViolations(await inventory(manifest, nested)), [nested]);

  assert.throws(() => validateFirstProductionPackageAdmission({
    ...input,
    publicationBlockerIds: new Set(["OD-005"]),
    productionPackageManifests: new Map([...coreManifest, [manifestPath, {
      ...manifest, exports: { ".": "./dist/index.js" },
    }]]),
  }), /must not declare publication fields while publication is blocked/u);
  const lifecycle = manifestCarrierViolations(await inventory({
    ...manifest, scripts: { install: "node install.mjs" },
  }));
  assert.deepEqual(lifecycle[0].scripts, ["scripts.install"]);
});

test("profile admission rejects a leaf manifest outside its publication class shape", async () => {
  for (const leaf of LEAF_PACKAGES) {
    const manifestPath = leafManifestPath(leaf);
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const input = {
      publicationBlockerIds: new Set(),
      productionArtifacts: ["packages/core/package.json", "packages/core/src/index.ts",
        manifestPath, `${leaf.root}/src/index.ts`],
      productionPackageManifests: new Map([...coreManifest, [manifestPath, manifest]]),
      admission: { ...profile.adoption.admission, status: "source-admitted" },
      foundationConfig: { capabilities: foundationCapabilities() },
      packageJson,
      sourceDependencyPolicyPresent: true,
    };
    assert.equal(validateFirstProductionPackageAdmission(input), SOURCE_DEPENDENCY_POLICY_PATH);
    for (const [change, message] of [
      leaf.publication === PUBLIC
        ? [{ private: true }, /public package must omit private/u]
        : [{ private: false }, /candidate must remain private/u],
      [{ version: "1.0.0" }, new RegExp(`version is not admitted by ${leaf.decision.id}`, "u")],
      [{ dependencies: { "@get-modular/core": "workspace:*" } }, leaf.cli === undefined
        ? /dependencies must be absent or empty/u : /dependencies must be exactly its admitted pins/u],
      ...(leaf.cli === undefined ? [[{ bin: { gm: "./dist/run.js" } }, /must not declare bin/u]] : []),
      [{ peerDependencies: { ...manifest.peerDependencies, "@example/extra": "workspace:^" } },
        /peerDependencies must be exactly its row peers/u],
      [{ peerDependenciesMeta: { "@get-modular/core": { optional: true } } }, /must not declare optional peers/u],
    ]) {
      assert.throws(() => validateFirstProductionPackageAdmission({ ...input,
        productionPackageManifests: new Map([...coreManifest, [manifestPath, { ...manifest, ...change }]]),
      }), message, JSON.stringify(change));
    }
  }
});

test("requires exactly one historical M2 replay in the contracts gate", () => {
  const wrapper = "tests/m2-lock-witness.test.mjs";
  const command = packageJson.scripts["contracts:test"];
  assert.equal(command.split(wrapper).length - 1, 1);
  const retained = "tests/qualification/m2-candidate/raw-invocation-oracle.test.mjs";
  const reporter = `node --test --test-reporter=spec --test-reporter-destination=stderr ${retained}`;
  assert.equal(command.split(retained).length - 1, 1);
  assert.equal(command.split(" && ").at(-1), reporter);
  for (const replacement of [
    command.replace("--test-reporter-destination=stderr", "--test-reporter-destination=stdout"),
    command.replace(` && ${reporter}`, ""),
    command.replace(` && ${reporter}`, ` || ${reporter}`),
    `${command} || node -e 'process.exit(0)'`,
  ]) {
    const changed = clone(packageJson);
    changed.scripts["contracts:test"] = replacement;
    assert.throws(() => validate({ packageJson: changed }),
      /contracts:test must use its closed command definition/u);
  }
  for (const replacement of [
    "tests/qualification/m2-candidate/retained-acceptance.test.mjs tests/m2-start.test.mjs",
    "",
    `${wrapper} ${wrapper}`,
  ]) {
    const changed = clone(packageJson);
    changed.scripts["contracts:test"] = command.replace(wrapper, replacement);
    assert.throws(() => validate({ packageJson: changed }),
      /contracts:test must use its closed command definition/u);
  }
});

// Portable adoption must never silently select the separate managed adapter.
test("routes Docs through portable v3 authoring without managed activation", async () => {
  const docs = parse(await readFile("architecture/foundation/docs-protocol.yaml", "utf8"));
  const authoring = parse(await readFile("architecture/foundation/document-authoring.yaml", "utf8"));
  assert.deepEqual(docs, {
    schemaVersion: 3,
    protocol: { id: "agent-teams.docs-protocol", version: 1 },
    foundationProfile: {
      path: "architecture/foundation/document-authoring.yaml",
      schemaVersion: 3,
      metadataSidecarPolicy: "foundation-profile-v3-strict-merge",
    },
    agentWorkflow: { adoption: "portable-v1", skillPath: ".agents/skills/docs-authoring/SKILL.md" },
    semanticValidatorIds: [],
  });
  assert.equal(authoring.schemaVersion, 3);
  assert.equal(packageJson.devDependencies["@agent-teams/docs-protocol-agent-teams"], undefined);
  for (const [name, command] of Object.entries(packageJson.scripts)) {
    if (name.startsWith("docs:") && command.startsWith("node architecture/tooling/runtime/command.ts tool agent-teams-docs ")) {
      assert.ok(command.endsWith("--consumer . --profile architecture/foundation/docs-protocol.yaml"), name);
    }
    assert.ok(!command.includes("agent-teams-docs-managed"), name);
  }
  const skill = await readFile(docs.agentWorkflow.skillPath, "utf8");
  assert.ok(skill.includes("--apply --expect sha256:PLAN_DIGEST_FROM_DRY_RUN"));
  assert.ok(skill.includes("manual-required"));
  assert.ok(skill.includes("markdownLink"));
  assert.ok(skill.includes("indexPath"));
});

for (const capability of ["quality.source-coverage", "quality.suppression-governance"]) {
  test(`source admission rejects removed or redirected ${capability}`, () => {
    const missing = versionAdmissionInput();
    delete missing.foundationConfig.capabilities[capability];
    assert.throws(() => validateFirstProductionPackageAdmission(missing),
      capability === "quality.source-coverage"
        ? /quality\.source-coverage capability is required/u
        : /quality\.suppression-governance capability is required/u);
    const redirected = versionAdmissionInput();
    redirected.foundationConfig.capabilities[capability].configPath = "unreviewed.yaml";
    assert.throws(() => validateFirstProductionPackageAdmission(redirected), /must use/u);
  });
}
