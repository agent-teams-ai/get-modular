// Public programmatic surface of the CLI: contract constants and the diagnostic catalog.
export { DIAGNOSTIC_CODES, DIAGNOSTIC_FAMILIES, type DiagnosticFamily } from "./catalog.js";
export type { Command, Issue, JsonValue, Report, Status } from "./contracts.js";

export const REPORT_VERSION = 1 as const;

export const EXIT_CODES = Object.freeze({ ok: 0, failed: 1, incomplete: 2, usage: 64 });
