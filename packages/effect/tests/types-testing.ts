import { declareModule, defineContract, type CapabilitiesOf } from "@get-modular/assembly";
import { many, required } from "@get-modular/core";
import { Context, Effect, Scope } from "effect";
import { implement, input, type EffectAssembly } from "../dist/index.js";
import { isolate, smoke } from "../dist/testing.js";

class Config extends Context.Service<Config, { readonly value: string }>()("testing-types/Config") {}
const Store = defineContract<{ readonly read: () => string }>()({ id: "types/store", revision: 1 });
const Reader = defineContract<{ readonly size: number }>()({ id: "types/reader", revision: 1 });
interface Ports extends CapabilitiesOf<typeof Store | typeof Reader> {}

const entry = implement<Ports>()(declareModule({
  moduleId: "types/reader", implementationId: "types/reader", owner: { authority: "types", path: ["reader"] },
  provides: [Reader.provide()], slots: [Store.slot("store", required())],
}), ({ store }) => Effect.gen(function* () {
  const config = yield* Config;
  const value = { size: config.value.length + store.read().length };
  return { instance: value, capabilities: { [Reader.id]: value } };
}));

export const typed = Effect.gen(function* () {
  const isolated = yield* isolate(entry, { dependencies: { store: { read: () => "x" } } });
  const size: number = isolated.instance.size;
  const provided: number = isolated.capabilities["types/reader"].size;
  return size + provided;
});
const requires: Effect.Effect<number, unknown, Config | Scope.Scope> = typed;
void requires;
// @ts-expect-error the module requires Config
const withoutConfig: Effect.Effect<number, unknown, Scope.Scope> = typed;
void withoutConfig;

// @ts-expect-error a slot is missing
void isolate(entry, { dependencies: {} });
// @ts-expect-error there is no such slot
void isolate(entry, { dependencies: { store: { read: () => "x" }, other: 1 } });
// @ts-expect-error the dependency has the wrong type
void isolate(entry, { dependencies: { store: { read: () => 1 } } });

const collection = implement<Ports>()(declareModule({
  moduleId: "types/readers", implementationId: "types/readers", owner: { authority: "types", path: ["reader"] },
  provides: [], slots: [Store.slot("stores", many({ min: 1, max: 1 }))],
}), ({ stores }) => Effect.succeed({ instance: stores, capabilities: {} }));
const store = { read: () => "x" };
void isolate(collection, { dependencies: { stores: [store] } });
// @ts-expect-error a many slot still requires an array when its maximum is one
void isolate(collection, { dependencies: { stores: store } });

const storeInput = input<Ports>()(declareModule({
  moduleId: "types/store-input", implementationId: "types/store-input", owner: { authority: "types", path: ["reader"] },
  provides: [Store.provide()], slots: [],
}));
const compose = (api: EffectAssembly<Ports>) => api.prepare({
  profileId: "types/testing-inputs", modules: [entry], roots: { reader: entry }, inputs: { store: storeInput },
});
const staticInputs = { store: { "types/store": { read: () => "x" } } };
void smoke({ compose, inputs: staticInputs });
const fresh = smoke({ compose, inputs: () => staticInputs });
const stillRequiresConfig: Effect.Effect<unknown, unknown, Config> = fresh;
void stillRequiresConfig;
// @ts-expect-error input recipes cannot erase construction requirements
const missingConfig: Effect.Effect<unknown, unknown> = fresh;
void missingConfig;
// @ts-expect-error required input aliases remain required
void smoke({ compose });
// @ts-expect-error the recipe must return all required aliases
void smoke({ compose, inputs: () => ({}) });
// @ts-expect-error the recipe preserves capability value types
void smoke({ compose, inputs: () => ({ store: { "types/store": { read: () => 1 } } }) });
// @ts-expect-error a recipe is synchronous, not a resource acquisition Effect
void smoke({ compose, inputs: () => Effect.succeed(staticInputs) });
// @ts-expect-error a recipe is synchronous, not a Promise
void smoke({ compose, inputs: async () => staticInputs });
