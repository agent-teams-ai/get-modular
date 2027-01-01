import type { AssemblyOutcome, CreatedEntry, FactoryContext, ReturnedProduct, RootInstances, RunErrorCode, RunOptions } from "./types.js";
import { validateScope, type CommitCreated, type Program } from "./ports.js";
import { SnapshotFault } from "./snapshot.js";
import { captureWiringInputs, injectionDependencies, snapshotFactoryProduct } from "./wiring-values.js";

type Settlement =
  | { readonly kind: "returned"; readonly product: unknown }
  | { readonly kind: "rejected"; readonly cause: unknown }
  | { readonly kind: "unsupported"; readonly cause: unknown };
type ObservedSettlement = { readonly settlement: Settlement };
// This fallback trusts Promise and its prototype, then, constructor and species;
// Object.hasOwn/getOwnPropertyDescriptor/getPrototypeOf; Reflect.ownKeys/apply;
// and Symbol.species as installed before module load. Capture without invoking
// accessors and refuse fallback if the Promise descriptors subsequently change.
const intrinsicPromise = Promise;
const promisePrototype = intrinsicPromise.prototype;
const hasOwn = Object.hasOwn;
const getOwnDescriptor = Object.getOwnPropertyDescriptor;
const getPrototype = Object.getPrototypeOf;
const ownKeys = Reflect.ownKeys;
const intrinsicApply = Reflect.apply;
const speciesKey = Symbol.species;
const intrinsicThen = getOwnDescriptor(promisePrototype, "then");
const intrinsicConstructor = getOwnDescriptor(promisePrototype, "constructor");
const intrinsicSpecies = getOwnDescriptor(intrinsicPromise, speciesKey);
const descriptorFields = ["value", "writable", "get", "set", "enumerable", "configurable"] as const;
function hasKey(value: PropertyKey | undefined): value is PropertyKey {return value !== undefined;}
function sameDescriptor(left: PropertyDescriptor | undefined, right: PropertyDescriptor | undefined): boolean {
  if (left === undefined || right === undefined) {return false;}
  for (let index = 0; index < descriptorFields.length; index++) {
    const key = descriptorFields[index];
    if (!hasKey(key)) {return false;}
    const leftOwn = hasOwn(left, key);
    if (leftOwn !== hasOwn(right, key) || (leftOwn && left[key] !== right[key])) {return false;}
  }
  return true;
}
const ignoreSettlement = () => {};
function observeRejectedUnsupported(carrier: object, ownConstructor: PropertyDescriptor | undefined): void {
  // Never read an own constructor accessor or consult a user-supplied species.
  if (ownConstructor !== undefined && (!hasOwn(ownConstructor, "value") || ownConstructor.value !== intrinsicPromise)) {return;}
  if (intrinsicThen === undefined || !hasOwn(intrinsicThen, "value") || typeof intrinsicThen.value !== "function"
    || intrinsicConstructor === undefined || !hasOwn(intrinsicConstructor, "value") || intrinsicConstructor.value !== intrinsicPromise
    || intrinsicSpecies === undefined || !hasOwn(intrinsicSpecies, "get") || typeof intrinsicSpecies.get !== "function"
    || !hasOwn(intrinsicSpecies, "set") || intrinsicSpecies.set !== undefined
    || !sameDescriptor(intrinsicThen, getOwnDescriptor(promisePrototype, "then"))
    || !sameDescriptor(intrinsicConstructor, getOwnDescriptor(promisePrototype, "constructor"))
    || !sameDescriptor(intrinsicSpecies, getOwnDescriptor(intrinsicPromise, speciesKey))) {return;}
  try {
    // Intrinsic then performs the native Promise brand check before species.
    // Its two callbacks never return a product or throw. Fake Promise-shaped
    // objects fail the brand check without reading their `then` property.
    const intrinsic: unknown = intrinsicThen.value;
    if (typeof intrinsic !== "function") {return;}
    void intrinsicApply(intrinsic, carrier, [ignoreSettlement, ignoreSettlement]);
  } catch {
    // Unsupported fake carriers or altered intrinsics remain unassimilated.
  }
}
function nullRecord(): Record<string, unknown> {
  const value: Record<string, unknown> = {};
  Object.setPrototypeOf(value, null);
  return value;
}
function observed(settlement: Settlement): ObservedSettlement {
  const envelope: ObservedSettlement = { settlement };
  Object.setPrototypeOf(envelope, null);
  return Object.freeze(envelope);
}
async function observe(carrier: unknown): Promise<ObservedSettlement> {
  if (carrier === null || typeof carrier !== "object" || getPrototype(carrier) !== promisePrototype) {
    throw new TypeError("Expected a current-realm ordinary Promise");
  }
  // In particular, reject an own constructor getter before species lookup.
  const keys = ownKeys(carrier);
  let hasConstructor = false;
  for (let index = 0; index < keys.length; index++) {if (keys[index] === "constructor") {hasConstructor = true; break;}}
  for (let index = 0; index < keys.length; index++) {
    const key = keys[index];
    if (!hasKey(key)) {throw new TypeError("Factory Promise has invalid own keys");}
    // Node async context tracking attaches opaque symbol data to native Promises.
    const descriptor = getOwnDescriptor(carrier, key);
    if (descriptor === undefined || typeof key !== "symbol" || !hasOwn(descriptor, "value")) {
      const ownConstructor = !hasConstructor ? undefined
        : key === "constructor" ? descriptor : getOwnDescriptor(carrier, "constructor");
      observeRejectedUnsupported(carrier, ownConstructor);
      throw new TypeError("Factory Promise must have no own string properties or accessors");
    }
  }
  return new Promise<ObservedSettlement>((resolve) => {
    try {
      const then = Promise.prototype.then.bind(carrier);
      void then(
        (product: unknown) => { resolve(observed(Object.freeze({ kind: "returned" as const, product }))); },
        (cause: unknown) => { resolve(observed(Object.freeze({ kind: "rejected" as const, cause }))); },
      );
    } catch (cause) {
      resolve(observed(Object.freeze({ kind: "unsupported" as const, cause })));
    }
  });
}
function rootInstances<R>(program: Readonly<Program>, createdById: ReadonlyMap<string, CreatedEntry>): RootInstances<R> {
  const roots = nullRecord();
  for (const root of program.roots) {
    const entry = createdById.get(root.implementationId);
    if (!entry) {throw new Error("assembly.internal.missing-root");}
    roots[root.alias] = entry.instance;
  }
  return Object.freeze(roots) as RootInstances<R>;
}
// Every input is checked before the first factory. Values stay opaque and borrowed:
// only data descriptors are read, so no accessor runs and nothing is frozen.
function admitInputs(program: Program, value: unknown): ReadonlyMap<string, CreatedEntry> | SnapshotFault {
  try { return captureWiringInputs(program, value); }
  catch (cause) {
    if (cause instanceof SnapshotFault) {return cause;}
    throw cause;
  }
}
type Invocation =
  | { readonly kind: "returned"; readonly product: unknown }
  | { readonly kind: "failed"; readonly code: RunErrorCode; readonly cause: unknown };
// One factory call and its carrier observation, kept apart so runAttempt stays within the complexity limit.
async function invokeFactory(step: Program["steps"][number], dependencies: Readonly<Record<string, unknown>>,
  context: FactoryContext): Promise<Invocation> {
  let carrier: unknown;
  try {
    if (step.metadata.input === true) {throw new Error("assembly.internal.input-invoked");}
    carrier = step.metadata.factory(dependencies, context);
  } catch (cause) {
    return { kind: "failed", code: "assembly.run.factory-threw", cause };
  }
  let settlement: Settlement;
  try {
    ({ settlement } = await observe(carrier));
  } catch (cause) {
    return { kind: "failed", code: "assembly.run.unsupported-carrier", cause };
  }
  if (settlement.kind === "rejected") {return { kind: "failed", code: "assembly.run.factory-rejected", cause: settlement.cause };}
  if (settlement.kind === "unsupported") {return { kind: "failed", code: "assembly.run.unsupported-carrier", cause: settlement.cause };}
  return { kind: "returned", product: settlement.product };
}
type ContextFailure = { readonly implementationId: string; readonly cause: unknown };
function validateContexts(program: Program, scope: unknown): ContextFailure | undefined {
  for (const { metadata } of program.steps) {
    const validator = metadata.factory?.[validateScope];
    if (validator === undefined) {continue;}
    try {
      const checked = validator(scope);
      if (checked !== scope) {
        // A malformed asynchronous validator may reject after this synchronous refusal.
        // Observe ordinary Promise carriers without awaiting or assimilating arbitrary thenables.
        void observe(checked).catch(() => {});
        throw new TypeError("Scope validator must return the supplied scope");
      }
    } catch (cause) {return { implementationId: metadata.declaration.implementationId, cause };}
  }
  return undefined;
}
export async function runAttempt<R>(
  program: Program, options: RunOptions | undefined, commit: CommitCreated,
): Promise<AssemblyOutcome<R>> {
  const journal: CreatedEntry[] = [];
  const createdById = new Map<string, CreatedEntry>();
  let signal: AbortSignal | undefined;
  let current: string | undefined;
  let returned: ReturnedProduct | undefined;
  const failed = (phase: "inputs" | "context" | "factory" | "completion" | "internal", code: RunErrorCode, cause: unknown): AssemblyOutcome<R> => Object.freeze({
    status: "failed", phase, code, cause, implementationId: current, returned,
    created: Object.freeze(journal),
    cancellation: signal?.aborted === true ? Object.freeze({ reason: signal.reason as unknown }) : undefined,
  });
  const cancelledIfAborted = (activeSignal: AbortSignal): AssemblyOutcome<R> | undefined => activeSignal.aborted
    ? Object.freeze({ status: "cancelled", reason: activeSignal.reason as unknown, created: Object.freeze(journal) })
    : undefined;
  const capability = (id: string, key: string): unknown => {
    const provider = createdById.get(id);
    if (!provider || !Object.hasOwn(provider.capabilities, key)) {throw new Error("assembly.internal.missing-capability");}
    return provider.capabilities[key];
  };
  try {
    const activeSignal = options?.signal ?? new AbortController().signal;
    signal = activeSignal;
    const context: FactoryContext = Object.freeze({ signal: activeSignal, scope: options?.scope });
    const cancelledBeforeRun = cancelledIfAborted(activeSignal);
    if (cancelledBeforeRun !== undefined) {return cancelledBeforeRun;}
    const supplied = admitInputs(program, options?.inputs);
    if (supplied instanceof SnapshotFault) {return failed("inputs", "assembly.run.invalid-inputs", supplied);}
    const invalidContext = validateContexts(program, context.scope);
    if (invalidContext !== undefined) {
      current = invalidContext.implementationId;
      return failed("context", "assembly.run.invalid-context", invalidContext.cause);
    }
    for (const step of program.steps) {
      const implementationId = step.metadata.declaration.implementationId;
      current = implementationId;
      const cancelledBeforeFactory = cancelledIfAborted(activeSignal);
      if (cancelledBeforeFactory !== undefined) {return cancelledBeforeFactory;}
      const input = supplied.get(implementationId);
      // A borrowed input provides capabilities but never enters `created`.
      if (input !== undefined) { createdById.set(implementationId, input); continue; }
      const invoked = await invokeFactory(step, injectionDependencies(step.injections, capability), context);
      if (invoked.kind === "failed") {return failed("factory", invoked.code, invoked.cause);}
      // Retain the raw fulfillment before inspecting any part of the product.
      returned = Object.freeze({ implementationId, product: invoked.product });
      let entry: CreatedEntry;
      try {
        entry = snapshotFactoryProduct(step.metadata.declaration, invoked.product);
      } catch (cause) {
        if (cause instanceof SnapshotFault) {return failed("completion", "assembly.run.invalid-product", cause);}
        throw cause;
      }
      const position = journal.length;
      try {
        commit(journal, entry);
      } finally {
        // A helper throwing after append has already transferred this product.
        if (journal.length === position + 1 && journal[position] === entry) {returned = undefined;}
      }
      if (returned !== undefined) {throw new Error("assembly.internal.uncommitted-product");}
      createdById.set(implementationId, entry);
    }
    const roots = rootInstances<R>(program, createdById);
    const cancelledAfterFulfillment = cancelledIfAborted(activeSignal);
    if (cancelledAfterFulfillment !== undefined) {return cancelledAfterFulfillment;}
    return Object.freeze({
      status: "succeeded", roots, created: Object.freeze(journal),
    });
  } catch (cause) {
    return failed("internal", "assembly.run.internal", cause);
  }
}

// Factory products, instance objects, capability values and causes are opaque.
// Only records and arrays allocated for the assembly protocol are frozen.
