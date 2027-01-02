export const migratablePairs = ["0.8-0.9"] as const;

export const migrateUsage = "Usage: gm migrate <" + migratablePairs.join(" | ") + "> [--project <dir>] [--dry | --check | --write | --recover] [--json] [--help]";
export const migrateDescription = "migrate Preview, check, apply or recover a versioned source migration.";

export type MigrationPair = (typeof migratablePairs)[number];
export type MigrateMode = "dry" | "check" | "write" | "recover";
export type MigrateRequest = {
  readonly kind: "migrate";
  readonly pair: MigrationPair;
  readonly directory: string;
  readonly mode: MigrateMode;
};

type ParseResult = MigrateRequest | { readonly kind: "help" }
  | { readonly kind: "usage"; readonly command: "migrate"; readonly code: string };

const switches = new Set(["--dry", "--check", "--write", "--recover", "--help", "--json"]);
const values = new Set(["--project"]);

const optionError = (code: string): ParseResult => ({ kind: "usage", command: "migrate", code });

export function parseMigrate(args: readonly string[]): ParseResult {
  const options = new Map<string, string>();
  const positionals: string[] = [];
  const input = args.values();
  for (const token of input) {
    if (!token.startsWith("-")) {
      positionals.push(token);
      continue;
    }
    if (options.has(token)) {
      return optionError("usage.duplicate-option");
    }
    if (switches.has(token)) {
      options.set(token, "");
      continue;
    }
    if (!values.has(token)) {
      return optionError("usage.unsupported-option");
    }
    const value = input.next().value;
    if (value === undefined || value.trim() === "" || value.startsWith("-")) {
      return optionError("usage.project-directory-required");
    }
    options.set(token, value);
  }
  const modes = ["--dry", "--check", "--write", "--recover"].filter(mode => options.has(mode));
  if (modes.length > 1) {
    return optionError("usage.migrate-mode-conflict");
  }
  if (options.has("--help")) {
    return { kind: "help" };
  }
  const [pair, extra] = positionals;
  if (pair === undefined || extra !== undefined) {
    return optionError("usage.migrate-pair-required");
  }
  if (!(migratablePairs as readonly string[]).includes(pair)) {
    return optionError("usage.migrate-pair-unknown");
  }
  const mode = (modes[0]?.slice(2) ?? "dry") as MigrateMode;
  return { kind: "migrate", pair: pair as MigrationPair, directory: options.get("--project") ?? ".", mode };
}
