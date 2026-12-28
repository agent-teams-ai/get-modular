import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, readdir, stat } from "node:fs/promises";
import { createInterface } from "node:readline";

export function object(value: unknown): Record<string, unknown> { assert.ok(value !== null && typeof value === "object" && !Array.isArray(value)); return value as Record<string, unknown>; }
export async function observed<T>(flight: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([flight, new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("Native TEST observation timed out")), 15000); })]); }
  finally { if (timer !== undefined) clearTimeout(timer); }
}
/** TEST transport only. The exec'd Node PID itself holds fd3's original flock. */
export function startOwner(lock: string, script: string, config: Record<string, unknown>) {
  const child = spawn("flock", ["--no-fork", "--nonblock", "--conflict-exit-code=73", lock, process.execPath, script, JSON.stringify(config)], { stdio: ["pipe", "pipe", "pipe"], env: { PATH: process.env.PATH ?? "/usr/bin:/bin", TMPDIR: process.env.TMPDIR ?? "/tmp", LANG: "C.UTF-8" } });
  assert.ok(child.pid); const pid = child.pid;
  let serial = 0; let failure: unknown; let running = true; let stderr = "";
  const pending = new Map<number, PromiseWithResolvers<unknown>>();
  const events: Record<string, unknown>[] = []; const waiting: PromiseWithResolvers<Record<string, unknown>>[] = [];
  const exited = Promise.withResolvers<{ code: number | null; signal: NodeJS.Signals | null }>();
  function failed(cause: unknown) { failure ??= cause; for (const value of pending.values()) value.reject(cause); pending.clear(); for (const value of waiting.splice(0)) value.reject(cause); }
  child.on("error", failed);
  child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-65536); });
  createInterface({ input: child.stdout }).on("line", (line: string) => {
    try {
      assert.ok(Buffer.byteLength(line) <= 1048576); const message = object(JSON.parse(line));
      if (typeof message.id === "number") { const receiver = pending.get(message.id); assert.ok(receiver); pending.delete(message.id); message.error === undefined ? receiver.resolve(message.value) : receiver.reject(new Error(String(message.error))); }
      else { const receiver = waiting.shift(); if (receiver) receiver.resolve(message); else { assert.ok(events.length < 64); events.push(message); } }
    } catch (cause) { failed(cause); child.kill("SIGKILL"); }
  });
  child.once("close", (code, signal) => { running = false; exited.resolve({ code, signal }); failed(new Error(`Owned process exited ${code}/${signal}: ${stderr}`)); });
  return { pid, child, exited: exited.promise, running: () => running, stderr: () => stderr,
    ask: async (command: string, fields: Record<string, unknown> = {}) => {
      if (failure !== undefined) throw failure; assert.ok(pending.size < 32); const id = ++serial; const receiver = Promise.withResolvers<unknown>(); pending.set(id, receiver);
      child.stdin.write(JSON.stringify({ id, command, ...fields }) + "\n"); return await observed(receiver.promise);
    },
    event: async () => { const queued = events.shift(); if (queued) return queued; if (failure !== undefined) throw failure; const receiver = Promise.withResolvers<Record<string, unknown>>(); waiting.push(receiver); return await observed(receiver.promise); },
  };
}
export async function descriptors(pid: number, target: string): Promise<number[]> {
  const expected = await stat(target, { bigint: true }); const result = [];
  for (const fd of await readdir(`/proc/${pid}/fd`)) {
    try { const value = await stat(`/proc/${pid}/fd/${fd}`, { bigint: true }); if (value.dev === expected.dev && value.ino === expected.ino) result.push(Number(fd)); }
    catch (cause) { if (!(cause instanceof Error && "code" in cause && cause.code === "ENOENT")) throw cause; }
  }
  return result;
}
export async function processGone(pid: number): Promise<boolean> {
  try { await readFile(`/proc/${pid}/stat`, "utf8"); return false; }
  catch (cause) { if (cause instanceof Error && "code" in cause && cause.code === "ENOENT") return true; throw cause; }
}
export async function flockProof(pid: number, lock: string) {
  const info = await readFile(`/proc/${pid}/fdinfo/3`, "utf8");
  assert.ok(info.split("\n").some(line => new RegExp(`^lock:\\s+\\d+:\\s+FLOCK\\s+ADVISORY\\s+WRITE\\s+${pid}\\s`).test(line)), "Original Node PID must actually hold fd3's flock");
  assert.deepEqual(await descriptors(pid, lock), [3]);
  const native = await stat(lock, { bigint: true });
  return { pid, descriptor: 3, device: String(native.dev), inode: String(native.ino), fdinfo: info };
}
