import assert from "node:assert/strict";
import { fork, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openAuthority } from "./authority.mjs";
import { assertInstalledModuleURL } from "./paths.mjs";

const root = process.cwd();
const npm = process.argv[2];
assert.ok(npm, "npm CLI is required");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const options = { signal: new AbortController().signal };
const data = join(root, "data.json");
const bad = join(root, "bad-data.json");
const projectsPath = "tests/qualification/consumer-fixtures/projects-history";
const processes = [];
let active;

async function install(cohort, directory) {
  const destination = join(root, directory);
  await mkdir(destination);
  const source = join(root, "cohorts", cohort);
  const manifest = await readFile(join(source, "package.json"));
  const lock = await readFile(join(source, "package-lock.json"));
  await writeFile(join(destination, "package.json"), manifest);
  await writeFile(join(destination, "package-lock.json"), lock);
  const result = spawnSync(process.execPath, [npm, "ci", "--offline", "--ignore-scripts", "--strict-peer-deps",
    "--no-audit", "--no-fund", "--workspaces=false"], { cwd: destination, env: process.env, encoding: "utf8", timeout: 120_000 });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.deepEqual(await readFile(join(destination, "package-lock.json")), lock);
  assert.deepEqual(await readFile(join(destination, "package.json")), manifest);
  const project = join(destination, projectsPath);
  await mkdir(join(project, "variants/static-rollback"), { recursive: true });
  await cp(join(root, "projects-src"), join(project, "src"), { recursive: true });
  await cp(join(root, "host.mjs"), join(project, "variants/static-rollback/host.mjs"));
  return destination;
}

function bounded(promise, label) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`test.timeout:${label}`)), 20_000);
  })]).finally(() => clearTimeout(timer));
}

async function withHost(directory, version, owner, use) {
  assert.equal(active, undefined, "only one TEST Host may be live");
  const child = fork(join(directory, projectsPath, "variants/static-rollback/host.mjs"), [], {
    cwd: directory, execPath: process.execPath, stdio: ["ignore", "pipe", "pipe", "ipc"], env: process.env,
  });
  active = child;
  let output = "";
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { output += chunk; });
  const exited = new Promise(resolve => child.once("exit", (code, signal) => resolve({ code, signal })));
  const pending = new Map();
  let nextId = 0;
  let readyResolve;
  let readyReject;
  const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  child.once("error", error => { readyReject(error); for (const item of pending.values()) item.reject(error); });
  child.once("exit", () => {
    const error = new Error(`Host exited before reply: ${output}`);
    readyReject(error);
    for (const item of pending.values()) item.reject(error);
    pending.clear();
  });
  child.on("message", async message => {
    if (message.kind === "ready") { readyResolve(message); return; }
    if (message.kind === "command-result") {
      const flight = pending.get(message.id);
      if (!flight) return;
      pending.delete(message.id);
      if (message.error) flight.reject(new Error(message.error));
      else flight.resolve(message.value);
      return;
    }
    if (message.kind === "store") {
      try {
        const authority = { commit: async (_id, signal, action) => {
          signal.throwIfAborted();
          return { kind: "authorized", value: await action() };
        } };
        const value = message.method === "read"
          ? await owner.port.read(message.input, options)
          : await owner.port.renameProject(message.input, options, authority);
        if (child.connected) child.send({ kind: "store-result", id: message.id, value });
      } catch (error) {
        if (child.connected) child.send({ kind: "store-result", id: message.id, error: String(error?.message ?? error) });
      }
    }
  });
  const command = (action, input) => bounded(new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    child.send({ kind: "command", id, action, input }, error => { if (error) reject(error); });
  }), action);
  try {
    const state = await bounded(ready, "ready");
    for (const name of ["core", "assembly"]) {
      assertInstalledModuleURL(directory, state.resolved[name]);
      const manifest = JSON.parse(await readFile(join(directory, `node_modules/@get-modular/${name}/package.json`), "utf8"));
      assert.equal(manifest.version, version);
    }
    processes.push({ pid: state.pid, version, resolved: state.resolved });
    await use(command);
    await command("stop");
    assert.deepEqual(await bounded(exited, "exit"), { code: 0, signal: null });
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await bounded(exited, "forced exit");
    }
    active = undefined;
  }
}

await writeFile(data, JSON.stringify({ format: 1, projectId: "p1", name: "Alpha", revision: 0, history: [] }) + "\n");
const owner = openAuthority(data);
const old = await install("old", "old-first");
await withHost(old, "0.8.0", owner, async command => {
  assert.deepEqual(await command("read", { projectId: "p1" }), { kind: "found", projectId: "p1", revision: 0, entries: [] });
});
assert.equal((await owner.port.read({ projectId: "p1" }, options)).name, "Alpha");
const next = await install("new", "new");
const expected = { kind: "found", projectId: "p1", revision: 1, entries: [
  { projectId: "p1", previousName: "Alpha", name: "Beta", revision: 1 },
] };
await withHost(next, "0.9.0", owner, async command => {
  assert.deepEqual(await command("rename", { projectId: "p1", name: "Beta", expectedRevision: 0 }), { kind: "applied", revision: 1 });
  assert.deepEqual(await command("read", { projectId: "p1" }), expected);
});
const confirmed = await readFile(data);
assert.equal((await owner.port.read({ projectId: "p1" }, options)).name, "Beta");
await rm(old, { recursive: true });
const restored = await install("old", "old-restored");
await withHost(restored, "0.8.0", owner, async command => {
  assert.deepEqual(await command("read", { projectId: "p1" }), expected);
  assert.deepEqual(await command("rename", { projectId: "p1", name: "Beta", expectedRevision: 0 }),
    { kind: "rejected", reason: "revision-conflict" });
});
assert.equal(hash(await readFile(data)), hash(confirmed));
assert.equal(owner.writes(), 1);
assert.equal((await owner.port.read({ projectId: "p1" }, options)).name, "Beta");

await writeFile(bad, JSON.stringify({ format: 2, projectId: "p1", name: "Future", revision: 7, history: [] }) + "\n");
const badOwner = openAuthority(bad);
const badBefore = await readFile(bad);
await withHost(restored, "0.8.0", badOwner, async command => {
  await assert.rejects(command("read", { projectId: "p1" }), /test\.data-format-unsupported/u);
  await assert.rejects(command("rename", { projectId: "p1", name: "Wrong", expectedRevision: 7 }), /test\.data-format-unsupported/u);
});
assert.equal(hash(await readFile(bad)), hash(badBefore));
assert.equal(badOwner.writes(), 0);
assert.equal(active, undefined);
console.log(JSON.stringify({ processes, confirmedSha256: hash(confirmed), writes: owner.writes(),
  ownerStillReadable: true, incompatibleSha256: hash(badBefore), incompatibleWrites: badOwner.writes() }));
