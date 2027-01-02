import type { Edit, Observation } from "../../contracts.js";
import { STARTER_FILES } from "../../starter-files.js";
import { CreateRefusal, planCreates } from "./create-files.js";
import { applyStarterCreates } from "./edit-files.js";

export const initUsage = "Usage: gm init <directory> [--write] [--json] [--help]";
export const initDescription = "init    Preview or create a TypeScript starter.";

export interface InitRequest {
  readonly kind: "init";
  readonly directory: string;
  readonly write: boolean;
}

type InitParseResult = InitRequest
  | { readonly kind: "usage"; readonly command: "init"; readonly code: string }
  | { readonly kind: "help" };

const initUsageError = (code: string): InitParseResult => ({ kind: "usage", command: "init", code });

export function parseInit(args: readonly string[]): InitParseResult {
  const flags = new Set<string>();
  let directory: string | undefined;
  for (const arg of args) {
    if (arg.startsWith("-")) {
      if (arg !== "--write" && arg !== "--help" && arg !== "--json") {
        return initUsageError("usage.unsupported-option");
      }
      if (flags.has(arg)) {
        return initUsageError("usage.duplicate-option");
      }
      flags.add(arg);
    } else {
      if (directory !== undefined || arg.trim() === "") {
        return initUsageError("usage.init-directory-required");
      }
      directory = arg;
    }
  }
  if (flags.has("--help")) {
    return { kind: "help" };
  }
  if (directory === undefined) {
    return initUsageError("usage.init-directory-required");
  }
  return { kind: "init", directory, write: flags.has("--write") };
}

// The bundled starter bytes are the exact roster init writes.
export function loadStarter(): Promise<readonly Edit[]> {
  return Promise.resolve(STARTER_FILES.map(([path, after]) => ({
    path: path === "package.json.fixture" ? "package.json" : path, before: null, after,
  })));
}

type InitData =
  | { readonly state: "preview" | "created"; readonly edits: readonly Edit[] }
  | {
    readonly state: "existing";
    readonly files: readonly { readonly path: string; readonly state: string }[];
    readonly preserved: readonly string[];
    readonly edits: readonly [];
  };

type InitObservation = Observation & { readonly data?: InitData };

export function formatInit(result: InitObservation): string {
  const lines: string[] = [];
  for (const { issue } of result.findings) {
    lines.push(issue.path !== undefined ? issue.code + " " + issue.path : issue.code);
  }
  const data = result.data;
  if (data === undefined) {
    return lines.join("\n") + "\n";
  }
  if (data.state === "existing") {
    lines.push("Existing directory kept.");
    for (const file of data.files) {
      lines.push(file.state + " " + file.path);
    }
    for (const path of data.preserved) {
      lines.push("preserved " + path);
    }
  } else {
    lines.push(data.state === "created" ? "Starter created." : "Starter plan. Apply with --write.");
    for (const edit of data.edits) {
      lines.push("create " + edit.path);
    }
  }
  return lines.join("\n") + "\n";
}

export async function initStarter(target: string, write: boolean): Promise<InitObservation> {
  const checks: string[] = [];
  try {
    const expected = await loadStarter();
    checks.push("starter-source");
    const plan = await planCreates(target, expected);
    checks.push("destination");
    if (plan.destination.names.length > 0) {
      const unchanged = plan.files.every(file => file.state === "unchanged");
      return {
        checks,
        findings: unchanged ? [] : [{ status: "incomplete", issue: { code: "init.destination-occupied", path: "." } }],
        data: { state: "existing", files: plan.files.map(file => ({ path: file.path, state: file.state })), preserved: plan.preserved, edits: [] },
      };
    }

    if (write) {
      await applyStarterCreates(target, plan);
      checks.push("files-created");
    }
    return {
      checks, findings: [],
      data: { state: write ? "created" : "preview", edits: plan.edits.map(({ path, before, after }) => ({ path, before, after })) },
    };
  } catch (error) {
    return {
      checks,
      findings: [{ status: "incomplete", issue: error instanceof CreateRefusal
        ? { code: error.code, path: error.path }
        : { code: checks.includes("destination") ? "init.write-failed" : "init.files-unreadable" } }],
    };
  }
}
