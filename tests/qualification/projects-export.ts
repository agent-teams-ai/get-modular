import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { assemblyFor, entriesOf, group, wrapEntry, type AnyEntry, type Assembly, type AssemblyPreparationResult, type CapabilitySchema, type ModuleGroup, type RunInputs, type SuccessfulComposition } from "@get-modular/assembly";
import type { ModuleDeclaration } from "@get-modular/core";

import { composeProjectsFile, type ProjectsFileCapabilities } from "./consumer-fixtures/projects-history/src/composition/projects-file.root.ts";
import { composeProjectsMemory, type ProjectsMemoryCapabilities } from "./consumer-fixtures/projects-history/src/composition/projects-memory.root.ts";
import { ProjectSession } from "./consumer-fixtures/projects-history/src/features/projects/composition/projects.contracts.ts";
import { createProjectWriteAuthority } from "./consumer-fixtures/projects-history/src/features/projects/composition/write-authority.ts";
import type { projectSessionInput } from "./consumer-fixtures/projects-history/src/features/projects/composition/projects.inputs.ts";

type BuildIdentity = {
  readonly buildId: string;
  readonly packages: Readonly<Record<string, string>>;
};

const packageNames = ["@get-modular/core", "@get-modular/assembly", "@get-modular/resources"] as const;
const privateCallerOptions = { inputs: { session: {
  [ProjectSession.id]: { readableProjectIds: ["d41-private-caller-project"], writeAuthority: createProjectWriteAuthority([]).authority },
} } } satisfies { readonly inputs: RunInputs<{ readonly session: typeof projectSessionInput }> };

function identifyBuild(): BuildIdentity {
  const hash = createHash("sha256");
  const packages: Record<string, string> = {};
  function addTree(label: string, directory: string, suffix: string): void {
    const files = readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(suffix))
      .map((entry) => relative(directory, join(entry.parentPath, entry.name)))
      .toSorted();
    assert.ok(files.length > 0);
    for (const file of files) {
      const bytes = readFileSync(join(directory, file));
      hash.update(JSON.stringify([label, file.split(sep).join("/"), bytes.length])).update(bytes);
    }
  }
  for (const name of packageNames) {
    const dist = dirname(fileURLToPath(import.meta.resolve(name)));
    const manifest: unknown = JSON.parse(readFileSync(join(dist, "../package.json"), "utf8"));
    assert.ok(typeof manifest === "object" && manifest !== null && "name" in manifest && manifest.name === name
      && "version" in manifest && typeof manifest.version === "string");
    packages[name] = manifest.version;
    hash.update(JSON.stringify([name, manifest.version]));
    addTree(name, dist, ".js");
  }
  addTree("projects-history", fileURLToPath(new URL("./consumer-fixtures/projects-history/src/", import.meta.url)), ".ts");
  return { buildId: `sha256:${hash.digest("hex")}`, packages };
}

function wireCompatibility({ family, familyVersion, token }: ModuleDeclaration["provides"][number]["compatibility"]) {
  return { family, familyVersion, token };
}

function wireDeclaration(declaration: ModuleDeclaration): ModuleDeclaration {
  const { kind, schemaVersion, moduleId, implementationId, owner, provides, slots } = declaration;
  return {
    kind, schemaVersion, moduleId, implementationId,
    owner: { authority: owner.authority, path: [...owner.path] },
    provides: provides.map(({ capabilityId, compatibility }) => ({ capabilityId, compatibility: wireCompatibility(compatibility) })),
    slots: slots.map(({ capabilityId, compatibility, slotId, cardinality }) => ({
      capabilityId, compatibility: wireCompatibility(compatibility), slotId,
      cardinality: cardinality.kind === "many"
        ? { kind: cardinality.kind, min: cardinality.min, max: cardinality.max, order: cardinality.order }
        : { kind: cardinality.kind },
    })),
  };
}

function snapshot(build: BuildIdentity, composition: SuccessfulComposition, source: readonly ModuleDeclaration[]) {
  const { plan, digest } = composition;
  const declarations = source.map(wireDeclaration);
  const selected = new Map(plan.selections.map(({ implementationId, moduleId }) => [implementationId, moduleId]));
  assert.equal(selected.size, plan.selections.length, "duplicate selected implementation");
  for (const { implementationId, moduleId } of declarations) {
    assert.equal(selected.get(implementationId), moduleId, "unexpected or repeated declaration");
    selected.delete(implementationId);
  }
  assert.equal(selected.size, 0, "missing selected declaration");
  return { version: 1, kind: "composition-snapshot", ...build, declarations, plan, digest } as const;
}

/** Trusted fixture adapter. Replaces authentic factories with counting wrappers without changing their declarations or scope. */
function observePreparation<C extends CapabilitySchema<C>>(options: { readonly omitStore?: boolean } = {}) {
  const real = assemblyFor<C>();
  const calls: string[] = [];
  const copies = new Map<AnyEntry, AnyEntry>();
  function observe(entry: AnyEntry): AnyEntry {
    const existing = copies.get(entry);
    if (existing !== undefined) {return existing;}
    const observed = wrapEntry(entry, (factory) => (dependencies, context) => {
      calls.push(entry.declaration.implementationId);
      return factory(dependencies, context);
    });
    copies.set(entry, observed);
    return observed;
  }
  function observeModule(module: AnyEntry | ModuleGroup): AnyEntry | ModuleGroup {
    if ("factory" in module) {return observe(module);}
    // M2's selected groups each own one entry. Keep their actual diagnostic paths.
    const member = module.members[0];
    assert.ok(module.members.length === 1 && member !== undefined, "unsupported Projects group");
    return group(module.name, [observeModule(member)]);
  }
  let declarations: readonly ModuleDeclaration[] = [];
  let prepareCalls = 0;
  const api: Assembly<C> = {
    prepare(input) {
      prepareCalls++;
      const modules = input.modules.filter((module) => options.omitStore !== true
        || "factory" in module || module.name !== "store-memory").map(observeModule);
      const roots = Object.fromEntries(Object.entries(input.roots).map(([alias, entry]) => [alias, observe(entry)]));
      declarations = [
        ...entriesOf(modules).map(({ declaration }) => declaration),
        ...Object.values(input.inputs ?? {}).map(({ declaration }) => declaration),
      ];
      // The mapped entries preserve their original declaration and scope brands via wrapEntry.
      // The private observer exposes the same Root and input types that the trusted root supplied.
      return real.prepare({ ...input, modules, roots } as typeof input);
    },
  };
  return { api, declarations: () => declarations, prepareCalls: () => prepareCalls, calls };
}

function strings(value: unknown): readonly string[] {
  assert.ok(Array.isArray(value));
  const entries: readonly unknown[] = value;
  return entries.map((entry) => {
    assert.ok(typeof entry === "string");
    return entry;
  });
}

function missingProvider(result: Extract<AssemblyPreparationResult<unknown>, { status: "failed" }>) {
  assert.equal(result.error.code, "assembly.prepare.unresolved-binding", "expected unresolved binding");
  const cause = result.error.cause;
  assert.ok(Array.isArray(cause) && cause.length === 1);
  const issue: unknown = cause[0];
  assert.ok(typeof issue === "object" && issue !== null
    && "consumerImplementationId" in issue && typeof issue.consumerImplementationId === "string"
    && "slotId" in issue && typeof issue.slotId === "string"
    && "capabilityId" in issue && typeof issue.capabilityId === "string"
    && "cardinality" in issue && issue.cardinality === "required" && "groupPath" in issue && "candidates" in issue);
  const { consumerImplementationId, slotId, capabilityId, cardinality } = issue;
  const candidates = strings(issue.candidates);
  assert.equal(candidates.length, 0);
  return { version: 1, kind: "prepare-failure", code: result.error.code, issues: [
    { consumerImplementationId, slotId, capabilityId, cardinality, groupPath: strings(issue.groupPath), candidates },
  ] } as const;
}

export async function exportProjectsSnapshots(out: string): Promise<void> {
  const memory = observePreparation<ProjectsMemoryCapabilities>();
  const file = observePreparation<ProjectsFileCapabilities>();
  const missing = observePreparation<ProjectsMemoryCapabilities>({ omitStore: true });
  const memoryPrepared = await composeProjectsMemory(memory.api);
  const filePrepared = await composeProjectsFile(file.api);
  const missingPrepared = await composeProjectsMemory(missing.api);
  assert.ok(memoryPrepared.status === "prepared" && filePrepared.status === "prepared");
  assert.equal(missingPrepared.status, "failed");

  const build = identifyBuild();
  const files = {
    "memory.json": snapshot(build, memoryPrepared.composition, memory.declarations()),
    "file.json": snapshot(build, filePrepared.composition, file.declarations()),
    "missing-store.json": missingProvider(missingPrepared),
  };
  const marker = privateCallerOptions.inputs.session[ProjectSession.id].readableProjectIds[0];
  assert.ok(marker !== undefined);
  for (const observer of [memory, file, missing]) {
    assert.equal(observer.prepareCalls(), 1);
    assert.equal(observer.calls.length, 0, "prepare must not call a factory");
  }

  const writes = Object.entries(files).map(([name, value]) => {
    const data = `${JSON.stringify(value, null, 2)}\n`;
    assert.ok(!data.includes(marker), "caller input leaked");
    return { name, data };
  });
  await mkdir(out);
  for (const { name, data } of writes) {
    await writeFile(join(out, name), data, { flag: "wx" });
  }
}

if (import.meta.main) {
  const [flag, out, ...extra] = process.argv.slice(2);
  if (flag !== "--out" || out === undefined || out === "" || out.startsWith("-") || extra.length !== 0) {
    process.stderr.write("Usage: node tests/qualification/projects-export.ts --out <new-directory>\n");
    process.exitCode = 64;
  } else {
    try {
      await exportProjectsSnapshots(out);
    } catch {
      process.stderr.write("Projects snapshot export refused. Check that the target is new and preparation is valid.\n");
      process.exitCode = 1;
    }
  }
}
