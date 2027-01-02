# Changelog

## 0.7.1

### Patch Changes

- Updated dependencies [d379512]
- Updated dependencies [c4189fe]
  - @get-modular/assembly@0.10.0
  - @get-modular/core@0.10.0

## 0.7.0

### Minor Changes

- a891365: Coordinated Promise resource-scope contract accepted in ADR-0047. Exact-source
  release qualification remains required. Validate declared scope requirements
  before factories, preserve them in preparation and Conformance wrappers, and
  keep the exact Core/Assembly pair. Observation moves with its Resources peer
  under ADR-0034. Effect moves with its changed Core/Assembly peer minor; native
  Effect construction and the exact Effect runtime peer remain unchanged.
  
  Migration (0.8 -> 0.9)
  
  Better: missing or invalid declared resource scopes fail before factory effects;
  scoped entries retain their required scope type through groups and preparation.
  
  Codemod: `node <absolute-get-modular>/architecture/tooling/codemods/run.mjs 0.8-0.9 <absolute-consumer-repo> --write`.
  
  By hand: review custom adapter validation and custom scope names; use
  `implement()(declaration, factory, scoped)`, pass `scope.resources` to `run`, and
  retain the specific scope type in annotations or infer it. Only explicitly pure
  entries may use `NoScope`. Handle the new context failure in exhaustive outcome
  switches. Keep the qualified peer cohort selected by the checked version plan.
  The canonical adapter uses the implementation ID as the module scope name.
  For previously customized names, review any Host routing, alerting or debt
  report mappings that depend on scope paths. Migrate those mappings before
  switching the binding; do not assume the old paths remain stable.
  The codemod reports factory-producing expressions (such as calls and property
  reads) at directly recognized `implement()` calls for manual review because
  moving the scope-name read past their evaluation could change that name.
  Bound or locally aliased calls, and previously wrapped factories saved in variables,
  can remain unchanged without a diagnostic. Search for those bindings and
  migrate them by hand; preserve evaluation order and verify paths. The own
  factory property `validateRunScope` is reserved for the adapter protocol;
  rename unrelated metadata using that property before binding, including when
  passing the adapter explicitly.
  
  Check: typecheck, then composition smoke tests with valid, missing, closed and
  foreign-copy scopes. Confirm invalid runs start no factories and valid runs
  release their own resources; verify affected Host cleanup-debt paths and alerts.

### Patch Changes

- Updated dependencies [a891365]
  - @get-modular/core@0.9.0
  - @get-modular/assembly@0.9.0
  - @get-modular/resources@0.3.0

## 0.6.0

### Minor Changes

- 053f057: `@get-modular/effect/testing` adds `isolate` and `smoke` for native Effect
  modules. It needs the optional peer `@get-modular/conformance`, which now
  exports `fakeDependencies`, `portMemberViolations`, `portViolationError` and the
  error code `conformance.cleanup.incomplete`.

### Patch Changes

- Updated dependencies [4f4c029]
  - @get-modular/core@0.8.1
  - @get-modular/assembly@0.8.1

## 0.5.3

### Patch Changes

- 63ff653: Publish the current package guides and qualification metadata with new versions.
- Updated dependencies [63ff653]
  - @get-modular/resources@0.2.3

## 0.5.2

### Patch Changes

- Updated dependencies [e6e9746]
- Updated dependencies [28500bb]
- Updated dependencies [f311b13]
- Updated dependencies [558d3fc]
  - @get-modular/core@0.8.0
  - @get-modular/assembly@0.8.0
  - @get-modular/resources@0.2.2

## 0.5.1

### Patch Changes

- 7a7c4c5: Advance the packaged Core and Assembly peer minimums for the coordinated patch cohort, preserving the Resources peer and conformance behavior.
- Updated dependencies [b1866ac]
- Updated dependencies [7a7c4c5]
  - @get-modular/assembly@0.7.1
  - @get-modular/core@0.7.1

## 0.5.0

### Minor Changes

- a824f33: Add `formatFailure` for bounded startup diagnostics from Core and Assembly failures. Authoring context is opt-in and escaped; opaque causes and runtime values remain private.

  Keep the exact Core/Assembly release pair and advance Conformance for the new
  peer minor profile; Core composition behavior is unchanged.

  Migration (Core/Assembly 0.6 -> 0.7; Conformance 0.4 -> 0.5)

  Better: one qualified peer profile includes bounded startup diagnostics.

  Codemod: none - public call shapes remain unchanged; this is a coordinated peer upgrade.

  By hand: install the exact Core/Assembly pair and matching Conformance minor,
  with one physical Resources identity. Existing structured diagnostics remain available.

  Check: typecheck, then composition smoke and packed public-package consumers.

### Patch Changes

- Updated dependencies [ddf1e0b]
- Updated dependencies [a824f33]
  - @get-modular/resources@0.2.1
  - @get-modular/assembly@0.7.0
  - @get-modular/core@0.7.0

## 0.4.0

### Minor Changes

- 3e59595: Require TypeScript 7.0.2 or newer for declaration consumers and current package
  qualification (ADR-0038). Current native compiler readers and codemods retain
  their semantic checks and original fixtures. Distinct minimum/current compilers
  are checked once in each required resolution mode with `skipLibCheck: false`.
  
  Core and Assembly remain an exact version pair. This is a consumer support
  change; it adds no runtime API behavior.
  
  Authoring surface changed: yes
  
  ## Migration (0.5 -> 0.6): Core and Assembly
  
  - Better: one explicit supported compiler floor across packages and examples.
  - Codemod: none - compiler installation is owned by the consumer's toolchain.
  - By hand: update the consumer's exact TypeScript pin to 7.0.2 or newer and use
    Core and Assembly 0.6 together; keep their versions paired.
  - Check: compile the consumer's actual NodeNext and Bundler projects with
    `skipLibCheck: false` and run its existing composition and ownership tests.
  
  ## Migration (0.1 -> 0.2): resources
  
  - Better: the same explicit compiler floor as the composition packages.
  - Codemod: none - compiler installation belongs to the consumer toolchain.
  - By hand: pin TypeScript 7.0.2 or newer and resources 0.2; install observation
    0.1 alongside it when adopting subscriptions. The initial observation minor
    declares the matching resources peer range.
  - Check: typecheck the consumer with `skipLibCheck: false`, then run its
    composition smoke tests and scope ownership tests.
  
  ## Migration (0.3 -> 0.4): conformance
  
  - Better: qualification uses the same supported compiler floor as the tested
    contracts and composition packages.
  - Codemod: none - compiler installation belongs to the consumer toolchain.
  - By hand: pin TypeScript 7.0.2 or newer and conformance 0.4 with Core/Assembly
    0.6 and resources 0.2. Existing contract and wiring calls keep their shape.
  - Check: typecheck the consumer with `skipLibCheck: false`, then run its
    contract, wiring and composition smoke tests.

### Patch Changes

- Updated dependencies [3e59595]
- Updated dependencies [3e59595]
  - @get-modular/core@0.6.0
  - @get-modular/assembly@0.6.0
  - @get-modular/resources@0.2.0

## 0.3.0

### Minor Changes

- 2f33631: Run `smoke` on module entries and static groups, including factories injected into modules in nested groups; use `isolate(entry, ...)`, and fail `conformance.smoke.failed` when `compose` resolves with a preparation that the supplied api did not return (return it unchanged). Resolve exactly one copy of `@get-modular/assembly`.
  
  Migration (0.2 -> 0.3)
  
  - Better: smoke rebuilds the submitted tree through Assembly's public entry and group constructors, and isolate derives dependencies, instance and capabilities from the entry.
  - Codemod: `pnpm --dir <get-modular> codemod 0.4-0.5 <repo> --write`
  - By hand: migrate `isolate` calls whose declaration, factory or adapter is selected conditionally, and ensure the test package resolves one copy of `@get-modular/assembly` and raise `@get-modular/conformance` to `^0.3.0` in the same change that raises core and assembly to `^0.5.0`.
  - Check: typecheck, then the composition smoke tests.
  
  Authoring surface changed: yes
- ca879f7: Check every object-valued capability that `smoke` or `isolate` constructs for callable members on its prototype chain, and report all non-port capabilities with `conformance.ports.prototype-member`.
  
  Fix `checkModuleLayout` ownership: groups own feature modules, and a root owns only the Host-level modules it lists as its own entries. A root import made to name a module in `roots` does not count when a group already owns the module, so it no longer reports `group-count`; a feature module imported only by a root is an `orphan-module`, and two roots importing one Host-level module without a group give `group-count`. This corrects behavior from the same unreleased 0.3.0 line, so it needs no migration.
  
  Migration (0.2 -> 0.3)
  
  - Better: modules hand out port objects, so members survive destructuring and no `this` leaks.
  - Codemod: none - choosing the members of a port for a class is a semantic decision.
  - By hand: wrap every capability that `smoke` or `isolate` reports in a port object; add `conformance.ports.prototype-member` to exhaustive maps over `ConformanceErrorCode`.
  - Check: typecheck, then the composition smoke tests.
  
  Authoring surface changed: yes
- ab41023: Add `checkWiring(composition, oracles, { declarations })` and `describeWiring` for hand-written provider oracles, and `checkModuleLayout` for the Get Modular module layout rules and the modules-per-feature metric. Both checks collect every difference or violation before throwing one structured error.
  
  Migration (0.2 -> 0.3)
  
  - Better: consumer tests can state provider decisions once and check source layout without a separate parser.
  - Codemod: none - pure addition.
  - By hand: add the new `ConformanceErrorCode` values `conformance.wiring.mismatch` and `conformance.layout.violation` to exhaustive error-code maps when they must cover every code.
  - Check: typecheck, then the composition smoke tests.
  
  Authoring surface changed: no

### Patch Changes

- Updated dependencies [2f33631]
- Updated dependencies [2f33631]
  - @get-modular/core@0.5.0
  - @get-modular/assembly@0.5.0

## 0.2.0

### Minor Changes

- d817bf7: Add `checkNamespaces({ namespace, declarations })`: one synchronous call checks the namespace rules of the Consumer Module Standard for a product. `moduleId` and `implementationId` lie in the namespace at a segment boundary, and `owner.authority` equals the first segment of `moduleId`. It collects every violation and throws `conformance.namespaces.violation` with `details.violations`.
  
  Migration:
  
  - Better: one call checks the namespace rules instead of a hand-written loop.
  - Codemod: none - one new union member of `ConformanceErrorCode`.
  - By hand: exhaustive maps over `ConformanceErrorCode` add `conformance.namespaces.violation`.
  
  Authoring surface changed: no

### Patch Changes

- d171008: `ContractValue` reads the value type from the contract descriptor instead of indexing `CapabilitiesOf`. The resulting type is unchanged.
  
  Authoring surface changed: no
- d9f6277: Upgrade `@get-modular/conformance` to 0.2.0 together with `@get-modular/core` and `@get-modular/assembly` 0.4.0: conformance 0.2.0 declares them as `^0.4.0` peers (`@get-modular/resources` stays `^0.1.0`), and conformance 0.1.0 fails against Assembly 0.4.0 (its peer ranges end at `^0.3.0`, and its `ContractValue` indexes `CapabilitiesOf<T>`, which fails with TS2536 under `skipLibCheck: false`).
  
  Migration:
  
  - Better: one upgrade step keeps the test kit and the packages it checks in agreement.
  - Codemod: none. This is a version note.
  - By hand: raise `@get-modular/conformance` to `^0.2.0` in the same change that raises `@get-modular/core` and `@get-modular/assembly` to `^0.4.0`.
  - Check: typecheck, then the composition smoke tests.
  
  Authoring surface changed: no
- Updated dependencies [d171008]
- Updated dependencies
- Updated dependencies
- Updated dependencies [2a83057]
  - @get-modular/assembly@0.4.0
  - @get-modular/core@0.4.0

## 0.1.0

### Minor Changes

- a01a129: Add `@get-modular/conformance` (ADR-0033): test harness and contract suites for modules and composition roots.
  
  - `isolate(api, { declaration, factory, dependencies })` builds one module through a real Assembly run, with
    each dependency as an input module and the module scope of production.
  - `smoke({ api, compose })` runs a composition root once, then again with a failure and an abort injected at every
    module, and requires each attempt to close complete.
  - `contractSuite(contract, cases)` and `runContractSuite(suite, subject, test)` check one contract against any
    implementation, one fresh scope per case; a suite for another revision throws before registering tests.
  - `guardHandles()` compares active handle types before and after a test.
  - Errors carry stable `conformance.<area>.<reason>` codes. Core, Assembly and resources are peer dependencies.
  
  Authoring surface changed: yes

### Patch Changes

- Updated dependencies [3c28a02]
- Updated dependencies [345bad1]
- Updated dependencies [fcb3a32]
- Updated dependencies [fcb3a32]
  - @get-modular/resources@0.1.0
  - @get-modular/assembly@0.3.0
  - @get-modular/core@0.3.0
