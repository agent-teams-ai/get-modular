import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { Cause, Deferred, Effect, Exit, Fiber, Stream } from "effect";
import {
  decodeProjectDocument, NativeProjectsRoots,
  nodeProjectStoreFiles, openFileProjectStore, projectOperations, ProjectSession, ProjectStore, ProjectsTechnicalFailure,
  type HistoryCapabilities, type ProjectSnapshot, type ProjectStoreFiles, type ProjectStorePort,
} from "../../../tests/qualification/consumer-fixtures/projects-history/native-session.ts";
import { H, P7, fifth, seed, sixth } from "../../../tests/qualification/consumer-fixtures/projects-history/p7-fixture.ts";
import { acquireProjectRevisionProjection } from "../../../tests/qualification/effect-communication/state.ts";
import { nativeProgress } from "../../../tests/qualification/effect-communication/native.ts";
import { effectFor } from "../dist/index.js";
import { prepareNativeProjectsBorrowed, prepareNativeProjectsFile } from "./projects-adapter.ts";

const input = { session: { [ProjectSession.id]: Object.freeze({
  readableProjectIds: Object.freeze([P7.projectId]), writableProjectIds: Object.freeze([P7.projectId]),
}) } };
const event = (completed: number) => Object.freeze({ jobId: P7.projectId, completed });
const confirmedHistory = (revision: number, entries: ProjectSnapshot["history"]) => ({
  kind: "found", ...P7, revision, entries,
});

function trackFile() {
  let directory: string | undefined;
  let removed = 0;
  const signal = new AbortController().signal;
  const files: ProjectStoreFiles = {
    ...nodeProjectStoreFiles,
    async createDirectory() {
      directory = await nodeProjectStoreFiles.createDirectory();
      return directory;
    },
    async removeDirectory(path) {
      await nodeProjectStoreFiles.removeDirectory(path);
      removed += 1;
    },
  };
  return {
    files,
    removed: () => removed,
    currentDirectory() { assert.ok(directory); return directory; },
    async read() {
      assert.ok(directory);
      return decodeProjectDocument(await nodeProjectStoreFiles.read(join(directory, "projects.json"), signal));
    },
  };
}

export async function runNativeProjectsJourney(signal: AbortSignal) {
  const custody = trackFile();
  const prepared = await prepareNativeProjectsFile(effectFor<HistoryCapabilities>(), seed, custody.files);
  assert.equal(prepared.status, "prepared");
  const typedFailures: unknown[] = [];
  const diagnostics: unknown[] = [];
  const program = Effect.scoped(Effect.gen(function* () {
    const operations = yield* projectOperations(typedFailures);
    // The native graph owns the file provider. This Scope owns the two TEST
    // sources. Each consumer acquires and closes only its own subscription.
    const source = yield* nativeProgress(1);
    const projection = yield* acquireProjectRevisionProjection(4, (cause) => { diagnostics.push(cause); return undefined; });
    const readerReady = yield* Deferred.make<void>();
    const slowReady = yield* Deferred.make<void>();
    const fastReader = yield* Effect.forkScoped(Effect.scoped(Effect.gen(function* () {
      const events = yield* source.events.subscribe;
      yield* Deferred.succeed(readerReady, undefined);
      return yield* Stream.runCollect(Stream.take(events, 2));
    })));
    const slowReader = yield* Effect.forkScoped(Effect.scoped(Effect.gen(function* () {
      yield* source.events.subscribe;
      yield* Deferred.succeed(slowReady, undefined);
      yield* Effect.never;
    })));
    yield* Effect.raceFirst(Deferred.await(readerReady), Fiber.join(fastReader));
    yield* Effect.raceFirst(Deferred.await(slowReady), Fiber.join(slowReader));

    const sawInitial = yield* Deferred.make<void>();
    const resumeState = yield* Deferred.make<void>();
    const latest = yield* Effect.forkScoped(Stream.runCollect(Stream.take(Stream.tap(
      projection.stream,
      (snapshot) => snapshot.values.completed === 4
        ? Deferred.succeed(sawInitial, undefined).pipe(Effect.andThen(Deferred.await(resumeState)))
        : Effect.void,
    ), 2)));
    yield* Effect.raceFirst(Deferred.await(sawInitial), Fiber.join(latest));

    yield* Effect.scoped(Effect.gen(function* () {
      const initial = yield* Stream.runCollect(Stream.take(projection.stream, 1));
      assert.deepEqual(initial.map((snapshot) => snapshot.values.completed), [4]);
      const history = yield* projectOperations(typedFailures);
      assert.deepEqual(yield* history.history(P7), confirmedHistory(4, H));
      assert.deepEqual(yield* operations.rename({ ...P7, name: fifth.name, expectedRevision: 4 }),
        { kind: "applied", revision: 5 });
      yield* projection.confirm(5);
      assert.equal(yield* source.publisher.publish(event(5)), true);
      assert.deepEqual(yield* history.history(P7), confirmedHistory(5, [...H, fifth]));
      assert.deepEqual(yield* operations.rename({ ...P7, name: sixth.name, expectedRevision: 4 }),
        { kind: "rejected", reason: "revision-conflict" });
      assert.deepEqual(yield* operations.rename({ ...P7, name: fifth.name, expectedRevision: 5 }),
        { kind: "unchanged", revision: 5 });
      assert.deepEqual(yield* operations.rename({ ...P7, name: "", expectedRevision: 5 }),
        { kind: "rejected", reason: "invalid-name" });
    }));
    assert.equal(projection.live(), 1, "the independent latest-state reader is still live");

    assert.deepEqual(yield* operations.rename({ ...P7, name: sixth.name, expectedRevision: 5 }),
      { kind: "applied", revision: 6 });
    const blocked = yield* Effect.forkScoped(source.publisher.publish(event(6)), { startImmediately: true });
    assert.equal(blocked.pollUnsafe(), undefined, "the acquired but slow subscriber holds one slot");
    assert.deepEqual(yield* Effect.promise(() => custody.read()), { ...P7, name: sixth.name, revision: 6, history: [...H, fifth, sixth] });
    yield* projection.confirm(6);
    yield* Fiber.interrupt(slowReader);
    assert.equal(yield* Fiber.join(blocked), true);
    assert.deepEqual(yield* Fiber.join(fastReader), [event(5), event(6)]);
    yield* Deferred.succeed(resumeState, undefined);
    assert.deepEqual((yield* Fiber.join(latest)).map((snapshot) => snapshot.values.completed), [4, 6]);
    assert.equal(projection.live(), 0);
    assert.equal(projection.current(), 6);

    yield* Effect.scoped(Effect.gen(function* () {
      const history = yield* projectOperations(typedFailures);
      assert.deepEqual(yield* history.history(P7), confirmedHistory(6, [...H, fifth, sixth]));
      assert.deepEqual(yield* history.history(P7), confirmedHistory(6, [...H, fifth, sixth]));
    }));
    assert.equal(custody.removed(), 0);
  }));
  await Effect.runPromise(program.pipe(Effect.provide(prepared.prepared.layer(NativeProjectsRoots, { inputs: input }))), { signal });
  assert.equal(custody.removed(), 1);
  await assert.rejects(stat(custody.currentDirectory()), { code: "ENOENT" });
  assert.deepEqual(typedFailures, []);
  assert.deepEqual(diagnostics, []);
}

export async function runNativeProjectsLateQuery(signal: AbortSignal) {
  const custody = trackFile();
  const prepared = await prepareNativeProjectsBorrowed(effectFor<HistoryCapabilities>());
  assert.equal(prepared.status, "prepared");
  const late = new Error("P7 query failed after its reader was interrupted");
  const early = new Error("P7 authority unavailable");
  const defect = new Error("P7 observer defect");
  const underlyingFailures: unknown[] = [];
  const release = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const cancelled = Promise.withResolvers<void>();
  let attempts = 0;
  const program = Effect.scoped(Effect.gen(function* () {
    const owned = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: (abort) => openFileProjectStore(seed, abort, custody.files),
        catch: (cause) => new ProjectsTechnicalFailure("open", cause),
      }),
      (store) => Effect.promise(() => store.close()),
    );
    const port: ProjectStorePort = {
      ...owned.port,
      async read(query, options) {
        attempts += 1;
        if (attempts === 1) {
          const snapshot = await owned.port.read(query, options);
          options.signal.addEventListener("abort", () => cancelled.resolve(), { once: true });
          entered.resolve();
          await release.promise;
          assert.equal(snapshot?.revision, 4);
          assert.equal(custody.removed(), 0);
          throw late;
        }
        if (attempts === 2) throw early;
        return owned.port.read(query, options);
      },
    };
    const layer = prepared.prepared.layer(NativeProjectsRoots, {
      inputs: { ...input, store: { [ProjectStore.id]: port } },
    });
    yield* Effect.gen(function* () {
      const left = yield* Effect.forkScoped(Effect.scoped(Effect.gen(function* () {
        const operations = yield* projectOperations(underlyingFailures);
        return yield* operations.history(P7);
      })));
      yield* Effect.promise(() => entered.promise);
      const stopping = yield* Effect.forkScoped(Fiber.interrupt(left), { startImmediately: true });
      yield* Effect.promise(() => cancelled.promise);
      assert.equal(stopping.pollUnsafe(), undefined, "interruption waits for the accepted query's physical settlement");
      assert.equal(custody.removed(), 0);
      const sibling = yield* projectOperations(underlyingFailures);
      const rejected = yield* Effect.exit(sibling.history(P7));
      assert.ok(Exit.isFailure(rejected));
      const [failure] = rejected.cause.reasons;
      assert.ok(failure !== undefined && Cause.isFailReason(failure) && failure.error instanceof ProjectsTechnicalFailure);
      assert.equal(failure.error.operation, "history");
      assert.equal(failure.error.cause, early);

      assert.deepEqual(yield* sibling.rename({ ...P7, name: fifth.name, expectedRevision: 4 }),
        { kind: "applied", revision: 5 });
      assert.deepEqual(yield* sibling.history(P7), confirmedHistory(5, [...H, fifth]));
      const brokenObserver = yield* Effect.exit(sibling.history(P7).pipe(Effect.andThen(Effect.die(defect))));
      assert.ok(Exit.isFailure(brokenObserver));
      assert.ok(brokenObserver.cause.reasons.some(reason => Cause.isDieReason(reason) && reason.defect === defect));
      assert.equal(custody.removed(), 0);
      assert.equal(stopping.pollUnsafe(), undefined, "closing the native reader has not released its accepted query");
      release.resolve();
      yield* Fiber.join(stopping);
      const stopped = yield* Fiber.await(left);
      assert.ok(Exit.isFailure(stopped) && Cause.hasInterruptsOnly(stopped.cause));
      assert.deepEqual(underlyingFailures, [early, late]);
      assert.deepEqual(yield* sibling.history(P7), confirmedHistory(5, [...H, fifth]));
    }).pipe(Effect.ensuring(Effect.sync(() => { release.resolve(); })), Effect.provide(layer));
  }));
  await Effect.runPromise(program, { signal });
  assert.equal(custody.removed(), 1);
  await assert.rejects(stat(custody.currentDirectory()), { code: "ENOENT" });
}
