import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("snapshot rejects accessors without reading inherited descriptor fields", () => {
  const fixture = new URL("./fixture.mjs", import.meta.url).href;
  const assembly = new URL("../dist/index.js", import.meta.url).href;
  const script = `
    import assert from "node:assert/strict";
    import { synthetic } from ${JSON.stringify(fixture)};
    import { captureWiringInputs } from ${JSON.stringify(assembly)};
    for (const mode of ["instance", "capabilities", "undefined"]) {
      let inheritedReads = 0, productReads = 0;
      const poison = Object.create(null);
      poison.configurable = true;
      poison.get = () => { inheritedReads++; return {}; };
      const product = {};
      Object.defineProperty(product, "instance", mode === "instance"
        ? { enumerable: true, get() { productReads++; throw new Error("instance getter"); } }
        : { enumerable: true, value: undefined });
      Object.defineProperty(product, "capabilities", mode === "capabilities"
        ? { enumerable: true, get() { productReads++; throw new Error("capabilities getter"); } }
        : { enumerable: true, value: {} });
      const host = await synthetic({ appFactory: () => {
        const carrier = Promise.resolve(product);
        Object.defineProperty(Object.prototype, "value", poison);
        return carrier;
      } });
      let outcome;
      try { outcome = await host.prepared.run(); }
      finally { delete Object.prototype.value; }
      assert.equal(inheritedReads, 0);
      assert.equal(productReads, 0);
      if (mode === "undefined") {
        assert.equal(outcome.status, "succeeded");
        assert.equal(outcome.roots.app, undefined);
      } else {
        assert.equal(outcome.status, "failed");
        assert.equal(outcome.phase, "completion");
        assert.equal(outcome.code, "assembly.run.invalid-product");
        assert.strictEqual(outcome.returned.product, product);
        assert.equal(outcome.created.length, 3);
      }
    }
    let inheritedReads = 0, inputReads = 0;
    const poison = Object.create(null);
    poison.configurable = true;
    poison.get = () => { inheritedReads++; return {}; };
    const input = {};
    Object.defineProperty(input, "store", { enumerable: true, get() { inputReads++; throw new Error("input getter"); } });
    const wiring = { inputs: [{ alias: "store", metadata: { declaration: { implementationId: "test/store", provides: [{ capabilityId: "test/value" }] } } }] };
    let rejected;
    Object.defineProperty(Object.prototype, "value", poison);
    try {
      try { captureWiringInputs(wiring, input); }
      catch (error) { rejected = error; }
      const captured = captureWiringInputs(wiring, { store: { "test/value": undefined } });
      assert.ok(Object.hasOwn(captured.get("test/store").capabilities, "test/value"));
      assert.equal(captured.get("test/store").capabilities["test/value"], undefined);
    } finally { delete Object.prototype.value; }
    assert.equal(rejected?.message, "assembly.snapshot.shape");
    assert.equal(inheritedReads, 0);
    assert.equal(inputReads, 0);
  `;
  const result = spawnSync(process.execPath, ["--unhandled-rejections=strict", "--input-type=module", "--eval", script], {
    encoding: "utf8", timeout: 10_000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});
