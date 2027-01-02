import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { getEventListeners } from "node:events";
import test from "node:test";

import { eventTargetProgress } from "../qualification/effect-communication/event-target.ts";
import { progressFixture, type ProgressEvent, type ProgressListener } from "../qualification/effect-communication/progress.ts";

const event = (completed: number): ProgressEvent => ({ jobId: "qualification", completed });

test("Node EventTarget continues this dispatch but surfaces a listener error as uncaught", () => {
  const sourceUrl = new URL("../qualification/effect-communication/event-target.ts", import.meta.url).href;
  const child = spawnSync(process.execPath, ["--input-type=module", "--eval", `
    import { eventTargetProgress } from ${JSON.stringify(sourceUrl)};
    const { source, publish } = eventTargetProgress(new EventTarget());
    const calls = [];
    source.subscribe(() => { calls.push("A"); throw new Error("qualification listener failure"); });
    source.subscribe(() => { calls.push("B"); return undefined; });
    publish({ jobId: "qualification", completed: 1 });
    calls.push("returned");
    process.stdout.write(JSON.stringify(calls));
  `], { encoding: "utf8", timeout: 5_000 });
  assert.equal(child.error, undefined);
  assert.equal(child.signal, null);
  assert.equal(child.status, 1, "without a process-level handler the listener error terminates Node");
  assert.deepEqual(JSON.parse(child.stdout), ["A", "B", "returned"]);
  assert.match(child.stderr, /qualification listener failure/);
});

test("releasing a Node EventTarget subscription removes its native listener", () => {
  const target = new EventTarget();
  const { source, publish } = eventTargetProgress(target);
  const seen: number[] = [];
  const release = source.subscribe(value => { seen.push(value.completed); return undefined; });
  assert.equal(getEventListeners(target, "progress").length, 1);
  publish(event(1));
  release();
  assert.equal(getEventListeners(target, "progress").length, 0, "native listener is actually removed");
  publish(event(2));
  assert.deepEqual(seen, [1]);
});

test("the selected Node EventTarget removes a later listener during dispatch", (t) => {
  const target = new EventTarget();
  const { source, publish } = eventTargetProgress(target);
  const calls: string[] = [];
  let releaseB: () => undefined = () => undefined;
  let releaseD: (() => undefined) | undefined;
  const releaseA = source.subscribe(value => {
    calls.push(`A${value.completed}`);
    if (value.completed === 1) {
      releaseB();
      releaseD = source.subscribe(next => { calls.push(`D${next.completed}`); return undefined; });
    }
    return undefined;
  });
  releaseB = source.subscribe(value => { calls.push(`B${value.completed}`); return undefined; });
  const releaseC = source.subscribe(value => { calls.push(`C${value.completed}`); return undefined; });
  try {
    publish(event(1));
    assert.ok(
      calls.join(",") === "A1,C1" || calls.join(",") === "A1,C1,D1",
      "removing B takes effect immediately; a late D is platform-dependent",
    );
    const firstDispatch = [...calls];
    t.diagnostic(`Node EventTarget first dispatch: ${firstDispatch.join(",")}`);
    publish(event(2));
    publish(event(2));
    assert.deepEqual(calls, [...firstDispatch, "A2", "C2", "D2", "A2", "C2", "D2"]);
  } finally {
    releaseA();
    releaseC();
    releaseD?.();
  }
  assert.equal(getEventListeners(target, "progress").length, 0, "actual native registrations are removed");
});

test("a synchronous callback source rolls back its registration when initial delivery throws", () => {
  const fixture = progressFixture({ initial: [event(1)] });
  const failure = new Error("initial delivery failed");
  const seen: number[] = [];
  const listener: ProgressListener = value => { seen.push(value.completed); throw failure; };
  assert.throws(() => fixture.source.subscribe(listener), error => error === failure);
  assert.deepEqual(seen, [1]);
  assert.deepEqual(fixture.inspect(), { live: 0, acquired: 0, released: 0 });
  fixture.emit(event(2));
  assert.deepEqual(seen, [1], "a failed acquisition leaves no listener on the borrowed source");
});

test("the callback fixture stops calling a listener removed during delivery", () => {
  const fixture = progressFixture();
  const calls: string[] = [];
  let releaseB: () => undefined = () => undefined;
  const releaseA = fixture.source.subscribe(value => {
    calls.push(`A${value.completed}`);
    if (value.completed === 1) releaseB();
    return undefined;
  });
  releaseB = fixture.source.subscribe(value => { calls.push(`B${value.completed}`); return undefined; });
  const releaseC = fixture.source.subscribe(value => { calls.push(`C${value.completed}`); return undefined; });
  try {
    fixture.emit(event(1));
    fixture.emit(event(2));
    assert.deepEqual(calls, ["A1", "C1", "A2", "C2"]);
  } finally {
    releaseA();
    releaseC();
  }
  assert.deepEqual(fixture.inspect(), { live: 0, acquired: 3, released: 3 });
});

test("the synchronous callback fixture propagates a listener failure instead of isolating it", () => {
  const fixture = progressFixture();
  const failure = new Error("listener failed");
  const calls: string[] = [];
  const releaseA = fixture.source.subscribe(() => { calls.push("A"); throw failure; });
  const releaseB = fixture.source.subscribe(value => { calls.push(`B${value.completed}`); return undefined; });
  try {
    assert.throws(() => fixture.emit(event(1)), error => error === failure);
    assert.deepEqual(calls, ["A"], "this callback source has no per-listener failure isolation");
    assert.deepEqual(fixture.inspect(), { live: 2, acquired: 2, released: 0 });
  } finally {
    releaseA();
    releaseB();
  }
  assert.deepEqual(fixture.inspect(), { live: 0, acquired: 2, released: 2 });
});

test("the synchronous callback fixture emits nested occurrences inline rather than through a deferred queue", () => {
  const fixture = progressFixture();
  const calls: string[] = [];
  const releaseA = fixture.source.subscribe(value => {
    calls.push(`A${value.completed}`);
    if (value.completed === 1) fixture.emit(event(2));
    return undefined;
  });
  const releaseB = fixture.source.subscribe(value => { calls.push(`B${value.completed}`); return undefined; });
  try {
    fixture.emit(event(1));
  } finally {
    releaseA();
    releaseB();
  }
  assert.deepEqual(calls, ["A1", "A2", "B2", "B1"], "nested delivery runs before the outer emit finishes");
});
