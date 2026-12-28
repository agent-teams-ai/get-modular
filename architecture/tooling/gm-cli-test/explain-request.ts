// The largest qualified Projects fixture is about 6 KiB. Core owns graph limits.
export const snapshotByteLimit = 16 * 1024;

export const explainUsage = "gm explain <implementation-id> (--slot <slot-id> | --reverse) --snapshot <file> [--json]\n       gm explain --failure <file> [--json]";
export const explainDescription = `explain  Trace static bindings or explain a prepare refusal (at most ${String(snapshotByteLimit)} bytes).`;

type Target = { readonly kind: "slot"; readonly slot: string } | { readonly kind: "reverse" };
export type SnapshotRequest = { readonly kind: "explain"; readonly implementation: string; readonly snapshot: string; readonly target: Target };
export type ExplainRequest = SnapshotRequest | { readonly kind: "explain"; readonly failure: string };
type Request = ExplainRequest | { readonly kind: "usage"; readonly code: string } | { readonly kind: "help" };

function usage(code: string): Request {
  return { kind: "usage", code };
}

function isValue(value: string | undefined): value is string {
  return value !== undefined && value.trim() !== "" && !value.startsWith("-");
}

export function parseExplain(args: readonly string[]): Request {
  const flags = new Set<string>();
  let implementation: string | undefined;
  let snapshot: string | undefined;
  let slot: string | undefined;
  let failure: string | undefined;
  const options = args.values();
  for (const option of options) {
    if (!option.startsWith("-")) {
      if (implementation !== undefined || !isValue(option)) {return usage("usage.explain-implementation");}
      implementation = option;
      continue;
    }
    if (flags.has(option)) {return usage("usage.duplicate-option");}
    flags.add(option);
    if (option === "--json" || option === "--help" || option === "--reverse") {continue;}
    if (option !== "--slot" && option !== "--snapshot" && option !== "--failure") {return usage("usage.unsupported-option");}
    const value = options.next().value;
    if (!isValue(value)) {return usage("usage.explain-value");}
    if (option === "--snapshot") {snapshot = value;}
    else if (option === "--slot") {slot = value;}
    else {failure = value;}
  }
  return finishRequest(implementation, snapshot, slot, failure, flags);
}

function finishRequest(
  implementation: string | undefined, snapshot: string | undefined, slot: string | undefined, failure: string | undefined, flags: ReadonlySet<string>,
): Request {
  const reverse = flags.has("--reverse");
  if (failure !== undefined) {
    if (implementation !== undefined || snapshot !== undefined || reverse || slot !== undefined) {return usage("usage.explain-target");}
    return flags.has("--help") ? { kind: "help" } : { kind: "explain", failure };
  }
  if (slot !== undefined && reverse) {return usage("usage.explain-target");}
  if (flags.has("--help")) {return { kind: "help" };}
  if (implementation === undefined || snapshot === undefined || (slot === undefined && !reverse)) {
    return usage("usage.explain-required");
  }
  return { kind: "explain", implementation, snapshot, target: slot === undefined ? { kind: "reverse" } : { kind: "slot", slot } };
}
