import type { ModuleDeclaration } from "@get-modular/core";
import { invalid } from "../errors/errors.js";

/** Ids with this prefix belong to the fakes `isolate` generates; a module under test cannot use them. */
export const SYNTHETIC = "conformance";
const inSynthetic = (id: string): boolean => id === SYNTHETIC || id.startsWith(`${SYNTHETIC}/`);

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** Reads an own data property; an accessor is never called. */
function ownData(record: object, key: string | number): { readonly present: boolean; readonly value: unknown } {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  return descriptor !== undefined && "value" in descriptor
    ? { present: true, value: descriptor.value }
    : { present: false, value: undefined };
}

function text(record: Readonly<Record<string, unknown>>, key: string, what: string): string {
  const { value } = ownData(record, key);
  if (typeof value !== "string" || value.length === 0) {
    throw invalid(`isolate() requires ${what} to have a non-empty string ${key}`);
  }
  return value;
}

export type FakeModule = { readonly declaration: ModuleDeclaration; readonly alias: string; readonly record: Readonly<Record<string, unknown>> };
export type FakeDependencies = {
  readonly fakes: readonly FakeModule[];
  readonly providers: ReadonlyMap<string, readonly string[]>;
};

/** Checks the declaration and the dependency record synchronously, then turns every dependency into a fake. */
export function fakeDependencies(declaration: unknown, dependencies: unknown): FakeDependencies {
  if (!isRecord(declaration)) {
    throw invalid("isolate() requires a module declaration");
  }
  const moduleId = text(declaration, "moduleId", "the declaration");
  const implementationId = text(declaration, "implementationId", "the declaration");
  const provides = ownData(declaration, "provides").value;
  const slots = ownData(declaration, "slots").value;
  if (!Array.isArray(provides) || !Array.isArray(slots)) {
    throw invalid("isolate() requires a declaration with provides and slots arrays");
  }
  const entries: readonly unknown[] = [...provides as readonly unknown[], ...slots as readonly unknown[]];
  if (!isRecord(dependencies)) {
    throw invalid("isolate() requires a dependency record");
  }
  const ids = [moduleId, implementationId];
  for (const entry of entries) {
    if (!isRecord(entry)) {
      throw invalid("isolate() requires provides and slots entries to be records");
    }
    ids.push(text(entry, "capabilityId", "every provides and slots entry"));
  }
  const reserved = ids.find(inSynthetic);
  if (reserved !== undefined) {
    throw invalid(`isolate() reserves the ${SYNTHETIC}/ id prefix for generated fakes: ${reserved}`);
  }

  const fakes: FakeModule[] = [];
  const providers = new Map<string, readonly string[]>();
  const fake = (capabilityId: string, compatibility: unknown, value: unknown): string => {
    const alias = `fake${String(fakes.length)}`;
    const id = `${SYNTHETIC}/fake-${String(fakes.length)}`;
    fakes.push({
      alias,
      declaration: {
        kind: "get-modular.module-declaration", schemaVersion: 1, moduleId: id, implementationId: id,
        owner: { authority: SYNTHETIC, path: ["fake"] },
        provides: [{ capabilityId, compatibility: { ...(compatibility as ModuleDeclaration["provides"][number]["compatibility"]) } }],
        slots: [],
      },
      record: { [capabilityId]: value },
    });
    return id;
  };
  for (const slot of slots as readonly Readonly<Record<string, unknown>>[]) {
    const slotId = text(slot, "slotId", "every slots entry");
    const capabilityId = text(slot, "capabilityId", "every slots entry");
    const { value: compatibility } = ownData(slot, "compatibility");
    const { value: cardinality } = ownData(slot, "cardinality");
    if (!isRecord(compatibility) || !isRecord(cardinality)) {
      throw invalid(`isolate() requires slot ${slotId} to have compatibility and cardinality records`);
    }
    const supplied = ownData(dependencies, slotId);
    if (!supplied.present) {
      throw invalid(`isolate() requires an own data property for slot ${slotId} in dependencies`);
    }
    const { value } = supplied;
    const kind = ownData(cardinality, "kind").value;
    const chosen: string[] = [];
    if (kind === "many") {
      if (!Array.isArray(value)) {
        throw invalid(`isolate() requires slot ${slotId} to be an array`);
      }
      for (let index = 0; index < value.length; index += 1) {
        const element = ownData(value, index);
        if (!element.present) {
          throw invalid(`isolate() requires slot ${slotId} to be a dense array of data elements`);
        }
        chosen.push(fake(capabilityId, compatibility, element.value));
      }
    } else if (kind !== "optional" || value !== undefined) {
      chosen.push(fake(capabilityId, compatibility, value));
    }
    providers.set(slotId, chosen);
  }
  return { fakes, providers };
}
