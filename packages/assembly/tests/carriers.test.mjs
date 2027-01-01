import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { compileComposition } from "@get-modular/core";
import { implement } from "../dist/index.js";
import { prepareConstruction } from "../dist/features/construction/prepare.js";
import { deferred, synthetic } from "./fixture.mjs";

test("unsupported carriers never call then or an own constructor getter", async () => {
  let reads = 0;
  const thenable = { then() { reads++; } };
  const native = Promise.resolve({ instance: {}, capabilities: {} });
  Object.defineProperty(native, "constructor", { get() { reads++; throw new Error("getter"); } });
  class Subclass extends Promise {}
  const fake = Object.create(Promise.prototype);
  Object.defineProperty(fake, "then", { get() { reads++; throw new Error("fake then getter"); } });
  for (const carrier of [thenable, native, new Subclass((resolve) => resolve({})), fake, 1, undefined]) {
    const host = await synthetic({ appFactory: () => carrier });
    const outcome = await host.prepared.run();
    assert.equal(outcome.status, "failed");
    assert.equal(outcome.code, "assembly.run.unsupported-carrier");
    assert.equal(outcome.implementationId, "synthetic/app");
    assert.equal(outcome.created.length, 3);
    assert.equal(outcome.returned, undefined);
  }
  assert.equal(reads, 0);
});

test("unsupported native Promise rejection with safe constructors is observed without changing the outcome", () => {
  const fixture = new URL("./fixture.mjs", import.meta.url).href;
  const script = `
    import assert from "node:assert/strict";
    import { synthetic } from ${JSON.stringify(fixture)};
    for (const mode of ["immediate", "delayed", "own-intrinsic-constructor", "label-getter", "symbol-getter"]) {
      let reject, getterReads = 0;
      const host = await synthetic({ appFactory: () => {
        const promise = mode === "immediate" ? Promise.reject(new Error(mode)) : new Promise((_resolve, fail) => { reject = fail; });
        if (mode === "label-getter") Object.defineProperty(promise, "label", { get() { getterReads++; throw new Error("label getter"); } });
        else if (mode === "symbol-getter") Object.defineProperty(promise, Symbol("test"), { get() { getterReads++; throw new Error("symbol getter"); } });
        else Object.defineProperty(promise, "label", { value: mode });
        if (mode === "own-intrinsic-constructor") Object.defineProperty(promise, "constructor", { value: Promise });
        return promise;
      } });
      const outcome = await host.prepared.run();
      assert.equal(outcome.code, "assembly.run.unsupported-carrier");
      assert.equal(outcome.returned, undefined);
      if (reject) reject(new Error(mode));
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(getterReads, 0);
    }
  `;
  const result = spawnSync(process.execPath, ["--unhandled-rejections=strict", "--input-type=module", "--eval", script], {
    encoding: "utf8", timeout: 10_000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test("unsupported constructor and changed species getters are never invoked by rejection observation", () => {
  const fixture = new URL("./fixture.mjs", import.meta.url).href;
  const script = `
    import assert from "node:assert/strict";
    import { synthetic } from ${JSON.stringify(fixture)};
    for (const mode of ["constructor", "own-custom-species", "species"]) {
      let reads = 0, reject;
      const species = Object.getOwnPropertyDescriptor(Promise, Symbol.species);
      const host = await synthetic({ appFactory: () => {
        const promise = new Promise((_resolve, fail) => { reject = fail; });
        // The author explicitly owns the unsupported carrier's rejection.
        void promise.catch(() => undefined);
        Object.defineProperty(promise, "label", { value: mode });
        if (mode === "constructor") Object.defineProperty(promise, "constructor", { get() { reads++; throw new Error("constructor getter"); } });
        else if (mode === "own-custom-species") Object.defineProperty(promise, "constructor", { value: { get [Symbol.species]() { reads++; throw new Error("custom species getter"); } } });
        else Object.defineProperty(Promise, Symbol.species, { configurable: true, get() { reads++; throw new Error("species getter"); } });
        return promise;
      } });
      try {
        const outcome = await host.prepared.run();
        assert.equal(outcome.code, "assembly.run.unsupported-carrier");
        assert.equal(reads, 0);
      } finally {
        Object.defineProperty(Promise, Symbol.species, species);
        reject(new Error(mode));
      }
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(reads, 0);
    }
  `;
  const result = spawnSync(process.execPath, ["--unhandled-rejections=strict", "--input-type=module", "--eval", script], {
    encoding: "utf8", timeout: 10_000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test("descriptor checks do not read polluted Object.prototype accessors", () => {
  const fixture = new URL("./fixture.mjs", import.meta.url).href;
  const script = `
    import assert from "node:assert/strict";
    import { synthetic } from ${JSON.stringify(fixture)};
    for (const field of ["get", "value"]) {
      let reads = 0;
      assert.equal(Object.getOwnPropertyDescriptor(Object.prototype, field), undefined);
      const host = await synthetic({ appFactory: () => {
        const promise = Promise.reject(new Error("observed rejection"));
        Object.defineProperty(promise, "label", { value: "test" });
        const descriptor = Object.create(null);
        descriptor.configurable = true;
        descriptor.get = () => { reads++; return undefined; };
        Object.defineProperty(Object.prototype, field, descriptor);
        return promise;
      } });
      let outcome;
      try { outcome = await host.prepared.run(); }
      finally { delete Object.prototype[field]; }
      assert.equal(outcome.code, "assembly.run.unsupported-carrier");
      assert.equal(reads, 0);
      await new Promise(resolve => setImmediate(resolve));
    }
  `;
  const result = spawnSync(process.execPath, ["--unhandled-rejections=strict", "--input-type=module", "--eval", script], {
    encoding: "utf8", timeout: 10_000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test("nested instance and capability then methods remain opaque and unfrozen", async () => {
  let calls = 0;
  const value = { initial: "", then() { calls++; throw new Error("opaque"); } };
  const host = await synthetic({ storeFactory: async () => ({ instance: value, capabilities: { "synthetic/store": value } }) });
  const result = await host.prepared.run();
  assert.equal(result.status, "succeeded");
  assert.equal(result.roots.app.deps.store, value);
  assert.equal(Object.isFrozen(value), false);
  assert.equal(calls, 0);
});

test("throw, rejection and malformed completion retain causes and ownership", async () => {
  const thrown = new Error("synchronous"), rejected = 17;
  for (const [factory, code, cause] of [
    [() => { throw thrown; }, "assembly.run.factory-threw", thrown],
    [() => Promise.reject(rejected), "assembly.run.factory-rejected", rejected],
  ]) {
    const host = await synthetic({ appFactory: factory }), result = await host.prepared.run();
    assert.equal(result.status, "failed");
    assert.equal(result.code, code);
    assert.equal(result.cause, cause);
    assert.equal(result.created.length, 3);
    assert.equal(result.returned, undefined);
    assert.equal(result.cancellation, undefined);
  }
  let reads = 0;
  const products = [
    null, 42, { instance: {} }, { instance: {}, capabilities: { extra: true } },
    { get instance() { reads++; return {}; }, capabilities: {} },
    { instance: {}, get capabilities() { reads++; return {}; } },
  ];
  for (const product of products) {
    const host = await synthetic({ appFactory: async () => product }), result = await host.prepared.run();
    assert.equal(result.code, "assembly.run.invalid-product");
    assert.equal(result.phase, "completion");
    assert.equal(result.created.length, 3);
    assert.equal(result.returned.product, product);
    assert.equal(result.returned.implementationId, "synthetic/app");
  }
  assert.equal(reads, 0);
});

test("late rejection and malformed fulfillment fail while separately recording abort", async () => {
  for (const mode of ["reject", "invalid"]) {
    const controller = new AbortController(), gate = deferred();
    const product = { instance: {} }, cause = Symbol("rejection");
    const host = await synthetic({ storeFactory: () => gate.promise });
    const running = host.prepared.run({ signal: controller.signal });
    controller.abort("cancelled");
    if (mode === "reject") gate.reject(cause); else gate.resolve(product);
    const outcome = await running;
    assert.equal(outcome.status, "failed");
    assert.equal(outcome.cancellation.reason, "cancelled");
    assert.equal(outcome.created.length, 0);
    assert.deepEqual(host.trace, ["synthetic/store"]);
    if (mode === "reject") assert.equal(outcome.cause, cause);
    else assert.equal(outcome.returned.product, product);
  }
});

test("internal journal seam proves handoff before and after commit", async () => {
  for (const afterCommit of [false, true]) {
    const marker = new Error("controlled internal failure"), controller = new AbortController();
    const host = await synthetic();
    let product;
    const original = host.declarations.at(-1);
    const replacement = implement()(original, async () => {
      product = { instance: {}, capabilities: {} };
      controller.abort("observed");
      return product;
    });
    const input = { ...host.input, modules: [...host.input.modules.slice(0, -1), replacement], roots: { app: replacement } };
    const result = await prepareConstruction(input, {
      compileComposition,
      commitCreated(journal, entry) {
        if (entry.implementationId !== "synthetic/app" || afterCommit) journal.push(entry);
        if (entry.implementationId === "synthetic/app") throw marker;
      },
    });
    assert.equal(result.status, "prepared");
    const outcome = await result.prepared.run({ signal: controller.signal });
    assert.equal(outcome.code, "assembly.run.internal");
    assert.equal(outcome.cause, marker);
    assert.equal(outcome.cancellation.reason, "observed");
    assert.equal(outcome.created.length, afterCommit ? 4 : 3);
    if (afterCommit) assert.equal(outcome.returned, undefined);
    else assert.equal(outcome.returned.product, product);
  }
});
