import { assemblyFor, input as inputEntry } from "@get-modular/assembly";
import type { AnyEntry, CapabilitiesProvidedBy, DependenciesOf, InstanceOf } from "@get-modular/assembly";
import { compileComposition } from "@get-modular/core";
import type { ModuleDeclaration } from "@get-modular/core";
import { createScope } from "@get-modular/resources";
import type { Resources, Scope } from "@get-modular/resources";
import { ConformanceError, invalid } from "../errors/errors.js";
import { fakeDependencies, isRecord, SYNTHETIC } from "./fakes.js";
import { ownMemberViolations, portViolationError } from "../ports/own-members.js";
import type { Isolated, LooseAssembly, LooseOutcome } from "./types.js";

const makeInput: (declaration: ModuleDeclaration) => unknown = inputEntry() as never;

function failure(implementationId: string, outcome: LooseOutcome, complete: boolean, debts: number): string {
  const closed = complete ? "complete" : `incomplete with ${String(debts)} debt(s)`;
  return outcome.status === "failed"
    ? `${implementationId} failed in phase ${outcome.phase} with ${outcome.code}; its scope closed ${closed}`
    : `${implementationId} was cancelled before it was built; its scope closed ${closed}`;
}

/**
 * Builds one module through a real Assembly run: each dependency becomes an input module of its own, so the
 * module sees the same frozen records, the same product check and the same scope as in production. The entry
 * already carries its adapter, so no `scoped` is applied here.
 */
export async function isolate<const E extends AnyEntry>(
  entry: E,
  input: {
    readonly dependencies: DependenciesOf<E>;
    readonly signal?: AbortSignal | undefined;
    /** Open the module's scope under this one instead of a new root scope. */
    readonly within?: Resources | undefined;
  },
): Promise<Isolated<InstanceOf<E>, CapabilitiesProvidedBy<E>>> {
  if (!isRecord(entry) || !isRecord(input)) {
    throw invalid("isolate() requires a module entry and an input record");
  }
  const { fakes, providers } = fakeDependencies(entry.declaration, input.dependencies);
  const declaration: ModuleDeclaration = entry.declaration;
  const assembly: LooseAssembly = assemblyFor<{}>() as never;

  const declarations: ModuleDeclaration[] = [declaration, ...fakes.map(fake => fake.declaration)];
  const composition = await compileComposition({
    declarations,
    profile: {
      kind: "get-modular.composition-profile", schemaVersion: 1, profileId: `${SYNTHETIC}/isolate`,
      roots: [declaration.moduleId],
      selections: declarations.map(({ moduleId, implementationId }) => ({ moduleId, implementationId })),
      bindings: declaration.slots.map(slot => ({
        consumerImplementationId: declaration.implementationId,
        slotId: slot.slotId,
        providerImplementationIds: providers.get(slot.slotId) ?? [],
      })),
    },
  });
  if (!composition.ok) {
    throw new ConformanceError("conformance.isolate.construction-failed",
      `${declaration.implementationId} cannot be composed with its dependencies: ${composition.diagnostics.map(diagnostic => diagnostic.code).join(", ")}`,
      { details: { diagnostics: composition.diagnostics } });
  }

  const inputEntries = Object.fromEntries(fakes.map(fake => [fake.alias, makeInput(fake.declaration)]));
  const preparation = await assembly.prepare({
    composition, modules: [entry], roots: { module: entry },
    ...fakes.length === 0 ? {} : { inputs: inputEntries },
  });
  if (preparation.status !== "prepared") {
    throw new ConformanceError("conformance.isolate.construction-failed",
      `${declaration.implementationId} was not prepared: ${preparation.error.code}`,
      { cause: preparation.error.cause, details: { preparation } });
  }

  const scope: Scope = input.within === undefined
    ? createScope({ name: "isolate" })
    : input.within.child({ name: "isolate" });
  let outcome: LooseOutcome;
  try {
    outcome = await preparation.prepared.run({
      ...input.signal === undefined ? {} : { signal: input.signal },
      scope: scope.resources,
      ...fakes.length === 0 ? {} : { inputs: Object.fromEntries(fakes.map(fake => [fake.alias, fake.record])) },
    });
  } catch (error) {
    await scope.control.close();
    throw error;
  }
  const created = outcome.status === "succeeded"
    ? outcome.created.find(candidate => candidate.implementationId === declaration.implementationId)
    : undefined;
  if (outcome.status !== "succeeded" || created === undefined) {
    const report = await scope.control.close();
    throw new ConformanceError("conformance.isolate.construction-failed",
      failure(declaration.implementationId, outcome, report.complete, report.debts.length),
      { cause: outcome.status === "failed" ? outcome.cause : outcome.status === "cancelled" ? outcome.reason : undefined,
        details: { outcome, report } });
  }
  let violations: ReturnType<typeof ownMemberViolations>;
  try {
    violations = ownMemberViolations([created]);
  } catch (error) {
    await scope.control.close();
    throw error;
  }
  if (violations.length > 0) {
    const report = await scope.control.close();
    throw portViolationError(violations, { report });
  }
  return {
    instance: outcome.roots["module"] as InstanceOf<E>,
    capabilities: created.capabilities as CapabilitiesProvidedBy<E>,
    close: () => scope.control.close(),
    [Symbol.asyncDispose]: () => scope.control[Symbol.asyncDispose](),
  };
}
