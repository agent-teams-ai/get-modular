import { createHash } from "node:crypto";
import { lstat, realpath, readdir, readFile, rm } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  core, cleanProductionAfterFailure, generateCore, runTypeScript, verifyCoreInputs,
} from "./generate-core.ts";
import type { GeneratedCore, GenerationOptions, Stage0Handoff, Stage0HandoffFile } from "./generate-core.ts";

const sha256 = (value: Uint8Array | string): string =>
  createHash("sha256").update(value).digest("hex");

async function observedStage0HandoffFiles(repository: string): Promise<Stage0HandoffFile[]> {
  const files: Stage0HandoffFile[] = [];
  let totalBytes = 0;
  async function visit(path: string): Promise<void> {
    const absolute = join(repository, path);
    const info = await lstat(absolute);
    if (info.isDirectory()) {
      for (const name of (await readdir(absolute)).sort()) await visit(`${path}/${name}`);
      return;
    }
    if (!info.isFile() || info.isSymbolicLink()) throw new Error("build.handoff-unsupported-output");
    if (!Number.isSafeInteger(info.size) || info.size < 0 || files.length >= 10000
      || totalBytes + info.size > 128 * 1024 * 1024) {
      throw new Error("build.handoff-output-limit");
    }
    const bytes = await readFile(absolute);
    if (bytes.length !== info.size) throw new Error("build.handoff-output-changed");
    totalBytes += bytes.length;
    files.push({ path, bytes: bytes.length, mode: info.mode & 0o777, sha256: sha256(bytes) });
  }
  await visit("packages/core/dist-stage0");
  await visit("packages/core/src/composition/generated/stage1.ts");
  files.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  return files;
}

function assertHandoffShape(value: Stage0Handoff): void {
  if (value === null || typeof value !== "object" || value.schemaVersion !== 1
    || !/^[a-f0-9]{64}$/u.test(value.inputSha256)
    || !/^[a-f0-9]{64}$/u.test(value.sha256)
    || !Array.isArray(value.files) || value.files.length < 2 || value.files.length > 10000) {
    throw new Error("build.handoff-invalid");
  }
  if (value.files.some(file => file === null || typeof file !== "object")) {
    throw new Error("build.handoff-file-invalid");
  }
  const paths = value.files.map(file => file.path);
  if (paths.some(path => typeof path !== "string" || isAbsolute(path)
    || /[\\\\\\0\\r\\n]/u.test(path)
    || path.split("/").some(part => part === "" || part === "." || part === ".."))) {
    throw new Error("build.handoff-path-unsafe");
  }
  if (new Set(paths).size !== paths.length
    || JSON.stringify(paths) !== JSON.stringify([...paths].sort())
    || !paths.includes("packages/core/src/composition/generated/stage1.ts")
    || paths.some(path => path !== "packages/core/src/composition/generated/stage1.ts"
      && !path.startsWith("packages/core/dist-stage0/"))) {
    throw new Error("build.handoff-paths-invalid");
  }
  let totalBytes = 0;
  for (const file of value.files) {
    if (!Number.isSafeInteger(file.bytes) || file.bytes < 0
      || !Number.isSafeInteger(file.mode) || file.mode < 0 || file.mode > 0o777
      || !/^[a-f0-9]{64}$/u.test(file.sha256)) {
      throw new Error("build.handoff-file-invalid");
    }
    totalBytes += file.bytes;
    if (totalBytes > 128 * 1024 * 1024) throw new Error("build.handoff-output-limit");
  }
  const payload = { schemaVersion: value.schemaVersion, inputSha256: value.inputSha256, files: value.files };
  if (sha256(JSON.stringify(payload)) !== value.sha256) throw new Error("build.handoff-manifest-changed");
}

export async function verifyStage0HandoffAt(repository: string, value: Stage0Handoff): Promise<void> {
  assertHandoffShape(value);
  const actual = await observedStage0HandoffFiles(repository);
  if (JSON.stringify(actual) !== JSON.stringify(value.files)) {
    throw new Error("build.handoff-output-changed");
  }
}

async function clearStage1Outputs(): Promise<void> {
  for (const directory of ["dist", "dist-test", "dist-seed", "dist-qualification"]) {
    await rm(join(core, directory), { recursive: true, force: true });
  }
}

/**
 * Compile stage1 only from an independently verified current stage0 handoff.
 * This is a private build seam; ordinary package entrypoints remain unchanged.
 */
export async function buildCoreFromHandoff(
  handoff: Stage0Handoff,
  verifyInputs: () => Promise<void> = () => verifyCoreInputs(handoff.inputSha256),
): Promise<void> {
  try {
    await clearStage1Outputs();
    await verifyInputs();
    await verifyStage0HandoffAt(join(core, "../.."), handoff);
    for (const configuration of ["tsconfig.json", "tsconfig.test.json", "tsconfig.seed.json"]) {
      await verifyInputs();
      await verifyStage0HandoffAt(join(core, "../.."), handoff);
      runTypeScript(configuration);
      await verifyInputs();
      await verifyStage0HandoffAt(join(core, "../.."), handoff);
    }
  } catch (error) {
    try {
      await clearStage1Outputs();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "build.stage1-cleanup-failed", { cause: error });
    }
    throw error;
  }
}

export async function buildCore({ snapshot }: GenerationOptions = {}): Promise<GeneratedCore> {
  // Generation owns initial cleanup and rejects indexed generated source first.
  const capability = await generateCore({ snapshot });
  try {
    await buildCoreFromHandoff(capability.handoff, capability.verifyInputs);
    return capability;
  } catch (error) {
    return cleanProductionAfterFailure(error);
  }
}

if (process.argv[1]
  && await realpath(resolve(process.argv[1])) === await realpath(fileURLToPath(import.meta.url))) {
  if (process.argv.length !== 2) throw new Error("build.unsupported-options");
  await buildCore();
}
