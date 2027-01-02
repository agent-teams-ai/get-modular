// Private carrier for the trusted exporter and the CLI's data-only reader.
export type UnresolvedIssue = {
  readonly consumerImplementationId: string;
  readonly slotId: string;
  readonly capabilityId: string;
  readonly cardinality: "required" | "optional" | "many";
  readonly groupPath?: readonly string[];
  readonly candidates?: readonly string[];
};

type PathSegment = { readonly kind: "field"; readonly value: string } | { readonly kind: "index"; readonly value: number };
export type CoreIssue =
  | {
    readonly code: "profile.unreachable-selection";
    readonly phase: "graph";
    readonly path: readonly PathSegment[];
    readonly coordinate: { readonly moduleId: string; readonly implementationId: string };
  }
  | {
    readonly code: "binding.compatibility-mismatch";
    readonly phase: "binding";
    readonly path: readonly PathSegment[];
    readonly coordinate: { readonly implementationId: string; readonly slotId: string; readonly providerImplementationId: string };
    readonly expectedToken: string;
    readonly actualToken: string;
  };

export type PrepareFailureReport = { readonly version: 1; readonly kind: "prepare-failure" } & (
  | { readonly code: "assembly.prepare.unresolved-binding"; readonly issues: readonly UnresolvedIssue[] }
  | { readonly code: "assembly.prepare.core-rejected"; readonly issues: readonly CoreIssue[] }
);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isArray = (value: unknown): value is readonly unknown[] => Array.isArray(value);
const safeText = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && Buffer.byteLength(value) <= 256 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
const printableList = (value: unknown, max: number): value is readonly string[] =>
  isArray(value) && value.length <= max && value.every(safeText);

function hasFields(value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean {
  return required.every(key => Object.hasOwn(value, key))
    && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}

function unresolved(value: unknown): UnresolvedIssue | undefined {
  if (!isRecord(value) || !hasFields(value, ["consumerImplementationId", "slotId", "capabilityId", "cardinality"], ["groupPath", "candidates"])) {return;}
  const { consumerImplementationId, slotId, capabilityId, cardinality, groupPath, candidates } = value;
  if (!safeText(consumerImplementationId) || !safeText(slotId) || !safeText(capabilityId)
    || cardinality !== "required" && cardinality !== "optional" && cardinality !== "many") {return;}
  if (groupPath !== undefined && !printableList(groupPath, 16)) {return;}
  if (candidates !== undefined && !printableList(candidates, 4096)) {return;}
  return {
    consumerImplementationId, slotId, capabilityId, cardinality,
    ...(groupPath === undefined ? {} : { groupPath }),
    ...(candidates === undefined ? {} : { candidates }),
  };
}

function segments(value: unknown): readonly PathSegment[] | undefined {
  if (!isArray(value) || value.length > 32) {return;}
  const path: PathSegment[] = [];
  for (const item of value) {
    if (!isRecord(item) || !hasFields(item, ["kind", "value"])) {return;}
    if (item.kind === "field" && typeof item.value === "string" && /^[A-Za-z][A-Za-z0-9-]{0,127}$/.test(item.value)) {
      path.push({ kind: "field", value: item.value });
    } else if (item.kind === "index" && typeof item.value === "number"
      && Number.isSafeInteger(item.value) && item.value >= 0 && item.value <= 262_144) {
      path.push({ kind: "index", value: item.value });
    } else {return;}
  }
  return path;
}

function coreIssue(value: unknown): CoreIssue | undefined {
  if (!isRecord(value) || !isRecord(value.coordinate)) {return;}
  const path = segments(value.path);
  if (path === undefined) {return;}
  const { implementationId } = value.coordinate;
  if (!safeText(implementationId)) {return;}
  if (value.code === "profile.unreachable-selection") {
    const { moduleId } = value.coordinate;
    if (value.phase !== "graph" || !hasFields(value, ["code", "phase", "path", "coordinate"])
      || !hasFields(value.coordinate, ["moduleId", "implementationId"]) || !safeText(moduleId)) {return;}
    return { code: value.code, phase: value.phase, path, coordinate: { moduleId, implementationId } };
  }
  if (value.code !== "binding.compatibility-mismatch" || value.phase !== "binding"
    || !hasFields(value, ["code", "phase", "path", "coordinate", "expectedToken", "actualToken"])) {return;}
  const { slotId, providerImplementationId } = value.coordinate;
  if (!hasFields(value.coordinate, ["implementationId", "slotId", "providerImplementationId"])
    || !safeText(slotId) || !safeText(providerImplementationId) || !safeText(value.expectedToken) || !safeText(value.actualToken)) {return;}
  return {
    code: value.code, phase: value.phase, path,
    coordinate: { implementationId, slotId, providerImplementationId }, expectedToken: value.expectedToken, actualToken: value.actualToken,
  };
}

function decodeIssues<I>(facts: readonly unknown[], read: (fact: unknown) => I | undefined): readonly I[] | undefined {
  const items: I[] = [];
  for (const fact of facts) {
    const item = read(fact);
    if (item === undefined) {return;}
    items.push(item);
  }
  return items;
}

export function decodePrepareFailure(value: unknown): PrepareFailureReport | undefined {
  if (!isRecord(value) || !hasFields(value, ["version", "kind", "code", "issues"]) || value.version !== 1
    || value.kind !== "prepare-failure" || !isArray(value.issues) || value.issues.length === 0 || value.issues.length > 16) {return;}
  const header = { version: value.version, kind: value.kind } as const;
  if (value.code === "assembly.prepare.unresolved-binding") {
    const issues = decodeIssues(value.issues, unresolved);
    if (issues !== undefined) {return { ...header, code: value.code, issues };}
  } else if (value.code === "assembly.prepare.core-rejected") {
    const issues = decodeIssues(value.issues, coreIssue);
    if (issues !== undefined) {return { ...header, code: value.code, issues };}
  }
  return undefined;
}
