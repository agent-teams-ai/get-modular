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

interface InspectionState {
  directory: string;
  cmsProfile?: string;
  cmsFormat?: string;
  snapshot?: string;
}

interface OptionIterator { next(): { readonly value: string | undefined } }

function optionValue(options: OptionIterator, code: string): { readonly value: string } | { readonly code: string } {
  const value = options.next().value;
  if (value === undefined || value.trim() === "" || value.startsWith("-")) {return { code };}
  return { value };
}

function sharedIdentityOption(raw: string, command: InspectionCommand, identities: SharedIdentity[]): Request | undefined {
  const [name, first, second, ...extra] = raw.split(":");
  if (extra.length > 0 || !isPackageName(name) || !isPackageName(first) || !isPackageName(second) || first === second) {
    return { kind: "usage", command, code: "usage.invalid-shared-identity" };
  }
  const importers: readonly [string, string] = first < second ? [first, second] : [second, first];
  if (identities.some(identity => identity.package === name
    && identity.importers[0] === importers[0] && identity.importers[1] === importers[1])) {
    return { kind: "usage", command, code: "usage.duplicate-shared-identity" };
  }
  identities.push({ package: name, importers });
  return undefined;
}

function checkOption(flag: string, options: OptionIterator, state: InspectionState): Request | undefined {
  const code = flag === "--snapshot" ? "usage.snapshot-value-required" : "usage.cms-option-value-required";
  const consumed = optionValue(options, code);
  if ("code" in consumed) {return { kind: "usage", command: "check", code: consumed.code };}
  if (flag === "--cms-profile") {
    const profile = projectPath(consumed.value);
    if (profile === undefined) {return { kind: "usage", command: "check", code: "usage.cms-profile-relative" };}
    state.cmsProfile = profile;
  } else if (flag === "--cms-format") {
    state.cmsFormat = consumed.value;
  } else {
    state.snapshot = consumed.value;
  }
  return undefined;
}

function projectOption(options: OptionIterator, command: InspectionCommand, state: InspectionState): Request | undefined {
  const consumed = optionValue(options, "usage.project-directory-required");
  if ("code" in consumed) {return { kind: "usage", command, code: consumed.code };}
  state.directory = consumed.value;
  return undefined;
}

function booleanInspectionFlag(flag: string, command: InspectionCommand | null): boolean {
  return flag === "--help" || flag === "--json" || (flag === "--foundation" && command === "check");
}

interface InspectionContext {
  readonly command: InspectionCommand | null;
  readonly options: OptionIterator;
  readonly flags: Set<string>;
  readonly identities: SharedIdentity[];
  readonly state: InspectionState;
}

function parseInspectionFlag(flag: string, context: InspectionContext): Request | undefined {
  const { command, options, flags, identities, state } = context;
  if (flag === "--shared-identity" && command !== null) {
    return sharedIdentityOption(options.next().value ?? "", command, identities);
  }
  if (flags.has(flag)) {return { kind: "usage", command, code: "usage.duplicate-option" };}
  flags.add(flag);
  if (booleanInspectionFlag(flag, command)) {return undefined;}
  if ((flag === "--cms-profile" || flag === "--cms-format" || flag === "--snapshot") && command === "check") {
    return checkOption(flag, options, state);
  }
  if (flag !== "--project" || command === null) {
    return { kind: "usage", command, code: "usage.unsupported-option" };
  }
  return projectOption(options, command, state);
}

function finalizeInspection(
  argsLength: number,
  command: InspectionCommand | null,
  flags: ReadonlySet<string>,
  identities: readonly SharedIdentity[],
  state: InspectionState,
): Request {
  if ((state.cmsProfile === undefined) !== (state.cmsFormat === undefined)) {
    return { kind: "usage", command, code: "usage.cms-option-pair-required" };
  }
  if (flags.has("--help") || argsLength === 0) {return { kind: "help", topic: command ?? "all" };}
  if (command === null) {return { kind: "usage", command, code: "usage.command-required" };}
  const cms = state.cmsProfile !== undefined && state.cmsFormat !== undefined
    ? { path: state.cmsProfile, format: state.cmsFormat } : undefined;
  return { kind: "inspection", command, directory: state.directory, identities, foundation: flags.has("--foundation"),
    ...(cms === undefined ? {} : { cms }), ...(state.snapshot === undefined ? {} : { snapshot: state.snapshot }) };
}

function parseInspection(args: readonly string[]): Request {
  const first = args[0];
  const command = first === "doctor" || first === "check" ? first : null;
  if (command === null && first !== undefined && !first.startsWith("-")) {
    return { kind: "usage", command: null, code: "usage.unknown-command" };
  }
  const flags = new Set<string>();
  const identities: SharedIdentity[] = [];
  const state: InspectionState = { directory: "." };
  const options = args.slice(command ? 1 : 0).values();
  const context: InspectionContext = { command, options, flags, identities, state };
  for (const flag of options) {
    const error = parseInspectionFlag(flag, context);
    if (error !== undefined) {return error;}
  }
  return finalizeInspection(args.length, command, flags, identities, state);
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
  if (!hasExplain || args[0] !== "explain") {return parseInspection(args);}
  const parsed = parseExplain(args.slice(1));
  if (parsed.kind === "usage") {return { ...parsed, command: "explain" };}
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

function coverageText(result: Report): string {
  const coverage = jsonObject(result.data) ? result.data["coverage"] : undefined;
  return jsonObject(coverage)
    ? "Coverage · " + Object.entries(coverage).map(([name, status]) => name + " " + (typeof status === "string" ? status : JSON.stringify(status))).join(", ") + "\n"
    : "";
}

function skippedText(result: Report): string {
  const foundation = jsonObject(result.data) ? result.data["foundation"] : undefined;
  const withheld = jsonObject(foundation) ? foundation["skipped"] : undefined;
  return Array.isArray(withheld) && withheld.length > 0 ? "Skipped · " + withheld.join(", ") + "\n" : "";
}

function failureAction(result: Report, scopes: string): string {
  const has = (prefix: string, exact: boolean) => result.issues.some(issue =>
    exact ? issue.code === prefix : issue.code.startsWith(prefix));
  if (result.command === "explain") {return "Review the selected snapshot and query.";}
  if (has("snapshot.", false)) {return "Review the selected snapshot and run the owning project's current-build gate.";}
  if (has("graph.import-context-unavailable", true)) {
    return "Run the CLI with node --experimental-import-meta-resolve and retry.";
  }
  if (has("graph.shared-identity-diverged", true)) {
    return "Align the selected importers on one installed instance of the shared package.";
  }
  if (has("graph.range-mismatch", true)) {
    return "Align the indicated importer's declared range with the installed package.";
  }
  if (has("cms.", false)) {return "Review the selected CMS profile, format and files and retry.";}
  if (has("graph.", false)) {return "Review the installed dependencies of the selected project and retry.";}
  if (scopes !== "") {return "Review the Foundation findings and use the qualified tool installation.";}
  return result.status === "incomplete"
    ? "Make package.json readable and retry." : "Fix package.json in the selected project and retry.";
}

function text(result: Report): string {
  const scopes = coverageText(result);
  const skipped = skippedText(result);
  switch (result.status) {
    case "usage":
      return help[result.command === null || result.command === "help" ? "doctor" : result.command].usage
        + "\n" + result.issues.map(issue => issue.code).join("\n") + "\n";
    case "incomplete":
    case "failed": {
      const action = failureAction(result, scopes);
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

export interface CommandExecutors {
  readonly inspect: (
    absoluteProject: string, identities: readonly SharedIdentity[], command: InspectionCommand, cms?: CmsRequest,
  ) => Promise<InspectionObservation>;
  readonly explain?: (request: ExplainRequest, cwd: string) => Promise<{ readonly observation: Observation; readonly text?: string }>;
  readonly foundation?: (project: string) => Promise<Observation>;
  readonly snapshot?: (path: string) => Promise<Observation>;
}

export async function runCommand(
  args: readonly string[],
  cwd: string,
  executors: CommandExecutors,
): Promise<{ readonly exitCode: number; readonly stdout: string }> {
  const { inspect, explain: executeExplain, foundation: executeFoundation, snapshot: executeSnapshot } = executors;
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
        if (executeExplain !== undefined) {commands.push("explain");}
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
        const foundation = Promise.resolve().then(() => executeFoundation?.(project)).catch(() => {});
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
          .catch(() => {});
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
