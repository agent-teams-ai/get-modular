# @get-modular/effect

## 0.4.1

### Patch Changes

- 1f16208: Correct the native Effect installation instructions for the 0.4 release line.
  Use matching Core and Assembly 0.9.0 with Effect 4.2.2. Document the optional
  Conformance 0.7.0 and Resources 0.3.0 testing dependencies separately.
- 1f16208: Allow native smoke tests to supply a synchronous input-record recipe for each
  actual attempt. Existing static input records keep their reuse semantics. The
  recipe creates borrowed views only; it adds no acquisition or disposal owner.
- Updated dependencies [d379512]
- Updated dependencies [c4189fe]
  - @get-modular/assembly@0.10.0
  - @get-modular/core@0.10.0
  - @get-modular/conformance@0.7.1

## 0.4.0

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
  - @get-modular/conformance@0.7.0

## 0.3.0

### Minor Changes

- 053f057: `@get-modular/effect/testing` adds `isolate` and `smoke` for native Effect
  modules. It needs the optional peer `@get-modular/conformance`, which now
  exports `fakeDependencies`, `portMemberViolations`, `portViolationError` and the
  error code `conformance.cleanup.incomplete`.

### Patch Changes

- Updated dependencies [4f4c029]
- Updated dependencies [053f057]
  - @get-modular/core@0.8.1
  - @get-modular/assembly@0.8.1
  - @get-modular/conformance@0.6.0

## 0.2.0

### Minor Changes

- b018926: Qualify the adapter against Effect 4.2.2. The exact `effect` peer moves from
  4.1.4 to 4.2.2. The package API is unchanged.
  
  Migration (0.1 -> 0.2)
  
  Better: Effect 4.2 fixes, including `Effect.all` and `Effect.forEach` skipping
  pending work and waiting for cleanup when a sibling fails during startup.
  
  Codemod: none - this is a dependency version move, not a source change here.
  
  By hand: upgrade `effect` and `@get-modular/effect` together, then review the
  Effect changelog from 4.1.4 to 4.2.2 for your own use of Effect.
  
  Check: typecheck, then the composition smoke tests.

## 0.1.2

### Patch Changes

- 63ff653: Publish the current package guides and qualification metadata with new versions.

## 0.1.1

### Patch Changes

- 56b98f8: Document the published package and its qualified Effect peer in the npm README.

## 0.1.0

### Minor Changes

- f311b13: Add optional native Effect construction over Get Modular's verified compositions.
  Assembly exposes a neutral preparation boundary shared by its existing Promise
  executor and the new Effect package. Ordinary Promise authoring, inference and
  execution keep their existing contracts and do not acquire an Effect dependency.
  Core receives the coordinated minor version required by the existing exact
  Core/Assembly release pair; this is a release metadata change, with no Core API
  or runtime change.
  
  The initial Effect package provides native factories, precise local bindings,
  typed construction errors and requirements, declared borrowed inputs and native
  Layer ownership. Its usage guide ships in the package. Effect owns native resource
  execution; the application continues to own admission and the lifetime of work.
  
  Effect is initially qualified against the exact catalog version 4.1.4. Consumers
  adopting native construction must install the matching newly released Core,
  Assembly and Effect packages together; published Assembly 0.7.1 has no neutral bridge.
  Existing Promise consumers require no source migration. Resource ownership changes
  for intentional native adoption follow the package's integration guide.

### Patch Changes

- Updated dependencies [e6e9746]
- Updated dependencies [28500bb]
- Updated dependencies [f311b13]
- Updated dependencies [558d3fc]
  - @get-modular/core@0.8.0
  - @get-modular/assembly@0.8.0

## Unreleased

- Add native Effect factories and Layer construction over Assembly's authenticated
  neutral preparation, retaining typed construction errors and requirements.
- Preserve exact local bindings, diamond sharing and native resource ownership.
- Add borrowed input capture, typed live/fake recipes and one packaged practices
  guide, qualified against Effect 4.1.4.

This is a source candidate. The coordinated release intent is Effect 0.1.0 with
Core and Assembly 0.8.0; no registry publication is claimed by this changelog.
