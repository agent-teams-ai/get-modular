# Synthetic Projects author TEST

This is a disposable synthetic exercise, not a production project or a released CLI. The accompanying `receipt.json` identifies the exact Projects source and the separately selected TEST package cohort. The package cohort provenance is unverified; the archive hashes identify bytes but do not establish their source. Use a supported Node/npm environment and install the checked-in lock:

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
```

Keep `tests/projects-client.ts` unchanged. The initial Memory state is p1/Alpha at revision 3. Add a File provider beside the working Memory provider and select each through its own composition. Exercise the same client and History view. Verify rename, History, a missing-provider diagnostic with zero factory calls, and the File result after close and reopen. Run the checks twice and record manual work, diagnostics, changed files and cleanup. Do not add a second Host or runtime.

The caller supplies an absolute path to an empty TEST directory and owns its final removal. The Projects composition adapter exports `createFileProjectStoreAt(directory, seed, signal)` and `openExistingFileProjectStore(directory, signal)`. Creation refuses an existing document; opening validates an existing document without creating it. Only one store may be active in a directory: await close before reopening. The scope that acquires the store must close the same owner. The older `openFileProjectStore` is a different temporary operation that removes its own directory at close. This contract is a sequential single-process TEST; it does not qualify crash durability or production use.

The private TEST CLI is supplied separately by the adjacent installed-package builder. Select its explicit local executable; do not invoke a global executable. The intended command is:

```sh
"$GM_BIN" add module store-file/project-store-file --provides example/projects/store \
  --module-id example/projects/store-file \
  --implementation-id example/projects/store-file/default --project "$PWD" --json
```

The module author owns the real acquisition and cleanup. The tested CLI candidate may report an unsupported authored shape; preserve and report its actual refusal and use a reviewed manual path when needed. A tutorial scaffold is not the File implementation. The installed package READMEs describe the public Assembly and Resources APIs. The sequential File store adapter is included as a working dependency; the File provider module you are asked to add, its root, an answer patch and a File oracle are not included here.
