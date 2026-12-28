import { declareModule, defineContract, type CapabilitiesOf } from "@get-modular/assembly";
import { many, required } from "@get-modular/core";
import { Context, Effect, Scope } from "effect";
import { implement } from "../dist/index.js";
import { isolate } from "../dist/testing.js";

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
