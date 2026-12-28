import { constants } from "node:fs";
import { open } from "node:fs/promises";
import type { CompositionPlan, ModuleDeclaration } from "@get-modular/core";
import type { Finding } from "./contracts.ts";

import { snapshotByteLimit } from "./explain-request.ts";

type CheckedSnapshot =
  | { readonly kind: "verified"; readonly plan: CompositionPlan; readonly declarations: readonly ModuleDeclaration[]; readonly checks: readonly string[] }
  | { readonly kind: "refused"; readonly checks: readonly string[]; readonly finding: Finding };

const byteChecks = ["snapshot-byte-budget"];
const shapeChecks = [...byteChecks, "snapshot-v1-shape"];
const replayChecks = [...shapeChecks, "composition-replay"];

function refused(
  status: Finding["status"], code: string, checks: readonly string[], details?: Finding["issue"]["details"],
): CheckedSnapshot {
  return { kind: "refused", checks, finding: { status, issue: { code, ...(details === undefined ? {} : { details }) } } };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isArray = (value: unknown): value is readonly unknown[] => Array.isArray(value);
const isStrings = (value: unknown): value is readonly string[] =>
  isArray(value) && value.every(element => typeof element === "string");

function hasFields(value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean {
  return required.every(key => Object.hasOwn(value, key))
    && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}

async function readBytes(path: string): Promise<Uint8Array | "too-large" | "not-file"> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile()) {return "not-file";}
    if (stat.size > snapshotByteLimit) {return "too-large";}

    const buffer = Buffer.alloc(snapshotByteLimit + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
      if (bytesRead === 0) {break;}
      offset += bytesRead;
    }
    return offset > snapshotByteLimit ? "too-large" : buffer.subarray(0, offset);
  } finally {
    await file.close();
  }
}

const snapshotFields = ["version", "kind", "buildId", "packages", "declarations", "plan", "digest"] as const;
const planFields = ["kind", "schemaVersion", "profileId", "roots", "selections", "bindings", "dependencyOrder"] as const;
const selectionFields = ["moduleId", "implementationId"] as const;
const bindingFields = ["consumerImplementationId", "slotId", "providerImplementationIds", "capabilityId", "compatibility"] as const;
const compatibilityFields = ["family", "familyVersion", "token"] as const;

function readBinding(row: unknown) {
  if (!isRecord(row) || !hasFields(row, bindingFields) || typeof row.consumerImplementationId !== "string"
    || typeof row.slotId !== "string" || !isStrings(row.providerImplementationIds) || typeof row.capabilityId !== "string"
    || !isRecord(row.compatibility) || !hasFields(row.compatibility, compatibilityFields)
    || row.compatibility.family !== "exact" || row.compatibility.familyVersion !== 1
    || typeof row.compatibility.token !== "string") {return;}
  return {
    consumerImplementationId: row.consumerImplementationId, slotId: row.slotId,
    providerImplementationIds: row.providerImplementationIds,
  };
}

function readProfile(value: unknown) {
  if (!isRecord(value) || !hasFields(value, planFields) || value.kind !== "get-modular.composition-plan"
    || value.schemaVersion !== 1 || typeof value.profileId !== "string" || !isStrings(value.roots)
    || !isArray(value.selections) || !isArray(value.bindings) || !isStrings(value.dependencyOrder)) {return;}

  const selections = [];
  for (const row of value.selections) {
    if (!isRecord(row) || !hasFields(row, selectionFields)
      || typeof row.moduleId !== "string" || typeof row.implementationId !== "string") {return;}
    selections.push({ moduleId: row.moduleId, implementationId: row.implementationId });
  }
  const bindings = [];
  for (const row of value.bindings) {
    const binding = readBinding(row);
    if (binding === undefined) {return;}
    bindings.push(binding);
  }
  return {
    kind: "get-modular.composition-profile", schemaVersion: 1, profileId: value.profileId,
    roots: value.roots, selections, bindings,
  } as const;
}

function validPackages(value: unknown): boolean {
  if (!isRecord(value) || !Object.hasOwn(value, "@get-modular/core")) {return false;}
  return Object.entries(value).every(([name, version]) => (
    /^@get-modular\/[a-z]+(?:-[a-z]+)*$/.test(name) && typeof version === "string"
    && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)
  ));
}

type Envelope = {
  readonly declarations: readonly unknown[];
  readonly plan: unknown;
  readonly digest: string;
};

function isEnvelope(value: unknown): value is Envelope {
  return isRecord(value) && hasFields(value, snapshotFields, ["origins"]) && value.kind === "composition-snapshot"
    && value.version === 1 && typeof value.buildId === "string" && /^sha256:[a-f0-9]{64}$/.test(value.buildId)
    && validPackages(value.packages) && isArray(value.declarations) && typeof value.digest === "string"
    && /^gm-plan:v1:sha-256:[a-f0-9]{64}$/.test(value.digest);
}

function firstDifference(actual: unknown, expected: unknown, path: string): string | undefined {
  if (Object.is(actual, expected)) {return;}
  if (isArray(expected) && isArray(actual)) {
    const common = Math.min(actual.length, expected.length);
    for (let index = 0; index < common; index++) {
      const difference = firstDifference(actual[index], expected[index], `${path}/${String(index)}`);
      if (difference !== undefined) {return difference;}
    }
    return expected.length === actual.length ? undefined : `${path}/${String(common)}`;
  }
  if (isRecord(expected) && isRecord(actual)) {
    for (const key of Object.keys(expected)) {
      const difference = firstDifference(actual[key], expected[key], `${path}/${key}`);
      if (difference !== undefined) {return difference;}
    }
    return Object.keys(expected).length === Object.keys(actual).length ? undefined : path;
  }
  return path;
}

const diagnosticFields = new Set([
  "declarations", "profile", ...planFields, ...selectionFields, ...bindingFields, ...compatibilityFields,
  "owner", "authority", "path", "provides", "slots", "cardinality", "min", "max", "order",
]);

export async function readVerifiedSnapshot(path: string): Promise<CheckedSnapshot> {
  let bytes: Uint8Array | "too-large" | "not-file";
  try {
    bytes = await readBytes(path);
  } catch {
    return refused("incomplete", "snapshot.unreadable", []);
  }
  if (bytes === "not-file") {return refused("incomplete", "snapshot.not-file", []);}
  if (bytes === "too-large") {return refused("incomplete", "snapshot.byte-limit", byteChecks, { limit: snapshotByteLimit });}

  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return refused("incomplete", "snapshot.invalid-json", byteChecks);
  }
  if (!isEnvelope(value)) {
    return refused("incomplete", "snapshot.unsupported-schema", byteChecks);
  }

  const profile = readProfile(value.plan);
  if (profile === undefined) {return refused("incomplete", "snapshot.unsupported-schema", byteChecks, { coordinate: "plan" });}

  // Literal Tool-owned import. The snapshot never chooses a module to load, and doctor does not load Core.
  let compiled;
  try {
    const { compileComposition } = await import("@get-modular/core");
    compiled = await compileComposition({ declarations: value.declarations, profile });
  } catch {
    return refused("incomplete", "snapshot.compiler-unavailable", shapeChecks);
  }
  if (!("plan" in compiled)) {
    const limit = compiled.diagnostics.find(diagnostic => diagnostic.code === "input.limit-exceeded");
    const diagnostic = limit ?? compiled.diagnostics.at(0);
    if (diagnostic === undefined) {return refused("failed", "snapshot.core-rejected", replayChecks, { coordinate: "profile" });}
    const coordinate = diagnostic.path.map(({ kind, value: segment }) =>
      kind === "index" ? String(segment) : diagnosticFields.has(segment) ? segment : "unknown-field").join("/");
    const details = { coordinate: coordinate === "" ? "profile" : coordinate, diagnosticCode: diagnostic.code };
    return limit === undefined ? refused("failed", "snapshot.core-rejected", replayChecks, details)
      : refused("incomplete", "snapshot.core-limit", replayChecks, details);
  }

  const coordinate = firstDifference(value.plan, compiled.plan, "plan")
    ?? (value.digest === compiled.digest ? undefined : "digest");
  if (coordinate !== undefined) {return refused("failed", "snapshot.plan-mismatch", replayChecks, { coordinate });}

  // Public Core has admitted every declaration and the exact profile before producing this plan.
  const declarations = value.declarations as readonly ModuleDeclaration[];
  const selected = new Map(compiled.plan.selections.map(({ implementationId, moduleId }) => [implementationId, moduleId]));
  const extra = declarations.findIndex(({ implementationId, moduleId }) => selected.get(implementationId) !== moduleId);
  if (extra >= 0 || declarations.length !== selected.size) {
    return refused("failed", "snapshot.declaration-census", replayChecks, {
      coordinate: extra < 0 ? "declarations" : `declarations/${String(extra)}`,
    });
  }
  return { kind: "verified", plan: compiled.plan, declarations, checks: replayChecks };
}
