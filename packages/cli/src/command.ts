import { resolve } from "node:path";
import { projectPath, type CmsRequest } from "./cms-check.js";
import { explainDescription, explainUsage, parseExplain, snapshotByteLimit, type ExplainRequest } from "./explain-request.js";
import { isPackageName, reportFor, statusFor, type Command, type InspectionObservation, type JsonValue, type Observation, type Report, type SharedIdentity, type Status } from "./contracts.js";

import { addDescription, addUsage, parseAdd, type AddRequest } from "./features/authoring/add-request.js";
import { formatInit, initDescription, initStarter, initUsage, parseInit, type InitRequest } from "./features/authoring/init.js";
import { migrateUsage, migrateDescription, parseMigrate, type MigrateRequest } from "./features/migration/migrate-request.js";

type InspectionCommand = "doctor" | "check";
const sharedOptions = "[--project <dir>] [--shared-identity <package>:<importer-a>:<importer-b>]";
const help = {
  doctor: {
    usage: `Usage: gm doctor ${sharedOptions} [--json] [--help]`,
    description: "doctor  Check the selected project's manifest, installed packages and declared shared identities.",
  },
  check: {
    usage: `Usage: gm check ${sharedOptions} [--cms-profile <relative path> --cms-format ef-host-v1] [--foundation] [--snapshot <file>] [--json] [--help]`,
    description: "check   Check installation and optional CMS profile, Foundation coverage and snapshot consistency.",
  },
  explain: {
    usage: "Usage: " + explainUsage,
    description: explainDescription,
  },
  init: { usage: initUsage, description: initDescription },
  add: { usage: addUsage, description: addDescription },
  migrate: { usage: migrateUsage, description: migrateDescription },
};
const exitCodes = { usage: 64, incomplete: 2, failed: 1, ok: 0 } as const satisfies Record<Status, number>;

type Request =
  | { readonly kind: "usage"; readonly command: Command | null; readonly code: string }
  | { readonly kind: "help"; readonly topic: "all" | keyof typeof help }
  | ExplainRequest
  | InitRequest
  | AddRequest
  | MigrateRequest
  | { readonly kind: "inspection"; readonly command: InspectionCommand; readonly directory: string;
      readonly identities: readonly SharedIdentity[]; readonly cms?: CmsRequest; readonly foundation: boolean; readonly snapshot?: string };

function parseInspection(args: readonly string[]): Request {
  const first = args[0];
  const command = first === "doctor" || first === "check" ? first : null;
  if (command === null && first !== undefined && !first.startsWith("-")) {
    return { kind: "usage", command: null, code: "usage.unknown-command" };
  }

  const flags = new Set<string>();
  let directory = ".";
  let cmsProfile: string | undefined;
  let cmsFormat: string | undefined;
  let snapshot: string | undefined;
  const identities: SharedIdentity[] = [];
  const options = args.slice(command ? 1 : 0).values();
  for (const flag of options) {
    if (flag === "--shared-identity" && command !== null) {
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
    if (flag === "--help" || flag === "--json" || (flag === "--foundation" && command === "check")) continue;
    if ((flag === "--cms-profile" || flag === "--cms-format" || flag === "--snapshot") && command === "check") {
      const value = options.next().value;
      if (value === undefined || value.trim() === "" || value.startsWith("-")) {
        return { kind: "usage", command, code: flag === "--snapshot" ? "usage.snapshot-value-required" : "usage.cms-option-value-required" };
      }
      if (flag === "--cms-profile") {
        cmsProfile = projectPath(value);
        if (cmsProfile === undefined) return { kind: "usage", command, code: "usage.cms-profile-relative" };
      } else if (flag === "--cms-format") cmsFormat = value;
      else snapshot = value;
      continue;
    }
    if (flag !== "--project" || command === null) {
      return { kind: "usage", command, code: "usage.unsupported-option" };
    }
    const value = options.next().value;
    if (value === undefined || value.trim() === "" || value.startsWith("-")) {
      return { kind: "usage", command, code: "usage.project-directory-required" };
    }
    directory = value;
  }

  if ((cmsProfile === undefined) !== (cmsFormat === undefined)) {
    return { kind: "usage", command, code: "usage.cms-option-pair-required" };
  }
  if (flags.has("--help") || args.length === 0) return { kind: "help", topic: command ?? "all" };
  if (command !== null) {
    const cms = cmsProfile !== undefined && cmsFormat !== undefined ? { path: cmsProfile, format: cmsFormat } : undefined;
    return { kind: "inspection", command, directory, identities, foundation: flags.has("--foundation"),
      ...(cms === undefined ? {} : { cms }), ...(snapshot === undefined ? {} : { snapshot }) };
  }
  return { kind: "usage", command, code: "usage.command-required" };
}

function parse(args: readonly string[], hasExplain: boolean): Request {
  if (args[0] === "add") {
    const parsed = parseAdd(args.slice(1));
    return parsed.kind === "help" ? { kind: "help", topic: "add" } : parsed;
  }
  if (args[0] === "init") {
    const parsed = parseInit(args.slice(1));
    return parsed.kind === "help" ? { kind: "help", topic: "init" } : parsed;
  }
  if (args[0] === "migrate") {
    const parsed = parseMigrate(args.slice(1));
    return parsed.kind === "help" ? { kind: "help", topic: "migrate" } : parsed;
  }
  if (!hasExplain || args[0] !== "explain") return parseInspection(args);
  const parsed = parseExplain(args.slice(1));
  if (parsed.kind === "usage") return { ...parsed, command: "explain" };
  return parsed.kind === "help" ? { kind: "help", topic: "explain" } : parsed;
}

function jsonObject(data: JsonValue | undefined): data is Readonly<Record<string, JsonValue>> {
  return data !== undefined && data !== null && typeof data === "object" && !Array.isArray(data);
}

function combineCheck(
  base: InspectionObservation, foundation: Observation, cmsRequested: boolean,
): Observation {
  const data = jsonObject(base.data) ? base.data : { installation: base.data ?? null };
  const coverage = base.inspection ?? { installation: "unknown", cms: cmsRequested ? "unknown" : "not-requested" };
  const source = jsonObject(foundation.data) ? foundation.data["foundation"] : undefined;
  return {
    checks: [...base.checks, ...foundation.checks],
    findings: [...base.findings, ...foundation.findings],
    data: {
      ...data,
      coverage: { ...coverage, foundation: statusFor(foundation) },
      foundation: source ?? { fms: [], cms: "skipped", skipped: ["fms.on-disk", "conformance.module-layout"] },
    },
  };
}

function combineSnapshot(base: Observation, snapshot: Observation, inspection: InspectionObservation["inspection"], cmsRequested: boolean): Observation {
  const data = jsonObject(base.data) ? base.data : { installation: base.data ?? null };
  const coverage = jsonObject(data["coverage"]) ? data["coverage"]
    : inspection ?? { installation: "unknown", cms: cmsRequested ? "unknown" : "not-requested" };
  return {
    checks: [...base.checks, ...snapshot.checks],
    findings: [...base.findings, ...snapshot.findings],
    data: { ...data, coverage: { ...coverage, snapshot: statusFor(snapshot) },
      snapshot: snapshot.data ?? { assurance: "unverified" } },
  };
}

function text(result: Report): string {
  const coverage = jsonObject(result.data) ? result.data["coverage"] : undefined;
  const scopes = jsonObject(coverage)
    ? "Coverage · " + Object.entries(coverage).map(([name, status]) => name + " " + String(status)).join(", ") + "\n"
    : "";
  const foundation = jsonObject(result.data) ? result.data["foundation"] : undefined;
  const withheld = jsonObject(foundation) ? foundation["skipped"] : undefined;
  const skipped = Array.isArray(withheld) && withheld.length > 0
    ? "Skipped · " + withheld.join(", ") + "\n"
    : "";

  switch (result.status) {
    case "usage":
      return help[result.command === null || result.command === "help" ? "doctor" : result.command].usage
        + "\n" + result.issues.map(issue => issue.code).join("\n") + "\n";
    case "incomplete":
    case "failed": {
      const graph = result.issues.some(issue => issue.code.startsWith("graph."));
      const cms = result.issues.some(issue => issue.code.startsWith("cms."));
      const action = result.command === "explain" ? "Review the selected snapshot and query."
        : result.issues.some(issue => issue.code.startsWith("snapshot."))
        ? "Review the selected snapshot and run the owning project's current-build gate."
        : result.issues.some(issue => issue.code === "graph.import-context-unavailable")
        ? "Run the CLI with node --experimental-import-meta-resolve and retry."
        : result.issues.some(issue => issue.code === "graph.shared-identity-diverged")
        ? "Align the selected importers on one installed instance of the shared package."
        : result.issues.some(issue => issue.code === "graph.range-mismatch")
        ? "Align the indicated importer's declared range with the installed package."
        : cms ? "Review the selected CMS profile, format and files and retry."
        : graph ? "Review the installed dependencies of the selected project and retry."
        : scopes !== "" ? "Review the Foundation findings and use the qualified tool installation."
        : result.status === "incomplete" ? "Make package.json readable and retry."
        : "Fix package.json in the selected project and retry.";
      const issues = result.issues.map(issue => [
        issue.code, issue.path, issue.subject,
        issue.details === undefined ? undefined : JSON.stringify(issue.details),
      ].filter(part => part !== undefined).join(" "));
      return [action, ...issues].join("\n") + "\n" + scopes + skipped;
    }
    case "ok":
      if (result.command === "check") {
        const cms = result.checks.includes("cms-profile")
          ? "CMS profile inputs were checked. The declared enforcement script was not run."
          : "No CMS profile was selected.";
        const snapshot = jsonObject(result.data) && result.data["snapshot"] !== undefined
          ? "Snapshot self-consistency was checked; current-build origin and runtime remain unverified.\n" : "";
        return "Run the project's own governance gate to qualify adoption.\n" + cms + "\n" + snapshot
          + "Checked: " + result.checks.join(", ") + "\n" + scopes + skipped;
      }
      const action = result.checks.includes("installed-dependency-graph")
        ? "Run the Host's separate behavior tests."
        : "Review installed dependencies separately.";
      return action + "\nChecked: " + result.checks.join(", ") + "\n";
  }
}

export async function runCommand(
  args: readonly string[],
  cwd: string,
  inspect: (
    absoluteProject: string, identities: readonly SharedIdentity[], command: InspectionCommand, cms?: CmsRequest,
  ) => Promise<InspectionObservation>,
  executeExplain?: (request: ExplainRequest, cwd: string) => Promise<{ readonly observation: Observation; readonly text?: string }>,
  executeFoundation?: (project: string) => Promise<Observation>,
  executeSnapshot?: (path: string) => Promise<Observation>,
): Promise<{ readonly exitCode: number; readonly stdout: string }> {
  const request = parse(args, executeExplain !== undefined);
  let result: Report;
  let textOutput: string | undefined;
  switch (request.kind) {
    case "usage":
      result = { version: 1, command: request.command, status: "usage", checks: [], issues: [{ code: request.code }] };
      break;
    case "help": {
      const commands: (keyof typeof help)[] = request.topic === "all" ? ["doctor"] : [request.topic];
      if (request.topic === "all") {
        if (executeExplain !== undefined) commands.push("explain");
        commands.push("init", "check", "add", "migrate");
      }
      const usage = commands.map(command => help[command].usage).join("\n");
      const description = commands.map(command => help[command].description).join("\n");
      result = reportFor("help", {
        checks: [], findings: [], data: {
          usage, commands,
          ...(commands.includes("explain") ? { limits: { snapshotBytes: snapshotByteLimit } } : {}),
        },
      });
      textOutput = usage + "\n\n" + description + "\n";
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
    case "add": {
      const { addToProject, formatAdd } = await import("./features/authoring/add.js");
      const observation = await addToProject(resolve(cwd, request.directory), request);
      result = reportFor("add", observation);
      textOutput = formatAdd(observation);
      break;
    }
    case "migrate": {
      const { formatMigrate, migrateProject } = await import("./features/migration/migrate.js");
      const observation = await migrateProject(resolve(cwd, request.directory), request);
      result = reportFor("migrate", observation);
      textOutput = formatMigrate(observation);
      break;
    }
    case "inspection": {
      const project = resolve(cwd, request.directory);
      const base = inspect(project, request.identities, request.command, request.cms);
      let observation: Observation;
      let installation: InspectionObservation;
      if (request.foundation) {
        const unavailable: Observation = {
          checks: [], findings: [{ status: "incomplete", issue: { code: "foundation.unavailable" } }],
        };
        const foundation = Promise.resolve().then(() => executeFoundation?.(project)).catch(() => undefined);
        const [checked, extension] = await Promise.all([base, foundation]);
        installation = checked;
        observation = combineCheck(installation, extension ?? unavailable, request.cms !== undefined);
      } else {
        installation = await base;
        observation = installation;
      }
      if (request.snapshot !== undefined) {
        const path = resolve(cwd, request.snapshot);
        const snapshot = await Promise.resolve().then(() => executeSnapshot?.(path))
          .catch(() => undefined);
        const unavailable: Observation = { checks: [], findings: [{ status: "incomplete", issue: { code: "snapshot.unavailable" } }] };
        observation = combineSnapshot(observation, snapshot ?? unavailable, installation.inspection, request.cms !== undefined);
      }
      result = reportFor(request.command, observation);
      break;
    }
  }
  return {
    exitCode: exitCodes[result.status],
    stdout: args.includes("--json") ? JSON.stringify(result) + "\n" : textOutput ?? text(result),
  };
}
