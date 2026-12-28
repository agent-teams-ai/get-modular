import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  assemblyFor, declareModule, defineContract, formatFailure, group, implement, wrapEntry,
  type AnyEntry, type AssemblyPreparationResult, type CapabilitiesOf,
} from "@get-modular/assembly";
import {
  decodePrepareFailure, type CoreIssue, type PrepareFailureReport,
} from "../../architecture/tooling/gm-cli-test/prepare-failure-report.ts";
import type { ProjectsMemoryCapabilities } from "./consumer-fixtures/projects-history/src/composition/projects-memory.root.ts";
import { historyModule } from "./consumer-fixtures/projects-history/src/features/history/composition/history.module.ts";
import { ProjectStore } from "./consumer-fixtures/projects-history/src/features/projects/composition/projects.contracts.ts";
import { projectSessionInput } from "./consumer-fixtures/projects-history/src/features/projects/composition/projects.inputs.ts";
import { renameModule } from "./consumer-fixtures/projects-history/src/features/projects/composition/rename.module.ts";
import type { ProjectStorePort } from "./consumer-fixtures/projects-history/src/features/projects/contracts/project-store.ts";
import { projectStoreFileModule } from "./consumer-fixtures/projects-history/src/features/store-file/composition/project-store-file.module.ts";
import { projectStoreMemoryModule } from "./consumer-fixtures/projects-history/src/features/store-memory/composition/project-store-memory.module.ts";

type PreparationFailure = Extract<AssemblyPreparationResult<never>, { status: "failed" }>;

function capture(failure: PreparationFailure): PrepareFailureReport {
  const header = { version: 1, kind: "prepare-failure", code: failure.error.code };
  let issues: unknown;
  if (failure.error.code === "assembly.prepare.unresolved-binding") {
    issues = failure.error.cause;
  } else {
    assert.equal(failure.error.code, "assembly.prepare.core-rejected");
    const diagnostic = failure.diagnostics.at(0);
    assert.ok(diagnostic !== undefined);
    const { path } = diagnostic;
    if (diagnostic.code === "profile.unreachable-selection") {
      issues = [{ code: diagnostic.code, phase: diagnostic.phase, path, coordinate: diagnostic.coordinate }] satisfies readonly CoreIssue[];
    } else {
      assert.ok(diagnostic.code === "binding.compatibility-mismatch");
      issues = [{
        code: diagnostic.code, phase: diagnostic.phase, path, coordinate: diagnostic.coordinate,
        expectedToken: diagnostic.details.expectedCompatibility.token, actualToken: diagnostic.details.actualCompatibility.token,
      }] satisfies readonly CoreIssue[];
    }
  }
  const report = decodePrepareFailure({ ...header, issues });
  assert.ok(report !== undefined, "the current prepare result has a supported redacted carrier");
  return report;
}

const RevisedStore = defineContract<ProjectStorePort>()({ id: ProjectStore.id, revision: 2 });
const wrongStore = implement<CapabilitiesOf<typeof RevisedStore>>()(
  declareModule({
    moduleId: "example/projects/store-revised",
    implementationId: "example/projects/store-revised/default",
    owner: { authority: "example", path: ["store-revised"] },
    provides: [RevisedStore.provide()], slots: [],
  }),
  async () => {throw new Error("a prepare must never run the fixture factory");},
);

export async function captureProjectsFailures() {
  const api = assemblyFor<ProjectsMemoryCapabilities>();
  const calls: string[] = [];
  function observe<E extends AnyEntry>(entry: E): E {
    return wrapEntry(entry, factory => (dependencies, context) => {
      calls.push(entry.declaration.implementationId);
      return factory(dependencies, context);
    });
  }
  const rename = observe(renameModule);
  const history = observe(historyModule);
  const foundations = [group("projects", [rename]), group("history", [history])] as const;
  const memory = group("store-memory", [observe(projectStoreMemoryModule)]);
  const file = group("store-file", [observe(projectStoreFileModule)]);
  const base = {
    profileId: "example/projects-prepare-failure-test",
    roots: { projects: rename, history },
    inputs: { session: projectSessionInput },
  };
  const selectMemory = {
    consumerImplementationId: rename.declaration.implementationId,
    slotId: "store",
    providerImplementationIds: [projectStoreMemoryModule.declaration.implementationId],
  };
  const both = { ...base, modules: [...foundations, memory, file] as const };
  const missing = await api.prepare({ ...base, modules: foundations });
  const ambiguous = await api.prepare(both);
  const unreachable = await api.prepare({ ...both, bindings: [selectMemory] });
  // Only this rejecting case crosses the typed API boundary with incompatible revisions.
  const incompatible: unknown = await Reflect.apply(api.prepare, api, [{
    ...base, modules: [...foundations, group("store-revised", [observe(wrongStore)])],
  }]);
  assert.ok(typeof incompatible === "object" && incompatible !== null && "status" in incompatible
    && incompatible.status === "failed" && "error" in incompatible && "diagnostics" in incompatible);
  // The originating callable is the real Assembly prepare. Its failed branch has these exact fields.
  const wrongRevision = incompatible as PreparationFailure;

  const corrected = await api.prepare({ ...base, modules: [...foundations, memory], bindings: [selectMemory] });
  assert.equal(corrected.status, "prepared");
  const storeRow = corrected.composition.plan.bindings.find(row =>
    row.consumerImplementationId === selectMemory.consumerImplementationId && row.slotId === selectMemory.slotId);
  assert.deepEqual(storeRow?.providerImplementationIds, selectMemory.providerImplementationIds);
  assert.equal(calls.length, 0, "prepare success and refusal must preserve zero factory calls");

  assert.equal(missing.status, "failed");
  assert.equal(ambiguous.status, "failed");
  assert.equal(unreachable.status, "failed");
  const failures = {
    "missing-store.json": missing,
    "ambiguous-store.json": ambiguous,
    "unreachable-store.json": unreachable,
    "incompatible-store.json": wrongRevision,
  };
  return Object.entries(failures).map(([name, failure]) => ({
    name, report: capture(failure),
    trustedExplanation: formatFailure(failure, { includeAuthoringContext: true }),
  }));
}

if (import.meta.main) {
  const [flag, directory, ...extra] = process.argv.slice(2);
  if (flag !== "--out" || directory === undefined || directory === "" || directory.startsWith("-") || extra.length !== 0) {
    process.stderr.write("Usage: node tests/qualification/projects-failure-export.ts --out <new-directory>\n");
    process.exitCode = 64;
  } else {
    try {
      const failures = await captureProjectsFailures();
      await mkdir(directory);
      for (const { name, report } of failures) {
        await writeFile(join(directory, name), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
      }
    } catch {
      process.stderr.write("Projects failure export refused. Review the TEST preparation or select a new output directory.\n");
      process.exitCode = 1;
    }
  }
}
