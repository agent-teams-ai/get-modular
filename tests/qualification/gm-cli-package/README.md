# Private CLI installed TEST

This builds a private TEST archive from the existing CLI implementation. It is
not a published package, package admission, or a production recommendation.
The resulting artifact deliberately reports Foundation analysis as incomplete;
use the separate Foundation qualification for that coverage.

The builder accepts Node `>=24.21.0 <25 || >=26.10.0 <27` and npm `>=11.20.0 <12`.
For a repeatable qualification use the same exact Node and npm versions
recorded in the receipt. First provision the frozen
tool root and offline npm cache as described in the adjacent
[Foundation qualification](../gm-cli-foundation/README.md). The tool root must
remain trusted and unchanged: matching lock metadata does not recheck installed
package bytes or their transitive executable closure.

From the Get Modular checkout, choose a new, nonexistent output directory and run:

```sh
node tests/qualification/gm-cli-package/build.ts \
  "$GM_CLI_BUILDER_TOOL_ROOT" "$GM_CLI_BUILDER_NPM_CACHE" \
  "$GM_CLI_BUILDER_NPM_CLI" "$GM_CLI_BUILDER_OUTPUT" 5368709120
```

The final argument is the minimum available bytes, checked on the output and
cache filesystems. A failed build may leave an incomplete output directory;
only an output containing a completed `receipt.json` is a candidate. The
receipt records exact source hashes, archive SHA-256, and consumer-lock SHA-256.
Registry URLs and integrity values for the small runtime closure are taken from
the checked-in Foundation qualification lock; an unexpected closure fails.
The archive and lock cover a private TEST package, not a public release.

Copy the resulting `artifacts/`, `consumer/`, `receipt.json`, and
`verify.mjs` together to a
clean synthetic project, outside the checkout and any parent `node_modules`.
Install the pinned dependencies with the separately provisioned cache:

```sh
node verify.mjs
cd consumer
npm ci --offline --ignore-scripts --strict-peer-deps --engine-strict \
  --no-audit --no-fund --workspaces=false --cache "$GM_CLI_BUILDER_NPM_CACHE"
node ./node_modules/@get-modular/private-cli-test/bin/gm-test.mjs --help
node --experimental-import-meta-resolve \
  ./node_modules/@get-modular/private-cli-test/bin/gm-test.mjs doctor --project . --json
```

Obtain the receipt and verifier through the same trusted channel as the
candidate. Verification compares current archive and lock bytes with that
receipt; it is not a signature or protection against later changes.

Use the explicit local entry; no global command or subject project code is
executed. Runtime compatibility declared by this TEST package is Node
`>=24.21.0 <25 || >=26.10.0 <27`; check the recorded qualification results
for actual versions exercised. Foundation requested on this package returns an
incomplete finding. It never loads Foundation from the subject.

The optional installed qualification builds twice on the same toolchain and
compares input, archive and lock hashes, installs without a checkout, checks a missing peer and a poisoned
global command, and exercises the explicit local entry. Set
`GM_CLI_BUILDER_TOOL_ROOT`, `GM_CLI_BUILDER_NPM_CACHE`,
`GM_CLI_BUILDER_NPM_CLI`, and `GM_CLI_BUILDER_MIN_FREE_BYTES`, then run:

```sh
node tests/gm-cli-test/private-package-builder.test.ts --required
```

Without the selected inputs the ordinary test run skips; the explicit
`--required` invocation fails. No release, CMS profile or Effect Host is
qualified by this TEST.
