import { lstat, open, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import { isSupportedToolingNodeVersion } from "../../architecture/checks/node-version.mjs";

const capabilityId = "package.public-api-compatibility";
const limit = 32 * 1024;
const producer = {
  package: "@agent-teams/engineering-foundation", version: "4.2.5",
  integrity: "sha512-uWzNwvVOwEZS89h9RfvdeBV+di0T4uCS+I2q7BD11nRr4woApK3563xUIRfgTrYNgW+zaguZuHGqcOLkEfFxHw==",
};
// Whole-message privacy admission for passive evidence, never a parsed API or
// a success condition. The seven status spellings are reviewed in EF #534;
// the installed Windows admission control separately verifies real emission.
const launchCodes = ["unknown", "EACCES", "EBUSY", "E2BIG", "EINVAL", "EMFILE", "ENFILE",
  "ENOENT", "ENOTDIR", "EISDIR", "ENOEXEC", "EPERM", "EIO", "UNKNOWN"];
const launchPhases = ["unreported", "helper-source-read", "helper-compile", "helper-load",
  "bootstrap-request", "managed-run", "managed-command"];
const launchStatuses = ["", "invalid-input", "native-acquisition-failed", "command-rejected",
  "marker-invalid", "marker-read-failed", "wrapper-exited-unconfirmed", "confirmation-timed-out"];
const safeLaunchMessages = new Set([
  "An unexpected process failure occurred.",
  "The process could not be started.",
  ...launchCodes.flatMap(code => launchPhases.flatMap(phase => launchStatuses.map(status =>
    `The process could not be started. [windows-launch=${code};wrapper-phase=${phase}`
    + (status === "" ? "" : `;launch-status=${status}`) + "]"))),
]);
interface Destination {
  readonly artifact: string | undefined;
  readonly directory: string | undefined;
  readonly checkoutSha: string | undefined;
  readonly producerVersion: string;
}
// Only own data properties: process observations must never execute a getter.
function own(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && "value" in descriptor ? descriptor.value : undefined;
}
function numericExit(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}
interface PublicSelection {
  readonly reportStatus: "missing" | "oversized" | "malformed" | "selected";
  readonly publicCapability?: {
    readonly outcome?: "passed" | "violations" | "invalid-input" | "failed";
    readonly code?: "UNEXPECTED_PROCESS_FAILURE" | "SDK_GROWTH_EVIDENCE_INCOMPLETE";
    readonly retryable: boolean;
    readonly message?: string;
  };
}
function admittedLaunchMessage(report: unknown, row: unknown, problem: unknown): string | undefined {
  const message = own(problem, "message");
  if (own(report, "foundationVersion") !== producer.version || own(report, "coverage") !== "selected"
    || own(report, "outcome") !== "failed" || own(row, "capabilityConfigSchemaVersion") !== 2
    || own(row, "outcome") !== "failed" || own(problem, "code") !== "UNEXPECTED_PROCESS_FAILURE"
    || own(problem, "phase") !== "public-api-compatibility-execution" || own(problem, "retryable") !== false
    || typeof message !== "string" || !safeLaunchMessages.has(message)) return undefined;
  return message;
}
function publicSelection(stdout: unknown): PublicSelection {
  if (typeof stdout !== "string" || stdout.length === 0) return { reportStatus: "missing" };
  if (stdout.length > limit || Buffer.byteLength(stdout, "utf8") > limit) return { reportStatus: "oversized" };
  try {
    const report: unknown = JSON.parse(stdout);
    const rows = own(report, "capabilities");
    if (own(report, "reportSchemaVersion") !== 1 || !Array.isArray(rows) || rows.length !== 1
      || own(rows[0], "capabilityId") !== capabilityId) return { reportStatus: "malformed" };
    const problem = own(rows[0], "problem");
    if (typeof problem !== "object" || problem === null || Array.isArray(problem)) return { reportStatus: "malformed" };
    const code = own(problem, "code"), retryable = own(problem, "retryable");
    const outcome = own(rows[0], "outcome");
    if (typeof code !== "string" || typeof retryable !== "boolean"
      || (outcome !== undefined && typeof outcome !== "string")) {
      return { reportStatus: "malformed" };
    }
    const message = admittedLaunchMessage(report, rows[0], problem);
    return {
      reportStatus: "selected",
      publicCapability: {
        ...(outcome === "passed" || outcome === "violations" || outcome === "invalid-input" || outcome === "failed" ? { outcome } : {}),
        ...(code === "UNEXPECTED_PROCESS_FAILURE" || code === "SDK_GROWTH_EVIDENCE_INCOMPLETE" ? { code } : {}),
        retryable,
        ...(message === undefined ? {} : { message }),
      },
    };
  } catch { return { reportStatus: "malformed" }; }
}

/** Best-effort evidence only. The caller keeps its original assertion and cleanup. */
export async function retainSdkGrowthFailure(result: unknown, destination: Destination): Promise<void> {
  if (!destination.artifact) return;
  try {
    const exit = own(result, "code") ?? own(result, "status");
    if (exit === 2) return;
    const { artifact, directory, checkoutSha, producerVersion } = destination;
    if (!directory || !isAbsolute(directory) || !isAbsolute(artifact)
      || relative(resolve(directory), dirname(resolve(artifact))) !== ""
      || basename(artifact) !== "sdk-growth-failure.json"
      || !checkoutSha || !/^[a-f0-9]{40}$/u.test(checkoutSha) || producerVersion !== producer.version
      || !/^v(?:24|26)\.[0-9]{1,3}\.[0-9]{1,3}$/u.test(process.version)
      || !isSupportedToolingNodeVersion(process.version)) throw new Error();
    if (!(await lstat(directory)).isDirectory()
      || relative(await realpath(directory), resolve(directory)) !== "") throw new Error();
    const signal = own(result, "signal");
    // These classify observations, not causes. A termination request proves no timeout.
    const transportStatus = exit === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ? "buffer-limit"
      : typeof signal === "string" && signal.length > 0 ? "signal"
      : numericExit(exit) ? "exit"
      : own(result, "killed") === true ? "killed" : "unavailable";
    const selected = transportStatus === "exit" ? publicSelection(own(result, "stdout")) : undefined;
    const bytes = JSON.stringify({
      checkoutSha, nodeVersion: process.version, capabilityId, producer,
      ...(numericExit(exit) ? { exit } : {}), transportStatus,
      ...(selected?.publicCapability?.message === undefined ? { messageOmission: "producer-safety-not-admitted" } : {}),
      ...(selected ?? { reportStatus: "unavailable" }),
    }) + "\n";
    if (Buffer.byteLength(bytes, "utf8") > limit) throw new Error();
    const file = await open(resolve(artifact), "wx", 0o600);
    try {
      if (!(await file.stat()).isFile()) throw new Error();
      await file.writeFile(bytes, "utf8");
    } finally { await file.close(); }
  } catch { process.stderr.write("sdk-growth-retention-failed\n"); }
}
