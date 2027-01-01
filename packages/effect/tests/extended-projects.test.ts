import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import { declareModule, type FactoryDependencies } from "@get-modular/assembly";
import { required } from "@get-modular/core";
import { Cause, Context, Effect, Exit } from "effect";
import { effectFor, implement } from "../dist/index.js";
import {
  createProjectWriteAuthority, HistoryTab, nodeProjectStoreFiles, ProjectSession,
  type HistoryCapabilities, type HistoryTabPort, type ProjectHistoryPort, type ProjectStoreFiles, type ProjectsPort,
} from "../../../tests/qualification/consumer-fixtures/projects-history/native-session.ts";
import { P7, seed } from "../../../tests/qualification/consumer-fixtures/projects-history/native-journey-inputs.ts";
import { nativeProjectsFileSelection } from "./projects-adapter.ts";

const declaration = declareModule({
  moduleId: "test/history/summary", implementationId: "test/history/summary/default",
  owner: { authority: "test", path: ["history-summary"] }, provides: [],
  slots: [HistoryTab.slot("history", required())],
});
const summary = implement<HistoryCapabilities>()(declaration,
  ({ history }: FactoryDependencies<HistoryCapabilities, typeof declaration>) => Effect.succeed({
    instance: {
      async summarize(projectId: string, signal: AbortSignal) {
        const result = await history.readHistory({ projectId }, { signal });
        return result.kind === "found"
          ? { kind: "summary" as const, revision: result.revision, renameCount: result.entries.length }
          : result;
      },
    }, capabilities: {},
  }));
class Roots extends Context.Service<Roots, { readonly projects: ProjectsPort & ProjectHistoryPort; readonly history: HistoryTabPort; readonly summary: { summarize(projectId: string, signal: AbortSignal): Promise<{ kind: "summary"; revision: number; renameCount: number } | { kind: "rejected"; reason: "not-found" | "forbidden" }> } }>()("test/summary/root") {}

let dir = "";
let removed = 0;
let holdRead = false;
const entered = Promise.withResolvers<void>();
const aborted = Promise.withResolvers<void>();
const release = Promise.withResolvers<void>();
const files: ProjectStoreFiles = {
  ...nodeProjectStoreFiles,
  async createDirectory() { dir = await nodeProjectStoreFiles.createDirectory(); return dir; },
  async read(path, signal) {
    const content = await nodeProjectStoreFiles.read(path, signal);
    if (holdRead) {
      signal.addEventListener("abort", () => aborted.resolve(), { once: true });
      entered.resolve();
      await release.promise;
      signal.throwIfAborted();
    }
    return content;
  },
  async removeDirectory(path) { await nodeProjectStoreFiles.removeDirectory(path); removed++; },
};
const existing = nativeProjectsFileSelection(seed, files);
const api = effectFor<HistoryCapabilities>();
const missing = await api.prepare({
  profileId: "test/summary/missing", modules: [...existing.modules, summary],
  roots: { ...existing.roots, summary },
});
console.log("Missing wiring result:", JSON.stringify(missing));
assert.equal(missing.status, "failed");
if (missing.status !== "failed") throw new Error("missing wiring was accepted");
assert.equal(missing.error.code, "assembly.prepare.unresolved-binding");
assert.equal(dir, "", "invalid plan must not acquire store");

// Keep the existing input and Projects root, but omit History from the selected graph.
const [fileStore, projects] = existing.modules;
const missingHistory = await api.prepare({
  profileId: "test/summary/missing-history", modules: [fileStore, projects, summary],
  roots: { projects: existing.roots.projects, summary }, inputs: existing.inputs,
});
assert.equal(missingHistory.status, "failed");
if (missingHistory.status !== "failed") throw new Error("missing History was accepted");
assert.equal(missingHistory.error.code, "assembly.prepare.unresolved-binding");
assert.deepEqual(missingHistory.error.cause, [{
  consumerImplementationId: "test/history/summary/default", slotId: "history",
  capabilityId: "example/history/tab", cardinality: "required", groupPath: [], candidates: [],
}]);
assert.equal(dir, "", "missing History must be rejected before acquisition");
const prepared = await api.prepare({
  profileId: "test/summary/file", modules: [...existing.modules, summary],
  roots: { ...existing.roots, summary }, inputs: existing.inputs,
});
assert.equal(prepared.status, "prepared");
if (prepared.status !== "prepared") throw new Error("invalid composition");
const signal = new AbortController().signal;
const program = Effect.gen(function* () {
  const { summary, projects, history } = yield* Roots;
  assert.deepEqual(yield* Effect.promise(() => summary.summarize(P7.projectId, signal)),
    { kind: "summary", revision: 4, renameCount: 2 });
  assert.deepEqual(yield* Effect.promise(() => summary.summarize("other", signal)),
    { kind: "rejected", reason: "forbidden" });
  assert.deepEqual(yield* Effect.promise(() => history.readHistory(P7, { signal })),
    { kind: "found", ...P7, revision: 4, entries: seed.history });
  assert.deepEqual(yield* Effect.promise(() => projects.renameProject({ ...P7, name: "Парус", expectedRevision: 4 }, { signal })),
    { kind: "applied", revision: 5 });
  assert.deepEqual(yield* Effect.promise(() => summary.summarize(P7.projectId, signal)),
    { kind: "summary", revision: 5, renameCount: 3 });
  assert.equal(removed, 0);
});
await Effect.runPromise(program.pipe(Effect.provide(prepared.prepared.layer(Roots, {
  inputs: { session: { [ProjectSession.id]: { readableProjectIds: [P7.projectId], writeAuthority: createProjectWriteAuthority([P7.projectId]).authority } } },
}))));
assert.equal(removed, 1);
await assert.rejects(stat(dir), { code: "ENOENT" });
holdRead = true;
const controller = new AbortController();
const cancelledProgram = Effect.gen(function* () {
  const { summary } = yield* Roots;
  yield* Effect.tryPromise({
    try: signal => summary.summarize(P7.projectId, signal),
    catch: cause => cause,
  });
}).pipe(Effect.provide(prepared.prepared.layer(Roots, {
  inputs: { session: { [ProjectSession.id]: { readableProjectIds: [P7.projectId], writeAuthority: createProjectWriteAuthority([]).authority } } },
})));
const cancelled = Effect.runPromiseExit(cancelledProgram, { signal: controller.signal });
// The timer diagnoses a stalled test; the actual ordering comes from the read
// and interruption barriers, never from elapsed time.
async function bounded<T>(label: string, value: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([value, new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`projects.extended.watchdog:${label}`)), 10_000);
    })]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}
const completedEarly = cancelled.then(() => { throw new Error("projects.extended.completed-before-barrier"); });
let primary: unknown;
let failed = false;
let exit: Awaited<typeof cancelled> | undefined;
try {
  await bounded("entered", Promise.race([entered.promise, completedEarly]));
  controller.abort();
  await bounded("aborted", Promise.race([aborted.promise, completedEarly]));
  assert.equal(removed, 1, "physical close waits for the accepted read to settle");
} catch (error) {
  failed = true;
  primary = error;
} finally {
  controller.abort();
  release.resolve();
  try { exit = await bounded("settlement", cancelled); }
  catch (cleanupError) {
    if (failed) throw new AggregateError([primary, cleanupError], "projects.extended.cleanup-failed", { cause: primary });
    throw cleanupError;
  }
}
if (failed) throw primary;
assert.ok(exit);
assert.ok(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause));
assert.equal(removed, 2);
await assert.rejects(stat(dir), { code: "ENOENT" });
console.log("PASS summary, authorization, missing wiring, cancellation and physical owner close");
