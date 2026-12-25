import { input as inputEntry, snapshotFactoryProduct } from "@get-modular/assembly";
import type { CreatedEntry, FactoryProduct } from "@get-modular/assembly";
import { compileComposition } from "@get-modular/core";
import type { ModuleDeclaration } from "@get-modular/core";
import {
  ConformanceError, fakeDependencies, guardHandles, portMemberViolations, portViolationError,
} from "@get-modular/conformance";
import type { FakeDependencies, HandleGuard } from "@get-modular/conformance";
import { Cause, Context, Effect, Exit, Layer, Scope } from "effect";
import { createEffectAssembly, implement } from "../construction/factory.js";
import type {
  AnyEffectModuleEntry, EffectCapabilitiesOf, EffectDependenciesOf, EffectInstanceOf, EffectRequirementsOf,
} from "../construction/types.js";
import type { EffectCloseReport, EffectIsolated, EffectTestingOptions } from "./types.js";

/** The harness builds entries at run time, so it talks to the native family through map-free views. */
export type LooseFactory = (dependencies: unknown) => unknown;
export interface LooseEntry {
  readonly declaration: ModuleDeclaration;
  readonly factory: LooseFactory;
}
export type LooseLayer = Layer.Layer<RootId, unknown, never>;
export interface LoosePrepared {
  readonly layer: (root: typeof Root, options: { readonly inputs?: unknown }) => LooseLayer;
}
export type LoosePreparation =
  | { readonly status: "prepared"; readonly prepared: LoosePrepared }
  | { readonly status: "failed"; readonly error: { readonly code: string; readonly cause: unknown } };
export interface LoosePrepareInput {
  readonly modules: readonly unknown[];
  readonly roots: Readonly<Record<string, unknown>>;
  readonly inputs?: Readonly<Record<string, unknown>> | undefined;
  readonly composition?: unknown;
}
export interface LooseAssembly {
  readonly prepare: (input: LoosePrepareInput) => Promise<LoosePreparation>;
}

type RootId = { readonly _root: unique symbol };
/** The one root key every harness build publishes its roots under. */
export const Root: Context.Service<RootId, Readonly<Record<string, unknown>>> =
  Context.Service<RootId, Readonly<Record<string, unknown>>>("@get-modular/effect/testing/Root");

export const looseAssembly = (): LooseAssembly => createEffectAssembly() as never;
export const looseImplement: (declaration: ModuleDeclaration, factory: LooseFactory) => unknown = implement() as never;
const makeInput: (declaration: ModuleDeclaration) => unknown = inputEntry() as never;

export const invalid = (message: string): ConformanceError =>
  new ConformanceError("conformance.argument.invalid", message);

/** Runs a synchronous check whose `ConformanceError` belongs in the typed channel. */
export const attempt = <A>(check: () => A): Effect.Effect<A, ConformanceError> =>
  Effect.suspend(() => {
    try {
      return Effect.succeed(check());
    } catch (error) {
      return error instanceof ConformanceError ? Effect.fail(error) : Effect.die(error);
    }
  });

export const guardFor = (options: EffectTestingOptions): Effect.Effect<HandleGuard, ConformanceError> =>
  attempt(() => guardHandles({ allow: options.allowHandles }));

/** Records each product exactly as the lowering sees it, so checks read the same frozen capabilities. */
export const recording = (
  declaration: ModuleDeclaration, made: Effect.Effect<unknown, unknown, unknown>, record: (entry: CreatedEntry) => void,
): Effect.Effect<unknown, unknown, unknown> =>
  Effect.tap(made, product => Effect.sync(() => {
    record(snapshotFactoryProduct(declaration, product as FactoryProduct<unknown, Record<string, unknown>>));
  }));

/** Closes a build scope, then asks what stayed alive. Never fails. */
export function closeAndReport(
  scope: Scope.Closeable, exit: Exit.Exit<unknown, unknown>, guard: HandleGuard, options: EffectTestingOptions,
): Effect.Effect<EffectCloseReport> {
  return Effect.gen(function* () {
    const failures: unknown[] = [];
    const closed = yield* Effect.exit(Scope.close(scope, exit));
    if (Exit.isFailure(closed)) failures.push(closed.cause);
    const alive = options.live?.() ?? 0;
    if (alive !== 0) failures.push(new Error(`${String(alive)} test resource(s) still alive after close`));
    yield* Effect.tryPromise({ try: () => guard.check(), catch: error => error }).pipe(
      Effect.match({ onFailure: error => { failures.push(error); }, onSuccess: () => {} }));
    return Object.freeze({ complete: failures.length === 0, failures: Object.freeze(failures) });
  });
}

function checkArguments(entry: unknown, options: unknown): FakeDependencies {
  if (typeof entry !== "object" || entry === null || typeof options !== "object" || options === null) {
    throw invalid("isolate() requires a module entry and an options record");
  }
  const { declaration } = entry as LooseEntry;
  const { dependencies } = options as { readonly dependencies?: unknown };
  const fakes = fakeDependencies(declaration, dependencies);
  const slots = new Set(declaration.slots.map(slot => slot.slotId));
  const unknown = Object.keys(dependencies as object).find(key => !slots.has(key));
  if (unknown !== undefined) {
    throw invalid(`isolate() received dependency ${unknown}, which is not a slot of ${declaration.implementationId}`);
  }
  return fakes;
}

type Built = { readonly prepared: LoosePrepared; readonly inputs: Record<string, unknown> | undefined };

/** Composes the module with one input provider per dependency and prepares it natively. */
function prepareIsolated(
  wrapped: LooseEntry, { fakes, providers }: FakeDependencies,
): Effect.Effect<Built, ConformanceError> {
  return Effect.gen(function* () {
    const { declaration } = wrapped;
    const declarations = [declaration, ...fakes.map(fake => fake.declaration)];
    const composition = yield* Effect.promise(() => compileComposition({
      declarations,
      profile: {
        kind: "get-modular.composition-profile", schemaVersion: 1, profileId: "conformance/isolate",
        roots: [declaration.moduleId],
        selections: declarations.map(({ moduleId, implementationId }) => ({ moduleId, implementationId })),
        bindings: declaration.slots.map(slot => ({
          consumerImplementationId: declaration.implementationId,
          slotId: slot.slotId,
          providerImplementationIds: providers.get(slot.slotId) ?? [],
        })),
      },
    }));
    if (!composition.ok) {
      return yield* Effect.fail(new ConformanceError("conformance.isolate.construction-failed",
        `${declaration.implementationId} cannot be composed with its dependencies: ${
          composition.diagnostics.map(diagnostic => diagnostic.code).join(", ")}`,
        { details: { diagnostics: composition.diagnostics } }));
    }
    const inputEntries = Object.fromEntries(fakes.map(fake => [fake.alias, makeInput(fake.declaration)]));
    const preparation = yield* Effect.promise(() => looseAssembly().prepare({
      composition, modules: [wrapped], roots: { module: wrapped },
      ...fakes.length === 0 ? {} : { inputs: inputEntries },
    }));
    if (preparation.status !== "prepared") {
      return yield* Effect.fail(new ConformanceError("conformance.isolate.construction-failed",
        `${declaration.implementationId} was not prepared: ${preparation.error.code}`,
        { cause: preparation.error.cause, details: { preparation } }));
    }
    return {
      prepared: preparation.prepared,
      inputs: fakes.length === 0 ? undefined : Object.fromEntries(fakes.map(fake => [fake.alias, fake.record])),
    };
  });
}

const interruptedOnly = (cause: Cause.Cause<unknown>): boolean =>
  !cause.reasons.some(reason => Cause.isFailReason(reason) || Cause.isDieReason(reason));

/** A build that did not succeed closes its scope first; interruption stays interruption. */
function abandon(
  scope: Scope.Closeable, implementationId: string, cause: Cause.Cause<unknown>,
): Effect.Effect<never, ConformanceError> {
  return Effect.flatMap(Effect.exit(Scope.close(scope, Exit.failCause(cause))), closed => {
    const whole = Exit.isFailure(closed) ? Cause.combine(cause, closed.cause) : cause;
    return interruptedOnly(whole)
      ? Effect.failCause(whole as Cause.Cause<never>)
      : Effect.fail(new ConformanceError("conformance.isolate.construction-failed",
        `${implementationId} failed to build: ${Cause.pretty(whole)}`, { cause: whole }));
  });
}

/** Registers the safety net in the caller's scope and returns the once-only close. */
function ownClose(
  implementationId: string, cleanup: Effect.Effect<EffectCloseReport>,
): Effect.Effect<Effect.Effect<EffectCloseReport>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const cached = yield* Effect.cached(Effect.uninterruptible(cleanup));
    let requested = false;
    const close = Effect.suspend(() => { requested = true; return cached; });
    yield* Effect.addFinalizer(() => requested ? Effect.void : Effect.flatMap(close, report => report.complete
      ? Effect.void
      : Effect.die(new ConformanceError("conformance.cleanup.incomplete",
        `${implementationId} did not clean up completely`, { details: report }))));
    return close;
  });
}

function build(
  entry: LooseEntry, fakes: FakeDependencies, options: EffectTestingOptions,
): Effect.Effect<EffectIsolated<unknown, unknown>, ConformanceError, Scope.Scope> {
  return Effect.gen(function* () {
    const { declaration } = entry;
    const { implementationId } = declaration;
    const guard = yield* guardFor(options);
    let created: CreatedEntry | undefined;
    const wrapped = looseImplement(declaration, dependencies => {
      const made = entry.factory(dependencies);
      return Effect.isEffect(made) ? recording(declaration, made, product => { created = product; }) : made;
    }) as LooseEntry;
    const { prepared, inputs } = yield* prepareIsolated(wrapped, fakes);
    return yield* Effect.uninterruptibleMask(restore => Effect.gen(function* () {
      const scope = yield* Scope.make();
      const built = yield* Effect.exit(restore(Layer.buildWithScope(prepared.layer(Root, { inputs }), scope)));
      if (Exit.isFailure(built)) return yield* abandon(scope, implementationId, built.cause);
      const product = created as CreatedEntry;
      const violations = yield* Effect.exit(attempt(() =>
        portMemberViolations([{ implementationId, capabilities: product.capabilities }])));
      if (Exit.isFailure(violations) || violations.value.length > 0) {
        const report = yield* closeAndReport(scope, Exit.void, guard, options);
        return yield* Exit.isFailure(violations)
          ? Effect.failCause(violations.cause)
          : Effect.fail(portViolationError(violations.value, { report }));
      }
      const close = yield* ownClose(implementationId, closeAndReport(scope, Exit.void, guard, options));
      return {
        instance: Context.get(built.value, Root)["module"],
        capabilities: product.capabilities,
        close,
      };
    }));
  });
}

/**
 * Builds one native module through the public composition path: each dependency becomes an input module of its
 * own, so the module sees the same frozen records and product check as in production.
 */
export function isolate<const E extends AnyEffectModuleEntry<unknown>>(
  entry: E,
  options: { readonly dependencies: EffectDependenciesOf<E> } & EffectTestingOptions,
): Effect.Effect<EffectIsolated<EffectInstanceOf<E>, EffectCapabilitiesOf<E>>, ConformanceError,
  Scope.Scope | EffectRequirementsOf<E>> {
  return Effect.flatMap(
    attempt(() => checkArguments(entry, options)),
    fakes => build(entry as never, fakes, options),
  ) as never;
}
