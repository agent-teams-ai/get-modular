# Synthetic Projects input for the private CLI TEST

This optional materializer supplies the separate Projects exercise; it does not change the CLI package, create a Host, or publish anything. The author receives the generated directory and the separately built private CLI TEST bundle. The generated input has Memory, the Projects-owned sequential File adapter and a single client. It intentionally omits the File composition, File root, answer patch and File oracle.

The caller provides four already qualified archives named by `projects-input/package-lock.json`, an unchanged Get Modular checkout and a new absolute destination outside that checkout:

```sh
node tests/qualification/gm-cli-package/projects-input.ts \
  "$GET_MODULAR_CHECKOUT" "$EXPECTED_FULL_COMMIT_SHA" "$PROJECTS_TEST_ARCHIVES" "$NEW_PROJECTS_TEST"
```

The materializer requires the exact full expected commit, checks the selected source subtree is clean, compares each tracked source snapshot to that commit’s Git blob before and after writing, refuses symlinks and unexpected directory contents, verifies each local archive against the locally pinned cohort SHA-256/SHA-512 and lock metadata, writes a new destination, checks the source, builder, fixtures and archives again and records their hashes and output hashes in `receipt.json`. On failure a partial destination may remain; do not treat it as an accepted input. Two explicit TEST adaptations are applied: the Memory seed is p1/Alpha/r3, and the existing Projects composition bridge exports the sequential create/open functions. The author guide is included as `README.md`; it separates the supplied adapters from the File provider the author writes, and it names the File composition-root shape, the store handle contract, the expected File seed and result, the missing-provider diagnostic code and payload, the zero-factory-call counting method and the manual path used when no CLI is present.

The currently locked four-package cohort has unverified source provenance; its manifest records exact archive bytes without attributing them to a source commit. It does not establish that those archives were built from the newer checkout. To qualify a new package cohort, supply separately built, verified archives and update the fixture lock and provenance under review; do not overwrite or relabel the historical evidence. The private CLI package and its verifier remain owned by the adjacent builder. An unsupported authored factory is a documented manual boundary, not a completed generator flow.

Before handing an input to an author, install in its isolated directory with `npm ci --ignore-scripts`, run `npm run typecheck` and `npm test`, and verify `receipt.json` and the lock against the supplied source and archives. These baseline checks do not establish File execution, reopen, independent-author completion or production readiness. Do not include the separate reviewer solution or oracle in the author package.

## Trust in the cohort manifest

The adjacent `projects-input/cohort.json` is a local file. Checking archives and lock against that file detects disagreement, not a coordinated replacement of all three. Before trusting a candidate, compare the SHA-256 of this local manifest to the independently obtained hash of the exact reviewed committed manifest (or to a separately authenticated reviewed manifest). For a reviewed Git commit, obtain its bytes through the trusted repository and hash those bytes, then compare them with the candidate's local manifest. A matching local receipt alone is not independent evidence. The current manifest deliberately says `unverified`; neither that comparison nor the local archive hashes establishes the archives' source provenance. Keep the exact current-source package qualification pending until its own source and archive evidence is reviewed.
