# Synthetic Projects author TEST

This is a disposable synthetic exercise, not a production project or a released CLI. The accompanying `receipt.json` identifies the exact Projects source and the separately selected TEST package cohort. The package cohort is `source-commit-verified`: its manifest names the Get Modular source commit, and the archive hashes identify the exact locked local TEST packs of that commit, not a release. Use a supported Node/npm environment and install the checked-in lock:

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
```

Keep `tests/projects-client.ts` unchanged.

## What is supplied and what you write

Supplied and already working:

- the Projects and History features: groups, `renameModule`, `historyModule`, the session input and `createProjectWriteAuthority`;
- the Memory store provider `src/features/store-memory/composition/` and its composition root `src/composition/projects-memory.root.ts`, which prepares profile `example/projects-memory`;
- the sequential File store adapter `src/features/projects/adapters/outbound/store-file/`, re-exported by `src/features/projects/composition/store-file-adapter.ts` as `createFileProjectStoreAt`, `openExistingFileProjectStore` and the older `openFileProjectStore`;
- the baseline Memory test `tests/memory.test.ts`.

Not supplied here, and not to be waited for: the File store provider (declaration, module, group), a File composition root, a File test, a File oracle, an answer patch at any path, and the private TEST CLI. The supplied File store adapter is a working dependency, not the answer: it reads and replaces `projects.json` inside a directory the caller owns (each rename writes a `projects.next.json` staging file and renames it over `projects.json`).

You write:

1. a File store provider feature (for example `src/features/store-file/composition/`) whose module provides the existing capability `example/projects/store` (revision 2, `ProjectStore` in `src/features/projects/composition/projects.contracts.ts`) from an acquired File store handle;
2. the File composition root `src/composition/projects-file.root.ts`;
3. `tests/file.test.ts` and its entry in the `test` script.

## Memory baseline

`npm test` initially runs `node --test tests/memory.test.ts` only, and it passes before you change anything. That test is the reference for the File result. Its initial state is `p1` / `Alpha` at revision 3. A rename of `p1` to `"  Beta  "` with `expectedRevision: 3`, called with the test's `AbortController` as the second argument like the test does, returns `{ kind: "applied", revision: 4 }`; `client.history({ projectId: "p1" }, controller)` and `roots.history.readHistory({ projectId: "p1" }, controller)` then both return exactly:

```json
{"kind":"found","projectId":"p1","revision":4,"entries":[{"projectId":"p1","previousName":"Alpha","name":"Beta","revision":4}]}
```

## File composition root

Place it at `src/composition/projects-file.root.ts` and export `composeProjectsFile(api, store)`, where `api` is the Assembly and `store` is the already acquired File store handle. It mirrors `composeProjectsMemory` in `src/composition/projects-memory.root.ts` with:

- `profileId: "example/projects-file"`, the File counterpart of `example/projects-memory`;
- `modules: [projectsGroup, historyGroup, <your store-file group>]`, where that group is built from the passed handle inside `composeProjectsFile` (a `makeStoreFileGroup(store)`-style function, not a constant like `storeMemoryGroup`);
- `roots: { projects: renameModule, history: historyModule }`;
- `inputs: { session: projectSessionInput }`.

The root does not acquire the store: the caller or test acquires the handle and passes it in, and the provider module's factory closes over that handle to serve `store.port`.

The handle type is not exported. The returned value is `Readonly<{ port: ProjectStorePort; close: () => Promise<void> }>` (`src/features/projects/adapters/outbound/store-file/open-file-project-store.ts`). Either export that type (for example as `OpenFileProjectStore`) and re-export it from `store-file-adapter.ts`, or type the root parameter structurally; both are type-only changes and must not change runtime bytes.

## File seed, store and expected result

The File seed is the Memory baseline state as a `ProjectSnapshot`: `{ projectId: "p1", name: "Alpha", revision: 3, history: [] }`. The directory must already exist: create it with `mkdtemp(join(tmpdir(), ...))` first, because the adapter opens `<directory>/projects.json` but does not create the directory. `createFileProjectStoreAt(directory, seed, signal)` writes the seed as:

```json
{"projects":[{"projectId":"p1","name":"Alpha","revision":3}],"history":[]}
```

The File root must produce the same rename and History result as the Memory root above. Its test must also repeat, through `projectsClient(result.roots.projects)` with the same session and `writeAuthority` wiring as `tests/memory.test.ts`, the rejection cases from that file with the same outcomes — `{ kind: "unchanged", revision: 3 }`, and rejected `invalid-name`, `revision-conflict`, `not-found`, `forbidden` — leaving History at revision 3 with no entries after every one of them. Finally it must close the store, reopen the directory with `openExistingFileProjectStore`, and read the saved History from disk.

## Store handle contract

- `createFileProjectStoreAt(directory, seed, signal)` creates the document exclusively and rejects with code `EEXIST` when `<directory>/projects.json` already exists.
- `openExistingFileProjectStore(directory, signal)` reads and validates an existing document, rejects with code `ENOENT` when it is missing, and never creates it.
- `await store.close()` releases the handle without deleting the caller's directory or document. A later `store.port.read(...)` rejects `Projects file store is closed`; a second `close()` resolves.
- One active store per directory is a caller convention, not an adapter guarantee: the adapter refuses a second creation (`EEXIST`), but `openExistingFileProjectStore` succeeds over a document another handle still holds. Keep one active handle, and await `close()` before reopening.
- The older `openFileProjectStore(seed, signal)` is a different temporary operation: it creates its own `mkdtemp` directory under `os.tmpdir()` and removes it on close. Do not use it for this check.

## Who closes the store

The scope that acquires the handle closes it. In this TEST that scope is the test function: acquire with `createFileProjectStoreAt` or `openExistingFileProjectStore`, close with `await store.close()` in a `finally`, and remove the temporary directory in the outer `finally` of the same test. Assembly performs no disposal and the root must not add a close hook, so no `@get-modular/resources` scope is needed here.

## Missing provider diagnostic

Prepare a composition without the store group — either a second root function (for example `composeProjectsMissingStore`) or an inline `api.prepare` with the same profile inputs — and expect preparation to fail instead of running anything. Observed failure shape:

```json
{"status":"failed","error":{"code":"assembly.prepare.unresolved-binding","cause":[{"consumerImplementationId":"example/projects/rename/default","slotId":"store","capabilityId":"example/projects/store","cardinality":"required","groupPath":[],"candidates":[]}]},"diagnostics":[]}
```

`prep.diagnostics` is empty for this Assembly preparation failure; the authoring data lives in `prep.error.cause`. `formatFailure(prep)` from `@get-modular/assembly` renders the same code.

To prove zero factory calls, wrap the entries with `wrapEntry` from `@get-modular/assembly` and count factory invocations. Pass the same wrapped objects in `modules` and in `roots`; a wrapped root whose original entry is still the only module fails with `assembly.prepare.roots`:

```ts
let factoryCalls = 0;
const counted = <E extends typeof renameModule | typeof historyModule>(entry: E): E =>
  wrapEntry(entry, (factory) => (dependencies, context) => {
    factoryCalls += 1;
    return factory(dependencies, context);
  });
```

The count stays `0` when preparation fails. Preparation never calls the factories: with a store provider present `prepare` succeeds at `0` and the count becomes `2` only after `await prep.prepared.run(...)` runs the two root factories.

## Test entry point

`package.json` runs `tests/memory.test.ts` only. Include your file, for example `"test": "node --test tests/memory.test.ts tests/file.test.ts"`, then run the checks twice and record manual work, diagnostics, changed files and cleanup.

## Private CLI

The private TEST CLI is not included in this directory: there is no `GM_BIN`, no `gm` executable and no such entry in `node_modules/.bin` (only `tsc`). Do not wait for it; the reviewed manual path is the deliverable. If a separately supplied CLI is available, its intended command is `"$GM_BIN" add module store-file/project-store-file --provides example/projects/store --module-id example/projects/store-file --implementation-id example/projects/store-file/default --project "$PWD" --json`; it may refuse an authored shape, in which case preserve its actual refusal and use the manual path.

Do not add a second Host or runtime. This contract is a sequential single-process TEST; it does not qualify crash durability or production use, and the installed package READMEs describe the public Assembly and Resources APIs.
