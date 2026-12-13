import assert from "node:assert/strict";
import test from "node:test";
import { compileComposition, defineModule, required } from "@get-modular/core";
import { assemblyFor, declareModule, defineContract, group, implement, input, wrapEntry } from "@get-modular/assembly";
import { createScope, scoped } from "@get-modular/resources";

// ADR-0030 with ADR-0031: real Core and Assembly from this workspace construct
// modules wrapped by scoped(); each run receives its own scope.
const tick = () => new Promise(resolve => { setImmediate(resolve); });
const compatibility = { family: "exact", familyVersion: 1, token: "t/v1" };
const owner = { authority: "t", path: ["t"] };
const moduleId = index => `t/m${index}`;
const capabilityId = index => `t/c${index}`;
const declare = (id, provides, slots = []) => defineModule({
  kind: "get-modular.module-declaration", schemaVersion: 1, moduleId: id, implementationId: id, owner,
  provides: provides.map(capability => ({ capabilityId: capability, compatibility })),
  slots: slots.map(([slotId, capability]) => ({
    slotId, capabilityId: capability, compatibility, cardinality: { kind: "required" },
  })),
});
const profile = (declarations, roots, bindings) => ({
  kind: "get-modular.composition-profile", schemaVersion: 1, profileId: "t/p", roots,
  selections: declarations.map(({ moduleId: id, implementationId }) => ({ moduleId: id, implementationId })),
  bindings,
});
const bind = (consumer, slotId, provider) => ({
  consumerImplementationId: consumer, slotId, providerImplementationIds: [provider],
});
const invalidRunScope = outcome => outcome.status === "failed" && outcome.cause instanceof TypeError
  && outcome.cause.code === "resources.scoped.invalid-run-scope";

async function chain(length) {
  const declarations = Array.from({ length }, (_, index) =>
    declare(moduleId(index + 1), [capabilityId(index + 1)], index === 0 ? [] : [["dep", capabilityId(index)]]));
  const bindings = declarations.slice(1).map((_, index) => bind(moduleId(index + 2), "dep", moduleId(index + 1)));
  const composition = await compileComposition({ declarations, profile: profile(declarations, [moduleId(length)], bindings) });
  assert.equal(composition.ok, true, JSON.stringify(composition.diagnostics));
  return { declarations, composition };
}
async function prepare(api, input) {
  const preparation = await api.prepare(input);
  assert.equal(preparation.status, "prepared", JSON.stringify(preparation));
  return preparation.prepared;
}

test("A1 a failure at module k releases k..1 in reverse; later modules are never created", async () => {
  const { declarations, composition } = await chain(5);
  const api = assemblyFor();
  const log = [];
  const moduleEntries = declarations.map((declaration, index) => implement()(declaration,
    async (_deps, { resources }) => {
      await resources.setup({ name: "r", setup: () => index, cleanup: () => { log.push(`m${index + 1}`); } });
      if (index === 2) throw new Error("m3 failed");
      return { instance: index, capabilities: { [capabilityId(index + 1)]: index } };
    }, scoped));
  const prepared = await prepare(api, { composition, modules: moduleEntries, roots: { root: moduleEntries[4] } });
  const attempt = createScope({ name: "attempt" });
  const outcome = await prepared.run({ scope: attempt.resources });
  assert.equal(outcome.status, "failed");
  assert.equal(outcome.code, "assembly.run.factory-rejected");
  assert.equal((await attempt.control.close()).complete, true);
  assert.deepEqual(log, ["m3", "m2", "m1"]);
});

test("A2 one prepared assembly, two concurrent runs: closing run 1 never touches run 2", async () => {
  const { declarations, composition } = await chain(2);
  const api = assemblyFor();
  const released = [];
  const moduleEntries = declarations.map((declaration, index) => implement()(declaration,
    async (_deps, { resources }) => {
      await tick();
      const connection = await resources.setup({
        name: "conn", setup: () => ({ id: "" }), cleanup: value => { released.push(value.id); },
      });
      return { instance: connection, capabilities: { [capabilityId(index + 1)]: connection } };
    }, scoped));
  const prepared = await prepare(api, { composition, modules: moduleEntries, roots: { root: moduleEntries[1] } });
  const one = createScope({ name: "session-1" });
  const two = createScope({ name: "session-2" });
  const [first, second] = await Promise.all([
    prepared.run({ scope: one.resources }), prepared.run({ scope: two.resources }),
  ]);
  assert.equal(first.status, "succeeded");
  assert.equal(second.status, "succeeded");
  for (const entry of first.created) entry.instance.id = `1:${entry.implementationId}`;
  for (const entry of second.created) entry.instance.id = `2:${entry.implementationId}`;
  assert.equal((await one.control.close()).complete, true);
  assert.deepEqual(released, ["1:t/m2", "1:t/m1"]);
  assert.equal(two.resources.signal.aborted, false);
  assert.equal((await prepared.run({ scope: createScope({ name: "session-3" }).resources })).status, "succeeded");
  assert.equal((await two.control.close()).complete, true);
  assert.deepEqual(released, ["1:t/m2", "1:t/m1", "2:t/m2", "2:t/m1"]);

  let acquired = 0;
  const strict = assemblyFor();
  const [single] = declarations;
  const moduleEntry = implement()(single, async (_deps, { resources }) => {
    await resources.setup({ name: "r", setup: () => { acquired += 1; }, cleanup: () => {} });
    return { instance: 1, capabilities: { [capabilityId(1)]: 1 } };
  }, scoped);
  const alone = await compileComposition({ declarations: [single], profile: profile([single], [moduleId(1)], []) });
  const lone = await prepare(strict, { composition: alone, modules: [moduleEntry], roots: { root: moduleEntry } });
  // The Scope itself instead of scope.resources is the typical Host mistake.
  for (const scope of [undefined, {}, { child() {} }, one.resources.child, one]) {
    assert.ok(invalidRunScope(await lone.run({ scope })), String(scope));
  }
  assert.equal(acquired, 0);
});

test("A3 concurrent runs of one prepared assembly never mix inputs, and inputs never enter created", async () => {
  const inputModule = declare("s/input", ["session/id"]);
  const store = declare("s/store", ["s/store"], [["id", "session/id"]]);
  const composition = await compileComposition({
    declarations: [inputModule, store], profile: profile([inputModule, store], ["s/store"], [bind("s/store", "id", "s/input")]),
  });
  const api = assemblyFor();
  const inputEntry = input()(inputModule);
  const storeEntry = implement()(store, async (deps) => {
    await tick();
    return { instance: deps.id, capabilities: { "s/store": deps.id } };
  }, scoped);
  const prepared = await prepare(api, {
    composition, modules: [storeEntry], roots: { store: storeEntry }, inputs: { session: inputEntry },
  });
  const host = createScope({ name: "host" });
  const outcomes = await Promise.all(Array.from({ length: 64 }, (_, index) => prepared.run({
    scope: host.resources.child({ name: `s${index}` }).resources,
    inputs: { session: { "session/id": `s${index}` } },
  })));
  assert.deepEqual(outcomes.map(outcome => outcome.roots.store), outcomes.map((_, index) => `s${index}`));
  assert.ok(outcomes.every(outcome => outcome.created.length === 1 && outcome.created[0].implementationId === "s/store"));
  assert.equal((await host.control.close()).complete, true);
});

test("A4 cancelling run() reaches a hung setup; the module lifetime is not tied to the run signal", async () => {
  const { declarations, composition } = await chain(1);
  const api = assemblyFor();
  let mode = "hang";
  let captured;
  let nested;
  const moduleEntry = implement()(declarations[0], async (_deps, context) => {
    assert.deepEqual(Object.keys(context).sort(), ["resources", "signal"]);
    nested = context.resources.child({ name: "nested" }).resources;
    await context.resources.setup({ name: "conn", cleanup: () => {}, setup: ({ signal }) => new Promise((resolve, reject) => {
      if (mode === "hang") signal.addEventListener("abort", () => { reject(signal.reason); }, { once: true });
      else resolve(1);
    }) });
    captured = context.resources;
    return { instance: 1, capabilities: { [capabilityId(1)]: 1 } };
  }, scoped);
  const prepared = await prepare(api, { composition, modules: [moduleEntry], roots: { root: moduleEntry } });
  const host = createScope({ name: "host" });
  const attempt = host.resources.child({ name: "attempt" });
  const run = new AbortController();
  const outcome = prepared.run({ signal: run.signal, scope: attempt.resources });
  await tick();
  const reason = new Error("cancel construction");
  run.abort(reason);
  let timer;
  const settled = await Promise.race([outcome, new Promise(resolve => { timer = setTimeout(resolve, 500, "HANG"); })]);
  clearTimeout(timer);
  assert.notEqual(settled, "HANG");
  assert.equal(settled.status, "failed");
  assert.equal(settled.code, "assembly.run.factory-rejected");
  assert.equal(settled.cancellation.reason, reason);
  assert.equal(nested.signal.aborted, true, "run cancellation reaches the module's child scopes");
  assert.equal((await attempt.control.close()).complete, true);
  mode = "ok";
  const live = host.resources.child({ name: "live" });
  const request = new AbortController();
  assert.equal((await prepared.run({ signal: request.signal, scope: live.resources })).status, "succeeded");
  request.abort();
  assert.equal(captured.signal.aborted, false);
  await assert.doesNotReject(captured.setup({ name: "later", setup: () => 3, cleanup: () => {} }));
  assert.equal((await host.control.close()).complete, true);
});

test("A5 scoped() forwards every context field except the run scope", async () => {
  const host = createScope({ name: "host" });
  const seen = [];
  const wrapped = scoped("m", (_deps, context) => { seen.push(...Object.keys(context).sort()); return 1; });
  wrapped({}, { signal: new AbortController().signal, scope: host.resources, extra: 7 });
  assert.deepEqual(seen, ["extra", "resources", "signal"]);
  assert.equal((await host.control.close()).complete, true);
});

test("A6 a builder fragment bound under its own map runs scoped inside the Host's assembly", async () => {
  const Db = defineContract()({ id: "acme/db", revision: 3 });
  const Orders = defineContract()({ id: "acme/orders", revision: 1 });
  const database = declareModule({ moduleId: "acme/db", implementationId: "acme/db/pg",
    owner: { authority: "acme", path: ["db"] }, provides: [Db.provide()], slots: [] });
  const orders = declareModule({ moduleId: "acme/orders", implementationId: "acme/orders/default",
    owner: { authority: "acme", path: ["orders"] }, provides: [Orders.provide()], slots: [Db.slot("db", required())] });
  const composition = await compileComposition({ declarations: [database, orders], profile: {
    kind: "get-modular.composition-profile", schemaVersion: 1, profileId: "acme/main", roots: ["acme/orders"],
    selections: [database, orders].map(({ moduleId: id, implementationId }) => ({ moduleId: id, implementationId })),
    bindings: [bind("acme/orders/default", "db", "acme/db/pg")],
  } });
  assert.equal(composition.ok, true, JSON.stringify(composition.diagnostics));
  const released = [];
  const team = assemblyFor();
  const host = assemblyFor();
  const ordersEntry = implement()(orders, async (deps, { resources }) => {
    const count = await resources.setup({ name: "conn", setup: () => deps.db.query(), cleanup: () => { released.push("conn"); } });
    return { instance: count, capabilities: { "acme/orders": { list: () => count } } };
  }, scoped);
  const databaseEntry = implement()(database, async () => ({ instance: 0, capabilities: { "acme/db": { query: () => 42 } } }));
  const prepared = await prepare(host, { composition, modules: [databaseEntry, ordersEntry], roots: { orders: ordersEntry } });
  const attempt = createScope({ name: "attempt" });
  const outcome = await prepared.run({ scope: attempt.resources });
  assert.equal(outcome.status, "succeeded");
  assert.equal(outcome.roots.orders, 42);
  assert.equal((await attempt.control.close()).complete, true);
  assert.deepEqual(released, ["conn"]);
});


test("scope preflight rejects every invalid run before the pure predecessor, and keeps each attempt independent", async () => {
  const { declarations, composition } = await chain(3);
  let calls = 0, acquired = 0, released = 0;
  let closeDuringProvider;
  const plain = implement()(declarations[0], async () => {
    calls++;
    if (closeDuringProvider) await closeDuringProvider();
    return { instance: 7, capabilities: { "t/c1": 7 } };
  });
  const scopedEntry = implement()(declarations[1], async (deps, { resources }) => {
    calls++;
    const value = await resources.setup({ name: "value", setup: () => { acquired++; return deps.dep + 1; }, cleanup: () => { released++; } });
    return { instance: value, capabilities: { "t/c2": value } };
  }, scoped);
  const root = implement()(declarations[2], async deps => {
    calls++;
    return { instance: deps.dep, capabilities: { "t/c3": deps.dep } };
  });
  const nested = group("outer", [group("inner", [wrapEntry(scopedEntry, factory => factory)])]);
  const api = assemblyFor();
  const input = { modules: [plain, nested, root], roots: { root } };
  const closed = createScope({ name: "closed" });
  await closed.control.close();
  const host = createScope({ name: "host" });
  for (const selection of [{ profileId: "t/preflight" }, { composition }]) {
    const ready = await api.prepare({ ...input, ...selection });
    assert.equal(ready.status, "prepared");
    for (const scope of [undefined, {}, host, host.control, { ...host.resources }, closed.resources]) {
      const before = calls;
      const outcome = await ready.prepared.run({ scope });
      assert.equal(outcome.status, "failed");
      assert.equal(outcome.phase, "context");
      assert.equal(outcome.code, "assembly.run.invalid-context");
      assert.equal(outcome.implementationId, "t/m2");
      assert.deepEqual(outcome.created, []);
      assert.equal(outcome.returned, undefined);
      assert.equal(calls, before);
    }
    const first = host.resources.child({ name: "first" });
    const second = host.resources.child({ name: "second" });
    const [a, b] = await Promise.all([ready.prepared.run({ scope: first.resources }), ready.prepared.run({ scope: second.resources })]);
    assert.equal(a.status, "succeeded");
    assert.equal(b.status, "succeeded");
    assert.equal(a.roots.root, 8);
    assert.equal(b.roots.root, 8);
    const beforeRelease = released;
    assert.equal((await first.control.close()).complete, true);
    assert.equal(released, beforeRelease + 1);
    assert.equal(second.resources.signal.aborted, false);
    const before = calls;
    assert.equal((await ready.prepared.run({ scope: first.resources })).phase, "context");
    assert.equal(calls, before);
    assert.equal((await second.control.close()).complete, true);
    const closing = host.resources.child({ name: "closing" });
    closeDuringProvider = () => closing.control.close();
    const late = await ready.prepared.run({ scope: closing.resources });
    closeDuringProvider = undefined;
    assert.equal(late.phase, "factory");
    assert.equal(late.code, "assembly.run.factory-threw");
    assert.deepEqual(late.created.map(entry => entry.implementationId), ["t/m1"]);
    assert.equal(calls, before + 1);
  }
  assert.equal(acquired, 4);
  assert.equal(released, 4);
  assert.equal((await host.control.close()).complete, true);
});

test("initial cancellation and invalid borrowed inputs take precedence over context validation", async () => {
  const inputDeclaration = declare("t/input", ["t/borrowed"]);
  const rootDeclaration = declare("t/root", [], [["value", "t/borrowed"]]);
  let calls = 0, validators = 0;
  const adapter = Object.assign(scoped.bind(undefined), { validateRunScope(scope) { validators++; return scoped.validateRunScope(scope); } });
  const root = implement()(rootDeclaration, async () => { calls++; return { instance: 1, capabilities: {} }; }, adapter);
  const borrowed = input()(inputDeclaration);
  const ready = await assemblyFor().prepare({ profileId: "t/preflight-input", modules: [root], roots: { root }, inputs: { borrowed } });
  assert.equal(ready.status, "prepared");
  const controller = new AbortController();
  controller.abort("stop");
  assert.equal((await ready.prepared.run({ signal: controller.signal })).status, "cancelled");
  assert.equal((await ready.prepared.run()).phase, "inputs");
  assert.equal(validators, 0);
  assert.equal((await ready.prepared.run({ inputs: { borrowed: { "t/borrowed": 1 } } })).phase, "context");
  assert.equal(validators, 1);
  assert.equal(calls, 0);
});

test("migrating custom module scope names requires explicit Host cleanup-debt path mapping", async () => {
  const declaration = declare("migration/worker", []);
  const cause = new Error("temporary cleanup failure");
  for (const legacy of [true, false]) {
    const host = createScope({ name: "host" });
    let attempts = 0;
    const factory = async (_deps, { resources }) => {
      const instance = await resources.setup({ name: "connection", setup: () => 1,
        cleanup: () => { if (++attempts === 1) throw cause; } });
      return { instance, capabilities: {} };
    };
    if (legacy) {
      // Standalone scoped still admits custom names; the new Assembly binding does not.
      const product = await scoped("legacy-worker", factory)({}, {
        scope: host.resources, signal: new AbortController().signal,
      });
      assert.equal(product.instance, 1);
    } else {
      const entry = implement()(declaration, factory, scoped);
      const ready = await prepare(assemblyFor(), { profileId: "migration/worker", modules: [entry], roots: { entry } });
      const outcome = await ready.run({ scope: host.resources });
      assert.equal(outcome.status, "succeeded");
      assert.equal(outcome.roots.entry, 1);
    }
    const path = ["host", legacy ? "legacy-worker" : declaration.implementationId, "connection"];
    const report = await host.control.close();
    assert.deepEqual(report, { complete: false, settled: true, debts: [{ path, state: "failed", cause }] });
    const alerts = new Map([[JSON.stringify(path), "worker-cleanup"]]);
    assert.equal(alerts.get(JSON.stringify(report.debts[0].path)), "worker-cleanup");
    assert.deepEqual(await host.control.close(), { complete: true, settled: true, debts: [] });
    assert.equal(attempts, 2);
  }
});
