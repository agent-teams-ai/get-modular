import type { ModuleDeclaration } from "@get-modular/core";
import type {
  AnyEntry, ContextAdapter, EntryFactory, InputEntry, ModuleEntry, ModuleFactory, NoScope, ValidDeclaration,
} from "./types.js";
import { validateScope, type ExecutableFactory, type ScopeValidator } from "./ports.js";
import { AssemblyBindingError, captureDeclaration, captureInput, createEntryStore, type EntryStore } from "./entry-store.js";
export { AssemblyBindingError, isInputEntry } from "./entry-store.js";

export const promiseEntries: EntryStore<ExecutableFactory> = createEntryStore<ExecutableFactory>();
export const metadataFor: EntryStore<ExecutableFactory>["metadataFor"] = promiseEntries.metadataFor;
export const isModuleEntry: EntryStore<ExecutableFactory>["isModuleEntry"] = promiseEntries.isModuleEntry;

/** Creates a slot-free input entry `{ declaration }`. */
export function input<C>() {
  return function inputEntry<const D extends ModuleDeclaration & { readonly slots: readonly [] }>(
    declaration: D & NoInfer<ValidDeclaration<C, D>>,
  ): InputEntry<C, D> {
    return captureInput(declaration) as InputEntry<C, D>;
  };
}

function invalidFactory(message: string): never {
  throw new AssemblyBindingError("assembly.bind.invalid-factory", new TypeError(message));
}
function validatorFor(adapter: object): ScopeValidator {
  const descriptor = Object.getOwnPropertyDescriptor(adapter, "validateRunScope");
  if (descriptor === undefined || !Object.hasOwn(descriptor, "value") || typeof descriptor.value !== "function") {
    return invalidFactory("Context adapter requires an own synchronous scope validator");
  }
  return descriptor.value as ScopeValidator;
}
function captureExecutable(declaration: ModuleDeclaration, factory: (...args: never[]) => unknown,
  validator: ScopeValidator | undefined): object {
  const executable: ExecutableFactory = function forwardFactory(this: unknown, dependencies, context) {
    return Reflect.apply(factory, this, [dependencies, context]);
  };
  if (validator !== undefined) {Object.defineProperty(executable, validateScope, { value: validator });}
  return promiseEntries.captureSnapshot(declaration, executable);
}
/** Wrap an authentic Promise entry without losing its captured resource requirement. */
export function wrapEntry<E extends AnyEntry>(entry: E, wrap: (factory: EntryFactory) => EntryFactory): E {
  const metadata = promiseEntries.metadataFor(entry);
  if (metadata === undefined || metadata.input === true || typeof wrap !== "function") {
    return invalidFactory("wrapEntry requires an authentic module entry and wrapper");
  }
  const factory = wrap(metadata.factory as EntryFactory);
  if (typeof factory !== "function") {return invalidFactory("Entry wrapper must return a factory function");}
  return captureExecutable(metadata.declaration, factory, metadata.factory[validateScope]) as E;
}

/** Creates a module entry; the optional adapter turns a factory for another context into one for `FactoryContext`. */
export function implement<C>(): {
  <const D extends ModuleDeclaration, I>(declaration: D & NoInfer<ValidDeclaration<C, D>>,
    factory: ModuleFactory<C, NoInfer<D>, I> & { readonly validateRunScope?: never }): ModuleEntry<C, D, I, NoScope>;
  <const D extends ModuleDeclaration, I, X, S>(declaration: D & NoInfer<ValidDeclaration<C, D>>,
    factory: ModuleFactory<C, NoInfer<D>, I, X> & { readonly validateRunScope?: never }, adapter: ContextAdapter<X, S>): ModuleEntry<C, D, I, S>;
} {
  function implementEntry(declaration: unknown, factory: unknown, adapter?: unknown): unknown {
    if (typeof factory !== "function") {throw new AssemblyBindingError("assembly.bind.invalid-factory", new TypeError("Expected a factory function"));}
    if (adapter !== undefined && typeof adapter !== "function") {throw new AssemblyBindingError("assembly.bind.invalid-factory", new TypeError("Expected an adapter function"));}
    const captured = captureDeclaration(declaration);
    if (Object.hasOwn(factory, "validateRunScope")) {
      return invalidFactory("Factory property validateRunScope is reserved; pass an unwrapped factory and scoped as the third argument of implement for Resources");
    }
    const validator = adapter === undefined ? undefined : validatorFor(adapter);
    let adapted: unknown = factory;
    if (adapter !== undefined) {
      try {
        adapted = (adapter as (name: string, factory: unknown) => unknown)(captured.implementationId, factory);
      } catch (cause) {
        throw new AssemblyBindingError("assembly.bind.invalid-factory", cause);
      }
    }
    if (typeof adapted !== "function") {throw new AssemblyBindingError("assembly.bind.invalid-factory", new TypeError("An adapter returns a factory function"));}
    return captureExecutable(captured, adapted as (...args: never[]) => unknown, validator);
  }
  return implementEntry as never;
}
