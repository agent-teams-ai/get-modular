import assert from "node:assert/strict";
import test from "node:test";
import { Cause, Deferred, Effect, Exit, Fiber } from "effect";
import { declareModule, defineContract, type CapabilitiesOf } from "@get-modular/assembly";
import { required } from "@get-modular/core";
import { implement, input, type EffectAssembly } from "../dist/index.js";
import type { EffectSmokeStep } from "../dist/testing.js";
import { isolate, smoke } from "../dist/testing.js";
import { fixture } from "./support.ts";
import { BootFailure, diamond, foreignRoot, makeWorld, moduleOf, prototyped } from "./testing-bad-modules.ts";

const run = <A, E>(effect: Effect.Effect<A, E, import("effect").Scope.Scope>): Promise<A> =>
  Effect.runPromise(Effect.scoped(effect));

/** Lets every ready fiber proceed. */
const turns = Effect.gen(function* () {
  for (let index = 0; index < 20; index += 1) yield* Effect.yieldNow;
});

const codeOf = (error: unknown): unknown => (error as { readonly code?: unknown } | undefined)?.code;
const failureOf = <A, E>(exit: Exit.Exit<A, E>): E => {
  assert.ok(Exit.isFailure(exit), "expected a failure");
  const found = Cause.findErrorOption(exit.cause);
  assert.ok(found._tag === "Some", `expected a typed failure, got ${Cause.pretty(exit.cause)}`);
  return found.value;
};
const assertInterrupted = <A, E>(exit: Exit.Exit<A, E>): void => {
  assert.ok(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause));
  assert.ok(!exit.cause.reasons.some(reason => Cause.isFailReason(reason) || Cause.isDieReason(reason)));
};

test("interrupting before the first acquisition leaves nothing to release", () => run(Effect.gen(function* () {
  const world = makeWorld();
  const started = yield* Deferred.make<void>();
  const gate = yield* Deferred.make<void>();
  const entry = moduleOf(Effect.gen(function* () {
    yield* Deferred.succeed(started, undefined);
    yield* Deferred.await(gate);
    yield* world.resource();
  }));
  const fiber = yield* Effect.forkChild(isolate(entry, { dependencies: {} }));
  yield* Deferred.await(started);
  yield* Fiber.interrupt(fiber);
  assertInterrupted(yield* Fiber.await(fiber));
  assert.equal(world.acquired, 0);
})));

test("interrupting inside an acquisition waits for it and then releases", () => run(Effect.gen(function* () {
  const world = makeWorld();
  const started = yield* Deferred.make<void>();
  const gate = yield* Deferred.make<void>();
  const entry = moduleOf(Effect.acquireRelease(
    Effect.gen(function* () {
      yield* Deferred.succeed(started, undefined);
      yield* Deferred.await(gate);
      world.acquired += 1;
    }),
    () => Effect.sync(() => { world.released += 1; }),
  ));
  const fiber = yield* Effect.forkChild(isolate(entry, { dependencies: {} }));
  yield* Deferred.await(started);
  const interrupting = yield* Effect.forkChild(Fiber.interrupt(fiber));
  yield* turns;
  assert.equal(interrupting.pollUnsafe(), undefined);
  yield* Deferred.succeed(gate, undefined);
  yield* Fiber.join(interrupting);
  assertInterrupted(yield* Fiber.await(fiber));
  assert.deepEqual([world.acquired, world.released], [1, 1]);
})));

test("interrupting between two acquisitions releases the first one", () => run(Effect.gen(function* () {
  const world = makeWorld();
  const reached = yield* Deferred.make<void>();
  const gate = yield* Deferred.make<void>();
  const entry = moduleOf(Effect.gen(function* () {
    yield* world.resource();
    yield* Deferred.succeed(reached, undefined);
    yield* Deferred.await(gate);
    yield* world.resource();
  }));
  const fiber = yield* Effect.forkChild(isolate(entry, { dependencies: {} }));
  yield* Deferred.await(reached);
  yield* Fiber.interrupt(fiber);
  assertInterrupted(yield* Fiber.await(fiber));
  assert.deepEqual([world.acquired, world.released], [1, 1]);
})));

test("a caller interrupted inside a capability call does not block close", () => run(Effect.gen(function* () {
  const world = makeWorld();
  const gate = yield* Deferred.make<void>();
  const isolated = yield* isolate(moduleOf(world.resource()), { dependencies: {}, live: world.live });
  const caller = yield* Effect.forkChild(isolated.instance.call(Deferred.await(gate)));
  yield* turns;
  yield* Fiber.interrupt(caller);
  const report = yield* isolated.close;
  assert.deepEqual(report, { complete: true, failures: [] });
  assert.equal(world.released, 1);
})));

test("two callers of close share one cleanup and one report", () => run(Effect.gen(function* () {
  const world = makeWorld();
  const gate = yield* Deferred.make<void>();
  const isolated = yield* isolate(moduleOf(world.resource(Deferred.await(gate))), { dependencies: {} });
  const first = yield* Effect.forkChild(isolated.close);
  const second = yield* Effect.forkChild(isolated.close);
  yield* turns;
  assert.equal(second.pollUnsafe(), undefined);
  yield* Deferred.succeed(gate, undefined);
  const reports = [yield* Fiber.join(first), yield* Fiber.join(second)];
  assert.equal(world.released, 1);
  assert.equal(reports[0], reports[1]);
})));

const boom = Effect.die(new Error("boom"));

/** Starts `close`, interrupts that caller while the finalizer waits, then lets the finalizer finish. */
const interruptedClose = <A>(close: Effect.Effect<A>, gate: Deferred.Deferred<void>) => Effect.gen(function* () {
  const caller = yield* Effect.forkChild(close);
  yield* turns;
  const interrupting = yield* Effect.forkChild(Fiber.interrupt(caller));
  yield* turns;
  yield* Deferred.succeed(gate, undefined);
  yield* Fiber.join(interrupting);
  assertInterrupted(yield* Fiber.await(caller));
});

test("a close after an interrupted one gets the report of the single cleanup", () => run(Effect.gen(function* () {
  const world = makeWorld();
  const gate = yield* Deferred.make<void>();
  const isolated = yield* isolate(moduleOf(world.resource(Deferred.await(gate))), { dependencies: {} });
  yield* interruptedClose(isolated.close, gate);
  assert.deepEqual(yield* isolated.close, { complete: true, failures: [] });
  assert.equal(world.released, 1);
})));

test("an interrupted close does not hide an incomplete cleanup", async () => {
  const world = makeWorld();
  const exit = await Effect.runPromiseExit(Effect.scoped(Effect.gen(function* () {
    const gate = yield* Deferred.make<void>();
    const isolated = yield* isolate(
      moduleOf(world.resource(Effect.andThen(Deferred.await(gate), boom))), { dependencies: {} });
    yield* interruptedClose(isolated.close, gate);
  })));
  assert.ok(Exit.isFailure(exit));
  assert.equal(codeOf(Cause.squash(exit.cause)), "conformance.cleanup.incomplete");
});

test("a live count that throws is reported instead of killing the cleanup", () => run(Effect.gen(function* () {
  const failure = new Error("live failed");
  const isolated = yield* isolate(moduleOf(Effect.void), { dependencies: {}, live: () => { throw failure; } });
  assert.deepEqual(yield* isolated.close, { complete: false, failures: [failure] });
})));

test("a finalizer defect makes the report incomplete", () => run(Effect.gen(function* () {
  const world = makeWorld();
  const isolated = yield* isolate(moduleOf(world.resource(boom)), { dependencies: {} });
  const report = yield* isolated.close;
  assert.equal(report.complete, false);
  assert.equal(report.failures.length, 1);
  assert.match(Cause.pretty(report.failures[0] as Cause.Cause<unknown>), /boom/u);
})));

test("leaving the scope with an incomplete cleanup dies", async () => {
  const world = makeWorld();
  const exit = await Effect.runPromiseExit(Effect.scoped(
    isolate(moduleOf(world.resource(boom)), { dependencies: {} })));
  assert.ok(Exit.isFailure(exit));
  assert.equal(codeOf(Cause.squash(exit.cause)), "conformance.cleanup.incomplete");
});

const leakCodes = (failures: readonly unknown[]) => failures.map(codeOf);

test("unowned Effect work that holds a handle is reported", () => run(Effect.gen(function* () {
  let fiber: Fiber.Fiber<void> | undefined;
  const isolated = yield* isolate(moduleOf(Effect.sync(() => {
    fiber = Effect.runFork(Effect.sleep("1 hour"));
  })), { dependencies: {} });
  const report = yield* isolated.close;
  if (fiber !== undefined) yield* Fiber.interrupt(fiber);
  assert.equal(report.complete, false);
  assert.deepEqual(leakCodes(report.failures), ["conformance.handles.leaked"]);
})));

test("a timer created outside the scope is reported", () => run(Effect.gen(function* () {
  let timer: ReturnType<typeof setInterval> | undefined;
  const isolated = yield* isolate(moduleOf(Effect.sync(() => {
    timer = setInterval(() => {}, 60_000);
  })), { dependencies: {} });
  const report = yield* isolated.close;
  clearInterval(timer);
  assert.equal(report.complete, false);
  assert.deepEqual(leakCodes(report.failures), ["conformance.handles.leaked"]);
})));

test("a swallowed cleanup error is caught by the live count", () => run(Effect.gen(function* () {
  const world = makeWorld();
  const ignoring = Effect.acquireRelease(
    Effect.sync(() => { world.acquired += 1; }),
    () => Effect.fail("release failed").pipe(Effect.ignore),
  );
  const isolated = yield* isolate(moduleOf(ignoring), { dependencies: {}, live: world.live });
  const report = yield* isolated.close;
  assert.equal(report.complete, false);
  assert.equal(report.failures.length, 1);
})));

test("a capability with prototype members is rejected and released", () => run(Effect.gen(function* () {
  const world = makeWorld();
  const error = failureOf(yield* Effect.exit(isolate(prototyped(world.resource()), { dependencies: {} })));
  assert.equal(codeOf(error), "conformance.ports.prototype-member");
  assert.equal(world.released, 1);
})));

test("an undeclared dependency key is rejected before the factory runs", () => run(Effect.gen(function* () {
  let called = false;
  const entry = moduleOf(Effect.sync(() => { called = true; }));
  const dependencies = { extra: 1 } as unknown as Record<string, never>;
  const error = failureOf(yield* Effect.exit(isolate(entry, { dependencies })));
  assert.equal(codeOf(error), "conformance.argument.invalid");
  assert.equal(called, false);
})));

test("isolation injects ordered many fakes as arrays, including one provider", () => run(Effect.gen(function* () {
  const { app, stats } = fixture();
  const primary = { label: "first", serial: 1 };
  const archive = { label: "second", serial: 2 };
  const dependencies = {
    primary, archive, left: { database: primary }, right: { database: primary },
    logger: undefined, ordered: [archive, primary], single: [primary],
  };
  // @ts-expect-error Exercise a JavaScript caller supplying a bare value to a many slot.
  const refusal = failureOf(yield* Effect.exit(isolate(app, { dependencies: { ...dependencies, single: primary } })));
  assert.equal(codeOf(refusal), "conformance.argument.invalid");
  assert.equal(stats.calls, 0);

  const isolated = yield* isolate(app, { dependencies });
  assert.deepEqual(isolated.instance.ordered, [archive, primary]);
  assert.deepEqual(isolated.instance.single, [primary]);
  assert.equal(stats.calls, 1);
  assert.deepEqual(yield* isolated.close, { complete: true, failures: [] });
})));

test("a construction failure keeps the original error and releases", () => run(Effect.gen(function* () {
  const world = makeWorld();
  const original = new BootFailure({ step: "second" });
  const entry = moduleOf(Effect.andThen(world.resource(), Effect.fail(original)));
  const error = failureOf(yield* Effect.exit(isolate(entry, { dependencies: {} })));
  assert.equal(error.code, "conformance.isolate.construction-failed");
  const cause = error.cause as Cause.Cause<unknown>;
  assert.ok(cause.reasons.some(reason => Cause.isFailReason(reason) && reason.error === original));
  assert.equal(world.released, 1);
})));

test("smoke injects every mode into every module", () => run(Effect.gen(function* () {
  const world = makeWorld();
  const steps = yield* smoke({ compose: diamond(world), live: world.live });
  assert.equal(steps.length, 1 + 3 * 3);
  assert.deepEqual(steps.filter(step => step.problem !== undefined), []);
  assert.equal(world.live(), 0);
})));

test("smoke reports a release that dies", () => run(Effect.gen(function* () {
  const world = makeWorld();
  const compose = diamond(world, Effect.die(new Error("release of testing/base-v1 died")));
  const error = failureOf(yield* Effect.exit(smoke({ compose, live: world.live })));
  assert.equal(error.code, "conformance.smoke.failed");
  const { steps } = error.details as { readonly steps: readonly { readonly problem?: string }[] };
  assert.ok(steps.some(step => step.problem?.includes("testing/base-v1")));
})));

test("smoke rejects a root that ignores the given api", () => run(Effect.gen(function* () {
  const world = makeWorld();
  const error = failureOf(yield* Effect.exit(smoke({ compose: foreignRoot(world) })));
  assert.equal(error.code, "conformance.smoke.failed");
})));

const Borrowed = defineContract<{ readonly claim: () => void }>()({ id: "test/one-shot-input", revision: 1 });
interface InputMap extends CapabilitiesOf<typeof Borrowed> {}

/** One shared TEST graph: the input view is single-use, its acquisition belongs to the module Scope. */
function inputSubject() {
  const state = { recipes: 0, factories: 0, acquired: 0, released: 0 };
  const views = new Set<object>();
  const owner = { authority: "test", path: ["input-recipe"] };
  const borrowed = input<InputMap>()(declareModule({ moduleId: "test/borrowed", implementationId: "test/borrowed",
    owner, provides: [Borrowed.provide()], slots: [] }));
  const user = implement<InputMap>()(declareModule({ moduleId: "test/input-user", implementationId: "test/input-user",
    owner, provides: [], slots: [Borrowed.slot("borrowed", required())] }), ({ borrowed: port }) => Effect.acquireRelease(
    Effect.sync(() => { state.factories += 1; port.claim(); state.acquired += 1; return { instance: {}, capabilities: {} }; }),
    () => Effect.sync(() => { state.released += 1; }),
  ));
  const compose = (api: EffectAssembly<InputMap>) => api.prepare({ profileId: "test/input-recipe",
    modules: [user], roots: { user }, inputs: { borrowed } });
  const live = () => state.acquired - state.released;
  const inputs = () => {
    assert.equal(live(), 0, "the previous attempt closes before the next recipe");
    state.recipes += 1;
    let used = false;
    const view = Object.freeze({ claim: () => {
      if (used) { throw new Error("borrowed view was consumed"); }
      used = true;
    } });
    views.add(view);
    return { borrowed: { "test/one-shot-input": view } };
  };
  return { compose, inputs, state, views, live };
}

const smokeSteps = (error: { readonly details?: unknown }): readonly EffectSmokeStep[] =>
  (error.details as { readonly steps: readonly EffectSmokeStep[] }).steps;

test("smoke inputs recipes keep single-use views and every actual fault attempt separate", async context => {
  await context.test("the existing static record remains static and exposes a consumed view", async () => {
    const subject = inputSubject();
    const error = failureOf(await Effect.runPromiseExit(smoke({ compose: subject.compose, inputs: subject.inputs(), live: subject.live })));
    assert.equal(error.code, "conformance.smoke.failed");
    const steps = smokeSteps(error);
    assert.equal(steps.length, 4);
    assert.equal(steps[0]?.problem, undefined);
    assert.ok(steps.slice(1).every(step => step.problem?.includes("borrowed view was consumed")));
    assert.deepEqual(subject.state, { recipes: 1, factories: 4, acquired: 1, released: 1 });
  });
  await context.test("one recipe per attempt preserves success, fail, die and interrupt", async () => {
    const subject = inputSubject();
    const steps = await Effect.runPromise(smoke({ compose: subject.compose, inputs: subject.inputs, live: subject.live }));
    assert.deepEqual(steps.map(step => [step.inject, step.at, step.problem]), [
      ["none", undefined, undefined], ["fail", "test/input-user", undefined],
      ["die", "test/input-user", undefined], ["interrupt", "test/input-user", undefined],
    ]);
    assert.equal(subject.views.size, steps.length);
    assert.deepEqual(subject.state, { recipes: 4, factories: 4, acquired: 4, released: 4 });
  });
  await context.test("unselected fault modes do not create extra input views", async () => {
    const subject = inputSubject();
    const steps = await Effect.runPromise(smoke({ compose: subject.compose, inputs: subject.inputs, inject: [], live: subject.live }));
    assert.equal(steps.length, 1);
    assert.deepEqual(subject.state, { recipes: 1, factories: 1, acquired: 1, released: 1 });
  });
  await context.test("invalid recipe output fails before a module factory", async () => {
    const subject = inputSubject();
    const malformed = () => { subject.state.recipes += 1; return {}; };
    // @ts-expect-error JavaScript misuse: the runtime must also reject a missing input alias
    const operation = smoke({ compose: subject.compose, inputs: malformed, live: subject.live });
    const error = failureOf(await Effect.runPromiseExit(operation));
    assert.equal(error.code, "conformance.smoke.failed");
    assert.equal(smokeSteps(error).length, 1);
    assert.deepEqual(subject.state, { recipes: 1, factories: 0, acquired: 0, released: 0 });
  });
  await context.test("an async recipe is not awaited as an input acquisition", async () => {
    const subject = inputSubject();
    // @ts-expect-error JavaScript misuse: only synchronous input recipes are supported
    const operation = smoke({ compose: subject.compose, inputs: () => Promise.resolve(subject.inputs()), live: subject.live });
    const error = failureOf(await Effect.runPromiseExit(operation));
    assert.equal(error.code, "conformance.smoke.failed");
    assert.equal(smokeSteps(error).length, 1);
    assert.deepEqual(subject.state, { recipes: 1, factories: 0, acquired: 0, released: 0 });
  });
  await context.test("a throwing recipe is reported within the existing attempt scope", async () => {
    const subject = inputSubject();
    const throws = (): ReturnType<typeof subject.inputs> => { subject.state.recipes += 1; throw new Error("TEST input recipe failed"); };
    const error = failureOf(await Effect.runPromiseExit(smoke({ compose: subject.compose, inputs: throws, live: subject.live })));
    assert.equal(error.code, "conformance.smoke.failed");
    assert.match(smokeSteps(error)[0]?.problem ?? "", /TEST input recipe failed/u);
    assert.deepEqual(subject.state, { recipes: 1, factories: 0, acquired: 0, released: 0 });
  });
});
