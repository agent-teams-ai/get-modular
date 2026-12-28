import { Context, Effect, Fiber } from "effect";

import { readProjectHistory as readTabHistory } from "./src/features/history/application/use-cases/read-project-history.ts";
import { HistoryTab } from "./src/features/history/composition/history.contracts.ts";
import { historyDeclaration } from "./src/features/history/composition/history.declaration.ts";
import type { HistoryTabPort } from "./src/features/history/contracts/history-tab.ts";
import { readProjectHistory } from "./src/features/projects/application/use-cases/read-project-history.ts";
import { renameProject } from "./src/features/projects/application/use-cases/rename-project.ts";
import { ProjectHistory, Projects, ProjectSession, ProjectStore } from "./src/features/projects/composition/projects.contracts.ts";
import { projectSessionDeclaration } from "./src/features/projects/composition/project-session.declaration.ts";
import { projectStoreInputDeclaration } from "./src/features/projects/composition/project-store-input.declaration.ts";
import { renameDeclaration } from "./src/features/projects/composition/rename.declaration.ts";
import type { ProjectHistoryPort, ReadHistoryInput } from "./src/features/projects/contracts/project-history.ts";
import type { ProjectSnapshot, ProjectStorePort } from "./src/features/projects/contracts/project-store.ts";
import type { CallOptions, ProjectsPort, RenameInput } from "./src/features/projects/contracts/projects.ts";
import { nodeProjectStoreFiles } from "./src/features/store-file/adapters/outbound/node-project-store-files.ts";
import { openFileProjectStore } from "./src/features/store-file/adapters/outbound/open-file-project-store.ts";
import type { ProjectStoreFiles } from "./src/features/store-file/adapters/outbound/project-store-files.ts";
import { projectStoreFileDeclaration } from "./src/features/store-file/composition/project-store-file.declaration.ts";
import { projectStoreMemoryDeclaration } from "./src/features/store-memory/composition/project-store-memory.declaration.ts";

export class NativeProjectsRoots extends Context.Service<NativeProjectsRoots, {
  readonly projects: ProjectsPort & ProjectHistoryPort;
  readonly history: HistoryTabPort;
}>()("test/projects/native-roots") {}

export class ProjectsTechnicalFailure extends Error {
  readonly operation: "open" | "rename" | "history";

  constructor(operation: ProjectsTechnicalFailure["operation"], cause: unknown) {
    super(`Projects ${operation} failed`, { cause });
    this.operation = operation;
  }
}

export type { HistoryCapabilities } from "./src/features/history/composition/history.contracts.ts";
export type { ProjectSnapshot, ProjectStorePort } from "./src/features/projects/contracts/project-store.ts";
export type { ProjectStoreFiles } from "./src/features/store-file/adapters/outbound/project-store-files.ts";
export { nodeProjectStoreFiles, openFileProjectStore, ProjectSession, ProjectStore };
export { decodeProjectDocument } from "./src/features/store-file/adapters/outbound/project-document.ts";
export { H, P7, fifth, seed, sixth } from "./p7-fixture.ts";
export { acquireProjectRevisionProjection } from "../../effect-communication/state.ts";
export { createMemoryProjectStore } from "./src/features/store-memory/adapters/outbound/create-memory-project-store.ts";

export const nativeProjectsDeclarations = {
  session: projectSessionDeclaration,
  borrowedStore: projectStoreInputDeclaration,
  projects: renameDeclaration,
  history: historyDeclaration,
  file: projectStoreFileDeclaration,
  fake: projectStoreMemoryDeclaration,
} as const;

type ProjectsDependencies = Parameters<typeof renameProject>[0] & Parameters<typeof readProjectHistory>[0];

export function createNativeProjects(dependencies: ProjectsDependencies) {
  const commands: ProjectsPort = {
    renameProject: (value, options) => renameProject(dependencies, { input: value, options }),
  };
  const queries: ProjectHistoryPort = {
    readHistory: (value, options) => readProjectHistory(dependencies, { input: value, options }),
  };
  return Effect.succeed({
    instance: { ...commands, ...queries },
    capabilities: { [Projects.id]: commands, [ProjectHistory.id]: queries },
  });
}

export function createNativeHistory({ history }: { readonly history: ProjectHistoryPort }) {
  const tab: HistoryTabPort = { readHistory: (value, options) => readTabHistory(history, { input: value, options }) };
  return Effect.succeed({ instance: tab, capabilities: { [HistoryTab.id]: tab } });
}

export const exposeProjectStore = (store: ProjectStorePort) => ({
  instance: { read: store.read }, capabilities: { [ProjectStore.id]: store },
});

export function acquireNativeProjectStore(seed: ProjectSnapshot, files: ProjectStoreFiles) {
  return Effect.acquireRelease(
    Effect.tryPromise({
      try: signal => openFileProjectStore(seed, signal, files),
      catch: cause => new ProjectsTechnicalFailure("open", cause),
    }),
    owned => Effect.promise(() => owned.close()),
  ).pipe(Effect.map(({ port }) => exposeProjectStore(port)));
}

/** The outer signal can refuse startup before Effect creates a fiber. Started work keeps its native Exit. */
export function startNativeProjects<A, E>(program: Effect.Effect<A, E>, signal: AbortSignal) {
  if (signal.aborted) {
    const cause: unknown = signal.reason;
    return { status: "not-started", cause } as const;
  }
  return { status: "started", completion: Effect.runPromiseExit(program, { signal }) } as const;
}

export const projectOperations = (failures: unknown[]) => Effect.gen(function* () {
  const { projects: commands, history: queries } = yield* NativeProjectsRoots;
  const flights = new Set<Promise<unknown>>();
  let accepting = true;

  // The session registers drain before forking. Its parent keeps the provider alive until drain finishes.
  yield* Effect.addFinalizer(() => Effect.promise(async () => {
    accepting = false;
    await Promise.allSettled(flights);
  }));

  function invoke<A>(
    operation: "rename" | "history", call: (options: CallOptions) => Promise<A>, caller?: AbortSignal,
  ) {
    return Effect.tryPromise({
      try: (signal) => {
        if (!accepting) return Promise.reject(new Error("Projects session is closed"));
        const combined = caller === undefined ? signal : AbortSignal.any([caller, signal]);
        const flight = Promise.resolve().then(() => call({ signal: combined }));
        flights.add(flight);
        void flight.then(
          () => { flights.delete(flight); },
          (cause: unknown) => {
            failures.push(cause);
            flights.delete(flight);
          },
        );
        return flight;
      },
      catch: cause => new ProjectsTechnicalFailure(operation, cause),
    });
  }

  return {
    rename: (value: RenameInput, caller?: AbortSignal) => invoke("rename", options => commands.renameProject(value, options), caller),
    history: (value: ReadHistoryInput, caller?: AbortSignal) => invoke("history", options => queries.readHistory(value, options), caller),
  };
});
type Operations = Effect.Success<ReturnType<typeof projectOperations>>;

/** First participant to settle decides the session outcome; the session waits for shutdown of its sibling. */
export function runProjectsSession<A, B, E, F, R, S>(
  failures: unknown[],
  worker: (operations: Operations) => Effect.Effect<A, E, R>,
  foreground: (operations: Operations) => Effect.Effect<B, F, S>,
) {
  return Effect.scoped(Effect.gen(function* () {
    const operations = yield* projectOperations(failures);
    const fiber = yield* Effect.forkScoped(worker(operations));
    return yield* Effect.raceFirst(Fiber.join(fiber), foreground(operations));
  }));
}
