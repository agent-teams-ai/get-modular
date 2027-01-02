import assert from "node:assert/strict";
import { mkdtemp, open, rm, stat, writeFile, type FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { declareModule, defineContract, type CapabilitiesOf } from "@get-modular/assembly";
import { required } from "@get-modular/core";
import { Cause, Context, Deferred, Effect, Exit, Fiber, Layer, Option, Stream } from "effect";
import { effectFor, implement, input, InvalidInputs } from "../dist/index.js";
import { BootFailure, prepared } from "./support.ts";
import {
  createMemoryProjectStore, createProjectWriteAuthority, NativeProjectsRoots, nodeProjectStoreFiles, openFileProjectStore, projectOperations,
  ProjectsTechnicalFailure, runProjectsSession, startNativeProjects, type HistoryCapabilities, type ProjectStoreFiles, type ProjectStorePort,
} from "../../../tests/qualification/consumer-fixtures/projects-history/native-session.ts";

import { prepareNativeProjectsBorrowed, prepareNativeProjectsFake, prepareNativeProjectsFile } from "./projects-adapter.ts";

const File = defineContract<FileHandle>()({ id: "consumer/file", revision: 1 });
interface ConsumerMap extends CapabilitiesOf<typeof File> {}
class ApplicationRoots extends Context.Service<ApplicationRoots, { readonly app: FileHandle }>()("consumer/ApplicationRoots") {}
class SessionRoots extends Context.Service<SessionRoots, { readonly session: Stream.Stream<string, Error> }>()("consumer/SessionRoots") {}
const sharedInput = input<ConsumerMap>()(declareModule({ moduleId: "consumer/input", implementationId: "consumer/input",
  owner: { authority: "consumer", path: ["input"] }, provides: [File.provide()], slots: [] }));

async function readAlive(file: FileHandle): Promise<string> {
  const { buffer, bytesRead } = await file.read(new Uint8Array(5), 0, 5, 0);
  assert.equal(bytesRead, 5);
  return new TextDecoder().decode(buffer);
}
const ioError = (error: unknown): Error => error instanceof Error ? error : new Error(String(error));

test("a provider's private Layer stays open through operations and its dependent asynchronous finalizer", { timeout: 10000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "gm-effect-dependent-"));
  const filename = join(directory, "resource.txt");
  await writeFile(filename, "alive");
  try {
    const events: string[] = [];
    const finalizing = Deferred.makeUnsafe<void>();
    const proceed = Deferred.makeUnsafe<void>();
    class PrivateFile extends Context.Service<PrivateFile, FileHandle>()("consumer/PrivateFile") {}
    const privateFileLive = Layer.effect(PrivateFile, Effect.acquireRelease(
      Effect.tryPromise({ try: () => open(filename, "r"), catch: ioError }),
      file => Effect.promise(async () => { await file.close(); events.push("provider-closed"); }),
    ));
    const provider = implement<ConsumerMap>()(declareModule({ moduleId: "dependent/file", implementationId: "dependent/file",
      owner: { authority: "consumer", path: ["file"] }, provides: [File.provide()], slots: [] }), () => Effect.gen(function* () {
        const file = Context.get(yield* Layer.build(privateFileLive), PrivateFile);
        return { instance: file, capabilities: { [File.id]: file } };
      }));
    const app = implement<ConsumerMap>()(declareModule({ moduleId: "dependent/app", implementationId: "dependent/app",
      owner: { authority: "consumer", path: ["app"] }, provides: [], slots: [File.slot("file", required())] }), ({ file }) =>
      Effect.acquireRelease(Effect.succeed(file), () => Effect.gen(function* () {
        yield* Deferred.succeed(finalizing, undefined);
        yield* Deferred.await(proceed);
        yield* Effect.promise(async () => { assert.equal(await readAlive(file), "alive"); events.push("dependent-closed"); });
      })).pipe(Effect.map(instance => ({ instance, capabilities: {} }))));
    const graph = prepared(await effectFor<ConsumerMap>().prepare({ profileId: "dependent/test", modules: [provider, app], roots: { app } }));
    await Effect.runPromise(Effect.gen(function* () {
      const operation = Effect.gen(function* () {
        const { app } = yield* ApplicationRoots;
        yield* Effect.promise(async () => { assert.equal(await readAlive(app), "alive"); events.push("operation-read"); });
      });
      const work = yield* Effect.forkChild(Effect.provide(operation, graph.layer(ApplicationRoots)));
      yield* Deferred.await(finalizing);
      assert.deepEqual(events, ["operation-read"]);
      yield* Deferred.succeed(proceed, undefined);
      yield* Fiber.join(work);
    }));
    assert.deepEqual(events, ["operation-read", "dependent-closed", "provider-closed"]);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("finalizer defects preserve both causes and close a shared file after every dependent", { timeout: 10000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "gm-effect-finalizer-defects-"));
  const filename = join(directory, "resource.txt");
  await writeFile(filename, "alive");
  try {
    const events: string[] = [];
    const dependentDefect = new Error("dependent-finalizer-defect");
    const providerDefect = new Error("provider-finalizer-defect");
    let acquired = 0;
    let released = 0;
    class DefectRoots extends Context.Service<DefectRoots, { readonly left: FileHandle; readonly right: FileHandle }>()("consumer/DefectRoots") {}
    const owner = { authority: "defects", path: ["test"] };
    const resource = implement<ConsumerMap>()(declareModule({ moduleId: "defects/resource", implementationId: "defects/resource",
      owner, provides: [File.provide()], slots: [] }), () => Effect.acquireRelease(
      Effect.tryPromise({ try: async () => {
        const file = await open(filename, "r");
        acquired += 1;
        return file;
      }, catch: ioError }),
      file => Effect.gen(function* () {
        yield* Effect.promise(async () => { await file.close(); released += 1; events.push("provider-closed"); });
        return yield* Effect.die(providerDefect);
      }),
    ).pipe(Effect.map(file => ({ instance: file, capabilities: { [File.id]: file } }))));
    const consumer = (name: "left" | "right") => implement<ConsumerMap>()(declareModule({
      moduleId: `defects/${name}`, implementationId: `defects/${name}`, owner,
      provides: [], slots: [File.slot("file", required())],
    }), ({ file }) => Effect.acquireRelease(Effect.succeed(file), () => Effect.gen(function* () {
      yield* Effect.promise(async () => { assert.equal(await readAlive(file), "alive"); events.push(`${name}-closed`); });
      if (name === "left") return yield* Effect.die(dependentDefect);
    })).pipe(Effect.map(instance => ({ instance, capabilities: {} }))));
    const left = consumer("left"), right = consumer("right");
    const graph = prepared(await effectFor<ConsumerMap>().prepare({
      profileId: "defects/test", modules: [resource, left, right], roots: { left, right },
    }));
    const exit = await Effect.runPromiseExit(Effect.gen(function* () {
      const roots = yield* DefectRoots;
      assert.equal(roots.left, roots.right);
      yield* Effect.promise(async () => { assert.equal(await readAlive(roots.left), "alive"); });
    }).pipe(Effect.provide(graph.layer(DefectRoots))));
    assert.ok(Exit.isFailure(exit));
    const defects = exit.cause.reasons.filter(Cause.isDieReason).map(reason => reason.defect);
    assert.equal(defects.length, 2);
    assert.ok(defects.includes(dependentDefect));
    assert.ok(defects.includes(providerDefect));
    assert.equal(Exit.hasFails(exit), false);
    assert.equal(Exit.hasInterrupts(exit), false);
    assert.equal(acquired, 1);
    assert.equal(released, 1);
    assert.equal(events.at(-1), "provider-closed");
    assert.equal(events.filter(event => event === "left-closed").length, 1);
    assert.equal(events.filter(event => event === "right-closed").length, 1);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("a shared application resource outlives both local sessions and their async finalizers", { timeout: 10000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "gm-effect-consumer-"));
  const filename = join(directory, "journal.txt");
  await writeFile(filename, "alive");
  try {
    for (const failFirst of [false, true]) {
      const events: string[] = [];
      let localCount = 0;
      const bothStarted = Deferred.makeUnsafe<void>();
      const app = implement<ConsumerMap>()(declareModule({ moduleId: "consumer/app", implementationId: "consumer/app",
        owner: { authority: "consumer", path: ["app"] }, provides: [], slots: [] }), () => Effect.acquireRelease(
          Effect.tryPromise({ try: () => open(filename, "r"), catch: ioError }),
          file => Effect.promise(async () => { await file.close(); events.push("shared-closed"); }),
        ).pipe(Effect.map(file => { events.push("shared-open"); return { instance: file, capabilities: {} }; })));
      const application = prepared(await effectFor<ConsumerMap>().prepare({ profileId: "consumer/application", modules: [app], roots: { app } }));

      const makeSession = async (name: string) => {
        const session = implement<ConsumerMap>()(declareModule({ moduleId: "consumer/session", implementationId: "consumer/session",
          owner: { authority: "consumer", path: ["session"] }, provides: [], slots: [File.slot("file", required())] }), ({ file }) => Effect.gen(function* () {
            yield* Effect.acquireRelease(Effect.sync(() => { events.push(`${name}-open`); localCount += 1; }),
              () => Effect.promise(async () => {
                await Promise.resolve();
                assert.equal(await readAlive(file), "alive");
                events.push(`${name}-closed`);
              }));
            if (localCount === 2) yield* Deferred.succeed(bothStarted, undefined);
            const first = Effect.gen(function* () {
              yield* Deferred.await(bothStarted);
              if (failFirst && name === "a") return yield* Effect.fail(new BootFailure("session-a"));
              const text = yield* Effect.tryPromise({ try: () => readAlive(file), catch: ioError });
              events.push(`${name}-read`);
              return text;
            });
            return { instance: Stream.concat(Stream.fromEffect(first), Stream.never), capabilities: {} };
          }));
        return prepared(await effectFor<ConsumerMap>().prepare({ profileId: `consumer/${name}`, modules: [session],
          roots: { session }, inputs: { shared: sharedInput } }));
      };
      const sessions = await Promise.all([makeSession("a"), makeSession("b")]);
      const program = Effect.scoped(Effect.gen(function* () {
        const shared = Context.get(yield* Layer.build(application.layer(ApplicationRoots)), ApplicationRoots).app;
        yield* Effect.forEach(sessions, session => Effect.scoped(Effect.gen(function* () {
          const root = Context.get(yield* Layer.build(session.layer(SessionRoots, { inputs: { shared: { [File.id]: shared } } })), SessionRoots);
          yield* Stream.runDrain(failFirst ? root.session : Stream.take(root.session, 1));
        })), { concurrency: 2, discard: true });
      }));
      const result = await Effect.runPromiseExit(program);
      assert.equal(Exit.isFailure(result), failFirst);
      assert.equal(events[0], "shared-open");
      assert.equal(events.at(-1), "shared-closed");
      assert.equal(events.filter(value => value === "a-closed").length, 1);
      assert.equal(events.filter(value => value === "b-closed").length, 1);
      assert.equal(events.filter(value => value === "shared-closed").length, 1);
      if (!failFirst) assert.ok(events.includes("a-read") && events.includes("b-read"));
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("an observed worker failure interrupts foreground and finishes its resource-using finalizer", { timeout: 10000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "gm-effect-worker-"));
  const filename = join(directory, "resource.txt");
  await writeFile(filename, "alive");
  try {
    const events: string[] = [];
    const foregroundStarted = Deferred.makeUnsafe<void>();
    const finalizerStarted = Deferred.makeUnsafe<void>();
    const permitFinalizer = Deferred.makeUnsafe<void>();
    const app = implement<ConsumerMap>()(declareModule({ moduleId: "worker/app", implementationId: "worker/app",
      owner: { authority: "worker", path: ["app"] }, provides: [], slots: [] }), () => Effect.acquireRelease(
        Effect.tryPromise({ try: () => open(filename, "r"), catch: ioError }),
        file => Effect.promise(async () => { await file.close(); events.push("resource-closed"); }),
      ).pipe(Effect.map(file => ({ instance: file, capabilities: {} }))));
    const graph = prepared(await effectFor<ConsumerMap>().prepare({ profileId: "worker/test", modules: [app], roots: { app } }));
    const work = Effect.scoped(Effect.gen(function* () {
      const resource = Context.get(yield* Layer.build(graph.layer(ApplicationRoots)), ApplicationRoots).app;
      const worker = yield* Effect.forkScoped(Effect.gen(function* () {
        yield* Deferred.await(foregroundStarted);
        return yield* Effect.fail(new BootFailure("worker-failed"));
      }));
      const foreground = Effect.gen(function* () {
        yield* Deferred.succeed(foregroundStarted, undefined);
        yield* Effect.never;
      }).pipe(Effect.ensuring(Effect.gen(function* () {
        yield* Deferred.succeed(finalizerStarted, undefined);
        yield* Deferred.await(permitFinalizer);
        yield* Effect.promise(async () => { assert.equal(await readAlive(resource), "alive"); events.push("foreground-finalized"); });
      })));
      yield* Effect.raceFirst(Fiber.join(worker), foreground);
    }));
    const result = await Effect.runPromise(Effect.gen(function* () {
      const running = yield* Effect.forkChild(work);
      yield* Deferred.await(finalizerStarted);
      assert.deepEqual(events, []);
      yield* Deferred.succeed(permitFinalizer, undefined);
      return yield* Fiber.await(running);
    }));
    assert.equal(Exit.isFailure(result), true);
    assert.deepEqual(events, ["foreground-finalized", "resource-closed"]);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

const Ready = defineContract<{ readonly ready: boolean }>()({ id: "startup/ready", revision: 1 });
interface StartupMap extends CapabilitiesOf<typeof Ready> {}
class StartupRoots extends Context.Service<StartupRoots, { readonly worker: string }>()("consumer/StartupRoots") {}

test("application setup runs before eager worker acquisition and failure prevents startup", async () => {
  for (const failSetup of [false, true]) {
    const events: string[] = [];
    const ready = input<StartupMap>()(declareModule({ moduleId: "startup/ready", implementationId: "startup/ready",
      owner: { authority: "startup", path: ["ready"] }, provides: [Ready.provide()], slots: [] }));
    const worker = implement<StartupMap>()(declareModule({ moduleId: "startup/worker", implementationId: "startup/worker",
      owner: { authority: "startup", path: ["worker"] }, provides: [], slots: [Ready.slot("ready", required())] }), ({ ready }) => Effect.sync(() => {
        assert.equal(ready.ready, true);
        events.push("worker-started");
        return { instance: "worker", capabilities: {} };
      }));
    const graph = prepared(await effectFor<StartupMap>().prepare({ profileId: "startup/default", modules: [worker], roots: { worker }, inputs: { ready } }));
    const program = Effect.scoped(Effect.gen(function* () {
      const state = yield* Effect.acquireRelease(Effect.sync(() => { events.push("prerequisites"); return { ready: false }; }),
        () => Effect.sync(() => { events.push("prerequisites-closed"); }));
      events.push("setup");
      if (failSetup) return yield* Effect.fail(new BootFailure("setup"));
      state.ready = true;
      yield* Layer.build(graph.layer(StartupRoots, { inputs: { ready: { [Ready.id]: state } } }));
      events.push("admitted");
    }));
    assert.equal(Exit.isFailure(await Effect.runPromiseExit(program)), failSetup);
    assert.deepEqual(events, failSetup ? ["prerequisites", "setup", "prerequisites-closed"]
      : ["prerequisites", "setup", "worker-started", "admitted", "prerequisites-closed"]);
  }
});

test("typed fake composition omits the live provider and its private resource graph", async () => {
  const Value = defineContract<string>()({ id: "variant/value", revision: 1 });
  const Database = defineContract<string>()({ id: "variant/database", revision: 1 });
  interface Map extends CapabilitiesOf<typeof Value | typeof Database> {}
  class VariantRoots extends Context.Service<VariantRoots, { readonly app: string }>()("consumer/VariantRoots") {}
  let acquisitions = 0;
  const owner = { authority: "variant", path: ["test"] };
  const db = implement<Map>()(declareModule({ moduleId: "variant/database", implementationId: "variant/database", owner,
    provides: [Database.provide()], slots: [] }), () => Effect.sync(() => {
      acquisitions += 1;
      return { instance: "database", capabilities: { [Database.id]: "database" } };
    }));
  const live = implement<Map>()(declareModule({ moduleId: "variant/repository", implementationId: "variant/live", owner,
    provides: [Value.provide()], slots: [Database.slot("database", required())] }), ({ database }) =>
      Effect.succeed({ instance: database, capabilities: { [Value.id]: database } }));
  const fake = implement<Map>()(declareModule({ moduleId: "variant/repository", implementationId: "variant/fake", owner,
    provides: [Value.provide()], slots: [] }), () => Effect.succeed({ instance: "fake", capabilities: { [Value.id]: "fake" } }));
  const app = implement<Map>()(declareModule({ moduleId: "variant/app", implementationId: "variant/app", owner,
    provides: [], slots: [Value.slot("value", required())] }), ({ value }) => Effect.succeed({ instance: value, capabilities: {} }));
  const liveGraph = prepared(await effectFor<Map>().prepare({ profileId: "variant/live", modules: [db, live, app], roots: { app } }));
  const fakeGraph = prepared(await effectFor<Map>().prepare({ profileId: "variant/fake", modules: [fake, app], roots: { app } }));
  assert.equal((await Effect.runPromise(Effect.provide(VariantRoots, fakeGraph.layer(VariantRoots)))).app, "fake");
  assert.equal(acquisitions, 0);
  assert.equal((await Effect.runPromise(Effect.provide(VariantRoots, liveGraph.layer(VariantRoots)))).app, "database");
  assert.equal(acquisitions, 1);
});

const project = { projectId: "p1" } as const;
const projectSeed = { ...project, name: "Alpha", revision: 1, history: [] } as const;
const projectSession = { session: { "example/projects/session": { readableProjectIds: ["p1"], writeAuthority: createProjectWriteAuthority(["p1"]).authority } } };
const emptyHistory = { kind: "found", ...project, revision: 1, entries: [] } as const;

function observeProjectFiles(overrides: Partial<ProjectStoreFiles> = {}, beforeRemove?: () => Promise<void>) {
  const directories: string[] = [];
  const handles = new Map<string, FileHandle>();
  const closed: string[] = [];
  const files: ProjectStoreFiles = {
    ...nodeProjectStoreFiles,
    ...overrides,
    createDirectory: async () => {
      const directory = await (overrides.createDirectory ?? nodeProjectStoreFiles.createDirectory)();
      directories.push(directory);
      return directory;
    },
    replace: async (from, to) => {
      // The test's witness must release the destination before Windows can replace it.
      await handles.get(to)?.close();
      await nodeProjectStoreFiles.replace(from, to);
      handles.set(to, await open(to, "r"));
    },
    removeDirectory: async directory => {
      await beforeRemove?.();
      await handles.get(join(directory, "projects.json"))?.close();
      await (overrides.removeDirectory ?? nodeProjectStoreFiles.removeDirectory)(directory);
      closed.push(directory);
    },
  };
  const handle = (index = 0) => {
    const directory = directories[index];
    assert.ok(directory);
    const witness = handles.get(join(directory, "projects.json"));
    assert.ok(witness);
    return witness;
  };
  const clear = async () => {
    await Promise.all([...handles.values()].map(file => file.close()));
    await Promise.all(directories.map(directory => nodeProjectStoreFiles.removeDirectory(directory)));
  };
  return { files, directories, closed, handle, clear };
}

test("native Projects builds select a single file provider and keep two local sessions independent", { timeout: 10000 }, async () => {
  const custody = observeProjectFiles();
  const outcome = await prepareNativeProjectsFile(effectFor<HistoryCapabilities>(), projectSeed, custody.files);
  if (outcome.status !== "prepared") assert.fail(outcome.error.code);
  assert.deepEqual(outcome.composition.plan.roots, ["example/history/tab", "example/projects/rename"]);
  assert.deepEqual(outcome.composition.plan.bindings.map(row => [
    row.consumerImplementationId, row.slotId, row.providerImplementationIds,
  ]), [
    ["example/history/tab/default", "history", ["example/projects/rename/default"]],
    ["example/projects/rename/default", "session", ["example/projects/session/input"]],
    ["example/projects/rename/default", "store", ["example/projects/store-file/default"]],
  ]);
  assert.deepEqual(custody.directories, []);
  const secondReady = Deferred.makeUnsafe<void>();
  const firstClosed = Deferred.makeUnsafe<void>();
  const failures: unknown[] = [];
  try {
    const firstBuild = outcome.prepared.layer(NativeProjectsRoots, { inputs: projectSession });
    const nextBuild = outcome.prepared.layer(NativeProjectsRoots, {
      inputs: { session: { "example/projects/session": { readableProjectIds: ["p1"], writeAuthority: createProjectWriteAuthority([]).authority } } },
    });
    assert.notEqual(firstBuild, nextBuild);
    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const second = yield* Effect.forkScoped(runProjectsSession(failures, () => Effect.never, operations =>
        Effect.gen(function* () {
          assert.deepEqual(yield* operations.history(project), emptyHistory);
          yield* Deferred.succeed(secondReady, undefined);
          yield* Deferred.await(firstClosed);
          assert.equal(custody.closed.length, 0);
          return yield* operations.history(project);
        }),
      ));
      yield* Effect.raceFirst(Deferred.await(secondReady), Fiber.join(second));
      yield* runProjectsSession(failures, () => Effect.never, operations => Effect.gen(function* () {
        assert.deepEqual(yield* operations.rename({ ...project, name: "Beta", expectedRevision: 1 }), {
          kind: "applied", revision: 2,
        });
        assert.deepEqual(yield* operations.rename({ ...project, name: "Beta", expectedRevision: 1 }), {
          kind: "rejected", reason: "revision-conflict",
        });
      }));
      yield* Deferred.succeed(firstClosed, undefined);
      assert.deepEqual(yield* Fiber.join(second), {
        kind: "found", ...project, revision: 2,
        entries: [{ ...project, previousName: "Alpha", name: "Beta", revision: 2 }],
      });
      assert.equal(custody.directories.length, 1);
    })).pipe(Effect.provide(firstBuild)));
    assert.deepEqual(await Effect.runPromise(runProjectsSession(failures, () => Effect.never, operations =>
      Effect.gen(function* () {
        assert.deepEqual(yield* operations.rename({ ...project, name: "Forbidden", expectedRevision: 1 }), {
          kind: "rejected", reason: "forbidden",
        });
        return yield* operations.history(project);
      }),
    ).pipe(Effect.provide(nextBuild))), emptyHistory);
    assert.deepEqual(failures, []);
    assert.equal(custody.directories.length, 2);
    assert.notEqual(custody.handle(), custody.handle(1));
    assert.deepEqual(custody.closed, custody.directories);
    await assert.rejects(custody.handle().stat(), { code: "EBADF" });
    await Promise.all(custody.directories.map(directory => assert.rejects(stat(directory), { code: "ENOENT" })));
  } finally { await custody.clear(); }
});

test("borrowed and fake native Projects inventories choose only their declared store", async () => {
  const store = createMemoryProjectStore();
  const borrowed = await prepareNativeProjectsBorrowed(effectFor<HistoryCapabilities>());
  const fake = await prepareNativeProjectsFake(effectFor<HistoryCapabilities>(), createMemoryProjectStore());
  if (borrowed.status !== "prepared" || fake.status !== "prepared") assert.fail("native preparation refused");
  assert.deepEqual(borrowed.composition.plan.bindings.find(row => row.slotId === "store")?.providerImplementationIds, [
    "example/projects/store-input/borrowed",
  ]);
  assert.deepEqual(fake.composition.plan.bindings.find(row => row.slotId === "store")?.providerImplementationIds, [
    "example/projects/store-memory/default",
  ]);
  const caller = new AbortController();
  const cancelled = new Error("caller cancelled rename");
  caller.abort(cancelled);
  const failures: unknown[] = [];
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const operations = yield* projectOperations(failures);
    const failure = yield* Effect.flip(operations.rename({ ...project, name: "Refused", expectedRevision: 1 }, caller.signal));
    assert.equal(failure.operation, "rename");
    assert.equal(failure.cause, cancelled);
    assert.deepEqual(yield* operations.rename({ ...project, name: "Borrowed", expectedRevision: 1 }), { kind: "applied", revision: 2 });
  })).pipe(Effect.provide(borrowed.prepared.layer(NativeProjectsRoots, {
    inputs: { ...projectSession, store: { "example/projects/store": store } },
  }))));
  assert.deepEqual(failures, [cancelled]);
  assert.equal((await store.read(project, { signal: new AbortController().signal }))?.name, "Borrowed");
  assert.deepEqual(await Effect.runPromise(runProjectsSession([], () => Effect.never, operations =>
    operations.history(project),
  ).pipe(Effect.provide(fake.prepared.layer(NativeProjectsRoots, { inputs: projectSession })))), emptyHistory);
});

for (const winner of ["worker-failure", "worker", "foreground"] as const) {
  test(`native Projects waits for the dependent finalizer after ${winner}`, { timeout: 10000 }, async context => {
    const custody = observeProjectFiles();
    const started = Deferred.makeUnsafe<void>();
    const finalizing = Deferred.makeUnsafe<void>();
    const allowFinalizer = Deferred.makeUnsafe<void>();
    const expectedFailure = new Error("Projects history worker failed");
    let exitFlight: Promise<Exit.Exit<unknown, unknown>> | undefined;
    try {
      const graph = prepared(await prepareNativeProjectsFile(effectFor<HistoryCapabilities>(), projectSeed, custody.files));
      const program = runProjectsSession([], operations => Effect.scoped(Effect.gen(function* () {
        yield* Effect.addFinalizer(() => Effect.gen(function* () {
          yield* Deferred.succeed(finalizing, undefined);
          yield* Deferred.await(allowFinalizer);
          yield* Effect.promise(async () => {
            const { buffer, bytesRead } = await custody.handle().read(new Uint8Array(1), 0, 1, 0);
            assert.equal(bytesRead, 1);
            assert.equal(new TextDecoder().decode(buffer), "{");
          });
        }));
        assert.deepEqual(yield* operations.history(project), emptyHistory);
        yield* Deferred.succeed(started, undefined);
        if (winner === "worker-failure") return yield* Effect.fail(expectedFailure);
        if (winner === "worker") return "worker";
        return yield* Effect.never;
      })), () => winner === "foreground"
        ? Deferred.await(started).pipe(Effect.as("foreground"))
        : Effect.never);
      exitFlight = Effect.runPromiseExit(program.pipe(Effect.provide(graph.layer(NativeProjectsRoots, { inputs: projectSession }))),
        { signal: context.signal });
      await Effect.runPromise(Deferred.await(finalizing), { signal: context.signal });
      assert.deepEqual(custody.closed, []);
      assert.ok((await custody.handle().stat()).size > 0);
      await Effect.runPromise(Deferred.succeed(allowFinalizer, undefined));
      const exit = await exitFlight;
      if (winner === "worker-failure") {
        assert.ok(Exit.isFailure(exit));
        assert.deepEqual(Cause.findErrorOption(exit.cause), Option.some(expectedFailure));
      } else {
        assert.deepEqual(exit, Exit.succeed(winner));
      }
      assert.deepEqual(custody.closed, custody.directories);
      await assert.rejects(custody.handle().stat(), { code: "EBADF" });
    } finally {
      await Effect.runPromise(Deferred.succeed(allowFinalizer, undefined));
      await exitFlight;
      await custody.clear();
    }
  });
}

test("native Projects drains the original rejected I/O after interrupting the Effect waiter", { timeout: 10000 }, async context => {
  const attempted = Promise.withResolvers<AbortSignal>();
  const letIoReject = Promise.withResolvers<void>();
  const lateFailure = new Error("queued project read rejected after interruption");
  const failures: unknown[] = [];
  const controller = new AbortController();
  const custody = observeProjectFiles();
  let releaseStarted = false;
  let exitFlight: Promise<Exit.Exit<unknown, unknown>> | undefined;
  try {
    const graph = prepared(await prepareNativeProjectsBorrowed(effectFor<HistoryCapabilities>()));
    const program = Effect.scoped(Effect.gen(function* () {
      const owned = yield* Effect.acquireRelease(
        Effect.promise(() => openFileProjectStore(projectSeed, new AbortController().signal, custody.files)),
        store => Effect.promise(() => {
          releaseStarted = true;
          return store.close();
        }),
      );
      const store: ProjectStorePort = {
        ...owned.port,
        read: async (_value, { signal }) => {
          attempted.resolve(signal);
          await letIoReject.promise;
          assert.ok((await custody.handle().stat()).size > 0);
          throw lateFailure;
        },
      };
      return yield* runProjectsSession(failures, () => Effect.never, operations => operations.history(project)).pipe(
        Effect.provide(graph.layer(NativeProjectsRoots, {
          inputs: { ...projectSession, store: { "example/projects/store": store } },
        })),
      );
    }));
    exitFlight = Effect.runPromiseExit(program, { signal: controller.signal });
    const operationSignal = await Effect.runPromise(Effect.promise(() => attempted.promise), { signal: context.signal });
    const aborted = Promise.withResolvers<void>();
    operationSignal.addEventListener("abort", () => aborted.resolve(), { once: true });
    controller.abort();
    await Effect.runPromise(Effect.promise(() => aborted.promise), { signal: context.signal });
    await new Promise(setImmediate);
    assert.equal(releaseStarted, false);
    assert.deepEqual(custody.closed, []);
    assert.deepEqual(failures, []);
    assert.ok((await custody.handle().stat()).size > 0);
    letIoReject.resolve();
    const exit = await exitFlight;
    assert.ok(Exit.isFailure(exit));
    assert.equal(Cause.hasInterruptsOnly(exit.cause), true);
    assert.deepEqual(failures, [lateFailure]);
    assert.equal(releaseStarted, true);
    await assert.rejects(custody.handle().stat(), { code: "EBADF" });
  } finally {
    controller.abort();
    letIoReject.resolve();
    await exitFlight;
    await custody.clear();
  }
});

test("native Projects assigns preparation, input, acquisition and cleanup failures to their owners", { timeout: 10000 }, async context => {
  const diskFailure = new Error("exclusive open failed");
  const cleanupFailure = new Error("file removal failed");
  const profileId = "test/projects/native-file";
  const implementationId = "example/projects/store-file/default";
  let refuse = true;
  let failClose = false;
  let cleanupAttempts = 0;
  const custody = observeProjectFiles({
    openExclusive: async path => {
      if (refuse) throw diskFailure;
      return nodeProjectStoreFiles.openExclusive(path);
    },
  }, async () => {
    cleanupAttempts += 1;
    if (failClose) throw cleanupFailure;
  });
  try {
    const api = effectFor<HistoryCapabilities>();
    let getterReads = 0;
    const invalid = await prepareNativeProjectsFile({
      prepare: request => {
        Object.defineProperty(request, "profileId", { get: () => { getterReads += 1; return profileId; } });
        return api.prepare(request);
      },
    }, projectSeed, custody.files);
    assert.equal(invalid.status, "failed");
    assert.equal(invalid.error.code, "assembly.prepare.invalid-input");
    assert.ok(invalid.error.cause instanceof Error);
    assert.equal(getterReads, 0);
    assert.deepEqual(custody.directories, []);
    const selection = await prepareNativeProjectsFile(api, projectSeed, custody.files);
    if (selection.status !== "prepared") assert.fail(selection.error.code);
    assert.equal(selection.composition.plan.profileId, profileId);
    assert.ok(selection.composition.plan.selections.some(row => row.implementationId === implementationId));
    const graph = selection.prepared;
    const live = graph.layer(NativeProjectsRoots, { inputs: projectSession });
    const malformed: typeof live = Reflect.apply(graph.layer, undefined, [NativeProjectsRoots, { inputs: { session: {} } }]);
    const scenario = runProjectsSession([], () => Effect.never, operations => operations.history(project));
    const program = scenario.pipe(Effect.provide(live));
    const externalAbort = new Error("caller cancelled startup before admission");
    const refused = startNativeProjects(program, AbortSignal.abort(externalAbort));
    assert.equal(refused.status, "not-started");
    assert.equal(refused.cause, externalAbort);
    assert.deepEqual(custody.directories, []);
    const nativeAbort = startNativeProjects(Effect.interrupt.pipe(Effect.andThen(program)), context.signal);
    assert.equal(nativeAbort.status, "started");
    const interrupted = await nativeAbort.completion;
    assert.ok(Exit.isFailure(interrupted) && Cause.hasInterruptsOnly(interrupted.cause));
    assert.deepEqual(custody.directories, []);

    const admission = await Effect.runPromise(Effect.flip(scenario.pipe(Effect.provide(malformed))));
    assert.ok(admission instanceof InvalidInputs);
    assert.equal(admission._tag, "InvalidInputs");
    assert.ok(admission.cause instanceof Error);
    assert.equal(admission.cause.message, "assembly.snapshot.shape");
    assert.deepEqual(custody.directories, []);
    const failed = await Effect.runPromise(Effect.flip(program));
    assert.ok(failed instanceof ProjectsTechnicalFailure);
    assert.equal(failed.operation, "open");
    assert.equal(failed.cause, diskFailure);
    assert.deepEqual(custody.closed, custody.directories);
    const failedDirectory = custody.directories[0];
    assert.ok(failedDirectory);
    await assert.rejects(stat(failedDirectory), { code: "ENOENT" });
    refuse = false;
    assert.deepEqual(await Effect.runPromise(scenario.pipe(Effect.provide(live))), emptyHistory);
    assert.equal(custody.directories.length, 2);
    assert.notEqual(custody.directories[1], failedDirectory);
    await assert.rejects(custody.handle(1).stat(), { code: "EBADF" });
    assert.deepEqual(custody.closed, custody.directories);

    failClose = true;
    let readback: Effect.Success<typeof scenario> | undefined;
    const failedClose = await Effect.runPromiseExit(scenario.pipe(
      Effect.tap(value => Effect.sync(() => { readback = value; })),
      Effect.provide(live),
    ));
    assert.deepEqual(readback, emptyHistory);
    assert.ok(Exit.isFailure(failedClose));
    assert.equal(Cause.hasFails(failedClose.cause), false);
    const defects = failedClose.cause.reasons.filter(Cause.isDieReason);
    assert.equal(defects.length, 1);
    assert.equal(defects[0]?.defect, cleanupFailure);
    assert.equal(cleanupAttempts, 3);
    assert.equal(custody.closed.length, 2);
    assert.equal(custody.directories.length, 3);
    assert.ok((await custody.handle(2).stat()).size > 0);
    context.diagnostic(JSON.stringify({
      profileId, implementationId,
      refusals: [
        { phase: "preparation", owner: "composition root", code: invalid.error.code },
        { phase: "inputs", owner: "native Layer boundary", tag: admission._tag },
        { phase: "acquisition", owner: "file adapter", operation: failed.operation },
        { phase: "cleanup", owner: "file provider", outcome: "incomplete", causeKind: defects[0]?._tag },
      ],
    }));
  } finally { await custody.clear(); }
});

test("native Projects interruption joins late file acquisition and physical release before returning", { timeout: 10000 }, async context => {
  const opening = Promise.withResolvers<void>();
  const allowOpen = Promise.withResolvers<void>();
  const closing = Promise.withResolvers<void>();
  const allowClose = Promise.withResolvers<void>();
  const controller = new AbortController();
  const custody = observeProjectFiles({
    createDirectory: async () => {
      opening.resolve();
      await allowOpen.promise;
      return nodeProjectStoreFiles.createDirectory();
    },
  }, async () => {
    closing.resolve();
    await allowClose.promise;
  });
  let flight: Promise<Exit.Exit<unknown, unknown>> | undefined;
  let completed = false;
  let published = 0;
  try {
    const graph = prepared(await prepareNativeProjectsFile(effectFor<HistoryCapabilities>(), projectSeed, custody.files));
    const layer = graph.layer(NativeProjectsRoots, { inputs: projectSession });
    const scenario = runProjectsSession([], () => Effect.never, operations => Effect.gen(function* () {
      published += 1;
      return yield* operations.history(project);
    })).pipe(Effect.provide(layer));
    flight = Effect.runPromiseExit(scenario, { signal: controller.signal }).then(exit => { completed = true; return exit; });
    await Effect.runPromise(Effect.promise(() => opening.promise), { signal: context.signal });
    controller.abort();
    assert.deepEqual(custody.directories, []);
    allowOpen.resolve();
    await Effect.runPromise(Effect.promise(() => closing.promise), { signal: context.signal });
    assert.equal(published, 0);
    assert.equal(completed, false);
    assert.deepEqual(custody.closed, []);
    const directory = custody.directories[0];
    assert.ok(directory);
    const late = custody.handle();
    assert.ok((await late.stat()).size > 0);
    allowClose.resolve();
    const exit = await flight;
    assert.ok(Exit.isFailure(exit));
    assert.equal(Cause.hasInterruptsOnly(exit.cause), true);
    assert.equal(published, 0);
    await assert.rejects(late.stat(), { code: "EBADF" });
    await assert.rejects(stat(directory), { code: "ENOENT" });
    assert.deepEqual(await Effect.runPromise(scenario), emptyHistory);
    assert.equal(published, 1);
    assert.equal(custody.directories.length, 2);
    assert.notEqual(custody.handle(1), late);
    assert.deepEqual(custody.closed, custody.directories);
  } finally {
    controller.abort();
    allowOpen.resolve();
    allowClose.resolve();
    await flight;
    await custody.clear();
  }
});

test("Host-owner path closes a late file store on interruption before returning its Exit", { timeout: 10000 }, async context => {
  const opening = Promise.withResolvers<void>();
  const allowOpen = Promise.withResolvers<void>();
  const closing = Promise.withResolvers<void>();
  const allowClose = Promise.withResolvers<void>();
  const controller = new AbortController();
  const custody = observeProjectFiles({
    createDirectory: async () => {
      opening.resolve();
      await allowOpen.promise;
      return nodeProjectStoreFiles.createDirectory();
    },
  }, async () => {
    closing.resolve();
    await allowClose.promise;
  });
  let published = 0;
  let exitFlight: Promise<Exit.Exit<unknown, unknown>> | undefined;
  try {
    const graph = prepared(await prepareNativeProjectsFile(effectFor<HistoryCapabilities>(), projectSeed, custody.files));
    const layer = graph.layer(NativeProjectsRoots, { inputs: projectSession });
    const program = runProjectsSession([], () => Effect.never, operations => Effect.gen(function* () {
      published += 1;
      return yield* operations.history(project);
    })).pipe(Effect.provide(layer));
    const started = startNativeProjects(program, controller.signal);
    assert.equal(started.status, "started");
    exitFlight = started.completion;
    await Effect.runPromise(Effect.promise(() => opening.promise), { signal: context.signal });
    controller.abort();
    allowOpen.resolve();
    await Effect.runPromise(Effect.promise(() => closing.promise), { signal: context.signal });
    assert.equal(published, 0, "the interrupted Host never publishes the root");
    assert.deepEqual(custody.closed, []);
    const directory = custody.directories[0];
    assert.ok(directory);
    const late = custody.handle();
    assert.ok((await late.stat()).size > 0, "the provider still owns the handle before its cleanup settles");
    allowClose.resolve();
    const exit = await exitFlight;
    assert.ok(Exit.isFailure(exit));
    assert.equal(Cause.hasInterruptsOnly(exit.cause), true);
    await assert.rejects(late.stat(), { code: "EBADF" });
    await assert.rejects(stat(directory), { code: "ENOENT" });
    assert.deepEqual(custody.closed, [directory]);
    assert.deepEqual(await Effect.runPromise(program), emptyHistory);
    assert.equal(published, 1);
    assert.equal(custody.directories.length, 2);
    assert.notEqual(custody.handle(1), late);
    assert.deepEqual(custody.closed, custody.directories);
    context.diagnostic(JSON.stringify({
      profileId: "test/projects/native-file", implementationId: "example/projects/store-file/default",
      phase: "acquisition", owner: "file provider", outcome: "interrupted", published: false,
      lateRelease: "provider cleanup", hostScope: "joined before Exit",
    }));
  } finally {
    controller.abort();
    allowOpen.resolve();
    allowClose.resolve();
    await exitFlight;
    await custody.clear();
  }
});

test("Host-owner path reports an acquisition failure without publishing or leaving its directory", { timeout: 10000 }, async context => {
  const diskFailure = new Error("exclusive open failed");
  let refuse = true;
  const custody = observeProjectFiles({
    openExclusive: async (path) => {
      if (refuse) throw diskFailure;
      return nodeProjectStoreFiles.openExclusive(path);
    },
  });
  let published = 0;
  try {
    const graph = prepared(await prepareNativeProjectsFile(effectFor<HistoryCapabilities>(), projectSeed, custody.files));
    const layer = graph.layer(NativeProjectsRoots, { inputs: projectSession });
    const program = runProjectsSession([], () => Effect.never, operations => Effect.gen(function* () {
      published += 1;
      return yield* operations.history(project);
    })).pipe(Effect.provide(layer));
    const started = startNativeProjects(program, context.signal);
    assert.equal(started.status, "started");
    const exit = await started.completion;
    assert.ok(Exit.isFailure(exit));
    const failure = Cause.findErrorOption(exit.cause);
    assert.ok(Option.isSome(failure));
    assert.ok(failure.value instanceof ProjectsTechnicalFailure);
    assert.equal(failure.value.operation, "open");
    assert.strictEqual(failure.value.cause, diskFailure);
    assert.equal(published, 0);
    assert.deepEqual(custody.closed, custody.directories);
    assert.equal(custody.directories.length, 1);
    await assert.rejects(stat(custody.directories[0] ?? ""), { code: "ENOENT" });
    refuse = false;
    assert.deepEqual(await Effect.runPromise(program), emptyHistory);
    assert.equal(published, 1);
    assert.equal(custody.directories.length, 2);
    assert.deepEqual(custody.closed, custody.directories);
    await assert.rejects(custody.handle(1).stat(), { code: "EBADF" });
    context.diagnostic(JSON.stringify({
      profileId: "test/projects/native-file", implementationId: "example/projects/store-file/default",
      phase: "acquisition", owner: "file adapter", operation: failure.value.operation, published: false,
      cleanup: "provider directory removed", recovery: "fresh Host run",
    }));
  } finally { await custody.clear(); }
});

test("native Projects confirms a committed rename after its observer was interrupted", { timeout: 10000 }, async context => {
  const custody = observeProjectFiles();
  const submitted = Promise.withResolvers<{
    readonly signal: AbortSignal;
    readonly operation: ReturnType<ProjectStorePort["renameProject"]>;
  }>();
  const committed = Promise.withResolvers<void>();
  const allowAcknowledgement = Promise.withResolvers<void>();
  const controller = new AbortController();
  let replacements = 0;
  let delivered = 0;
  let joined = false;
  let owner: Awaited<ReturnType<typeof openFileProjectStore>> | undefined;
  let observer: Promise<Exit.Exit<unknown, unknown>> | undefined;
  try {
    const storeOwner = await openFileProjectStore(projectSeed, context.signal, {
      ...custody.files,
      replace: async (from, to) => {
        await custody.files.replace(from, to);
        replacements += 1;
        if (replacements === 2) {
          committed.resolve();
          await allowAcknowledgement.promise;
        }
      },
    });
    owner = storeOwner;
    const seedHandle = custody.handle();
    const store: ProjectStorePort = {
      ...storeOwner.port,
      renameProject: (value, options, authority) => {
        const operation = storeOwner.port.renameProject(value, options, authority);
        submitted.resolve({ operation, signal: options.signal });
        return operation;
      },
    };
    const graph = prepared(await prepareNativeProjectsBorrowed(effectFor<HistoryCapabilities>()));
    const layer = graph.layer(NativeProjectsRoots, {
      inputs: { ...projectSession, store: { "example/projects/store": store } },
    });
    const failures: unknown[] = [];
    const started = startNativeProjects(runProjectsSession(failures, () => Effect.never, operations =>
      operations.rename({ ...project, name: "Beta", expectedRevision: 1 }).pipe(
        Effect.tap(() => Effect.sync(() => { delivered += 1; })),
      ),
    ).pipe(Effect.provide(layer)), controller.signal);
    assert.equal(started.status, "started");
    const original = started.completion;
    observer = original.then(exit => { joined = true; return exit; });

    await Effect.runPromise(Effect.promise(() => committed.promise), { signal: context.signal });
    const committedHandle = custody.handle();
    assert.notEqual(committedHandle, seedHandle);
    await assert.rejects(seedHandle.stat(), { code: "EBADF" });
    const committedDocument: unknown = JSON.parse(await committedHandle.readFile("utf8"));
    assert.deepEqual(committedDocument, {
      projects: [{ ...project, name: "Beta", revision: 2 }],
      history: [{ ...project, previousName: "Alpha", name: "Beta", revision: 2 }],
    });
    const { operation, signal } = await submitted.promise;
    const elapsed = await Effect.runPromise(Effect.promise(() => original).pipe(Effect.timeoutOption(1)));
    const observation = Option.isNone(elapsed) ? { status: "pending" } : { status: "settled", exit: elapsed.value };
    assert.deepEqual(observation, { status: "pending" });
    assert.equal(signal.aborted, false);
    assert.equal(joined, false);
    assert.deepEqual(custody.closed, []);
    const cancelled = Promise.withResolvers<void>();
    signal.addEventListener("abort", () => cancelled.resolve(), { once: true });
    controller.abort();
    await Effect.runPromise(Effect.promise(() => cancelled.promise), { signal: context.signal });
    await new Promise(setImmediate);
    assert.equal(joined, false);
    assert.equal(delivered, 0);
    assert.deepEqual(custody.closed, []);
    assert.ok((await custody.handle().stat()).size > 0);

    allowAcknowledgement.resolve();
    assert.deepEqual(await operation, { kind: "applied", revision: 2 });
    const exit = await observer;
    assert.ok(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause));
    assert.equal(delivered, 0);
    assert.deepEqual(failures, []);
    const entry = { ...project, previousName: "Alpha", name: "Beta", revision: 2 };
    assert.deepEqual(await storeOwner.port.read(project, { signal: context.signal }), {
      ...project, name: "Beta", revision: 2, history: [entry],
    });
    assert.deepEqual(await Effect.runPromise(runProjectsSession([], () => Effect.never, operations =>
      operations.history(project),
    ).pipe(Effect.provide(layer))), { kind: "found", ...project, revision: 2, entries: [entry] });
    assert.equal(replacements, 2, "one seed and one rename");
    assert.deepEqual(custody.closed, []);
    context.diagnostic(JSON.stringify({
      profileId: "test/projects/native-borrowed",
      implementationId: "example/projects/rename/default",
      observer: observation.status,
      operation: { owner: "Projects", outcome: "applied", revision: 2 },
      cleanup: { owner: "external store", outcome: "retained" },
    }));
    await storeOwner.close();
    assert.deepEqual(custody.closed, custody.directories);
    await assert.rejects(custody.handle().stat(), { code: "EBADF" });
  } finally {
    controller.abort();
    allowAcknowledgement.resolve();
    await observer;
    if (custody.closed.length === 0) await owner?.close();
    await custody.clear();
  }
});

test("a timed-out observer retains a failed rename and reads the unchanged owner state", { timeout: 10000 }, async context => {
  const custody = observeProjectFiles();
  const writing = Promise.withResolvers<void>();
  const settle = Promise.withResolvers<void>();
  const diskFailure = new Error("rename refused before replacement");
  let replacements = 0;
  let owner: Awaited<ReturnType<typeof openFileProjectStore>> | undefined;
  let flight: Promise<Exit.Exit<unknown, unknown>> | undefined;
  try {
    owner = await openFileProjectStore(projectSeed, context.signal, {
      ...custody.files,
      replace: async (from, to) => {
        replacements += 1;
        if (replacements === 2) {
          writing.resolve();
          await settle.promise;
          throw diskFailure;
        }
        await custody.files.replace(from, to);
      },
    });
    const layer = prepared(await prepareNativeProjectsBorrowed(effectFor<HistoryCapabilities>()))
      .layer(NativeProjectsRoots, { inputs: { ...projectSession, store: { "example/projects/store": owner.port } } });
    const failures: unknown[] = [];
    const started = startNativeProjects(runProjectsSession(failures, () => Effect.never, operations =>
      operations.rename({ ...project, name: "Beta", expectedRevision: 1 }),
    ).pipe(Effect.provide(layer)), context.signal);
    assert.equal(started.status, "started");
    flight = started.completion;
    await writing.promise;
    const observed = await Effect.runPromise(Effect.promise(() => flight!).pipe(Effect.timeoutOption(1)));
    assert.ok(Option.isNone(observed));
    assert.equal(replacements, 2);
    assert.deepEqual(custody.closed, []);
    assert.ok((await custody.handle().stat()).size > 0);

    settle.resolve();
    const exit = await flight;
    assert.ok(Exit.isFailure(exit));
    const reasons = exit.cause.reasons.filter(Cause.isFailReason);
    assert.equal(reasons.length, 1);
    const failure = reasons[0]?.error;
    assert.ok(failure instanceof ProjectsTechnicalFailure);
    assert.equal(failure.operation, "rename");
    assert.strictEqual(failure.cause, diskFailure);
    assert.deepEqual(failures, [diskFailure]);
    assert.deepEqual(await owner.port.read(project, { signal: context.signal }), projectSeed);
    assert.deepEqual(await Effect.runPromise(runProjectsSession([], () => Effect.never, operations =>
      operations.history(project),
    ).pipe(Effect.provide(layer))), emptyHistory);
    assert.equal(replacements, 2, "one seed and one failed rename; readback did not write");
    assert.equal(custody.directories.length, 1);
    assert.deepEqual(custody.closed, []);
    context.diagnostic(JSON.stringify({
      profileId: "test/projects/native-borrowed",
      implementationId: "example/projects/rename/default",
      phase: "operation", owner: "Projects", observer: "pending",
      settlement: "failed", operation: failure.operation, readbackRevision: 1,
    }));
    await owner.close();
    assert.deepEqual(custody.closed, custody.directories);
    await assert.rejects(custody.handle().stat(), { code: "EBADF" });
  } finally {
    settle.resolve();
    await flight;
    if (custody.closed.length === 0) await owner?.close();
    await custody.clear();
  }
});
