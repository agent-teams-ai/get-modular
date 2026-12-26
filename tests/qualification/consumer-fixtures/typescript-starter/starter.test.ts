import assert from "node:assert/strict";
import { access, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import test from "node:test";
import { assemblyFor, formatFailure, type PreparationErrorCode } from "@get-modular/assembly";
import { composeMarkdown, composeMissingFormat, composePlain, type Ports } from "./composition.ts";
import { markdown, plain } from "./document.ts";
import { runStarter } from "./main.ts";

// One behavior contract, independently specified for both interchangeable providers.
for (const [name, formatter] of [["plain", plain], ["markdown", markdown]] as const) {
  test(`${name} preserves the body and refuses an empty title`, () => {
    const document = Object.freeze({ title: "  Notes  ", body: "first\nsecond" });
    const rendered = formatter.render(document);
    assert.ok(rendered.includes("Notes") && rendered.endsWith("first\nsecond\n"));
    assert.equal(document.title, "  Notes  ");
    assert.throws(() => formatter.render({ title: " ", body: "body" }), /title is required/u);
  });
}

test("both grouped roots export exact output and close before returning", async () => {
  const document = Object.freeze({ title: "Notes", body: "Small, useful, replaceable." });
  for (const [compose, expected] of [
    [composePlain, "Notes\nSmall, useful, replaceable.\n"],
    [composeMarkdown, "# Notes\n\nSmall, useful, replaceable.\n"],
  ] as const) {
    const result = await runStarter(compose, document);
    assert.equal(result.text, expected);
    await assert.rejects(access(result.path), { code: "ENOENT" });
  }
});

test("a factory failure after file acquisition preserves its code and releases the workspace", async () => {
  await assert.rejects(runStarter(composePlain, { title: "", body: "never exported" }), (error: unknown) => {
    assert.ok(error instanceof Error);
    const cause = error.cause;
    assert.ok(typeof cause === "object" && cause !== null && "status" in cause && "code" in cause);
    assert.equal(cause.status, "failed");
    assert.equal(cause.code, "assembly.run.factory-rejected");
    assert.ok("implementationId" in cause);
    assert.equal(cause.implementationId, "starter/export/file");
    return true;
  });
  const leftovers = (await readdir(tmpdir())).filter(name => name.startsWith(`gm-starter-TEST-${process.pid}-`));
  assert.deepEqual(leftovers, []);
});

test("an already cancelled caller refuses construction and releases the workspace", async () => {
  const reason = Object.freeze({ code: "starter.test.stop" });
  await assert.rejects(runStarter(composePlain, { title: "Cancelled", body: "never exported" }, AbortSignal.abort(reason)), (error: unknown) => {
    assert.ok(error instanceof Error);
    const cause = error.cause;
    assert.ok(typeof cause === "object" && cause !== null && "status" in cause && "reason" in cause && "created" in cause);
    assert.equal(cause.status, "cancelled");
    assert.equal(cause.reason, reason);
    assert.deepEqual(cause.created, []);
    return true;
  });
  assert.deepEqual((await readdir(tmpdir())).filter(name => name.startsWith(`gm-starter-TEST-${process.pid}-`)), []);
});

test("a missing formatter produces an actionable typed preparation diagnostic", async () => {
  const preparation = await composeMissingFormat();
  assert.equal(preparation.status, "failed");
  if (preparation.status !== "failed") assert.fail("Expected missing formatter refusal");
  const code: PreparationErrorCode = preparation.error.code;
  assert.equal(code, "assembly.prepare.unresolved-binding");
  const diagnostic = formatFailure(preparation, { includeAuthoringContext: true });
  assert.match(diagnostic, /starter\/export\/file/u);
  assert.match(diagnostic, /starter\/format/u);
  assert.match(diagnostic, /candidates: \[\]/u);
});

// Negative type controls: changing an input contract cannot silently compile this starter.
async function rejectWrongInputs() {
  const preparation = await composePlain(assemblyFor<Ports>());
  if (preparation.status !== "prepared") return;
  await preparation.prepared.run({ inputs: {
    // @ts-expect-error A borrowed document must have its body.
    document: { "starter/document": { title: "Incomplete" } },
    // @ts-expect-error Destination is a path string, not a service bag.
    destination: { "starter/destination": { path: "/tmp/unused" } },
  } });
}
void rejectWrongInputs; // compiled, deliberately never executed
