import assert from "node:assert/strict";
import test from "node:test";
import { assemblyFor, declareModule, defineContract, formatFailure, implement, input, type CapabilitiesOf } from "../dist/index.js";
import { compileComposition, many, optional, required, type CompositionProfile, type ModuleDeclaration } from "@get-modular/core";
import { deriveProfile } from "../dist/features/construction/derive-profile.js";
import type { ExecutableFactory, Metadata } from "../dist/features/construction/ports.js";
import { prepareConstruction } from "../dist/features/construction/prepare.js";
import { createEntryFamily } from "../dist/features/construction/wiring.js";

const Value = defineContract<number>()({ id: "completion/value", revision: 1 });
type Capabilities = CapabilitiesOf<typeof Value>;
const providerDeclaration = declareModule({
  moduleId: "completion/provider", implementationId: "completion/provider",
  owner: { authority: "completion", path: ["provider"] }, provides: [Value.provide()], slots: [],
});
const consumerDeclaration = declareModule({
  moduleId: "completion/consumer", implementationId: "completion/consumer",
  owner: { authority: "completion", path: ["consumer"] }, provides: [], slots: [Value.slot("value", required())],
});
const provider = implement<Capabilities>()(providerDeclaration, async () => ({ instance: 1, capabilities: { [Value.id]: 1 } }));
const consumer = implement<Capabilities>()(consumerDeclaration, async ({ value }) => ({ instance: value, capabilities: {} }));
const modules = [provider, consumer] as const;
const roots = { consumer };
type Row = CompositionProfile["bindings"][number];
const row = (index: number, count: number): Row => ({
  consumerImplementationId: "completion/unknown", slotId: `slot-${String(index)}`,
  providerImplementationIds: Array.from({ length: count }, () => "completion/provider"),
});

function bindingCounts(profile: unknown): { readonly rows: number; readonly occurrences: number } {
  assert.ok(typeof profile === "object" && profile !== null && "bindings" in profile && Array.isArray(profile.bindings));
  const bindings: readonly unknown[] = profile.bindings;
  let occurrences = 0;
  for (const binding of bindings) {
    assert.ok(typeof binding === "object" && binding !== null && "providerImplementationIds" in binding
      && Array.isArray(binding.providerImplementationIds));
    occurrences += binding.providerImplementationIds.length;
  }
  return { rows: bindings.length, occurrences };
}

test("explicit preparation still rejects invalid handles and roots before invoking Core", async () => {
  const original = await assemblyFor<Capabilities>().prepare({ profileId: "completion/profile", modules, roots });
  assert.equal(original.status, "prepared");
  if (original.status !== "prepared") throw new Error("fixture preparation failed");
  const composition = original.composition;
  let compilations = 0;
  const ports = { compileComposition: async () => { compilations += 1; return composition; } };
  const missing = await prepareConstruction<Capabilities, typeof roots, {}, typeof modules>({
    composition: { ...composition, plan: { ...composition.plan, selections: [] } }, modules, roots,
  }, ports);
  assert.equal(missing.status, "failed");
  if (missing.status === "failed") assert.equal(missing.error.code, "assembly.prepare.handles");
  const wrongRoots = { consumer: provider };
  const wrong = await prepareConstruction<Capabilities, typeof wrongRoots, {}, typeof modules>({
    composition, modules, roots: wrongRoots,
  }, ports);
  assert.equal(wrong.status, "failed");
  if (wrong.status === "failed") assert.equal(wrong.error.code, "assembly.prepare.roots");
  assert.equal(compilations, 0);
});

test("completed row and provider occurrence ceilings include inferred required bindings before Core", async () => {
  const original = await assemblyFor<Capabilities>().prepare({ profileId: "completion/profile", modules, roots });
  assert.equal(original.status, "prepared");
  if (original.status !== "prepared") throw new Error("fixture preparation failed");
  for (const [name, atBoundary, beyondBoundary] of [
    ["rows", Array.from({ length: 65535 }, (_, index) => row(index, 0)),
      Array.from({ length: 65536 }, (_, index) => row(index, 0))],
    ["provider occurrences", Array.from({ length: 256 }, (_, index) => row(index, index === 255 ? 1023 : 1024)),
      Array.from({ length: 256 }, (_, index) => row(index, 1024))],
  ] as const) {
    let compilations = 0;
    let observed: unknown;
    const ports = { compileComposition: async (input: Parameters<typeof import("@get-modular/core").compileComposition>[0]) => {
      compilations += 1;
      observed = input.profile;
      return original.composition;
    } };
    await prepareConstruction<Capabilities, typeof roots, {}, typeof modules>({
      profileId: "completion/profile", bindings: atBoundary, modules, roots,
    }, ports);
    assert.equal(compilations, 1, `${name}: the exact structural boundary reaches Core`);
    assert.deepEqual(bindingCounts(observed), { rows: atBoundary.length + 1,
      occurrences: atBoundary.reduce((sum, binding) => sum + binding.providerImplementationIds.length, 0) + 1 });
    compilations = 0;
    const rejected = await prepareConstruction<Capabilities, typeof roots, {}, typeof modules>({
      profileId: "completion/profile", bindings: beyondBoundary, modules, roots,
    }, ports);
    assert.equal(rejected.status, "failed", name);
    if (rejected.status === "failed") assert.equal(rejected.error.code, "assembly.prepare.limit", name);
    assert.equal(compilations, 0, `${name}: overflow must not invoke Core`);
    const publicResult = await assemblyFor<Capabilities>().prepare({
      profileId: "completion/profile", bindings: beyondBoundary, modules, roots,
    });
    assert.equal(publicResult.status, "failed", name);
    if (publicResult.status === "failed") assert.equal(publicResult.error.code, "assembly.prepare.limit", name);
  }
});

function mixedInventory() {
  const compilations: number[] = [];
  let factoryCalls = 0;
  const family = createEntryFamily<() => undefined>({ compileComposition: async request => {
    compilations.push(Array.isArray(request.declarations) ? request.declarations.length : -1);
    return compileComposition(request);
  } });
  const factory = (): undefined => { factoryCalls += 1; return undefined; };
  const makeDeclaration = (name: string) => declareModule({
    moduleId: `completion/${name}`, implementationId: `completion/${name}`,
    owner: { authority: "completion", path: ["mixed"] }, provides: [Value.provide()], slots: [],
  });
  const providers = Array.from({ length: 4095 }, (_, index) => family.capture(makeDeclaration(`mixed-${String(index)}`), factory));
  const borrowed = input<Capabilities>()(makeDeclaration("borrowed"));
  const second = input<Capabilities>()(makeDeclaration("second"));
  return { family, factory, providers, borrowed, second, compilations, factoryCalls: () => factoryCalls };
}

test("selected-entry bounds include borrowed inputs and retain the separate module-tree budget", async context => {
  const f = mixedInventory();
  const root = f.family.capture(declareModule({
    moduleId: "completion/mixed-root", implementationId: "completion/mixed-root",
    owner: { authority: "completion", path: ["mixed"] }, provides: [],
    slots: [0, 1, 2, 3].map(index => Value.slot(`part-${String(index)}`, many({ min: 0, max: 1024 }))),
  }), f.factory);
  const bindingsFor = (providers: readonly typeof f.providers[number][]): CompositionProfile["bindings"] => {
    const ids = [...providers.map(entry => entry.declaration.implementationId), f.borrowed.declaration.implementationId];
    return [0, 1, 2, 3].map(index => ({ consumerImplementationId: root.declaration.implementationId,
      slotId: `part-${String(index)}`, providerImplementationIds: ids.slice(index * 1024, (index + 1) * 1024) }));
  };
  const atBoundary = f.providers.slice(0, 4094);
  // 4095 module entries + one group consume 4096 module-tree nodes. The
  // borrowed provider separately makes exactly 4096 selected declarations.
  const accepted = await f.family.prepare({ profileId: "completion/mixed", roots: { root }, inputs: { borrowed: f.borrowed },
    modules: [f.family.group("boundary", [...atBoundary, root])], bindings: bindingsFor(atBoundary) });
  assert.equal(accepted.status, "prepared");
  if (accepted.status !== "prepared") throw new Error("the exact mixed boundary must prepare");
  assert.deepEqual(f.compilations, [4096]);
  assert.equal(accepted.wiring.steps.length, 4096);
  assert.deepEqual(accepted.composition.plan.selections.map(entry => entry.implementationId).sort(),
    [...atBoundary.map(entry => entry.declaration.implementationId), root.declaration.implementationId,
      f.borrowed.declaration.implementationId].sort());
  assert.equal(f.factoryCalls(), 0);

  for (const mode of ["profile", "composition"] as const) {
    await context.test(`${mode}: one additional selected entry is rejected before Core`, async () => {
      f.compilations.length = 0;
      const common = { modules: [...f.providers, root], roots: { root }, inputs: { borrowed: f.borrowed } };
      const rejected = await f.family.prepare(mode === "profile"
        ? { ...common, profileId: "completion/mixed", bindings: bindingsFor(f.providers) }
        : { ...common, composition: accepted.composition });
      assert.equal(rejected.status, "failed");
      if (rejected.status !== "failed") throw new Error("oversized selected entries prepared");
      assert.equal(rejected.error.code, "assembly.prepare.limit");
      assert.deepEqual(rejected.diagnostics, []);
      assert.deepEqual(f.compilations, []);
      assert.equal(f.factoryCalls(), 0);
    });
  }
});

test("mixed-entry overflow is rejected before returning oversized unresolved candidates", async context => {
  const f = mixedInventory();
  const root = f.family.capture(consumerDeclaration, f.factory);
  const roots = { root };
  const inputs = { borrowed: f.borrowed, second: f.second };
  const atBoundary = await f.family.prepare({ profileId: "completion/mixed-unresolved", roots, inputs,
    modules: [...f.providers.slice(0, 4093), root] });
  assert.equal(atBoundary.status, "failed");
  if (atBoundary.status !== "failed") throw new Error("ambiguous boundary unexpectedly prepared");
  assert.equal(atBoundary.error.code, "assembly.prepare.unresolved-binding");
  assert.deepEqual(atBoundary.error.cause, [{
    consumerImplementationId: consumerDeclaration.implementationId, slotId: "value", capabilityId: Value.id,
    cardinality: "required", groupPath: [], candidates: [...f.providers.slice(0, 4093).map(entry => entry.declaration.implementationId),
      f.borrowed.declaration.implementationId, f.second.declaration.implementationId].sort(),
  }]);
  assert.doesNotMatch(formatFailure(atBoundary, { includeAuthoringContext: true }), /Authoring context unavailable/u);
  for (const count of [4094, 4095]) {
    await context.test(`${String(count + 3)} selected entries fail the shared census`, async () => {
      const rejected = await f.family.prepare({ profileId: "completion/mixed-unresolved", roots, inputs,
        modules: [...f.providers.slice(0, count), root] });
      assert.equal(rejected.status, "failed");
      if (rejected.status !== "failed") throw new Error("oversized unresolved inventory prepared");
      assert.equal(rejected.error.code, "assembly.prepare.limit");
      assert.deepEqual(rejected.diagnostics, []);
      assert.deepEqual(f.compilations, []);
      assert.equal(f.factoryCalls(), 0);
    });
  }
});

const neverCalled: ExecutableFactory = () => { throw new Error("profile analysis must not execute factories"); };
function metadata(id: string, provides: ModuleDeclaration["provides"], slots: ModuleDeclaration["slots"]): Metadata {
  return { factory: neverCalled, declaration: {
    kind: "get-modular.module-declaration", schemaVersion: 1, moduleId: id, implementationId: id,
    owner: { authority: "completion", path: ["scale"] }, provides, slots,
  } };
}

test("an unresolved slot retains precedence over overflow from otherwise inferred bindings", () => {
  const byId = new Map<string, Metadata>([
    [providerDeclaration.implementationId, { declaration: providerDeclaration, factory: neverCalled }],
    [consumerDeclaration.implementationId, metadata(consumerDeclaration.implementationId, [], [
      ...consumerDeclaration.slots, Value.slot("optional", optional()),
    ])],
  ]);
  const result = deriveProfile({
    profileId: "completion/unresolved", bindings: Array.from({ length: 65536 }, (_, index) => row(index, 0)),
    byId, groupPaths: new Map(), rootModuleIds: [consumerDeclaration.moduleId],
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected unresolved binding");
  assert.deepEqual(result.unresolved.map(binding => ({ slot: binding.slotId, candidates: binding.candidates })), [
    { slot: "optional", candidates: [providerDeclaration.implementationId] },
  ]);
});

test("repeated unresolved slots share complete immutable candidates and retain deterministic diagnostics", () => {
  const byId = new Map<string, Metadata>();
  const expected = Array.from({ length: 1024 }, (_, index) => `completion/p${String(index).padStart(4, "0")}`);
  for (const id of [...expected].reverse()) byId.set(id, metadata(id, [Value.provide(), Value.provide()], []));
  const slots = Array.from({ length: 128 }, (_, index) => Value.slot(`slot-${String(index).padStart(3, "0")}`, required()));
  const groupPaths = new Map<string, readonly string[]>();
  for (let index = 15; index >= 0; index -= 1) {
    const id = `completion/c${String(index).padStart(2, "0")}`;
    byId.set(id, metadata(id, [], slots));
    groupPaths.set(id, ["outer", "consumer"]);
  }
  const result = deriveProfile({ profileId: "completion/scale", bindings: undefined, byId, groupPaths, rootModuleIds: [] });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected unresolved bindings");
  assert.equal(result.unresolved.length, 2048);
  assert.equal(new Set(result.unresolved.map(binding => binding.candidates)).size, 1,
    "one capability candidate snapshot must serve all consumers that do not provide it");
  const expectedRows = Array.from({ length: 16 }, (_, consumerIndex) =>
    Array.from({ length: 128 }, (_, slotIndex) => ({
      consumerImplementationId: `completion/c${String(consumerIndex).padStart(2, "0")}`,
      slotId: `slot-${String(slotIndex).padStart(3, "0")}`, capabilityId: "completion/value",
      cardinality: "required", groupPath: ["outer", "consumer"], candidates: expected,
    }))).flat();
  assert.deepEqual(result.unresolved, expectedRows);
  assert.ok(Object.isFrozen(result.unresolved[0]!.candidates));
  assert.ok(Object.isFrozen(result.unresolved[0]!.groupPath));
  assert.equal(new Set(result.unresolved.slice(0, 128).map(binding => binding.groupPath)).size, 1);
});

test("candidate snapshots exclude only the consumer, share repeated exclusions, and include other revisions", () => {
  const later = defineContract<number>()({ id: "completion/value", revision: 2 });
  const slots = [Value.slot("a", required()), Value.slot("b", required())];
  const byId = new Map([
    ["completion/z", metadata("completion/z", [later.provide()], slots)],
    ["completion/a", metadata("completion/a", [Value.provide()], slots)],
    ["completion/m", metadata("completion/m", [Value.provide()], slots)],
  ]);
  const result = deriveProfile({ profileId: "completion/self", bindings: undefined, byId, groupPaths: new Map(), rootModuleIds: [] });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected ambiguous bindings");
  assert.equal(result.unresolved.length, 6);
  for (const [index, candidates] of [[0, ["completion/m", "completion/z"]], [2, ["completion/a", "completion/z"]],
    [4, ["completion/a", "completion/m"]]] as const) {
    assert.deepEqual(result.unresolved[index]!.candidates, candidates);
    assert.equal(result.unresolved[index]!.candidates, result.unresolved[index + 1]!.candidates);
    assert.ok(Object.isFrozen(result.unresolved[index]!.candidates));
  }
});

test("profile identity sorting preserves Unicode code point order and the original explicit row", () => {
  // This unit-level profile input deliberately bypasses Core's stricter identifier grammar.
  // The private ordering function must retain its previous code point semantics.
  const bmp = "completion/\uE000";
  const astral = "completion/\u{10000}";
  const consumerId = "completion/consumer";
  const byId = new Map<string, Metadata>([
    [astral, metadata(astral, [Value.provide()], [])],
    [bmp, metadata(bmp, [Value.provide()], [])],
    [consumerId, metadata(consumerId, [], [Value.slot("value", required())])],
    ["completion/provider", metadata("completion/provider", [Value.provide()], [])],
  ]);
  const explicit: Row = {
    consumerImplementationId: consumerId,
    slotId: "value",
    providerImplementationIds: ["completion/provider"],
  };
  const result = deriveProfile({
    profileId: "completion/codepoints",
    bindings: [explicit],
    byId,
    groupPaths: new Map(),
    rootModuleIds: [astral, bmp],
  });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("explicitly completed profile rejected");
  assert.deepEqual(result.profile.roots, [bmp, astral]);
  assert.deepEqual(result.profile.selections.map(({ implementationId }) => implementationId), [consumerId, "completion/provider", bmp, astral]);
  assert.deepEqual(result.profile.bindings, [explicit]);
});

test("distinct diagnostic candidate arrays have a bounded census while repeated slots share them", () => {
  const slots = [Value.slot("a", required()), Value.slot("b", required())];
  const ids = Array.from({ length: 513 }, (_, index) => `completion/budget-${String(index).padStart(4, "0")}`);
  const inventory = (count: number): Map<string, Metadata> => new Map<string, Metadata>(ids.slice(0, count).map(id =>
    [id, metadata(id, [Value.provide()], slots)]));
  const derive = (byId: ReadonlyMap<string, Metadata>) => deriveProfile({
    profileId: "completion/candidate-budget", bindings: undefined, byId, groupPaths: new Map(), rootModuleIds: [],
  });
  const boundary = derive(inventory(512));
  assert.equal(boundary.ok, false);
  if (boundary.ok) throw new Error("expected ambiguity at the candidate snapshot boundary");
  assert.equal(boundary.unresolved.length, 1024);
  const lists = new Set(boundary.unresolved.map(binding => binding.candidates));
  assert.equal(lists.size, 512);
  assert.equal(512 + [...lists].reduce((sum, list) => sum + list.length, 0), 262144);
  for (const binding of boundary.unresolved) {
    assert.equal(binding.candidates.length, 511);
    assert.ok(Object.isFrozen(binding.candidates));
    assert.ok(!binding.candidates.includes(binding.consumerImplementationId));
  }
  const over = inventory(513);
  const refused = (cause: unknown): boolean => cause instanceof Error && cause.message === "assembly.snapshot.limit";
  assert.throws(() => derive(over), refused);
  assert.throws(() => derive(new Map([...over].reverse())), refused);
});

test("candidate snapshot overflow refuses preparation before Core or factories; explicit rows still prepare", async () => {
  const ids = Array.from({ length: 513 }, (_, index) => `completion/chain-${String(index).padStart(4, "0")}`);
  let compileCalls = 0;
  let factoryCalls = 0;
  const family = createEntryFamily<() => undefined>({ compileComposition: async request => {
    compileCalls += 1;
    return compileComposition(request);
  } });
  const entries = ids.map((id, index) => family.capture(declareModule({
    moduleId: id, implementationId: id, owner: { authority: "completion", path: ["chain"] },
    provides: [Value.provide()], slots: index === 0 ? [] : [Value.slot("previous", required())],
  }), () => { factoryCalls += 1; return undefined; }));
  const root = entries.at(-1);
  if (root === undefined) throw new Error("expected root");
  const common = { profileId: "completion/candidate-chain", modules: entries, roots: { root } };
  const failed = await family.prepare(common);
  assert.equal(failed.status, "failed");
  if (failed.status !== "failed") throw new Error("oversized diagnostic prepared");
  assert.equal(failed.error.code, "assembly.prepare.limit");
  assert.deepEqual(failed.diagnostics, []);
  assert.equal(compileCalls, 0);
  assert.equal(factoryCalls, 0);
  const bindings = ids.slice(1).map((consumerImplementationId, index) => ({
    consumerImplementationId, slotId: "previous", providerImplementationIds: [ids[index]!],
  }));
  const prepared = await family.prepare({ ...common, bindings });
  assert.equal(prepared.status, "prepared");
  if (prepared.status !== "prepared") throw new Error("explicit chain did not prepare");
  assert.deepEqual(prepared.composition.plan.dependencyOrder, ids);
  assert.equal(compileCalls, 1);
  assert.equal(factoryCalls, 0);
});
