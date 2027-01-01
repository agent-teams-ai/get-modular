import assert from "node:assert/strict";
import { Effect } from "effect";
import { effectFor } from "@get-modular/effect";
import {
  createMemoryProjectStore, createProjectWriteAuthority, NativeProjectsRoots, projectOperations,
  ProjectSession, ProjectStore, ProjectsTechnicalFailure, type HistoryCapabilities,
} from "../../../tests/qualification/consumer-fixtures/projects-history/native-session.ts";
import { projectsClient } from "../../../tests/qualification/consumer-fixtures/projects-history/tests/projects-client.ts";
import { assertProjectsParity } from "../../../tests/qualification/consumer-fixtures/projects-history/tests/projects-oracle.ts";
import { prepareNativeProjectsBorrowed } from "./projects-adapter.ts";

// This TEST owns one Scope; its store and session are borrowed from the caller.
const signal = new AbortController().signal;
const store = createMemoryProjectStore({ projectId: "p1", name: "Seed", revision: 0, history: [] });
const session = { readableProjectIds: ["p1"], writeAuthority: createProjectWriteAuthority(["p1"]).authority };
const prepared = await prepareNativeProjectsBorrowed(effectFor<HistoryCapabilities>());
assert.equal(prepared.status, "prepared");
const failures: unknown[] = [];
let finalized = 0;
let invokeAfterClose: (() => Promise<unknown>) | undefined;
assert.throws(() => import.meta.resolve("live-module-updates"), { code: "ERR_MODULE_NOT_FOUND" });

const program = Effect.scoped(Effect.gen(function* () {
  const operations = yield* projectOperations(failures);
  yield* Effect.addFinalizer(() => Effect.sync(() => { finalized += 1; }));
  const client = projectsClient({
    renameProject: (value, options) => Effect.runPromise(operations.rename(value, options.signal)),
    readHistory: (value, options) => Effect.runPromise(operations.history(value, options.signal)),
  });
  invokeAfterClose = () => client.history({ projectId: "p1" }, { signal });
  yield* Effect.tryPromise({ try: () => assertProjectsParity(client, signal), catch: cause => cause });
}));
await Effect.runPromise(program.pipe(Effect.provide(prepared.prepared.layer(NativeProjectsRoots, {
  inputs: { store: { [ProjectStore.id]: store }, session: { [ProjectSession.id]: session } },
}))));
assert.equal(finalized, 1);
assert.deepEqual(failures, []);
assert.ok(invokeAfterClose);
await assert.rejects(invokeAfterClose(), (error: unknown) => error instanceof ProjectsTechnicalFailure
  && error.operation === "history" && error.cause instanceof Error && error.cause.message === "Projects session is closed");
assert.deepEqual(await store.read({ projectId: "p1" }, { signal }), {
  projectId: "p1", name: "First", revision: 1,
  history: [{ projectId: "p1", previousName: "Seed", name: "First", revision: 1 }],
});
