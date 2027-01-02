export const addUsage = [
  "Usage: gm add feature <name> --namespace <name> [--first-module <name>] [--project <dir>] [--write | --check] [--json]",
  "Usage: gm add module <feature>/<file> --provides <contract-id> [--module-id <id> --implementation-id <id>] [--project <dir>] [--write | --check] [--json]",
].join("\n");
export const addDescription = "add     Preview or apply authoring changes in a TypeScript project.";

type Mode = "preview" | "write" | "check";
type Target =
  | { readonly target: "feature"; readonly feature: string; readonly namespace: string; readonly first?: string }
  | { readonly target: "module"; readonly feature: string; readonly file: string; readonly provides: string;
      readonly moduleId?: string; readonly implementationId?: string };

export type AddRequest = Target & { readonly kind: "add"; readonly directory: string; readonly mode: Mode };

type ParseResult = AddRequest | { readonly kind: "help" }
  | { readonly kind: "usage"; readonly command: "add"; readonly code: string };

const optionError = (code: string): ParseResult => ({ kind: "usage", command: "add", code });
const name = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const id = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*)+$/u;
const values = new Set(["--project", "--namespace", "--first-module", "--provides", "--module-id", "--implementation-id"]);
const switches = new Set(["--write", "--check", "--help", "--json"]);

interface ParsedOptions {
  readonly options: Map<string, string>;
  readonly positionals: readonly string[];
}

function parseOptions(args: readonly string[]): ParsedOptions | ParseResult {
  const options = new Map<string, string>();
  const positionals: string[] = [];
  const input = args.values();
  for (const token of input) {
    if (!token.startsWith("-")) {
      positionals.push(token);
      continue;
    }
    if (options.has(token)) {return optionError("usage.duplicate-option");}
    if (switches.has(token)) {
      options.set(token, "");
      continue;
    }
    if (!values.has(token)) {return optionError("usage.unsupported-option");}
    const value = input.next().value;
    if (value === undefined || value.trim() === "" || value.startsWith("-")) {
      return optionError("usage.add-option-value-required");
    }
    options.set(token, value);
  }
  return { options, positionals };
}

type Base = { readonly kind: "add"; readonly directory: string; readonly mode: Mode };

function featureRequest(options: Map<string, string>, base: Base, selection: string): AddRequest | undefined {
  const namespace = options.get("--namespace");
  const first = options.get("--first-module");
  if (!name.test(selection) || namespace === undefined || !name.test(namespace)) {return undefined;}
  if (first !== undefined && !name.test(first)) {return undefined;}
  if (options.has("--provides") || options.has("--module-id") || options.has("--implementation-id")) {return undefined;}
  return { ...base, target: "feature", feature: selection, namespace, ...(first === undefined ? {} : { first }) };
}

function moduleRequest(options: Map<string, string>, base: Base, selection: string): AddRequest | ParseResult | undefined {
  const [feature, file, remainder] = selection.split("/");
  const provides = options.get("--provides");
  const moduleId = options.get("--module-id");
  const implementationId = options.get("--implementation-id");
  if (feature === undefined || file === undefined || remainder !== undefined) {return undefined;}
  if (!name.test(feature) || !name.test(file) || provides === undefined || !id.test(provides)) {return undefined;}
  if (options.has("--namespace") || options.has("--first-module")) {return undefined;}
  const moduleBase = { ...base, target: "module" as const, feature, file, provides };
  if (moduleId === undefined && implementationId === undefined) {return moduleBase;}
  if (moduleId === undefined || implementationId === undefined || !id.test(moduleId) || !id.test(implementationId)) {
    return optionError("usage.add-invalid-id-pair");
  }
  if (implementationId.slice(0, implementationId.lastIndexOf("/")) !== moduleId) {
    return optionError("usage.add-invalid-id-pair");
  }
  return { ...moduleBase, moduleId, implementationId };
}

export function parseAdd(args: readonly string[]): ParseResult {
  const parsed = parseOptions(args);
  if ("kind" in parsed) {return parsed;}
  const { options, positionals } = parsed;
  if (options.has("--write") && options.has("--check")) {return optionError("usage.add-mode-conflict");}
  if (options.has("--help")) {return { kind: "help" };}
  const [target, selection, extra] = positionals;
  if (selection === undefined || extra !== undefined) {return optionError("usage.add-target-required");}
  const directory = options.get("--project") ?? ".";
  const mode: Mode = options.has("--write") ? "write" : options.has("--check") ? "check" : "preview";
  const base: Base = { kind: "add", directory, mode };
  if (target === "feature") {
    const request = featureRequest(options, base, selection);
    if (request !== undefined) {return request;}
  }
  if (target === "module") {
    const request = moduleRequest(options, base, selection);
    if (request !== undefined) {return request;}
  }
  return optionError("usage.add-invalid-selection");
}
