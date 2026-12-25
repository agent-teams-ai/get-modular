// One TEST-owned composition. Run the identical source against Node and native renderer roots.
// Plain JavaScript on purpose: renderers and the installed consumer load these exact bytes without type stripping.
import { required } from "@get-modular/core";
import { assemblyFor, declareModule, defineContract, implement } from "@get-modular/assembly";
import { createScope, scoped } from "@get-modular/resources";
import { createStore } from "@get-modular/observation";
import { asyncDetection, delivered, liveSubscriptions, settled } from "@get-modular/observation/testing";

const Settings = defineContract()({ id: "portable/settings", revision: 1 });
const owner = { authority: "portable", path: ["observation"] };
const sourceDeclaration = declareModule({ moduleId: "portable/source", implementationId: "portable/source/default",
  owner, provides: [Settings.provide()], slots: [] });
const readerDeclaration = declareModule({ moduleId: "portable/reader", implementationId: "portable/reader/default",
  owner, provides: [], slots: [Settings.slot("settings", required())] });

async function observeComposition() {
  const attempts = [], readers = [], reports = [];
  const source = implement()(sourceDeclaration, async (_deps, { resources }) => {
    const store = createStore({ region: "eu" }, { resources, name: "settings", reportError: report => { reports.push(report.cause?.code); } });
    return { instance: store, capabilities: { [Settings.id]: store.readonly() } };
  }, scoped);
  const reader = implement()(readerDeclaration, async ({ settings }, { resources }) => {
    const state = { facet: settings, runs: [], results: [], watched: [] };
    readers.push(state);
    const snapshot = settings.read(["region"]);
    settings.watch(snapshot, { resources, name: "reader/watch", onChange: next => { state.watched.push(next.values.region); } });
    settings.load(snapshot, { resources, name: "reader/load", loader: (next, { signal }) => {
      const gate = Promise.withResolvers();
      state.runs.push({ region: next.values.region, signal, resolve: gate.resolve });
      return gate.promise;
    }, onLoading: () => undefined, onResult: result => { state.results.push(result); }, onError: cause => { throw cause; } });
    return { instance: state, capabilities: {} };
  }, scoped);
  const preparation = await assemblyFor().prepare({ profileId: "portable/observation", modules: [source, reader], roots: { reader } });
  if (preparation.status !== "prepared") { throw new Error(preparation.error.code); }
  async function open(name) {
    const scope = createScope({ name }); attempts.push(scope);
    const outcome = await preparation.prepared.run({ scope: scope.resources });
    if (outcome.status !== "succeeded") { throw new Error("portable construction did not succeed"); }
    const store = outcome.created.find(entry => entry.implementationId === sourceDeclaration.implementationId)?.instance;
    if (store === undefined) { throw new Error("missing source instance"); }
    return { scope, store, ...outcome.roots.reader };
  }
  try {
    const [left, right] = await Promise.all([open("left"), open("right")]);
    await delivered({ stores: [left.facet, right.facet] });
    left.store.set({ region: "us" });
    await delivered({ stores: [left.facet, right.facet] });
    const held = { leftRuns: left.runs.length, leftAborted: left.runs[0].signal.aborted,
      rightRuns: right.runs.length, rightAborted: right.runs[0].signal.aborted };
    left.runs[0].resolve("stale");
    await delivered({ stores: [left.facet] });
    left.runs[1].resolve("current");
    await settled({ stores: [left.facet] });
    left.store.set({ region: "jp" });
    await delivered({ stores: [left.facet] });
    const abandon = new AbortController(); abandon.abort();
    const partial = await left.scope.control.close({ abandon: abandon.signal });
    const draining = { complete: partial.complete, settled: partial.settled,
      loaderAborted: left.runs[2].signal.aborted, subscriptions: liveSubscriptions(left.facet),
      rightAborted: right.runs[0].signal.aborted, rightSubscriptions: liveSubscriptions(right.facet) };
    // A patient caller must join the existing drain while the loader is still held.
    const patientClose = left.scope.control.close();
    let patientSettled = false;
    void patientClose.then(() => { patientSettled = true; }, () => { patientSettled = true; });
    // Cross a task boundary so already-queued promise reactions run before observing the gate.
    await new Promise(resolve => setTimeout(resolve, 0));
    const patientPending = !patientSettled;
    left.runs[2].resolve("late");
    const closedLeft = await patientClose;
    right.runs[0].resolve("right");
    await settled({ stores: [right.facet] });
    const closedRight = await right.scope.control.close();
    await settled({ stores: [left.facet, right.facet] });
    return { held, draining, patientPending, leftRuns: left.runs.map(run => run.region), rightRuns: right.runs.map(run => run.region),
      leftResults: left.results, rightResults: right.results, leftWatched: left.watched, rightWatched: right.watched,
      closedLeft, closedRight, leftSubscriptions: liveSubscriptions(left.facet), rightSubscriptions: liveSubscriptions(right.facet), reports };
  } finally {
    // Resolve test-owned barriers even on assertion failure; never leave a held loader behind.
    for (const state of readers) { for (const run of state.runs) { run.resolve("cleanup"); } }
    await Promise.all(attempts.map(attempt => attempt.control.close()));
  }
}

async function observeEcho() {
  const scope = createScope({ name: "echo" });
  const reports = [], continuation = Promise.withResolvers();
  const store = createStore({ value: 0 }, { resources: scope.resources, name: "echo", reportError: report => { reports.push(report.cause?.code); } });
  const facet = store.readonly();
  let asyncError = null;
  try {
    const snapshot = facet.read(["value"]);
    facet.watch(snapshot, { resources: scope.resources, name: "sync", onChange: next => {
      if (next.values.value === 1) { store.set({ value: 2 }); }
    } });
    facet.watch(snapshot, { resources: scope.resources, name: "async", onChange: next => {
      if (next.values.value !== 1) { return; }
      void Promise.resolve().then(() => {
        try { store.set({ value: 3 }); }
        catch (cause) { asyncError = cause.code; }
        finally { continuation.resolve(); }
      });
    } });
    store.set({ value: 1 });
    await delivered({ stores: [facet] });
    await continuation.promise;
    await delivered({ stores: [facet] });
    return { asyncDetection, asyncError, reports, value: store.read(["value"]).values.value };
  } finally { await scope.control.close(); }
}

export async function observePortableCohort() {
  return { composition: await observeComposition(), echo: await observeEcho() };
}
