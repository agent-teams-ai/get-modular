import { declareModule, defineContract, type CapabilitiesOf } from "@get-modular/assembly";
import { required } from "@get-modular/core";
import { Data, Effect } from "effect";
import { effectFor, implement, type EffectAssembly } from "../dist/index.js";

export interface Service { readonly call: (gate: Effect.Effect<void>) => Effect.Effect<string> }
export const ServicePort = defineContract<Service>()({ id: "testing/service", revision: 1 });
export const BasePort = defineContract<{ readonly name: string }>()({ id: "testing/base", revision: 1 });
export const MiddlePort = defineContract<{ readonly name: string }>()({ id: "testing/middle", revision: 1 });
export interface Ports extends CapabilitiesOf<typeof ServicePort | typeof BasePort | typeof MiddlePort> {}

export class BootFailure extends Data.TaggedError("BootFailure")<{ readonly step: string }> {}

/** Test resources; `live` is what the harness asks after close. */
export function makeWorld() {
  const world = {
    acquired: 0,
    released: 0,
    live: (): number => world.acquired - world.released,
    resource: (release: Effect.Effect<void> = Effect.void) => Effect.acquireRelease(
      Effect.sync(() => { world.acquired += 1; }),
      () => Effect.andThen(release, Effect.sync(() => { world.released += 1; })),
    ),
  };
  return world;
}

const owner = { authority: "testing", path: ["fixture"] };
const declaration = declareModule({
  moduleId: "testing/module", implementationId: "testing/module-v1", owner,
  provides: [ServicePort.provide()], slots: [],
});
const service = (): Service => ({ call: gate => Effect.as(gate, "called") });
export const product = () => {
  const value = service();
  return { instance: value, capabilities: { [ServicePort.id]: value } };
};

/** A module with no dependencies whose construction is `build` and then a working service. */
export const moduleOf = <E, R>(build: Effect.Effect<unknown, E, R>) =>
  implement<Ports>()(declaration, () => Effect.map(build, product));

class Prototyped { call(gate: Effect.Effect<void>) { return Effect.as(gate, "prototype"); } }
export const prototyped = (build: Effect.Effect<unknown, never, import("effect").Scope.Scope>) =>
  implement<Ports>()(declaration, () => Effect.map(build, () => {
    const value: Service = new Prototyped();
    return { instance: value, capabilities: { [ServicePort.id]: value } };
  }));

const baseDeclaration = declareModule({
  moduleId: "testing/base", implementationId: "testing/base-v1", owner, provides: [BasePort.provide()], slots: [],
});
const middleDeclaration = declareModule({
  moduleId: "testing/middle", implementationId: "testing/middle-v1", owner,
  provides: [MiddlePort.provide()], slots: [BasePort.slot("base", required())],
});
const appDeclaration = declareModule({
  moduleId: "testing/app", implementationId: "testing/app-v1", owner, provides: [],
  slots: [BasePort.slot("base", required()), MiddlePort.slot("middle", required())],
});

/** base <- middle <- app and base <- app: one diamond over three modules. */
export function diamond(world: ReturnType<typeof makeWorld>, releaseBase: Effect.Effect<void> = Effect.void) {
  const base = implement<Ports>()(baseDeclaration, () => Effect.map(world.resource(releaseBase), () => {
    const value = { name: "base" };
    return { instance: value, capabilities: { [BasePort.id]: value } };
  }));
  const middle = implement<Ports>()(middleDeclaration, () => Effect.map(world.resource(), () => {
    const value = { name: "middle" };
    return { instance: value, capabilities: { [MiddlePort.id]: value } };
  }));
  const app = implement<Ports>()(appDeclaration, () => Effect.map(world.resource(), () => ({ instance: "app", capabilities: {} })));
  return (api: EffectAssembly<Ports>) => api.prepare({ profileId: "testing/diamond", modules: [base, middle, app], roots: { app } });
}

/** A root that ignores the api it is given. */
export function foreignRoot(world: ReturnType<typeof makeWorld>) {
  return (_api: EffectAssembly<Ports>) => diamond(world)(effectFor<Ports>());
}
