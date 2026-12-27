# Changelog

## 0.3.0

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
  - @get-modular/resources@0.3.0

## 0.2.2

### Patch Changes

- 63ff653: Publish the current package guides and qualification metadata with new versions.
- Updated dependencies [63ff653]
  - @get-modular/resources@0.2.3

## 0.2.1

### Patch Changes

- 558d3fc: Keep Assembly's returned composition consistent with the immutable instructions
  it executes, include inferred bindings in the existing preparation limits, and
  reuse frozen provider candidates across repeated unresolved slots.
  
  Close deep resource trees without call-stack overflow while preserving cleanup
  order, reentrant abort notification, debt, escalation and retry. Successfully
  detached children stop retaining their parent resource graph.
  
  Validate deep Observation data iteratively while preserving graph identity,
  cycles, descriptor checks and validation before freezing. Public APIs and
  dependency boundaries remain unchanged.
  
  Advance Core with Assembly to preserve their exact version pair. Core's runtime
  semantics are unchanged; release admission and publication remain separate.
- Updated dependencies [558d3fc]
  - @get-modular/resources@0.2.2

## 0.2.0

### Minor Changes

- a824f33: Keep load cleanup pending until its loader settles after escalation. Report
  `observation.load.still-running` through the owner error sink with the active
  run's revision instead of finishing cleanup with a failed debt. Earlier resources
  remain held while that loader, including its finally work, is still running.

  Migration (0.1 -> 0.2)

  Better: escalation cannot release the dependencies of a still-running load.

  Codemod: none - choosing shutdown deadlines and retained ownership is semantic.

  By hand: observe the error sink for still-running reports; use Resources abandon
  for bounded waiting and retain the original close promise and dependencies.
  Do not await an escalated close expecting a terminal failed debt or automatically
  retry cleanup to observe late completion.

  Check: typecheck, then composition smoke and held-loader shutdown tests through
  the installed public packages.

### Patch Changes

- Updated dependencies [ddf1e0b]
  - @get-modular/resources@0.2.1

## 0.1.0

### Minor Changes

- 3e59595: Add `@get-modular/observation` (ADR-0034): state with one writer, read-only facets and subscriptions owned by the
  subscriber's resource scope.
  
  - `createStore(initial, { name, resources, reportError })` creates a store whose key set is fixed by `initial`. The
    owner keeps `read`, `set`, `readonly` and `close`; other modules receive `store.readonly()`, which has `read`,
    `watch` and `load`.
  - `watch(snapshot, { resources, name, onChange })` follows exactly the keys of a snapshot from its revision.
    `load(snapshot, { resources, name, loader, onLoading, onResult, onError })` keeps an asynchronous result in step
    with them: one run at a time, stale results dropped.
  - Subscriptions bind to the subscriber's `resources.signal` and end when that scope starts closing; a load drains its
    running run in a `load:<name>` child scope.
  - Delivery runs in a later task, coalesced, and every callback is isolated: failures go to the owner's `reportError`.
    A handler that changes a key it follows fails with `observation.delivery.echo`; chains deeper than 64 steps fail
    with `observation.delivery.cascade`.
  - `@get-modular/observation/testing` gives test files `liveSubscriptions`, `delivered`, `settled` and `asyncDetection`.
  - Errors carry stable `observation.<area>.<reason>` codes. `@get-modular/resources` is the only peer dependency.
  
  Authoring surface changed: yes

### Patch Changes

- Updated dependencies [3e59595]
- Updated dependencies [3e59595]
  - @get-modular/resources@0.2.0
