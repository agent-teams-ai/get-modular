# Get Modular

<img width="1774" height="887" alt="image" src="https://github.com/user-attachments/assets/9ab97f61-ff66-4a78-aacd-09bbc59145d5" />

Get Modular is a product-neutral TypeScript module composition toolkit. It
turns inert module declarations and an explicit profile into a deterministic,
immutable composition plan. Product hosts retain authorization, executable
loading, lifecycle, readiness, publication, routing, and recovery authority.

## Qualify the foundation before applications

Follow the [foundation starting route](docs/guides/consumer-quickstart.md#qualify-the-foundation-before-an-application)
and [task map](docs/README.md#choose-a-task) for current module authoring,
portable headless boundaries and separately owned plugin/update research.
Qualify representative fixtures and independent test Hosts before connecting
the waiting applications; a first product is not the library's proving ground.
Keep feature behavior behind consumer-owned ports, with Get Modular in the
outer composition adapter. Changing accepted consumer pins requires a reviewed migration.

## Universal SDK Embedded profile

Get Modular's Core, Assembly and optional libraries follow the **E — embedded
library** profile in the [organization Universal SDK engineering standard](https://github.com/agent-teams-ai/.github/blob/main/docs/universal-sdk-standard.md).
The product owner retains module declarations, composition semantics, package
exports, lifecycle boundaries and release compatibility.

The common engineering route is applied through the existing package
scaffolding, source/quality checks, public API/release mechanisms and
development-only conformance tooling. The existing `check` and packed SDK
growth qualification routes remain authoritative. No network service IDL,
generated RPC client, common product runtime or Foundation runtime import is
introduced. `@get-modular/conformance` is author/Host development tooling, not
a dependency required by ordinary application runtime.

The standard does not replace Get Modular's own CMS, Core/Assembly contracts,
independent Host evidence or target-specific plugin/LMU qualification.

## Work on Get Modular

Bun 1.4.3 is the default repository manager and development-tool runtime.
Node.js 26.11.1 remains the explicit runtime for native compiler controls,
`node:test`, packed qualification and release tooling. Node.js 24.21.0 is the
tooling compatibility route; public package support keeps its separate
Node.js 24.18.0 floor. Node.js 25 is unsupported.

Install with `node architecture/tooling/runtime/dev.ts install`, then use
`bun run check:changed`, `bun run check:fast` and `bun run check`.
The [runtime profiles](docs/architecture/feature-module-standard.md#repository-runtime-profiles)
describe isolated Node/pnpm rollback and pending cutover verification.

```mermaid
flowchart LR
    Declarations["Inert module declarations"] --> Compiler["Get Modular compiler"]
    Profile["Complete explicit profile"] --> Compiler
    Compiler --> Plan["Immutable plan + digest"]
    Plan --> Host["Product-owned host"]
    Host --> Runtime["Product capabilities and lifecycle"]
    Extension["Extension Foundation<br/>artifact trust and distribution"] -. product adapter .-> Host
```

Get Modular is intentionally independent from
[`extension-foundation`](https://github.com/agent-teams-ai/extension-foundation).
The two neutral cores do not depend on each other. A product-owned adapter may
consume both.

## Packages

- [`@get-modular/core`](packages/core/README.md) owns portable declarations,
  validation, deterministic compilation, plans, digests, and diagnostics.
- [`@get-modular/assembly`](packages/assembly/README.md) optionally constructs
  Host-authorized factories from a successful Core plan. It passes closed,
  typed dependency records to each factory; the Host retains lifecycle,
  readiness, permissions, and cleanup ownership.
- [`@get-modular/effect`](packages/effect/README.md) is a published, optional integration
  for native Effect factories and Layers over the same verified
  bindings. It retains typed construction errors/environments and native resource
  ownership. Core and ordinary Assembly need no Effect installation. The package
  README records its qualified peer and installation requirements.
- [`@get-modular/lifecycle-kernel`](packages/lifecycle-kernel/README.md) is an
  optional mechanism for a dynamic Host that must revoke old generations
  while retaining calls or resources across async work and cleanup. The Host
  still owns plugin admission, effects, physical cleanup, and recovery. Use it
  only for an explicitly adopted dynamic scope; ordinary static composition and
  passive setup do not need it. See the [consumer lifecycle guidance](docs/architecture/common-assembly.md#optional-dynamic-host-lifecycle-candidate).
- [`@get-modular/resources`](packages/resources/README.md) gives module
  instances ordered, cooperative cleanup scopes. A module registers how to
  release what it acquired; the Host decides when a scope closes, how long to
  wait and whether to retry. Bind `scoped` as the third argument of
  `implement` and pass the Resources facet to Assembly's `run({ scope })`.
- [`@get-modular/conformance`](packages/conformance/README.md) is development
  tooling for module authors and contract owners: it builds one module the way a
  Host does, smoke-checks a composition root and runs a contract suite against
  any implementation. Core, Assembly and resources are its peers. Applications
  do not install it at runtime.

- [`@get-modular/observation`](packages/observation/README.md) gives modules state
  with one writer: the owner creates a store, other modules receive a read-only
  facet and follow the keys they read with `watch` or `load`, bound to their own
  resource scope. Resources is its only peer; Core and Assembly do not import it.
- [`@get-modular/cli`](packages/cli/README.md) is the public `gm` command-line
  tool: `doctor`, `check`, `explain`, `init`, `migrate` and `add` over a
  project's manifest and installed dependencies. Install it locally
  (`npm install --save-dev @get-modular/cli`); it is a tool, not a runtime
  dependency of Core or Assembly. `check --foundation` reports an honest
  incomplete result until a trusted Foundation installation is present.

`conformance` uses the conventional protocol-testing meaning: independently
owned fixtures prove that an implementation follows the contract. The
conformance package has peer dependencies on Core, Assembly and resources; Core and
Assembly never depend on it.

Core and Assembly are available from npm. Install both when the Host
needs construction, or Core alone when it only needs a portable plan:

```sh
npm install --save-exact @get-modular/core@0.10.0 @get-modular/assembly@0.10.0
```

For native Effect construction, install the integration and its qualified peer:

```sh
npm install --save-exact @get-modular/effect@0.4.1 effect@4.2.2
```

These are selected exact versions. Use the
[discovery and peer checks](docs/guides/consumer-quickstart.md#discover-then-pin-a-compatible-cohort)
before choosing a different cohort; commit its lockfile and use frozen installs.

Start with the [consumer quickstart](docs/guides/consumer-quickstart.md) and its
[executable Host example](packages/assembly/examples/basic-host.mjs).

Accepted ADR-0009 fixes one unversioned
pre-1.0 public API surface: no export or internal identifier carries a
generation suffix, and before 1.0 a breaking change simply replaces the current
surface and is recorded in the package changelog with the consumer migration.
`schemaVersion` is an inert data-format discriminator. Historical qualification
files retain `V1` and `v2` labels so their immutable evidence identities remain
auditable; those labels do not by themselves require parallel application API
generations. See the [current contract](docs/architecture/current-contract.md).

## Start here

- [Documentation index](docs/README.md)
- [npm publication maintainer guide](architecture/tooling/npm-release/README.md)
- [System boundary](docs/architecture/system-boundary.md)
- [Accepted decisions](docs/decisions/README.md)
- [Open decisions](docs/open-decisions/README.md)
- [Normative requirements](docs/requirements/module-system-v1.md)
- [Provenance map](docs/provenance/source-map.yaml)

The packages are pre-1.0. Core and Assembly are published for real consumer
adoption, without a stable `1.0`, runtime-conformance, or lifecycle-management
claim.
Deterministic, product-neutral TypeScript module composition with explicit capabilities, immutable plans, and conformance tooling.
