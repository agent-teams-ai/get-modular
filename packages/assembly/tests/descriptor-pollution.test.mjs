import assert from "node:assert/strict";
import test from "node:test";
import { implement } from "../dist/index.js";
import { own } from "../dist/features/construction/failure-text.js";
import { declaration } from "./fixture.mjs";

test("accessor descriptor checks never read inherited descriptor values", () => {
  const adapter = () => { throw new Error("adapter must not run"); };
  let sourceGetterReads = 0;
  Object.defineProperty(adapter, "validateRunScope", { get() { sourceGetterReads++; throw new Error("validator getter"); } });
  const input = {};
  Object.defineProperty(input, "label", { get() { sourceGetterReads++; throw new Error("label getter"); } });
  const validAdapter = (_name, factory) => factory;
  Object.defineProperty(validAdapter, "validateRunScope", { value: scope => scope });
  const data = { label: "safe" };
  const module = declaration("descriptor-probe");
  let inheritedGetterReads = 0;
  const pollution = Object.create(null);
  pollution.configurable = true;
  pollution.get = () => { inheritedGetterReads++; return undefined; };
  Object.defineProperty(Object.prototype, "value", pollution);
  let value, dataValue, validEntry, error;
  try {
    value = own(input, "label");
    dataValue = own(data, "label");
    try { implement()(module, () => Promise.resolve({}), adapter); }
    catch (cause) { error = cause; }
    validEntry = implement()(module, () => Promise.resolve({}), validAdapter);
  } finally {
    delete Object.prototype.value;
  }
  assert.equal(value, undefined);
  assert.equal(dataValue, "safe");
  assert.equal(typeof validEntry, "object");
  assert.equal(sourceGetterReads, 0);
  assert.equal(inheritedGetterReads, 0);
  assert.equal(error?.code, "assembly.bind.invalid-factory");
  assert.ok(error?.cause instanceof TypeError);
  assert.equal(error.cause.message, "Context adapter requires an own synchronous scope validator");
});
