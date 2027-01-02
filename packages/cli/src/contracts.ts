export type Command = "doctor" | "check" | "explain" | "help" | "init" | "add" | "migrate";
export type Status = "usage" | "incomplete" | "failed" | "ok";
export type CheckStatus = Exclude<Status, "usage">;

export interface SharedIdentity {
  readonly package: string;
  readonly importers: readonly [string, string];
}

const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/iu;

export function isPackageName(value: unknown): value is string {
  return typeof value === "string" && packageName.test(value);
}

export type JsonValue =
  | null | boolean | number | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export interface Issue {
  readonly code: string;
  readonly path?: string;
  readonly subject?: string;
  readonly details?: Readonly<Record<string, JsonValue>>;
}

export interface Finding {
  readonly status: "incomplete" | "failed";
  readonly issue: Issue;
}

export interface Observation {
  readonly checks: readonly string[];
  readonly findings: readonly Finding[];
  readonly data?: JsonValue;
}

export interface InspectionObservation extends Observation {
  readonly inspection?: { readonly installation: CheckStatus; readonly cms: CheckStatus | "not-requested" };
}

export interface Report {
  readonly version: 1;
  readonly command: Command | null;
  readonly status: Status;
  readonly checks: readonly string[];
  readonly issues: readonly Issue[];
  readonly data?: JsonValue;
}

export interface SourceFile {
  readonly relativePath: string;
  readonly text: string;
}

export interface Edit {
  readonly path: string;
  readonly before: string | null;
  readonly after: string;
}

export interface EditDiagnostic {
  readonly code: string;
  readonly path: string;
  /** Zero-based UTF-16 offsets in the original source, with an exclusive end. */
  readonly start: number;
  readonly end: number;
}

export interface EditResult {
  readonly complete: boolean;
  readonly edits: readonly Edit[];
  readonly diagnostics: readonly EditDiagnostic[];
}

function compare(first: string, second: string): number {
  return first < second ? -1 : first > second ? 1 : 0;
}

export function statusFor(observation: Observation): CheckStatus {
  if (observation.findings.some(finding => finding.status === "incomplete")) {return "incomplete";}
  return observation.findings.length > 0 ? "failed" : "ok";
}

export function reportFor(command: Command, observation: Observation): Report {
  const issues = observation.findings.map(finding => finding.issue).toSorted((first, second) =>
    compare(first.code, second.code)
    || compare(first.path ?? "", second.path ?? "")
    || compare(first.subject ?? "", second.subject ?? ""));
  return {
    version: 1, command, status: statusFor(observation), checks: observation.checks, issues,
    ...(observation.data === undefined ? {} : { data: observation.data }),
  };
}
