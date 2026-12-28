import { resolve } from "node:path";
import { isPackageName, reportFor, type Command, type Observation, type Report, type SharedIdentity, type Status } from "./contracts.ts";

const usage = "Usage: gm doctor [--project <dir>] [--shared-identity <package>:<importer-a>:<importer-b>] [--json] [--help]";
const description = "doctor  Check the selected project's manifest, installed packages and declared shared identities.";
const exitCodes = { usage: 64, incomplete: 2, failed: 1, ok: 0 } as const satisfies Record<Status, number>;

type Request =
  | { readonly kind: "usage"; readonly command: Command | null; readonly code: string }
  | { readonly kind: "help" }
  | { readonly kind: "doctor"; readonly directory: string; readonly identities: readonly SharedIdentity[] };

function parse(args: readonly string[]): Request {
  const doctor = args[0] === "doctor";
  if (!doctor && args[0] !== undefined && !args[0].startsWith("-")) {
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

  if (flags.has("--help") || args.length === 0) return { kind: "help" };
  if (doctor) return { kind: "doctor", directory, identities };
  return { kind: "usage", command, code: "usage.command-required" };
}

function text(result: Report): string {
  switch (result.status) {
    case "usage":
      return usage + "\n" + result.issues.map(issue => issue.code).join("\n") + "\n";
    case "incomplete":
    case "failed": {
      const graph = result.issues.some(issue => issue.code.startsWith("graph."));
      const action = result.issues.some(issue => issue.code === "graph.import-context-unavailable")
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
      if (result.command === "help") return usage + "\n\n" + description + "\n";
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
): Promise<{ readonly exitCode: number; readonly stdout: string }> {
  const request = parse(args);
  let result: Report;
  switch (request.kind) {
    case "usage":
      result = { version: 1, command: request.command, status: "usage", checks: [], issues: [{ code: request.code }] };
      break;
    case "help":
      result = reportFor("help", { checks: [], findings: [], data: { usage, commands: ["doctor"] } });
      break;
    case "doctor":
      result = reportFor("doctor", await inspectManifest(resolve(cwd, request.directory), request.identities));
      break;
  }
  return {
    exitCode: exitCodes[result.status],
    stdout: args.includes("--json") ? JSON.stringify(result) + "\n" : text(result),
  };
}
