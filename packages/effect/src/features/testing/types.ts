import type { Effect } from "effect";

export interface EffectCloseReport {
  readonly complete: boolean;
  /** Finalizer defects (a `Cause`), a live-count error and a handle-leak error, in that order. */
  readonly failures: readonly unknown[];
}
export interface EffectIsolated<I, P> {
  readonly instance: I;
  readonly capabilities: P;
  /** Never fails; runs once; every caller gets the same report. */
  readonly close: Effect.Effect<EffectCloseReport>;
}
export interface EffectTestingOptions {
  /** Number of test resources still alive; must be 0 after close. */
  readonly live?: (() => number) | undefined;
  /** Handle types `guardHandles` ignores, for example ["TCPServerWrap"]. */
  readonly allowHandles?: readonly string[] | undefined;
}
export type EffectSmokeInjection = "fail" | "die" | "interrupt";
export interface EffectSmokeStep {
  readonly inject: "none" | EffectSmokeInjection;
  /** The `implementationId` the injection targets; absent for the run without injection. */
  readonly at?: string | undefined;
  readonly problem?: string | undefined;
}
