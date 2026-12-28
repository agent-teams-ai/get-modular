import { resolve } from "node:path";
import { explainDescription, explainUsage, parseExplain, snapshotByteLimit, type ExplainRequest } from "./explain-request.ts";
import { isPackageName, reportFor, type Command, type Observation, type Report, type SharedIdentity, type Status } from "./contracts.ts";

import { formatInit, initDescription, initStarter, initUsage, parseInit, type InitRequest } from "./features/authoring/init.ts";

const usage = "Usage: gm doctor [--project <dir>] [--shared-identity <package>:<importer-a>:<importer-b>] [--json] [--help]";
const description = "doctor  Check the selected project's manifest, installed packages and declared shared identities.";
const exitCodes = { usage: 64, incomplete: 2, failed: 1, ok: 0 } as const satisfies Record<Status, number>;

type Request =
  | { readonly kind: "usage"; readonly command: Command | null; readonly code: string }
  | { readonly kind: "help"; readonly topic: "all" | "doctor" | "explain" | "init" }
  | ExplainRequest
  | InitRequest
  | { readonly kind: "doctor"; readonly directory: string; readonly identities: readonly SharedIdentity[] };

function parseDoctor(args: readonly string[]): Request {
  const first = args.at(0);
  const doctor = first === "doctor";
  if (!doctor && first !== undefined && !first.startsWith("-")) {
    return { kind: "usage", command: null, code: "usage.unknown-command" };
  }

  const flags = new Set<string>();
  const command = doctor ? "doctor" : null;
  let directory = ".";
  const identities: SharedIdentity[] = [];
  const options = args.slice(doctor ? 1 : 0).values();
  for (const flag of options) {
    if (flag === "--shared-identity" && doctor) {
      const [name, first, second, ...extra] = (options.next().value ?? "").split(":");
      if (extra.length > 0 || !isPackageName(name) || !isPackageName(first) || !isPackageName(second) || first === second) {
        return { kind: "usage", command, code: "usage.invalid-shared-identity" };
      }
      const importers: readonly [string, string] = first < second ? [first, second] : [second, first];
      if (identities.some(identity => identity.package === name
        && identity.importers[0] === importers[0] && identity.importers[1] === importers[1])) {
        return { kind: "usage", command, code: "usage.duplicate-shared-identity" };
      }
      identities.push({ package: name, importers });
      continue;
    }
    if (flags.has(flag)) return { kind: "usage", command, code: "usage.duplicate-option" };
    flags.add(flag);
    if (flag === "--help" || flag === "--json") continue;
    if (flag !== "--project" || !doctor) {
      return { kind: "usage", command, code: "usage.unsupported-option" };
    }
    const value = options.next().value;
    if (value === undefined || value.trim() === "" || value.startsWith("-")) {
      return { kind: "usage", command, code: "usage.project-directory-required" };
    }
    directory = value;
  }

  if (flags.has("--help") || args.length === 0) {return { kind: "help", topic: doctor ? "doctor" : "all" };}
  if (doctor) return { kind: "doctor", directory, identities };
  return { kind: "usage", command, code: "usage.command-required" };
}

function parse(args: readonly string[], hasExplain: boolean): Request {
  if (args[0] === "init") {
    const parsed = parseInit(args.slice(1));
    return parsed.kind === "help" ? { kind: "help", topic: "init" } : parsed;
  }
  if (!hasExplain || args[0] !== "explain") {return parseDoctor(args);}
  const parsed = parseExplain(args.slice(1));
  if (parsed.kind === "usage") {return { ...parsed, command: "explain" };}
  return parsed.kind === "help" ? { kind: "help", topic: "explain" } : parsed;
}

function text(result: Report): string {
  switch (result.status) {
    case "usage":
      return (result.command === "explain" ? "Usage: " + explainUsage : result.command === "init" ? initUsage : usage) + "\n" + result.issues.map(issue => issue.code).join("\n") + "\n";
    case "incomplete":
    case "failed": {
      const graph = result.issues.some(issue => issue.code.startsWith("graph."));
      const action = result.command === "explain" ? "Review the selected snapshot and query."
        : result.issues.some(issue => issue.code === "graph.import-context-unavailable")
        ? "Run the CLI with node --experimental-import-meta-resolve and retry."
        : result.issues.some(issue => issue.code === "graph.shared-identity-diverged")
        ? "Align the selected importers on one installed instance of the shared package."
        : result.issues.some(issue => issue.code === "graph.range-mismatch")
        ? "Align the indicated importer's declared range with the installed package."
        : graph ? "Review the installed dependencies of the selected project and retry."
        : result.status === "incomplete" ? "Make package.json readable and retry."
        : "Fix package.json in the selected project and retry.";
      const issues = result.issues.map(issue => [
        issue.code, issue.path, issue.subject,
        issue.details === undefined ? undefined : JSON.stringify(issue.details),
      ].filter(part => part !== undefined).join(" "));
      return [action, ...issues].join("\n") + "\n";
    }
    case "ok":
      const action = result.checks.includes("installed-dependency-graph")
        ? "Run the Host's separate behavior tests."
        : "Review installed dependencies separately.";
      return action + "\nChecked: " + result.checks.join(", ") + "\n";
  }
}

export async function runCommand(
  args: readonly string[],
  cwd: string,
  inspectManifest: (absoluteProject: string, identities: readonly SharedIdentity[]) => Promise<Observation>,
  executeExplain?: (request: ExplainRequest, cwd: string) => Promise<{ readonly observation: Observation; readonly text?: string }>,
): Promise<{ readonly exitCode: number; readonly stdout: string }> {
  const request = parse(args, executeExplain !== undefined);
  let result: Report;
  let textOutput: string | undefined;
  switch (request.kind) {
    case "usage":
      result = { version: 1, command: request.command, status: "usage", checks: [], issues: [{ code: request.code }] };
      break;
    case "help": {
      const doctor = request.topic === "all" || request.topic === "doctor";
      const init = request.topic === "all" || request.topic === "init";
      const explain = (request.topic === "all" || request.topic === "explain") && executeExplain !== undefined;
      const lines = [...doctor ? [usage] : [], ...explain ? ["Usage: " + explainUsage] : [], ...init ? [initUsage] : []];
      const descriptions = [...doctor ? [description] : [], ...explain ? [explainDescription] : [], ...init ? [initDescription] : []];
      result = reportFor("help", {
        checks: [], findings: [], data: {
          usage: lines.join("\n"), commands: [...doctor ? ["doctor"] : [], ...explain ? ["explain"] : [], ...init ? ["init"] : []],
          ...(explain ? { limits: { snapshotBytes: snapshotByteLimit } } : {}),
        },
      });
      textOutput = lines.join("\n") + "\n\n" + descriptions.join("\n") + "\n";
      break;
    }
    case "explain": {
      const outcome = await executeExplain?.(request, cwd);
      if (outcome === undefined) {
        result = reportFor("explain", { checks: [], findings: [{ status: "incomplete", issue: { code: "explain.unavailable" } }] });
        break;
      }
      result = reportFor("explain", outcome.observation);
      textOutput = outcome.text;
      break;
    }
    case "init": {
      const observation = await initStarter(resolve(cwd, request.directory), request.write);
      result = reportFor("init", observation);
      textOutput = formatInit(observation);
      break;
    }
    case "doctor":
      result = reportFor("doctor", await inspectManifest(resolve(cwd, request.directory), request.identities));
      break;
  }
  return {
    exitCode: exitCodes[result.status],
    stdout: args.includes("--json") ? JSON.stringify(result) + "\n" : textOutput ?? text(result),
  };
}
