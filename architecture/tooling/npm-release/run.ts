import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFile, copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  archiveHashes, assertArchive, assertQualifiedCi, assertRegistryReceipt, assertRetainedBuildInputs, expectedCiJobNames,
  json, list, manifestFrom, record, repository, requiresRelease, retainedBuildPaths, retainedPackage, retainedSource, text,
  type ReleaseManifest, type ReleasePackage,
} from "./policy.ts";

import { registryArchive, registryIdentity, registryMetadata, registryVersion } from "./registry.ts";
import { assertCurrentArchiveSource, currentArchivesFor, prepareCurrentArchive, qualifyRegistryArchive } from "./current-archives.ts";
import { sourcePackages } from "./source-packages.ts";
import { packArguments } from "./pack-manifest.ts";
import { prepareRetainedCore, type RetainedCoreInput } from "./retained-core.ts";
import { readM3PackageCatalog } from "../../../tests/qualification/support/m3-published-manifest.ts";
import { fileRef, ref, writeJson, type Ref } from "./custody-transport.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export function run(command: string, args: string[], cwd = root, extraEnv: NodeJS.ProcessEnv = {}, timeout = 600000,
  inheritEnvironment = true): string {
  assert.ok(Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 1_800_000, "release.command-timeout");
  return execFileSync(command, args, { cwd, encoding: "utf8", timeout,
    maxBuffer: 20 * 1024 * 1024, env: inheritEnvironment ? { ...process.env, NODE_OPTIONS: "", ...extraEnv } : { ...extraEnv } });
}
interface CompletedCommand {
  readonly id: string; readonly status: number | null; readonly signal: string | null; readonly error: string | null; readonly log: Ref;
}
const commandRecords: { readonly directory: string; readonly command: CompletedCommand }[] = [];
let commandSequence = 0;
/** The existing bounded process owner, with captured stdout and explicit failure-only stderr availability. */
export async function releaseCommand(name: string, executable: string, args: string[], cwd: string,
  env: Record<string, string>, timeout: number, logDirectory = process.env.RELEASE_COMMAND_LOG_DIR,
  inheritEnvironment = true): Promise<string> {
  assert.match(name, /^[a-z0-9][a-z0-9-]{0,127}$/u, "release.command-name");
  const startedAt = new Date().toISOString(); let stdout = "", stderr: string | null = null;
  let status: number | null = 0, signal: string | null = null, failure: unknown;
  try { stdout = run(executable, args, cwd, env, timeout, inheritEnvironment); }
  catch (error) {
    failure = error; const observed = record(error);
    status = typeof observed["status"] === "number" ? observed["status"] : null;
    signal = typeof observed["signal"] === "string" ? observed["signal"] : null;
    const content = (value: unknown): string | null => typeof value === "string" ? value : Buffer.isBuffer(value) ? value.toString("utf8") : null;
    stdout = content(observed["stdout"]) ?? ""; stderr = content(observed["stderr"]);
  }
  const error = failure instanceof Error ? failure.message.slice(0, 4096) : failure === undefined ? null : String(failure).slice(0, 4096);
  if (logDirectory) {
    assert.equal(resolve(logDirectory), logDirectory, "release.command-log-path");
    await mkdir(logDirectory, { recursive: true, mode: 0o700 }); assert.equal(await realpath(logDirectory), logDirectory);
    assert.ok(++commandSequence <= 10_000, "release.command-count-bound");
    const log = await writeJson(logDirectory, `${String(commandSequence).padStart(4, "0")}-${name}.json`, {
      id: name, executable, args, cwd, timeout, inheritEnvironment, startedAt, finishedAt: new Date().toISOString(),
      status, signal, error, stdout, stderr, stderrCapture: "failure-only",
    });
    commandRecords.push({ directory: logDirectory, command: { id: name, status, signal, error, log } });
  }
  if (failure !== undefined) throw failure;
  return stdout;
}
/** ZIP transport uses the adapter's exact environment through the same bounded process owner. */
export function releaseZipCommand(name: string, executable: string, args: string[], cwd: string,
  env: Record<string, string>, timeout: number, logDirectory = process.env.RELEASE_COMMAND_LOG_DIR): Promise<string> {
  return releaseCommand(name, executable, args, cwd, env, timeout, logDirectory, false);
}
/** Ordinary invocation cannot silently ignore custody inputs; custody owners validate their finite fields separately. */
export function releaseMode(env: NodeJS.ProcessEnv): "ordinary" | "custody-rehearse" | "custody-publish" {
  const mode = env.CUSTODY_MODE || "ordinary";
  assert.ok(mode === "ordinary" || mode === "custody-rehearse" || mode === "custody-publish", "release.mode");
  assert.ok(env.GITHUB_EVENT_NAME === "workflow_run" || env.GITHUB_EVENT_NAME === "workflow_dispatch", "release.event");
  if (mode !== "ordinary") assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch", "release.custody-dispatch-only");
  else for (const name of ["CUSTODY_M3_RUN_ID", "CUSTODY_M3_ATTEMPT", "CUSTODY_EVIDENCE_KEY", "CUSTODY_ATTESTATION_SHA256"]) {
    assert.ok(!env[name], "release.ordinary-custody-input");
  }
  return mode;
}
export function installedConsumerReceipt(input: {
  readonly sourceCommit: string; readonly runId: string; readonly attempt: number; readonly manifest: ReleaseManifest;
  readonly originalManifest: Ref; readonly registryManifest: Ref; readonly publisherReceipt: Ref; readonly commands: readonly CompletedCommand[];
}) {
  const manifest = manifestFrom(input.manifest, input.sourceCommit);
  assert.match(input.runId, /^[1-9][0-9]*$/u); assert.ok(Number.isSafeInteger(Number(input.runId)));
  assert.ok(Number.isSafeInteger(input.attempt) && input.attempt > 0);
  const lifecycle = manifest.packages.some(entry => entry.name === "@get-modular/lifecycle-kernel");
  const executable = manifest.packages.some(entry => entry.name === "@get-modular/cli");
  assert.deepEqual(input.commands.map(command => command.id), ["installed-runtime-roots", "installed-package-install",
    ...(lifecycle ? ["installed-lifecycle-types", "installed-lifecycle-runtime"] : []),
    "installed-public-types", "installed-public-runtime", "installed-effect-runtime",
    ...(executable ? ["installed-cli"] : [])], "release.consumer-command-roster");
  for (const command of input.commands) {
    assert.equal(command.status, 0, "release.consumer-command-failed"); assert.equal(command.signal, null); assert.equal(command.error, null); ref(command.log);
  }
  for (const reference of [input.originalManifest, input.registryManifest, input.publisherReceipt]) ref(reference);
  return { kind: "gm-npm-installed-consumer-receipt", schemaVersion: 1, repository, sourceCommit: input.sourceCommit,
    runId: input.runId, attempt: input.attempt, originalManifest: input.originalManifest, registryManifest: input.registryManifest,
    publisherReceipt: input.publisherReceipt, packages: manifest.packages,
    commands: input.commands.map(command => ({ id: command.id, log: command.log })), outcome: "verified" };
}
function git(...args: string[]): string { return run("git", args).trim(); }
function api(endpoint: string): unknown { return json(run("gh", ["api", endpoint])); }
async function output(name: string, value: string): Promise<void> {
  const destination = process.env.GITHUB_OUTPUT;
  assert(destination, "release.output-required");
  await appendFile(destination, `${name}=${value}\n`);
}
function environment(name: string): string {
  const value = process.env[name];
  assert(value, `release.missing-environment:${name}`);
  return value;
}
export async function selectQualifiedCi(source: string, event: Record<string, unknown>) {
  const eventRun = event.workflow_run;
  const runValue = eventRun ?? list(record(api(`repos/${repository}/actions/workflows/ci.yml/runs?head_sha=${source}&branch=main&status=completed&per_page=100`)).workflow_runs)
    .find(value => { const candidate = record(value); return candidate.conclusion === "success" && ["push", "workflow_dispatch"].includes(text(candidate.event)); });
  assert(runValue, "release.no-qualified-ci");
  const observed = record(runValue);
  assert(Number.isSafeInteger(observed.id) && Number.isSafeInteger(observed.run_attempt), "release.ci-run-identity");
  const runId = String(observed.id);
  const attempt = String(observed.run_attempt);
  const freshRun = api(`repos/${repository}/actions/runs/${runId}/attempts/${attempt}`);
  // Bound each response; pagination still collects the complete attempt roster.
  const pages = list(json(run("gh", ["api", "--paginate", "--slurp", `repos/${repository}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=30`])));
  const jobs = pages.flatMap(page => list(record(page).jobs));
  assertQualifiedCi(freshRun, jobs, expectedCiJobNames(await readFile(join(root, ".github/workflows/ci.yml"), "utf8")), source);
  console.log(`CI qualified: ${runId}, attempt ${attempt}, source ${source}, ${jobs.length} successful jobs`);
  return { runId, attempt: Number(attempt), observed: record(freshRun), jobs };
}
export interface RetainedPreparation {
  readonly bytes: Buffer;
  readonly expected: RetainedCoreInput["expected"];
  readonly inventory: RetainedCoreInput["inventory"];
  readonly sourceCommit: string;
}
export async function prepare(destination: string, retained?: RetainedPreparation) {
  await output("ready", "false");
  const source = environment("GITHUB_SHA");
  assert.equal(environment("GITHUB_REPOSITORY"), repository, "release.repository");
  assert.equal(environment("GITHUB_REF"), "refs/heads/main", "release.ref");
  assert.match(source, /^[a-f0-9]{40}$/u);
  assert.equal(git("rev-parse", "HEAD"), source, "release.checkout-source");
  assert.equal(git("status", "--porcelain", "--untracked-files=no"), "", "release.dirty-source");
  const event = record(json(await readFile(environment("GITHUB_EVENT_PATH"), "utf8")));
  const eventName = environment("GITHUB_EVENT_NAME");
  assert(["workflow_run", "workflow_dispatch"].includes(eventName), "release.event");
  const main = text(record(record(api(`repos/${repository}/git/ref/heads/main`)).object).sha);
  // A workflow_run uses today's default-branch SHA, which can differ from its CI subject.
  if (source !== main || (eventName === "workflow_run" && record(event.workflow_run).head_sha !== source)) {
    console.log("Skipped stale source; no artifact or publication was prepared");
    return;
  }
  if (eventName === "workflow_run") assert.equal(record(event.workflow_run).event, "push", "release.upstream-ci-event");
  const ci = await selectQualifiedCi(source, event);
  const { packages, pendingAdmission } = await sourcePackages(root);
  if (pendingAdmission) {
    const message = "@get-modular/effect@0.0.0 is a source candidate; the coordinated version change must merge before publication. No archives or publication were prepared.";
    console.warn(`::warning title=Release admission pending::${message}`);
    if (process.env.GITHUB_STEP_SUMMARY) {
      await appendFile(process.env.GITHUB_STEP_SUMMARY, `### npm release deferred: pending admission\n\n${message}\n`);
    }
    return;
  }
  const registryStates = await Promise.all(packages.map(async item => {
    const [metadata, latest] = await Promise.all([registryMetadata(item.name, item.version), registryVersion(item.name, "latest")]);
    const exact = metadata === undefined ? undefined : text(metadata.version);
    return { metadata, required: requiresRelease(item.version, exact, latest) };
  }));
  if (eventName === "workflow_run" && registryStates.every(state => !state.required)) {
    console.log("Every current public version is already published on latest; manual dispatch remains available for reconciliation");
    return;
  }
  await mkdir(destination, { recursive: false });
  const currentArchives = currentArchivesFor(packages);
  const currentEvidence = `${destination}-current-archive-evidence`;
  if (currentArchives.length > 0) assertCurrentArchiveSource(root, source, packages);
  if (currentArchives.length > 0 || registryStates.some(state => state.metadata !== undefined)) {
    await mkdir(currentEvidence, { recursive: false });
  }
  const candidates = packages.map(item => ({ ...item, retained: retainedPackage(item.name, item.version, item.tree) }));
  if (retained) {
    assert.equal(retained.sourceCommit, source, "release.custody-source");
    const core = packages.find(item => item.name === "@get-modular/core");
    assert.ok(core); assert.equal(core.version, retained.expected.version, "release.custody-version");
    // Only this known generated directory is replaced, after semantic custody
    // admission. The selected Core archive is not built or packed again.
    await rm(join(root, "packages/core/dist"), { recursive: true, force: true });
    await prepareRetainedCore({ bytes: retained.bytes, expected: retained.expected, inventory: retained.inventory,
      distDirectory: join(root, "packages/core/dist"), releaseDirectory: destination,
      source: { retainedCommit: retained.sourceCommit, expectedCommit: source,
        manifest: await readFile(join(root, "packages/core/package.json")),
        catalog: await readM3PackageCatalog(await readFile(join(root, "pnpm-workspace.yaml"))) } });
  }
  if (candidates.some(item => item.retained)) {
    const currentInputs: Record<string, string> = {};
    const qualifiedInputs: Record<string, string> = {};
    for (const path of retainedBuildPaths) {
      currentInputs[path] = git("rev-parse", `HEAD:${path}`);
      qualifiedInputs[path] = git("rev-parse", `${retainedSource}:${path}`);
    }
    const currentPolicy = json(await readFile(join(root, "package.json"), "utf8"));
    const qualifiedPolicy = json(git("show", `${retainedSource}:package.json`));
    const hasReleaseChecks = record(record(currentPolicy).devDependencies)["@agent-teams/release-checks"] !== undefined;
    assertRetainedBuildInputs(currentInputs, qualifiedInputs, currentPolicy, qualifiedPolicy, hasReleaseChecks ? {
      admission: json(await readFile(join(root, "architecture/tooling/npm-release/release-checks-adoption.json"), "utf8")),
      currentWorkspace: await readFile(join(root, "pnpm-workspace.yaml"), "utf8"),
      qualifiedWorkspace: run("git", ["show", `${retainedSource}:pnpm-workspace.yaml`]),
      currentLock: await readFile(join(root, "pnpm-lock.yaml"), "utf8"),
      qualifiedLock: run("git", ["show", `${retainedSource}:pnpm-lock.yaml`]),
    } : undefined);
  }
  if (candidates.some(item => !item.retained)) {
    if (retained) {
      const { buildAssembly } = await import("../build-assembly.ts");
      await buildAssembly();
    } else run("pnpm", ["--pm-on-fail=ignore", "run", "assembly:build"]);
    for (const script of ["resources:build", "conformance:build", "observation:build", "effect:build"]) run("pnpm", ["--pm-on-fail=ignore", "run", script]);
    if (candidates.some(item => item.id === "lifecycle-kernel")) run("pnpm", ["--pm-on-fail=ignore", "run", "lifecycle:build"]);
    if (candidates.some(item => item.id === "cli")) run("pnpm", ["--pm-on-fail=ignore", "run", "cli:build"]);
  }
  const entries: ReleasePackage[] = [];
  for (const [index, item] of candidates.entries()) {
    const file = `get-modular-${item.id}-${item.version}.tgz`;
    if (retained && item.id === "core") {
      assertArchive(retained.expected, await readFile(join(destination, file)));
      console.log(`Custody-selected original Core bytes: ${retained.expected.sha256}`);
    } else if (item.retained) {
      const archive = join(root, "research/releases/observation-0.1.0", file);
      assertArchive(item.retained, await readFile(archive));
      await copyFile(archive, join(destination, file));
      console.log(`Retained qualified bytes: ${item.name}@${item.version}, package tree ${item.tree}`);
    } else {
      run("pnpm", packArguments(join(root, "packages", item.id), destination));
      if (currentArchives.some(pin => pin.name === item.name)) {
        const proof = await prepareCurrentArchive(root, source, packages, item.name, join(destination, file), currentEvidence);
        console.log(JSON.stringify({ package: item.name, source, selected: proof.selected, containerBytesEqual: proof.containerBytesEqual }));
      } else {
        const state = registryStates[index]; assert(state, "release.registry-state");
        if (state.metadata !== undefined) {
          const identity = registryIdentity(item.name, item.version, state.metadata);
          const packedFile = join(destination, file);
          const fresh = await readFile(packedFile);
          await writeFile(join(currentEvidence, `fresh-${file}`), fresh, { flag: "wx" });
          try {
            const original = await registryArchive(identity.url);
            await writeFile(join(currentEvidence, `registry-${file}`), original, { flag: "wx" });
            const selection = qualifyRegistryArchive(item.name, item.version, identity.integrity, fresh, original);
            await writeFile(join(currentEvidence, `${item.id}-selection.json`), JSON.stringify({ source, ...selection.proof }, null, 2) + "\n", { flag: "wx" });
            await writeFile(packedFile, selection.bytes);
          } catch (error) {
            await writeFile(join(currentEvidence, `${item.id}-failure.json`), JSON.stringify({ source, package: item.name,
              version: item.version, fresh: archiveHashes(fresh), identity, error: String(error) }, null, 2) + "\n", { flag: "wx" });
            throw error;
          }
        }
      }
    }
    entries.push({ name: item.name, version: item.version, file, ...archiveHashes(await readFile(join(destination, file))) });
  }
  const manifest = manifestFrom({ schemaVersion: 1, repository, source, packages: entries }, source);
  await writeFile(join(destination, "release.json"), `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  // A rehearsal prepares bytes only. The separate remote read-back barrier
  // controls custody publication readiness; ordinary mode keeps its behavior.
  await output("ready", retained ? "false" : "true");
  return { source, ci, manifest };
}
async function verify(original: string, registry: string, evidenceDirectory: string): Promise<void> {
  const source = environment("GITHUB_SHA");
  const originalManifest = await readFile(join(original, "release.json")), registryManifest = await readFile(join(registry, "release.json"));
  const publisherReceipt = await readFile(join(registry, "receipt.json"));
  const manifest = manifestFrom(json(originalManifest.toString("utf8")), source);
  assert.deepEqual(manifestFrom(json(registryManifest.toString("utf8")), source), manifest, "release.registry-manifest");
  assertRegistryReceipt(json(publisherReceipt.toString("utf8")), manifest, environment("GITHUB_RUN_ID"));
  for (const entry of manifest.packages) {
    assertArchive(entry, await readFile(join(original, entry.file)));
    assertArchive(entry, await readFile(join(registry, entry.file)));
    const id = entry.name.slice("@get-modular/".length);
    const sourceManifest = record(json(await readFile(join(root, "packages", id, "package.json"), "utf8")));
    assert.equal(sourceManifest.version, entry.version, "release.registry-version");
  }
  await mkdir(evidenceDirectory, { recursive: false, mode: 0o700 });
  for (const [name, bytes] of [["original-release.json", originalManifest], ["registry-release.json", registryManifest],
    ["publisher-receipt.json", publisherReceipt]] as const) await writeFile(join(evidenceDirectory, name), bytes, { flag: "wx", mode: 0o600 });
  const commandStart = commandRecords.length;
  const consumerCommand = (name: string, executable: string, args: string[], cwd = root, env: Record<string, string> = {}) =>
    releaseCommand(name, executable, args, cwd, env, 600_000, evidenceDirectory);
  // This existing independent fixture checks actual installed exports, Core compilation,
  // Assembly behavior, scoped cleanup, Conformance isolation, Observation delivery and leaks,
  // plus the portable cohort scenario over the same installed archives.
  console.log(await consumerCommand("installed-runtime-roots", process.execPath, ["--test", "--test-name-pattern=disposable installed public roots", "tests/node-runtime-compatibility.test.mjs"], root,
    { GET_MODULAR_COMPAT_ARCHIVE_DIR: registry }));
  const consumer = await mkdtemp(join(tmpdir(), "get-modular-registry-types-"));
  try {
    const effectPeerPath = join(root, "node_modules/effect");
    const peer = record(json(await readFile(join(effectPeerPath, "package.json"), "utf8")));
    assert.equal(peer.version, "4.2.2", "release.effect-peer-version");
    for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      assert.deepEqual(peer[field] ?? {}, {}, "release.effect-peer-closure");
    }
    const cli = manifest.packages.some(entry => entry.name === "@get-modular/cli");
    const runtimeDependencies: Record<string, string> = { effect: pathToFileURL(effectPeerPath).href };
    // The installed consumer installs offline; the admitted executable's catalog
    // dependencies come from the same checkout root as the Effect peer.
    if (cli) for (const name of ["semver", "typescript"]) {
      const dependencyPath = join(root, "node_modules", name);
      const dependency = record(json(await readFile(join(dependencyPath, "package.json"), "utf8")));
      assert.match(text(dependency.version), /^\d+\.\d+\.\d+$/u, "release.cli-dependency-version");
      runtimeDependencies[name] = pathToFileURL(dependencyPath).href;
    }
    await writeFile(join(consumer, "package.json"), JSON.stringify({ name: "registry-type-consumer", private: true, type: "module",
      dependencies: { ...Object.fromEntries(manifest.packages.map(entry => [entry.name, `file:${join(registry, entry.file)}`])),
        ...runtimeDependencies } }));
    await consumerCommand("installed-package-install", "npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--package-lock=false"], consumer,
      { npm_config_cache: join(consumer, "cache"), npm_config_engine_strict: "true" });
    await copyFile(join(root, "tests/npm-release-consumer.ts"), join(consumer, "consumer.ts"));
    // The fixture typechecks against this package's built public carrier in its own
    // boundary; the isolated consumer must resolve the downloaded package root.
    const effectFixture = await readFile(join(root, "packages/effect/tests/installed-release.ts"), "utf8");
    const localCarrier = 'from "../dist/index.js"';
    assert.equal(effectFixture.split(localCarrier).length, 2, "release.effect-fixture-carrier");
    await writeFile(join(consumer, "effect-consumer.ts"), effectFixture.replace(localCarrier, 'from "@get-modular/effect"'));
    if (manifest.packages.some(entry => entry.name === "@get-modular/lifecycle-kernel")) {
      const lifecycleFixture = await readFile(join(root, "packages/lifecycle-kernel/tests/installed-release.ts"), "utf8");
      assert.equal(lifecycleFixture.split(localCarrier).length, 2, "release.lifecycle-fixture-carrier");
      await writeFile(join(consumer, "lifecycle-consumer.ts"), lifecycleFixture.replace(localCarrier, 'from "@get-modular/lifecycle-kernel"'));
      await consumerCommand("installed-lifecycle-types", process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "--strict", "--skipLibCheck", "false",
        "--target", "ES2024", "--module", "NodeNext", "--moduleResolution", "NodeNext", "--noEmit", "lifecycle-consumer.ts"], consumer);
      await consumerCommand("installed-lifecycle-runtime", process.execPath, ["lifecycle-consumer.ts"], consumer);
    }
    await consumerCommand("installed-public-types", process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "--strict", "--noUncheckedIndexedAccess", "--exactOptionalPropertyTypes", "--skipLibCheck", "false",
      "--target", "ES2024", "--lib", "ES2024,DOM,ESNext.Disposable,ESNext.Promise", "--module", "NodeNext", "--moduleResolution", "NodeNext", "--noEmit", "consumer.ts", "effect-consumer.ts"], consumer);
    await consumerCommand("installed-public-runtime", process.execPath, ["consumer.ts"], consumer);
    await consumerCommand("installed-effect-runtime", process.execPath, ["effect-consumer.ts"], consumer);
    if (cli) await consumerCommand("installed-cli", join(consumer, "node_modules/.bin/gm"), ["--help"], consumer);
    const commands = commandRecords.slice(commandStart).filter(row => row.directory === evidenceDirectory).map(row => row.command);
    for (const command of commands) assert.deepEqual(await fileRef(evidenceDirectory, command.log.path), command.log, "release.consumer-log-changed");
    const receipt = await writeJson(evidenceDirectory, "consumer-receipt.json", installedConsumerReceipt({
      sourceCommit: source, runId: environment("GITHUB_RUN_ID"), attempt: Number(environment("GITHUB_RUN_ATTEMPT")), manifest,
      originalManifest: await fileRef(evidenceDirectory, "original-release.json"), registryManifest: await fileRef(evidenceDirectory, "registry-release.json"),
      publisherReceipt: await fileRef(evidenceDirectory, "publisher-receipt.json"), commands,
    }));
    await output("consumer_receipt_sha256", receipt.sha256);
    console.log("Downloaded registry archives: installed consumer runtime and strict public types passed");
  } finally { await rm(consumer, { recursive: true, force: true }); }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [command, first, second, third, ...extra] = process.argv.slice(2);
  assert.equal(extra.length, 0, "release.command-arguments");
  if (command === "prepare" && first && !second && !third) {
    assert.equal(releaseMode(process.env), "ordinary"); await prepare(resolve(first));
  } else if (command === "verify" && first && second) await verify(resolve(first), resolve(second), resolve(third ?? `${second}-consumer-evidence`));
  else if (command === "custody" && first && !second && !third) {
    assert.notEqual(releaseMode(process.env), "ordinary");
    const { runCustody } = await import("./custody-run.ts");
    await runCustody(resolve(first), { command: releaseCommand, zipCommand: releaseZipCommand, prepare, selectQualifiedCi });
  } else if (command === "custody-retain" && first && second && !third) {
    assert.equal(releaseMode(process.env), "custody-rehearse");
    const { retainCustody } = await import("./custody-run.ts");
    await retainCustody(resolve(first), resolve(second), { command: releaseCommand, zipCommand: releaseZipCommand, selectQualifiedCi });
  } else throw new Error("Usage: node architecture/tooling/npm-release/run.ts prepare OUTPUT | verify ORIGINAL REGISTRY [EVIDENCE] | custody OUTPUT | custody-retain ASSETS READBACK");
}
