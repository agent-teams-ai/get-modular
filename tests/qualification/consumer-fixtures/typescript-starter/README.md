# Get Modular: first TypeScript export

Use Node `>=24.18.0 <25 || >=26.10.0 <27`. If you copied this fixture directory
directly into an empty folder outside the repository, first materialize its
manifest:

```sh
cp package.json.fixture package.json
```

If you created this directory with `gm init`, the manifest is already named
`package.json`; skip the copy. In either case, then run:

```sh
npm ci
npm start
```

Expected output:

```text
Hello modules
One selected formatter, one file owner.
```

The source manifest is stored as a fixture so this standalone consumer stays
outside the library's workspace package graph. `cp` also works in PowerShell
(`Copy-Item`).
`npm ci` installs exact public npm packages from the committed lockfile.
`npm start` strictly type checks the source, constructs the grouped composition,
writes and reads a real file, and closes the owned resources before returning.
No repository build, workspace links, account, CLI or service is needed.

Start reading [composition.ts](composition.ts), then [main.ts](main.ts).
[document.ts](document.ts) keeps the document and formatting behavior independent
of Get Modular, Node and an executor. Each `required()` slot has one provider in
its selected inventory, so `prepare` completes the binding rows. Nothing manually
authors a wire schema, complete profile or compatibility token.

## Switch one provider

In `main.ts`, import `composeMarkdown` instead of `composePlain` and use it as
`runStarter`'s default. Run `npm start` again. The result starts with
`# Hello modules`. The exporter and document stay the same; the selected
formatter changes through a second static grouped root. `npm test` executes
both roots and compares their complete output with independent expectations.

## Add a third formatter

Append this portable implementation to `document.ts`:

```ts
export const uppercase: Formatter = {
  render: (document) => `${checkedTitle(document).toUpperCase()}\n${document.body}\n`,
};
```

Add `uppercase` to the existing import from `./document.ts` in `composition.ts`,
then append its entry, group and static root:

```ts
const uppercaseFormat = implement<Ports>()(declareModule({
  moduleId: "starter/format", implementationId: "starter/format/uppercase", owner,
  provides: [Format.provide()], slots: [],
}), async () => ({ instance: undefined, capabilities: { "starter/format": uppercase } }));
const uppercaseGroup = group("format", [uppercaseFormat]);
export function composeUppercase(api: Assembly<Ports>) {
  return api.prepare({ profileId: "starter/uppercase", modules: [exportGroup, uppercaseGroup],
    roots: { exporter }, inputs: { document, destination } });
}
```

Use `composeUppercase` as the imported default in `main.ts`. `npm start` now
prints `HELLO MODULES` above the unchanged body. The exporter, borrowed inputs
and resource ownership stay the same. An empty title still fails validation.

## Check mistakes and ownership

```sh
npm test
npm run diagnose
```

The diagnostic command intentionally prepares a root without a formatter. It
prints `assembly.prepare.unresolved-binding`, the consumer, slot and missing
capability. Preparation never opens a file. Branch on the typed `error.code`;
`formatFailure` is its bounded local presentation, not a protocol to parse.
Authoring context is explicitly enabled for this local developer command.
To fix this exact missing formatter, change `composeMissingFormat`'s `modules`
to `[exportGroup, plainGroup]`, or choose `composePlain`/`composeMarkdown`.

The tests also refuse an already cancelled caller before construction and reject
an empty document title **after** file acquisition,
check the factory-failure code and removal of the temporary workspace, and compile
rejecting controls for malformed borrowed inputs. The default document is frozen;
Assembly treats its value as opaque, so the Host owns that immutability decision.

The Host owns the temporary directory and the run scope. The exporter alone
owns its `FileHandle` and registers `close` through `resources.setup` using the
`scoped` adapter. Document data and destination are borrowed run inputs. The run receives the attempt signal, combined with a caller signal when supplied.
Root work finishes before the Host closes the attempt, then removes its directory.
`await using` checks the close report and preserves a primary error if cleanup
also fails. The returned summary contains copied text and a now-removed path;
usable roots never escape their lifetime. Resource scopes remain cooperative,
not a guarantee against process termination or hostile code.

## Grow from this example

This compact TEST fixture intentionally co-locates its composition. Follow the
[Consumer Module Standard](https://github.com/agent-teams-ai/get-modular/blob/main/docs/architecture/common-assembly.md#consumer-module-standard)
and [module authoring guide](https://github.com/agent-teams-ai/get-modular/blob/main/docs/guides/module-authoring.md)
when adopting a production feature layout, conformance suites and wiring oracles.
The [portable Document reference](https://github.com/agent-teams-ai/live-module-updates/blob/main/tests/qualification/portable-document/README.md)
continues the same subject with independent Host integrations. This starter
qualifies a trusted, one-shot Node export; it makes no Browser/Desktop, plugin,
live-replacement or production-adoption claim.

Choose the native [`@get-modular/effect` route](https://github.com/agent-teams-ai/get-modular/blob/main/packages/effect/README.md)
when typed construction failures, native Layers, interruption or structured
concurrent work help your Host. Read its single
[practices guide](https://github.com/agent-teams-ai/get-modular/blob/main/packages/effect/docs/practices.md) for the actual
Scope and failure contract. This sequential one-shot export keeps the ordinary
Promise route: adding a second executor adds no useful behavior here. A native
variant must retain its resource-using work inside its Effect lifetime and must
not add a Resources disposer for that same resource.

The manifest pins the reviewed Core/Assembly `0.8.0`, Resources `0.2.3`,
TypeScript `7.0.2` and Node types `24.19.1` cohort. Newer compiler/type releases
are not an automatic pin upgrade. Review package peers and migration guidance
before changing a pre-1.0 minor; commit the new lockfile and rerun these commands.

The repository's `tests/assembly/typescript-starter.test.ts` packs the current
Core, Assembly and Resources, extracts real package trees into a disposable
consumer, and runs this same source with strict typechecking. The runner copies
only its maintained input files, rejects links at those paths, and ignores local
`node_modules`, build output and other files. Its finite commands use the shared
`node-or-bun` executor with an explicitly selected Node adapter. It verifies public
entrypoint resolution and the complete runtime test summary without network installation
or monorepo resolution. Candidate archive versions follow the current source and
may differ from the starter's explicit npm pins. This source/API check does not
validate those registry pins; the separate clean `npm ci`/first-use check does.
Neither constitutes product adoption.
