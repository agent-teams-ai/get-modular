# Private Foundation source graph qualification

<!-- cspell:words mktemp -->

The private Get Modular TEST tool reads Projects source files as data through
Engineering Foundation 4.5.0 and Feature Module Standard 0.5.0. The separate npm
lock pins the complete dev-only tool. The runner installs it into an isolated
directory and checks its public entrypoints before importing either package.
Only the staged tool resolves those dependencies. The selected project cannot
supply either package or an executable profile.

The Get Modular repository continues to use its Bun lock and
`architecture/feature-module-standard-profile.json` for its own FMS gate. The
Foundation reader expects a consumer's canonical
`architecture/feature-module-standard.json` and reports incomplete for an
unavailable, invalid or unsupported profile.

## Provision and run

Use Node 26.12.1 and npm 11.20.0 for the qualification. Provision a cache once
for the platform where the test runs, using the checked-in manifest and lock.
The following Bash commands run from the Get Modular repository root.

```sh
profile=tests/qualification/gm-cli-foundation
inputs=$(mktemp -d)
mkdir "$inputs/tool"
cp "$profile/package.json.fixture" "$inputs/tool/package.json"
cp "$profile/package-lock.json" "$inputs/tool/package-lock.json"
(cd "$inputs/tool" && npm ci --ignore-scripts --no-audit --no-fund \
  --strict-peer-deps --engine-strict --workspaces=false \
  --registry=https://registry.npmjs.org/ --cache "$inputs/cache")

GM_CLI_FOUNDATION_NPM_CACHE="$inputs/cache" bun run qualification:foundation-source-graph
```

The qualification uses `npm ci --offline` with integrity verification and no
install scripts. It checks the exact staging manifest and lock, compiles the
installed TEST tool with the repository's native-tooling TypeScript options,
and runs the reader, public API, and layout coverage suites. Explicit
qualification reports exit code 2 when the cache path or a required offline
archive is missing. The governance roster runs the same case when
the cache is selected and otherwise reports a skip, with no registry access.

After `npm ci`, the tool checks installation metadata and entrypoint locations;
it does not recheck installed package bytes or the transitive executable closure.
The tool root must therefore remain trusted and unchanged throughout use. An
unchanged lockfile alone does not establish the current contents of that root.

The layout mapper preserves the original public graph and checks source,
export, and literal CMS layout coverage separately. Foundation 4.5.0 leaves
TS aliases and package self-imports unverified and keeps unsupported
re-exports visible. The TEST checks that incomplete observations still
report the known source facts and that composition bindings come from the
independent replay.
