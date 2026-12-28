import type { CreatedEntry, RunInputs } from "@get-modular/assembly";
import { ConformanceError, portMemberViolations, portViolationError } from "@get-modular/conformance";
import { Cause, Effect, Exit, Fiber, Layer, Scope } from "effect";
import { group } from "../construction/factory.js";
import type { EffectAssembly, EffectAssemblyPreparationResult } from "../construction/types.js";
import {
  attempt as check, closeAndReport, guardFor, invalid, looseAssembly, looseImplement, recording, Root,
} from "./isolate.js";
import type { LooseAssembly, LooseEntry, LooseFactory, LoosePreparation, LoosePrepared, LoosePrepareInput } from "./isolate.js";
import type { EffectSmokeInjection, EffectSmokeStep, EffectTestingOptions } from "./types.js";

const MODES: readonly EffectSmokeInjection[] = ["fail", "die", "interrupt"];

/** What one run is told to do; attempts run one after another, so one current plan is enough. */
interface Plan {
  readonly inject: "none" | EffectSmokeInjection;
  readonly at: string | undefined;
  readonly injected: Error;
  readonly called: string[];
  readonly created: CreatedEntry[];
}
interface Session {
  plan: Plan | undefined;
  readonly produced: WeakSet<object>;
}
interface Options extends EffectTestingOptions {
  readonly compose: (api: never) => Promise<LoosePreparation>;
  readonly inject?: readonly EffectSmokeInjection[] | undefined;
  readonly at?: readonly string[] | undefined;
  readonly inputs?: unknown;
}
type Member = LooseEntry | { readonly name: string; readonly members: readonly Member[] };

const planFor = (inject: Plan["inject"], at?: string): Plan => ({
  inject, at, called: [], created: [],
  injected: new Error(inject === "none" ? "smoke: no injection" : `smoke: injected ${inject} at ${at ?? ""}`),
});

function injection(plan: Plan): Effect.Effect<never, Error> {
  if (plan.inject === "fail") {return Effect.fail(plan.injected);}
  if (plan.inject === "die") {return Effect.die(plan.injected);}
  return Effect.interrupt;
}

/** Records the call and the product and, for the targeted module, appends the injection after its work. */
function wrap(session: Session, entry: LooseEntry): LooseFactory {
  const { declaration, factory } = entry;
  return dependencies => {
    const made = factory(dependencies);
    const plan = session.plan;
    if (plan === undefined || !Effect.isEffect(made)) {return made;}
    plan.called.push(declaration.implementationId);
    const recorded = recording(declaration, made, product => { plan.created.push(product); });
    return plan.inject === "none" || plan.at !== declaration.implementationId
      ? recorded
      : Effect.andThen(recorded, () => injection(plan));
  };
}

/** The real `prepare` runs first, so a forged entry fails as in production; then the same tree is rebuilt. */
function wrappedAssembly(session: Session): LooseAssembly {
  const real = looseAssembly();
  const makeGroup: (name: string, members: readonly unknown[]) => unknown = group as never;
  const copies = new Map<unknown, unknown>();
  const rebuild = (member: unknown): unknown => {
    const node = member as Member;
    if ("members" in node) {return makeGroup(node.name, node.members.map(rebuild));}
    const copy = copies.get(member) ?? looseImplement(node.declaration, wrap(session, node));
    copies.set(member, copy);
    return copy;
  };
  return {
    prepare: async (input: LoosePrepareInput) => {
      let result = await real.prepare(input);
      if (result.status === "prepared") {
        const modules = input.modules.map(rebuild);
        const roots = Object.fromEntries(Object.entries(input.roots)
          .map(([alias, root]) => [alias, copies.get(root) ?? root]));
        result = await real.prepare({ ...input, modules, roots });
      }
      session.produced.add(result);
      return result;
    },
  };
}

function checkOptions(options: unknown): Options {
  if (typeof options !== "object" || options === null) {throw invalid("smoke() requires an options record");}
  const { compose, inject, at } = options as Partial<Options>;
  if (typeof compose !== "function"
    || (inject !== undefined && !(Array.isArray(inject) && inject.every((mode: unknown) => (MODES as readonly unknown[]).includes(mode))))
    || (at !== undefined && !(Array.isArray(at) && at.every(id => typeof id === "string")))) {
    throw invalid('smoke() requires a compose function, inject entries "fail", "die" or "interrupt" and string ids in at');
  }
  return options as Options;
}

function composed(options: Options, session: Session): Effect.Effect<LoosePrepared, ConformanceError> {
  return Effect.gen(function* () {
    const api = wrappedAssembly(session) as never;
    const preparation = yield* Effect.promise(() => options.compose(api));
    if (!session.produced.has(preparation)) {
      return yield* Effect.fail(new ConformanceError("conformance.smoke.failed",
        "compose resolved with a preparation its api did not produce, so no injection reaches its factories"));
    }
    if (preparation.status !== "prepared") {
      return yield* Effect.fail(new ConformanceError("conformance.smoke.failed",
        `the composition root was not prepared: ${preparation.error.code}`,
        { cause: preparation.error.cause, details: { preparation } }));
    }
    return preparation.prepared;
  });
}

/** The way a build broke the expectation of its injection, or undefined. */
function buildProblem(plan: Plan, built: Exit.Exit<unknown, unknown>): string | undefined {
  if (plan.inject === "none") {
    return Exit.isSuccess(built) ? undefined : `expected success, got ${Cause.pretty(built.cause)}`;
  }
  if (Exit.isSuccess(built)) {return `expected the injected ${plan.inject}, got success`;}
  const fails = built.cause.reasons.filter(Cause.isFailReason);
  const dies = built.cause.reasons.filter(Cause.isDieReason);
  const kept = plan.inject === "fail"
    ? fails.length === 1 && fails[0]?.error === plan.injected && dies.length === 0
    : plan.inject === "die"
      ? dies.length === 1 && dies[0]?.defect === plan.injected && fails.length === 0
      : Cause.hasInterrupts(built.cause) && fails.length === 0 && dies.length === 0;
  return kept ? undefined : `expected the injected ${plan.inject} only, got ${Cause.pretty(built.cause)}`;
}

const describe = (failure: unknown): string =>
  Cause.isCause(failure) ? Cause.pretty(failure) : failure instanceof Error ? failure.message : String(failure);

type Ran = { readonly step: EffectSmokeStep; readonly built: boolean };

/** One build in its own scope and fiber, so an injected interruption stays inside the attempt. */
function runAttempt(
  prepared: LoosePrepared, plan: Plan, session: Session, options: Options,
): Effect.Effect<Ran, ConformanceError> {
  return Effect.gen(function* () {
    session.plan = plan;
    const guard = yield* guardFor(options);
    const scope = yield* Scope.make();
    const inputs = options.inputs;
    const build = typeof inputs === "function"
      ? Effect.suspend(() => Layer.buildWithScope(prepared.layer(Root, { inputs: (inputs as () => unknown)() }), scope))
      : Layer.buildWithScope(prepared.layer(Root, { inputs }), scope);
    const fiber = yield* Effect.forkChild(build);
    const built = yield* Fiber.await(fiber).pipe(Effect.onInterrupt(() =>
      Effect.andThen(Fiber.interrupt(fiber), Scope.close(scope, Exit.void))));
    const report = yield* closeAndReport(scope, built, guard, options);
    const problem = [buildProblem(plan, built), ...report.failures.map(describe)]
      .filter(entry => entry !== undefined).join("; ");
    const step = {
      inject: plan.inject, ...plan.at === undefined ? {} : { at: plan.at }, ...problem === "" ? {} : { problem },
    };
    return { step, built: Exit.isSuccess(built) };
  });
}

function failed(steps: readonly EffectSmokeStep[]): ConformanceError {
  const broken = steps.filter(step => step.problem !== undefined);
  const lines = broken.map(step =>
    `${step.inject === "none" ? "run without injection" : `${step.inject} at ${step.at ?? ""}`}: ${step.problem ?? ""}`);
  return new ConformanceError("conformance.smoke.failed",
    `${String(broken.length)} of ${String(steps.length)} steps failed: ${lines.join("; ")}`, { details: { steps } });
}

function run(options: Options): Effect.Effect<readonly EffectSmokeStep[], ConformanceError> {
  return Effect.gen(function* () {
    const session: Session = { plan: undefined, produced: new WeakSet() };
    const prepared = yield* composed(options, session);
    const clean = planFor("none");
    const first = yield* runAttempt(prepared, clean, session, options);
    const steps = [first.step];
    // Without a first build that succeeded there is no trustworthy order to inject into.
    if (!first.built) {return yield* Effect.fail(failed(steps));}
    const targets = options.at ?? clean.called;
    const unknown = targets.find(id => !clean.called.includes(id));
    if (unknown !== undefined) {
      return yield* Effect.fail(invalid(
        `smoke() at names ${unknown}, which the run did not construct; it constructed ${clean.called.join(", ")}`));
    }
    const violations = yield* check(() => portMemberViolations(clean.created.map(entry =>
      ({ implementationId: entry.implementationId, capabilities: entry.capabilities }))));
    if (violations.length > 0) {return yield* Effect.fail(portViolationError(violations, { steps }));}
    for (const at of targets) {
      for (const inject of options.inject ?? MODES) {
        steps.push((yield* runAttempt(prepared, planFor(inject, at), session, options)).step);
      }
    }
    if (steps.some(step => step.problem !== undefined)) {return yield* Effect.fail(failed(steps));}
    return steps;
  });
}

/**
 * Builds the production composition root once and then rebuilds it under injected failures, defects and
 * interruptions, to show that every attempt releases what its modules acquired.
 * A synchronous inputs recipe creates one borrowed record/view per actual attempt; it acquires nothing.
 */
export function smoke<C, Roots, E, R, N = {}>(
  options: {
    readonly compose: (api: EffectAssembly<C>) => Promise<EffectAssemblyPreparationResult<Roots, E, R, N>>;
    readonly inject?: readonly EffectSmokeInjection[] | undefined;
    readonly at?: readonly string[] | undefined;
  } & EffectTestingOptions & ({} extends N
    ? { readonly inputs?: RunInputs<N> | (() => RunInputs<N>) | undefined }
    : { readonly inputs: RunInputs<N> | (() => RunInputs<N>) }),
): Effect.Effect<readonly EffectSmokeStep[], ConformanceError, Exclude<R, Scope.Scope>> {
  return Effect.flatMap(check(() => checkOptions(options)), run);
}
