import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { retainSdkGrowthFailure } from "./sdk-growth-failure-retention.ts";

const execute = promisify(execFile);
function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return value as Record<string, unknown>;
}

// Keep the existing admission transport and its original ExecFileException.
// This private native-carrier test boundary retains its 120 s / 8 MB bounds.
async function runPublicApiCheck(root: string, cli: string, environment?: NodeJS.ProcessEnv): Promise<Record<string, unknown>> {
  let result: unknown;
  try {
    result = { ...await execute(process.execPath, [cli, "check", "package.public-api-compatibility", "--consumer", root, "--format", "json"],
      { cwd: root, timeout: 120_000, maxBuffer: 8_000_000,
        ...(environment === undefined ? {} : { env: environment }) }), code: 0 };
  } catch (error) { result = error; }
  return record(result);
}

/** The legacy synthetic input is an active refusal, never a native predecessor. */
export async function assertLegacyProvenanceRefusal(
  root: string,
  cli: string,
  foundationVersion: string,
  checkoutRoot: string,
): Promise<void> {
  const failure = await runPublicApiCheck(root, cli);
  try {
    assert.equal(failure.code, 3, String(failure.stdout) + String.fromCharCode(10) + String(failure.stderr));
    assert.equal(failure.signal, null);
    assert.equal(failure.killed, false);
    assert.equal(typeof failure.stdout, "string");
    assert.deepEqual(JSON.parse(failure.stdout as string), {
      reportSchemaVersion: 1, foundationVersion, coverage: "selected", outcome: "failed",
      summary: { errors: 0, warnings: 0, infos: 0 }, capabilities: [{
        capabilityId: "package.public-api-compatibility", capabilityConfigSchemaVersion: 2, diagnostics: [], outcome: "failed",
        problem: { code: "UNEXPECTED_FAILURE", message: "An unexpected failure occurred.",
          phase: "public-api-compatibility-execution", retryable: false },
        summary: { errors: 0, warnings: 0, infos: 0 },
      }],
    });
    await assert.rejects(readFile(join(root, "reports/sdk.json")), (error: unknown) => record(error).code === "ENOENT");
  } catch (error) {
    let checkoutSha: string | undefined;
    try {
      const { stdout } = await execute("git", ["rev-parse", "HEAD"], {
        cwd: checkoutRoot,
        timeout: 5_000,
        maxBuffer: 1024,
      });
      if (stdout.trim() === process.env.SDK_GROWTH_CHECKOUT_SHA) checkoutSha = stdout.trim();
    } catch { /* Missing checkout identity suppresses the optional artifact. */ }
    await retainSdkGrowthFailure(failure, {
      artifact: process.env.SDK_GROWTH_FAILURE_ARTIFACT,
      directory: process.env.RUNNER_TEMP,
      checkoutSha,
      producerVersion: foundationVersion,
    });
    throw error;
  }
}

/** Exercise the installed Windows producer and the real retained carrier.
 * A different failure or a timeout is a failed control, never a legacy refusal. */
export async function assertWindowsInstalledLaunchRetention(
  root: string,
  cli: string,
  foundationVersion: string,
  consumerCheckoutSha: string,
): Promise<"passed" | "not-applicable"> {
  if (process.platform !== "win32") return "not-applicable";
  assert.match(consumerCheckoutSha, /^[a-f0-9]{40}$/u);
  // Compare the retained producer with the checked cohort, never with itself.
  // Deferred loading preserves the entrypoint's earlier compiler-floor refusal.
  const { parse } = await import("yaml");
  const profile = record(parse(await readFile(new URL("../../architecture/sdk-growth/profile.yaml", import.meta.url), "utf8")));
  const expectedProducer = record(profile.foundation);
  assert.deepEqual(Object.keys(expectedProducer).toSorted(), ["integrity", "package", "version"]);
  assert.equal(expectedProducer.package, "@agent-teams/engineering-foundation");
  assert.equal(expectedProducer.version, foundationVersion);
  assert.equal(typeof expectedProducer.integrity, "string");
  assert.match(expectedProducer.integrity as string, /^sha512-[A-Za-z0-9+/]{86}==$/u);
  const originalSdkReport = await readFile(join(root, "reports/sdk.json"));
  const temporary = await mkdtemp(join(tmpdir(), "gm-sdk-growth-installed-launch-"));
  try {
    const directory = await realpath(temporary);
    const emptyPath = join(directory, "empty-path");
    await mkdir(emptyPath);
    // Windows aliases are case insensitive; retain exactly one PATH entry.
    // Absolute Node and PowerShell paths and SystemRoot keep their real values.
    const environment: NodeJS.ProcessEnv = {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== "path")),
      PATH: emptyPath,
    };
    const failure = await runPublicApiCheck(root, cli, environment);
    const message = "The process could not be started. [windows-launch=ENOENT;wrapper-phase=managed-command;launch-status=command-rejected]";
    assert.equal(failure.code, 3, String(failure.stdout) + String.fromCharCode(10) + String(failure.stderr));
    assert.equal(failure.signal, null);
    assert.equal(failure.killed, false);
    assert.equal(typeof failure.stdout, "string");
    assert.deepEqual(JSON.parse(failure.stdout as string), {
      reportSchemaVersion: 1, foundationVersion, coverage: "selected", outcome: "failed",
      summary: { errors: 0, warnings: 0, infos: 0 }, capabilities: [{
        capabilityId: "package.public-api-compatibility", capabilityConfigSchemaVersion: 2, diagnostics: [], outcome: "failed",
        problem: { code: "UNEXPECTED_PROCESS_FAILURE", message,
          phase: "public-api-compatibility-execution", retryable: false },
        summary: { errors: 0, warnings: 0, infos: 0 },
      }],
    });
    const artifact = join(directory, "sdk-growth-failure.json");
    await retainSdkGrowthFailure(failure, {
      artifact, directory, checkoutSha: consumerCheckoutSha, producerVersion: foundationVersion,
    });
    const retained = record(JSON.parse(await readFile(artifact, "utf8")));
    assert.deepEqual(retained, {
      checkoutSha: consumerCheckoutSha, nodeVersion: process.version, capabilityId: "package.public-api-compatibility",
      producer: expectedProducer,
      exit: 3, transportStatus: "exit", reportStatus: "selected",
      publicCapability: { outcome: "failed", code: "UNEXPECTED_PROCESS_FAILURE", retryable: false, message },
    });
    assert.deepEqual(await readFile(join(root, "reports/sdk.json")), originalSdkReport,
      "the controlled launch failure must preserve the earlier SDK report bytes");
    return "passed";
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

/** Observe a distinct real empty synthetic package with the installed native
 * extractor. Restore exact candidate bytes even if extraction rejects. */
export async function extractNativeSyntheticPredecessor(root: string, observe: () => Promise<unknown>, extractorVersion: string): Promise<Record<string, unknown>> {
  const manifestPath = join(root, "packages/sdk/package.json");
  const declarationPath = join(root, "packages/sdk/dist/index.d.ts");
  const runtimePath = join(root, "packages/sdk/dist/index.js");
  const manifestBytes = await readFile(manifestPath);
  const declaration = await readFile(declarationPath);
  const runtime = await readFile(runtimePath);
  try {
    const manifest = record(JSON.parse(manifestBytes.toString("utf8")));
    assert.equal(manifest.version, "0.2.0");
    await writeFile(manifestPath, `${JSON.stringify({ ...manifest, version: "0.1.0" }, null, 2)}\n`);
    await writeFile(declarationPath, "export {};\n");
    await writeFile(runtimePath, "export {};\n");
    const snapshot = record(await observe());
    assert.equal(snapshot.schemaVersion, 1);
    assert.equal(snapshot.packageName, manifest.name);
    assert.equal(snapshot.packageVersion, "0.1.0");
    assert.equal(snapshot.extractorVersion, extractorVersion);
    assert.deepEqual(snapshot.entrypoints, [{ exportPath: ".", items: [] }]);
    return snapshot;
  } finally {
    await writeFile(manifestPath, manifestBytes);
    await writeFile(declarationPath, declaration);
    await writeFile(runtimePath, runtime);
  }
}
