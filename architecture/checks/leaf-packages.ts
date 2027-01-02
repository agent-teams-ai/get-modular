// Publication classes. A private candidate is never published. A public leaf is
// published from 0.x under its decision with the npm shape of Core and Assembly.
export interface LeafPackage {
  readonly id: string;
  readonly name: string;
  readonly root: string;
  readonly publication: "private-candidate" | "public";
  readonly version: RegExp;
  readonly decision: {
    readonly id: string;
    readonly path: string;
    readonly fileDigest: string;
    readonly immutableDigest: string;
  };
  readonly extension: { readonly id: string; readonly authority: string };
  readonly requiredTests: readonly string[];
  readonly commands: Readonly<Record<string, string>>;
  readonly gate: string;
  readonly peers?: readonly string[];
  /** Earlier public rows declared as optional peers, only for additional subpaths. */
  readonly optionalPeers?: readonly string[];
  /** Qualified registry peers, declared through the exact workspace catalog. */
  readonly externalPeers?: Readonly<Record<string, string>>;
  /** Additional source documentation shipped in this row's archive. */
  readonly documentation?: readonly string[];
  readonly subpaths?: readonly string[];
  /**
   * The admitted executable class (ADR-0051). Only a public row with this
   * field may declare a bin and exact pinned runtime dependencies.
   */
  readonly cli?: {
    readonly bin: Readonly<Record<string, string>>;
    readonly dependencies: Readonly<Record<string, string>>;
    /** Locked versions of catalog dependencies (the workspace catalog owns the pins). */
    readonly resolvedVersions?: Readonly<Record<string, string>>;
    /** Exact subpath specifiers of those dependencies the executable imports. */
    readonly dependencySubpaths?: readonly string[];
  };
}

export const PRIVATE_CANDIDATE = "private-candidate";
export const PUBLIC = "public";
export const PUBLIC_PUBLISH_CONFIG = Object.freeze({ access: "public", registry: "https://registry.npmjs.org/" });
export const PUBLIC_FILES = Object.freeze(["dist", "LICENSE", "README.md", "CHANGELOG.md"]);
export const publicRepository = (leaf: LeafPackage) => ({
  type: "git", url: "git+https://github.com/agent-teams-ai/get-modular.git", directory: leaf.root,
});

// Optional leaf packages admitted beside Core and Assembly. Each row is bound to
// its accepted decision; the governance, workspace, manifest, build and profile
// checks read this table instead of naming a package. A leaf has no runtime
// dependency except the exact peers its row declares. Core and Assembly
// import no leaf; a leaf imports another leaf only as a declared peer.
export const LEAF_PACKAGES: readonly LeafPackage[] = Object.freeze([
  Object.freeze({
    id: "lifecycle-kernel",
    name: "@get-modular/lifecycle-kernel",
    root: "packages/lifecycle-kernel",
    publication: PUBLIC,
    version: /^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u,
    decision: Object.freeze({
      id: "ADR-0045",
      path: "docs/decisions/0045-admit-public-lifecycle-kernel-releases.md",
      fileDigest: "sha256:5c823a7f20249d25ec7aa2f9b27c4535c0992606c6244dfbe8795ffbcf4d02f6",
      immutableDigest: "sha256:cbc27e9ddb05dfe4f377a88acd7c1231d23e84b778e269f08d701f8045b550f2",
    }),
    extension: Object.freeze({
      id: "lifecycle-generation-and-lease",
      authority: "docs/decisions/0045-admit-public-lifecycle-kernel-releases.md",
    }),
    requiredTests: Object.freeze([
      "packages/lifecycle-kernel/tests/kernel.test.mjs",
      "packages/lifecycle-kernel/tests/packed-root.test.mjs",
    ]),
    commands: Object.freeze({
      "lifecycle:build": "node architecture/tooling/build-leaf-package.ts lifecycle-kernel",
      "lifecycle:typecheck":
        "node node_modules/typescript/bin/tsc -p packages/lifecycle-kernel/tsconfig.json --noEmit"
        + " && node architecture/tooling/test-assembly-types.mjs --projects packages/lifecycle-kernel/tsconfig.types.json"
        + " packages/lifecycle-kernel/tsconfig.types.bundler.json",
      "lifecycle:test": "node --test packages/lifecycle-kernel/tests/kernel.test.mjs",
      "lifecycle:pack": "node --test packages/lifecycle-kernel/tests/packed-root.test.mjs",
      "lifecycle:check":
        "node architecture/tooling/runtime/command.ts run lifecycle:build && node architecture/tooling/runtime/command.ts run lifecycle:typecheck && node architecture/tooling/runtime/command.ts run lifecycle:test && node architecture/tooling/runtime/command.ts run lifecycle:pack",
    }),
    gate: "lifecycle:check",
  }),
  Object.freeze({
    id: "resources",
    name: "@get-modular/resources",
    root: "packages/resources",
    publication: PUBLIC,
    // ADR-0030: public 0.x; 0.0.0 only until the first Changesets release; 1.0.0 needs a decision.
    version: /^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u,
    decision: Object.freeze({
      id: "ADR-0030",
      path: "docs/decisions/0030-admit-the-module-resource-scope-package.md",
      fileDigest: "sha256:8b2dd245de55ebea734c6a74460f37a210dfe0ee0af7ce7069f9cb41592f729e",
      immutableDigest: "sha256:9ab491290ea3614714f6f3d17bb44ba31c578e37e68e8f68e87575567291c5c9",
    }),
    extension: Object.freeze({
      id: "module-resource-scopes",
      authority: "docs/decisions/0030-admit-the-module-resource-scope-package.md",
    }),
    requiredTests: Object.freeze([
      "packages/resources/tests/scope.test.mjs",
      "packages/resources/tests/close-reentrancy.test.ts",
      "packages/resources/tests/closed-child-retention.test.ts",
      "packages/resources/tests/packed-root.test.mjs",
    ]),
    commands: Object.freeze({
      "resources:build": "node architecture/tooling/build-leaf-package.ts resources",
      "resources:typecheck":
        "node node_modules/typescript/bin/tsc -p packages/resources/tsconfig.json --noEmit"
        + " && node architecture/tooling/test-assembly-types.mjs --projects packages/resources/tsconfig.types.json"
        + " packages/resources/tsconfig.types.bundler.json packages/resources/tsconfig.test-tooling.json",
      "resources:test": "node --test packages/resources/tests/scope.test.mjs packages/resources/tests/close-reentrancy.test.ts packages/resources/tests/closed-child-retention.test.ts tests/resources/assembly-scope.test.mjs",
      "resources:pack": "node --test packages/resources/tests/packed-root.test.mjs",
      "resources:check":
        "node architecture/tooling/runtime/command.ts run resources:build && node architecture/tooling/runtime/command.ts run resources:typecheck && node architecture/tooling/runtime/command.ts run resources:test && node architecture/tooling/runtime/command.ts run resources:pack",
    }),
    gate: "resources:check",
  }),
  Object.freeze({
    id: "conformance",
    name: "@get-modular/conformance",
    root: "packages/conformance",
    publication: PUBLIC,
    // ADR-0033: public 0.x; 0.0.0 only until the first Changesets release; 1.0.0 needs a decision.
    version: /^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u,
    peers: Object.freeze(["@get-modular/assembly", "@get-modular/core", "@get-modular/resources"]),
    decision: Object.freeze({
      id: "ADR-0033",
      path: "docs/decisions/0033-admit-the-module-conformance-kit.md",
      fileDigest: "sha256:4f2c8cdcca014731f4eed8ce2ee026f7d0863e289468923d7164e866125cf7a0",
      immutableDigest: "sha256:41e6d18087f5fe147b5a843b37fa5be925fa2f87cb1dc83c949a80520e7dbeb5",
    }),
    extension: Object.freeze({
      id: "module-conformance-kit",
      authority: "docs/decisions/0033-admit-the-module-conformance-kit.md",
    }),
    requiredTests: Object.freeze([
      "packages/conformance/tests/conformance.test.mjs",
      "packages/conformance/tests/packed-root.test.mjs",
    ]),
    commands: Object.freeze({
      "conformance:build": "node architecture/tooling/build-leaf-package.ts conformance",
      "conformance:typecheck":
        "node node_modules/typescript/bin/tsc -p packages/conformance/tsconfig.json --noEmit"
        + " && node architecture/tooling/test-assembly-types.mjs --projects packages/conformance/tsconfig.types.json"
        + " packages/conformance/tsconfig.types.bundler.json",
      "conformance:test": "node --test packages/conformance/tests/conformance.test.mjs",
      "conformance:pack": "node --test packages/conformance/tests/packed-root.test.mjs",
      "conformance:check":
        "node architecture/tooling/runtime/command.ts run conformance:build && node architecture/tooling/runtime/command.ts run conformance:typecheck && node architecture/tooling/runtime/command.ts run conformance:test && node architecture/tooling/runtime/command.ts run conformance:pack",
    }),
    gate: "conformance:check",
  }),
  Object.freeze({
    id: "observation",
    name: "@get-modular/observation",
    root: "packages/observation",
    publication: PUBLIC,
    // ADR-0034: public 0.x; 0.0.0 only until the first Changesets release; 1.0.0 needs a decision.
    version: /^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u,
    peers: Object.freeze(["@get-modular/resources"]),
    // ADR-0034 is the ADR-0012 successor decision for this row's second subpath.
    subpaths: Object.freeze([".", "./testing"]),
    decision: Object.freeze({
      id: "ADR-0034",
      path: "docs/decisions/0034-admit-the-module-change-observation-package.md",
      fileDigest: "sha256:6a28f0e1fa0dbc0379541c5ebd7fc64c0b6cb3d3b4efb6a559b9ad4c9fd74a34",
      immutableDigest: "sha256:62653b314316c336067c18d6a4562b50042d5b548c0da93bdae18eea6ecadf95",
    }),
    extension: Object.freeze({
      id: "module-change-observation",
      authority: "docs/decisions/0034-admit-the-module-change-observation-package.md",
    }),
    requiredTests: Object.freeze([
      "packages/observation/tests/store.test.mjs",
      "packages/observation/tests/deep-values.test.ts",
      "packages/observation/tests/guards.test.mjs",
      "packages/observation/tests/mutations.test.mjs",
      "packages/observation/tests/writer-gate.test.ts",
      "packages/observation/tests/packed-root.test.mjs",
    ]),
    commands: Object.freeze({
      "observation:build": "node architecture/tooling/build-leaf-package.ts observation",
      "observation:typecheck":
        "node node_modules/typescript/bin/tsc -p packages/observation/tsconfig.json --noEmit"
        + " && node architecture/tooling/test-assembly-types.mjs --projects packages/observation/tsconfig.types.json"
        + " packages/observation/tsconfig.types.bundler.json packages/observation/tsconfig.test-tooling.json",
      "observation:test": "node --test packages/observation/tests/store.test.mjs packages/observation/tests/subscriptions.test.mjs"
        + " packages/observation/tests/load.test.mjs packages/observation/tests/guards.test.mjs"
        + " packages/observation/tests/testing-entry.test.mjs packages/observation/tests/processes.test.mjs"
        + " packages/observation/tests/type-controls.test.ts packages/observation/tests/close-reporting.test.ts"
        + " packages/observation/tests/review-regressions.test.ts"
        + " packages/observation/tests/deep-values.test.ts"
        + " tests/observation/assembly-integration.test.mjs"
        + " tests/observation/readme-examples.test.mjs tests/observation/native-process.test.ts",
      "observation:evidence":
        "node --test packages/observation/tests/mutations.test.mjs packages/observation/tests/writer-gate.test.ts",
      "observation:pack": "node --test packages/observation/tests/packed-root.test.mjs",
      "observation:check": "node architecture/tooling/runtime/command.ts run observation:build && node architecture/tooling/runtime/command.ts run observation:typecheck && node architecture/tooling/runtime/command.ts run observation:test"
        + " && node architecture/tooling/runtime/command.ts run observation:evidence && node architecture/tooling/runtime/command.ts run observation:pack",
    }),
    gate: "observation:check",
  }),
  Object.freeze({
    id: "effect",
    name: "@get-modular/effect",
    root: "packages/effect",
    publication: PUBLIC,
    version: /^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u,
    peers: Object.freeze(["@get-modular/assembly", "@get-modular/core"]),
    optionalPeers: Object.freeze(["@get-modular/conformance"]),
    externalPeers: Object.freeze({ effect: "4.2.2" }),
    // ADR-0049 is the ADR-0012 successor decision for this row's second subpath.
    subpaths: Object.freeze([".", "./testing"]),
    documentation: Object.freeze(["docs/practices.md"]),
    decision: Object.freeze({
      id: "ADR-0043",
      path: "docs/decisions/0043-plan-optional-native-effect-composition.md",
      fileDigest: "sha256:0fc55d28a5b1cdedbba703fa6a438f6787b37188e2906133cdabb70d6bc07ece",
      immutableDigest: "sha256:765fae287d9e893618fb5a4b1259810281323c76a6f6aad1a1c5a93af4daa716",
    }),
    extension: Object.freeze({
      id: "native-effect-composition",
      authority: "docs/decisions/0043-plan-optional-native-effect-composition.md",
    }),
    requiredTests: Object.freeze([
      "packages/effect/tests/construction.test.ts",
      "packages/effect/tests/testing.test.ts",
      "packages/effect/tests/consumer.test.ts",
      "packages/effect/tests/extended-projects.test.ts",
      "packages/effect/tests/lifecycle.test.ts",
      "packages/effect/tests/communication.test.ts",
      "packages/effect/tests/communication-load.test.ts",
      "packages/effect/tests/packed-root.test.ts",
    ]),
    commands: Object.freeze({
      "effect:build": "node architecture/tooling/build-leaf-package.ts effect",
      "effect:typecheck":
        "node node_modules/typescript/bin/tsc -p packages/effect/tsconfig.json --noEmit"
        + " && node architecture/tooling/test-assembly-types.mjs --projects packages/effect/tsconfig.types.json"
        + " packages/effect/tsconfig.types.bundler.json packages/effect/tsconfig.test-tooling.json",
      "effect:test": "node --test packages/effect/tests/construction.test.ts packages/effect/tests/testing.test.ts packages/effect/tests/consumer.test.ts packages/effect/tests/extended-projects.test.ts packages/effect/tests/lifecycle.test.ts packages/effect/tests/communication.test.ts packages/effect/tests/communication-load.test.ts tests/effect-communication.test.ts tests/effect-admission.test.ts",
      "effect:pack": "node --test packages/effect/tests/packed-root.test.ts",
      "effect:check": "node architecture/tooling/runtime/command.ts run effect:build && node architecture/tooling/runtime/command.ts run effect:typecheck && node architecture/tooling/runtime/command.ts run effect:test && node architecture/tooling/runtime/command.ts run effect:pack",
    }),
    gate: "effect:check",
  }),
  Object.freeze({
    id: "cli",
    name: "@get-modular/cli",
    root: "packages/cli",
    publication: PUBLIC,
    // ADR-0051: public 0.x executable; the only class with a bin and runtime dependencies.
    version: /^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u,
    cli: Object.freeze({
      bin: Object.freeze({ gm: "./dist/run.js" }),
      dependencies: Object.freeze({
        "@get-modular/core": "workspace:^",
        semver: "catalog:",
        typescript: "catalog:",
      }),
      resolvedVersions: Object.freeze({ semver: "7.8.5", typescript: "7.0.2" }),
      dependencySubpaths: Object.freeze([
        "typescript/unstable/ast",
        "typescript/unstable/async",
        "typescript/unstable/fs",
      ]),
    }),
    documentation: Object.freeze(["docs/diagnostics.md"]),
    decision: Object.freeze({
      id: "ADR-0051",
      path: "docs/decisions/0051-admit-the-public-cli-package.md",
      fileDigest: "sha256:542906d5f4276ba2b398b7b7bca9c6feadb8a27d12e41bb59f55b6e723a12cf6",
      immutableDigest: "sha256:c1bf17e6517dc2156473f981fcfd395305acae437eacae4ee685f62654beca0a",
    }),
    extension: Object.freeze({
      id: "public-cli",
      authority: "docs/decisions/0051-admit-the-public-cli-package.md",
    }),
    requiredTests: Object.freeze([
      "packages/cli/tests/cli-catalog.test.mjs",
      "packages/cli/tests/cli-init.test.mjs",
      "packages/cli/tests/cli-foundation.test.mjs",
      "packages/cli/tests/packed-root.test.mjs",
    ]),
    commands: Object.freeze({
      "cli:build": "node architecture/tooling/build-leaf-package.ts cli",
      "cli:typecheck": "node node_modules/typescript/bin/tsc -p packages/cli/tsconfig.json --noEmit",
      "cli:test": "node --test packages/cli/tests/cli-catalog.test.mjs packages/cli/tests/cli-init.test.mjs packages/cli/tests/cli-foundation.test.mjs",
      "cli:pack": "node --test packages/cli/tests/packed-root.test.mjs",
      "cli:check": "node architecture/tooling/runtime/command.ts run cli:build && node architecture/tooling/runtime/command.ts run cli:typecheck && node architecture/tooling/runtime/command.ts run cli:test && node architecture/tooling/runtime/command.ts run cli:pack",
    }),
    gate: "cli:check",
  }),
]);

// Get Modular packages that any public row may declare as a peer.
const BASE_PEERS = Object.freeze(["@get-modular/core", "@get-modular/assembly"]);

// A row without `peers` has none. Only a public row declares them, and each one
// is Core, Assembly or an earlier public row, so row order is also gate order.
export const leafPeers = (leaf: LeafPackage): readonly string[] => leaf.peers ?? [];
export const leafExternalPeers = (leaf: LeafPackage): Readonly<Record<string, string>> => leaf.externalPeers ?? {};
export const leafOptionalPeers = (leaf: LeafPackage): readonly string[] => leaf.optionalPeers ?? [];
const leafWorkspacePeers = (leaf: LeafPackage): readonly string[] => [...leafPeers(leaf), ...leafOptionalPeers(leaf)];
export const leafImportPeers = (leaf: LeafPackage): readonly string[] =>
  [...leafWorkspacePeers(leaf), ...Object.keys(leafExternalPeers(leaf))];
export const leafFiles = (leaf: LeafPackage): readonly string[] => [...PUBLIC_FILES, ...(leaf.documentation ?? [])];
export const leafCliBin = (leaf: LeafPackage): Readonly<Record<string, string>> | undefined => leaf.cli?.bin;
export const leafCliDependencies = (leaf: LeafPackage): Readonly<Record<string, string>> | undefined => leaf.cli?.dependencies;
export const leafImportDependencies = (leaf: LeafPackage): readonly string[] => Object.keys(leaf.cli?.dependencies ?? {});
export const leafDependencySubpaths = (leaf: LeafPackage): readonly string[] => leaf.cli?.dependencySubpaths ?? [];

// Each admitted subpath has one source entry and one ESM carrier.
export const leafSubpaths = (leaf: LeafPackage): readonly string[] => leaf.subpaths ?? ["."];
const subpathFile = (subpath: string): string => subpath === "." ? "index" : subpath.slice(2);
export const expectedLeafExports = (leaf: LeafPackage) => Object.fromEntries(leafSubpaths(leaf).map(subpath => {
  const file = subpathFile(subpath);
  return [subpath, {
    import: { types: `./dist/${file}.d.ts`, default: `./dist/${file}.js` },
    default: `./dist/${file}.js`,
  }];
}));
export const leafEntrySources = (leaf: LeafPackage): string[] => leafSubpaths(leaf)
  .map(subpath => `${leaf.root}/src/${subpathFile(subpath)}.ts`);
export const leafBuildOutputs = (leaf: LeafPackage): string[] => leafSubpaths(leaf)
  .flatMap(subpath => [`dist/${subpathFile(subpath)}.js`, `dist/${subpathFile(subpath)}.d.ts`]);

// GM peers use the workspace caret range, which packing turns into the caret
// range of the one 0.x minor in the workspace. Registry peers use the exact catalog.
export const PEER_SPECIFIER = "workspace:^";

export const expectedPeerDependencies = (leaf: LeafPackage) =>
  leafImportPeers(leaf).length === 0
    ? undefined
    : Object.fromEntries([
      ...leafWorkspacePeers(leaf).map(name => [name, PEER_SPECIFIER]),
      ...Object.keys(leafExternalPeers(leaf)).map(name => [name, "catalog:"]),
    ].toSorted(([left], [right]) => left!.localeCompare(right!)));

// Exactly the row's optional peers, and no metadata for a row without them.
export const expectedPeerDependenciesMeta = (leaf: LeafPackage) =>
  leafOptionalPeers(leaf).length === 0
    ? undefined
    : Object.fromEntries(leafOptionalPeers(leaf).map(name => [name, { optional: true }]));

// The lock importer is empty without peers. Each declared GM peer is a workspace
// link; each qualified registry peer is its exact catalog version.
export const expectedLeafImporter = (leaf: LeafPackage) =>
  leaf.cli !== undefined
    ? { dependencies: Object.fromEntries(Object.entries(leaf.cli.dependencies)
      .toSorted(([left], [right]) => left.localeCompare(right))
      .map(([name, specifier]) => [name, {
        specifier,
        version: specifier.startsWith("workspace:")
          ? `link:../${name.slice("@get-modular/".length)}`
          : (leaf.cli?.resolvedVersions?.[name] ?? specifier),
      }])) }
    : leafImportPeers(leaf).length === 0
    ? {}
    : {
      dependencies: Object.fromEntries([
        ...leafWorkspacePeers(leaf).toSorted().map(name => [name, {
          specifier: PEER_SPECIFIER, version: `link:../${name.slice("@get-modular/".length)}`,
        }]),
        ...Object.entries(leafExternalPeers(leaf)).map(([name, version]) => [name, {
          specifier: "catalog:", version,
        }]),
      ]),
    };

function optionalPeerProblem(leaf: LeafPackage, rows: readonly LeafPackage[], index: number): string | undefined {
  if (leaf.optionalPeers === undefined) return undefined;
  const peers = leaf.optionalPeers;
  if (!Array.isArray(peers) || peers.length === 0 || leaf.publication !== PUBLIC
    || new Set(peers).size !== peers.length || leafSubpaths(leaf).length === 1) return "optionalPeers";
  const earlier = rows.slice(0, index).filter(row => row.publication === PUBLIC).map(row => row.name);
  return peers.every(name => earlier.includes(name) && !leafPeers(leaf).includes(name)) ? undefined : "optionalPeers";
}

function externalPeerProblem(leaf: LeafPackage): string | undefined {
  if (leaf.externalPeers === undefined) return undefined;
  const peers = leaf.externalPeers;
  if (leaf.publication !== PUBLIC || peers === null || typeof peers !== "object" || Array.isArray(peers)
    || Object.keys(peers).length === 0) return "externalPeers";
  return Object.entries(peers).every(([name, version]) =>
    /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u.test(name)
    && !name.startsWith("@get-modular/") && !leafPeers(leaf).includes(name)
    && typeof version === "string" && /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u.test(version))
    ? undefined : "externalPeers";
}

function documentationProblem(leaf: LeafPackage): string | undefined {
  if (leaf.documentation === undefined) return undefined;
  const paths = leaf.documentation;
  return leaf.publication === PUBLIC && Array.isArray(paths) && paths.length > 0
    && new Set(paths).size === paths.length && Array.from(paths).every(path => typeof path === "string"
      && /^docs\/[a-z0-9][a-z0-9/-]*\.md$/u.test(path) && !path.includes("//"))
    ? undefined : "documentation";
}

const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u;
const EXACT_VERSION = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u;
const CLI_BIN_TARGET = /^\.\/dist\/[a-z0-9][a-z0-9/_.-]*\.js$/u;

// The executable class carries its own runtime closure, so the row must name
// exactly its bin and exact dependency pins and nothing else from the peer rules.
function cliProblem(leaf: LeafPackage): string | undefined {
  if (leaf.cli === undefined) return undefined;
  const cli = leaf.cli;
  // ADR-0051 admits the executable class only for the named cli identity.
  if (leaf.id !== "cli" || leaf.publication !== PUBLIC || leaf.peers !== undefined
    || leaf.optionalPeers !== undefined || leaf.externalPeers !== undefined) return "cli";
  const bin = cli.bin;
  if (bin === null || typeof bin !== "object" || Array.isArray(bin)
    || Object.keys(bin).length === 0
    || !Object.entries(bin).every(([name, target]) => /^[a-z][a-z0-9-]*$/u.test(name)
      && typeof target === "string" && CLI_BIN_TARGET.test(target) && !target.includes(".."))) return "cli";
  const dependencies = cli.dependencies;
  if (dependencies === null || typeof dependencies !== "object" || Array.isArray(dependencies)
    || Object.keys(dependencies).length === 0) return "cli";
  const subpaths = cli.dependencySubpaths;
  const subpathsValid = subpaths === undefined || (Array.isArray(subpaths) && subpaths.length > 0
    && new Set(subpaths).size === subpaths.length && subpaths.every(subpath => typeof subpath === "string"
      && Object.keys(dependencies).some(name => subpath.startsWith(`${name}/`) && subpath.length > name.length + 1)));
  const resolved = cli.resolvedVersions ?? {};
  const versionsValid = Object.entries(dependencies).every(([name, specifier]) => {
    if (!PACKAGE_NAME.test(name) || leafImportPeers(leaf).includes(name)) return false;
    if (name.startsWith("@get-modular/")) return BASE_PEERS.includes(name) && specifier === "workspace:^";
    if (specifier === "catalog:") return typeof resolved[name] === "string" && EXACT_VERSION.test(resolved[name]);
    return typeof specifier === "string" && EXACT_VERSION.test(specifier);
  }) && Object.keys(resolved).every(name => dependencies[name] === "catalog:");
  return subpathsValid && versionsValid ? undefined : "cli";
}

function peerProblem(leaf: LeafPackage, rows: readonly LeafPackage[], index: number): string | undefined {
  if (leaf.peers === undefined) return undefined;
  if (!Array.isArray(leaf.peers) || leaf.peers.length === 0 || leaf.publication !== PUBLIC
    || new Set(leaf.peers).size !== leaf.peers.length) return "peers";
  const earlier = rows.slice(0, index).filter(row => row.publication === PUBLIC).map(row => row.name);
  return leaf.peers.every(name => typeof name === "string"
    && [...BASE_PEERS, ...earlier].includes(name)) ? undefined : "peers";
}

// A row names its own identity, root, decision and version pattern. It cannot
// claim Core or Assembly, a differently named root, another row's decision, an
// unanchored or stateful version pattern or a peer it may not depend on.
function identityProblem(leaf: LeafPackage, rows: readonly LeafPackage[], index: number): string | undefined {
  if (!/^[a-z][a-z0-9-]*$/u.test(leaf.id) || ["core", "assembly"].includes(leaf.id)
    || rows.findIndex(other => other.id === leaf.id) !== index) return "id";
  if (leaf.root !== `packages/${leaf.id}` || leaf.name !== `@get-modular/${leaf.id}`) return "root";
  if (![PRIVATE_CANDIDATE, PUBLIC].includes(leaf.publication)) return "publication";
  if (leaf.subpaths !== undefined
    && (leaf.publication !== PUBLIC || !Array.isArray(leaf.subpaths)
      || leaf.subpaths[0] !== "." || new Set(leaf.subpaths).size !== leaf.subpaths.length
      || ![...leaf.subpaths].slice(1).every(subpath => typeof subpath === "string"
        && /^\.\/[a-z][a-z0-9-]*$/u.test(subpath) && subpath !== "./index"))) return "subpaths";
  const { version } = leaf;
  if (!(version instanceof RegExp) || version.global || version.sticky || version.multiline
    || !version.source.startsWith("^") || !version.source.endsWith("$")) return "version";
  const { decision } = leaf;
  if (typeof decision?.id !== "string" || typeof decision.path !== "string"
    || rows.findIndex(other => other.decision?.id === decision.id
      || other.decision?.path === decision.path) !== index) return "decision";
  if (leaf.extension?.authority !== decision.path) return "extension";
  return peerProblem(leaf, rows, index) ?? optionalPeerProblem(leaf, rows, index)
    ?? externalPeerProblem(leaf) ?? documentationProblem(leaf) ?? cliProblem(leaf);
}

// Every command belongs to the row's namespace, its gate runs exactly the other
// commands in order, and each required test lives in the row and is run by one
// of them. A row therefore cannot reuse a shared command or gate nothing.
function commandProblem(leaf: LeafPackage): string | undefined {
  const match = /^([a-z][a-z0-9-]*:)check$/u.exec(leaf.gate);
  const names = Object.keys(leaf.commands ?? {});
  const steps = names.filter(name => name !== leaf.gate);
  const namespace = match?.[1];
  if (namespace === undefined || steps.length === 0
    || !names.every(name => name.startsWith(namespace) && typeof leaf.commands[name] === "string")
    || leaf.commands[leaf.gate] !== steps.map(name => `node architecture/tooling/runtime/command.ts run ${name}`).join(" && ")) return "commands";
  if (!Array.isArray(leaf.requiredTests) || leaf.requiredTests.length === 0
    || !leaf.requiredTests.every(path => typeof path === "string"
      && path.startsWith(`${leaf.root}/tests/`) && !path.split("/").includes("..")
      && steps.some(name => leaf.commands[name]?.split(" ").includes(path)))) return "requiredTests";
  return undefined;
}

export function assertLeafPackageTable(rows: readonly LeafPackage[]): void {
  for (const [index, leaf] of rows.entries()) {
    const problem = identityProblem(leaf, rows, index) ?? commandProblem(leaf);
    if (problem !== undefined) throw new Error(`LEAF_PACKAGE_TABLE_INVALID: ${leaf.id}: ${problem}`);
  }
}

assertLeafPackageTable(LEAF_PACKAGES);

export const leafManifestPath = (leaf: LeafPackage): string => `${leaf.root}/package.json`;

export function leafPackageById(id: string): LeafPackage {
  const leaf = LEAF_PACKAGES.find(candidate => candidate.id === id);
  if (leaf === undefined) throw new Error(`LEAF_PACKAGE_UNKNOWN: ${id}`);
  return leaf;
}
