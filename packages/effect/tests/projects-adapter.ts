import { Effect } from "effect";
import { implement, input, type EffectAssembly } from "../dist/index.js";
import {
  acquireNativeProjectStore, createNativeHistory, createNativeProjects, exposeProjectStore, nativeProjectsDeclarations,
  type HistoryCapabilities, type ProjectSnapshot, type ProjectStoreFiles, type ProjectStorePort,
} from "../../../tests/qualification/consumer-fixtures/projects-history/native-session.ts";

const nativeProjectsAuthor = implement<HistoryCapabilities>();
const nativeProjectsInput = input<HistoryCapabilities>();
const session = nativeProjectsInput(nativeProjectsDeclarations.session);
const borrowedStore = nativeProjectsInput(nativeProjectsDeclarations.borrowedStore);
const projects = nativeProjectsAuthor(nativeProjectsDeclarations.projects, createNativeProjects);
const history = nativeProjectsAuthor(nativeProjectsDeclarations.history, createNativeHistory);
const projectRoots = { projects, history } as const;

export function prepareNativeProjectsFile(api: EffectAssembly<HistoryCapabilities>, seed: ProjectSnapshot, files: ProjectStoreFiles) {
  const store = nativeProjectsAuthor(nativeProjectsDeclarations.file, () => acquireNativeProjectStore(seed, files));
  return api.prepare({
    profileId: "test/projects/native-file", modules: [store, projects, history], roots: projectRoots, inputs: { session },
  });
}

export function prepareNativeProjectsBorrowed(api: EffectAssembly<HistoryCapabilities>) {
  return api.prepare({
    profileId: "test/projects/native-borrowed", modules: [projects, history], roots: projectRoots,
    inputs: { session, store: borrowedStore },
  });
}

export function prepareNativeProjectsFake(api: EffectAssembly<HistoryCapabilities>, fake: ProjectStorePort) {
  const store = nativeProjectsAuthor(nativeProjectsDeclarations.fake, () => Effect.succeed(exposeProjectStore(fake)));
  return api.prepare({
    profileId: "test/projects/native-fake", modules: [store, projects, history], roots: projectRoots, inputs: { session },
  });
}
