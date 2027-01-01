import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, open, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { copyReadyPackages, fixtureCompiler } from "../support/materialize.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const compilerMs = 180000;
const runtimeMs = 120000;
const aggregateMs = 600000;
type Variant = "normal" | "wrong" | "missing";

function inventory(size: number, width: number): void {
  const groups = size / width;
  assert.ok(Number.isInteger(groups) && size > 0 && width > 0);
  assert.ok(size + groups <= 4096 && size + 1 <= 4096);
  assert.ok(width + 3 <= 2048 && groups <= 128);
  assert.ok(size + Math.floor(size / 10) + groups < 65536);
}

async function put(directory: string, path: string, text: string): Promise<void> {
  const destination = join(directory, path);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, `${text}\n`);
}

async function generate(directory: string, size: number, width: number, variant: Variant): Promise<void> {
  inventory(size, width);
  await put(directory, "package.json", '{"private":true,"type":"module"}');
  await put(directory, "src/metrics.ts", `export const counts: {factories:number; reads:number; seedReads:number; order:number[]; byProvider:number[]} = { factories:0, reads:0, seedReads:0, order:[], byProvider:Array(${size}).fill(0) };`);
  await put(directory, "src/seed.ts", `import { defineContract, declareModule, input } from "@get-modular/assembly";
import type { CapabilitiesOf } from "@get-modular/assembly";
export const Seed = defineContract<{ read(): number }>()({ id: "fixture/wide/seed", revision: 1 });
export const seedInput = input<CapabilitiesOf<typeof Seed>>()(declareModule({ moduleId: "fixture/wide/seed-input", implementationId: "fixture/wide/seed-input/default", owner: {authority:"fixture", path:["wide"]}, provides:[Seed.provide()], slots:[] }));`);
  for (let i = 0; i < size; i += 1) {
    const previous: number[] = [];
    if (i > 0 && i % width !== 0) previous.push(i - 1);
    if (i > 0 && i % 10 === 0 && !previous.includes(0)) previous.push(0);
    if (i === size - 1) for (let terminal = width - 1; terminal < size - width; terminal += width)
      if (!(variant === "missing" && terminal === width - 1) && !previous.includes(terminal)) previous.push(terminal);
    const imports = previous.map(p => `import { V as V${p} } from "./f${p}.js"; import type { Contracts as C${p} } from "./f${p}.js";`).join("\n");
    const extra = i === 0 ? 'import { Seed } from "./seed.js";' : "";
    const contracts = ["typeof V", ...(i === 0 ? ["typeof Seed"] : previous.map(p => `C${p}`))].join(" | ");
    const ext = ["CapabilitiesOf<typeof V>", ...(i === 0 ? ["CapabilitiesOf<typeof Seed>"] : previous.map(p => `CapabilitiesOf<C${p}>`))].join(", ");
    const slots = i === 0 ? 'Seed.slot("seed", required())' : previous.map(p => `V${p}.slot("p${p}", required())`).join(", ");
    const arithmetic = i === 0 ? "31 * (counts.reads++, counts.seedReads++, deps.seed.read()) + 1" :
      `17 * ${i + 1} + ${previous.map(p => `${p + 1} * deps.p${p}.read()`).join(" + ")}`;
    const bump = variant === "wrong" && i === 4 ? " + 1" : "";
    const implementation = variant === "wrong" && i === 4 ? "wrong" : "default";
    await put(directory, `src/f${i}.ts`, `import { defineContract, declareModule, implement } from "@get-modular/assembly";
import type { CapabilitiesOf } from "@get-modular/assembly"; import { required } from "@get-modular/core";
import { counts } from "./metrics.js"; ${extra}\n${imports}
export const V = defineContract<{read(): number}>()({id:"fixture/wide/f${i}/value", revision:1});
export type Contracts = ${contracts}; export interface Caps extends ${ext} {}
export const declaration = declareModule({moduleId:"fixture/wide/f${i}", implementationId:"fixture/wide/f${i}/${implementation}", owner:{authority:"fixture",path:["wide","f${i}"]}, provides:[V.provide()], slots:[${slots}]});
export const entry = implement<Caps>()(declaration, async deps => { counts.factories++; counts.order.push(${i}); const value = ((${arithmetic})${bump}) % 1000003; return { instance:{value}, capabilities:{"fixture/wide/f${i}/value":{read:()=>{counts.reads++; counts.byProvider[${i}]++; return value;}}} }; });`);
  }
  const groups = size / width;
  for (let g = 0; g < groups; g += 1) {
    const indices = Array.from({ length: width }, (_, j) => g * width + j);
    await put(directory, `src/g${g}.ts`, `import { group } from "@get-modular/assembly";
${indices.map(i => `import {entry as e${i}} from "./f${i}.js";`).join("\n")}
export const featureGroup = group("g${g}", [${indices.map(i => `e${i}`).join(",")}]);`);
  }
  await put(directory, "src/root.ts", `import type { Assembly } from "@get-modular/assembly";
${Array.from({length:groups}, (_, g) => `import {featureGroup as g${g}} from "./g${g}.js";`).join("\n")}
${Array.from({length:size}, (_, i) => `import type {Caps as F${i}} from "./f${i}.js";`).join("\n")}
import {entry as last} from "./f${size - 1}.js"; export {seedInput} from "./seed.js"; import {seedInput} from "./seed.js";
export interface HostCapabilities extends ${Array.from({length:size}, (_, i) => `F${i}`).join(", ")} {}
export const modules = [${Array.from({length:groups}, (_, g) => `g${g}`).join(",")}] as const;
export function compose(api: Assembly<HostCapabilities>) { return api.prepare({profileId:"fixture/wide/root", modules, roots:{last}, inputs:{seed:seedInput}}); }`);
  await put(directory, "tsconfig.json", JSON.stringify({ compilerOptions: { target: "ES2024", module: "NodeNext",
    moduleResolution: "NodeNext", strict: true, noEmitOnError: true, skipLibCheck: false, types: [], rootDir: ".", outDir: "out" }, include: ["src/**/*.ts"] }, null, 2));
}

function exchange(type: string, stage: string, kind: string): Promise<void> {
  assert.ok(process.send, "external supervisor required");
  return new Promise((resolve, reject) => {
    if (!process.send) return reject(new Error("supervisor missing"));
    const disconnected = () => reject(new Error("supervisor disconnected"));
    process.once("disconnect", disconnected);
    process.once("message", message => {
      process.off("disconnect", disconnected);
      if (typeof message !== "object" || message === null || !("stage" in message) || message.stage !== stage)
        reject(new Error("invalid supervisor acknowledgement"));
      else resolve();
    });
    process.send({ type, stage, kind });
  });
}

async function runStage(directory: string, stage: string, kind: "compiler" | "runtime", args: string[]): Promise<void> {
  const stdout = await open(join(directory, `${stage}.stdout.log`), "w");
  const stderr = await open(join(directory, `${stage}.stderr.log`), "w");
  try {
    await exchange("begin", stage, kind);
    const result = spawnSync(process.execPath, args, { cwd: directory, stdio: ["ignore", stdout.fd, stderr.fd],
      env: { ...process.env, NODE_PATH: "", NODE_OPTIONS: "", NODE_TEST_CONTEXT: undefined } });
    await exchange("end", stage, kind);
    assert.equal(result.error, undefined, `${stage}: ${result.error?.message}`);
    assert.equal(result.signal, null, stage);
    assert.equal(result.status, 0, `${stage}: see ${directory}/${stage}.stderr.log`);
  } finally { await stdout.close(); await stderr.close(); }
}

async function worker(): Promise<void> {
  assert.ok(process.send, "external supervisor required");
  const directory = process.argv[3];
  assert.ok(directory);
  const mode = process.argv[4];
  assert.ok(mode === "--full" || mode === "--reduced");
  const compiler = await fixtureCompiler("typescript");
  assert.equal(compiler.version, "7.0.2");
  const cases: readonly (readonly [number, number, Variant])[] = mode === "--full" ?
    [[20, 10, "normal"], [20, 10, "wrong"], [20, 10, "missing"], [3000, 100, "normal"]] :
    [[20, 10, "normal"], [20, 10, "wrong"], [20, 10, "missing"]];
  for (const [size, width, variant] of cases) {
    const destination = join(directory, `${size}-${variant}`);
    await mkdir(destination, { recursive: true });
    await copyReadyPackages(destination);
    await generate(destination, size, width, variant);
    await runStage(destination, "compile", "compiler", [compiler.cli, "-p", "tsconfig.json", "--singleThreaded", "--extendedDiagnostics", "--pretty", "false"]);
    await runStage(destination, "runtime", "runtime", [join(here, "measure-wide.verify.ts"), destination, String(size), String(width), variant]);
  }
}

async function supervise(mode: "--full" | "--reduced"): Promise<void> {
  const started = performance.now();
  const directory = await mkdtemp(join(tmpdir(), "gm-wide-"));
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "--worker", directory, mode], { detached: process.platform !== "win32", stdio: ["ignore", "inherit", "inherit", "ipc"] });
  let active: {stage: string; kind: string; started: number} | undefined;
  const stages: {stage: string; kind: string; wallMs: number}[] = [];
  let deadline: NodeJS.Timeout | undefined;
  let failure: string | undefined;
  const kill = (reason: string) => { failure ??= reason; if (child.pid !== undefined) {
    if (process.platform === "win32") {
      const result = spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { timeout: 10000 });
      if (result.error || result.status !== 0) failure += "; taskkill failed";
    } else try { process.kill(-child.pid, "SIGKILL"); } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) failure += "; process-group kill failed";
    }
  } };
  const total = setTimeout(() => kill("aggregate deadline"), aggregateMs);
  child.on("error", error => { failure ??= `worker error: ${error.message}`; });
  child.on("message", (message: unknown) => {
    if (typeof message !== "object" || message === null || !("type" in message) || !("stage" in message) || !("kind" in message) || typeof message.stage !== "string") return kill("invalid stage message");
    if (message.type === "begin" && active === undefined && (message.kind === "compiler" || message.kind === "runtime")) {
      active = {stage: message.stage, kind: message.kind, started: performance.now()};
      deadline = setTimeout(() => kill(`${message.stage} deadline`), message.kind === "compiler" ? compilerMs : runtimeMs);
    } else if (message.type === "end" && active?.stage === message.stage) {
      clearTimeout(deadline); stages.push({stage: active.stage, kind: active.kind, wallMs: performance.now() - active.started}); active = undefined;
    }
    else return kill("out-of-order stage");
    child.send({ stage: message.stage });
  });
  const completion = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(resolve => child.once("close", (code, signal) => resolve({ code, signal })));
  clearTimeout(total); clearTimeout(deadline);
  console.log(JSON.stringify({ directory, completion, failure, stages, wallMs: performance.now() - started,
    capsMs: { compiler: compilerMs, runtime: runtimeMs, aggregate: aggregateMs } }));
  assert.equal(failure, undefined); assert.equal(active, undefined); assert.equal(completion.code, 0); assert.equal(completion.signal, null);
}

if (process.argv[2] === "--help") console.log("Usage: node measure-wide.ts [--help|--reduced]; default runs reduced controls then one 3000-module profile with fixed 180/120/600s caps");
else if (process.argv[2] === "--worker") await worker();
else { assert.ok(process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === "--reduced")); await supervise(process.argv[2] === "--reduced" ? "--reduced" : "--full"); }
