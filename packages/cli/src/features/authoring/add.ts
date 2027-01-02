import { join } from "node:path";
import { syntax as ast } from "../../codemods/project.js";
import type { Edit, EditDiagnostic, Finding, Observation, SourceFile } from "../../contracts.js";
import type { AddRequest } from "./add-request.js";
import { CreateRefusal, inspectDirectory, validateEditPaths } from "./create-files.js";
import { applyEdits, type EditReceipt } from "./edit-files.js";
import { includesDescriptor, planFeatureMap } from "./feature-map.js";
import { camel, title, tutorialFeature } from "./feature-template.js";
import { planGroupMembership } from "./group.js";
import { hasEntry } from "./add-shapes.js";
import { declarationKey, inspectSources, ManualResolution, reject, type Declaration, type Source, type SourceProject } from "./source-project.js";

import { featurePath, featureRoot, inventory, property, sourceFiles } from "./project-sources.js";
import { fileEntry, fileProviderEdits, firstFileProvider, isProjectsFileProvider } from "./projects-file-provider.js";

type ModuleRequest = Extract<AddRequest, { readonly target: "module" }>;
type Plan = { readonly edits: readonly Edit[]; readonly messages: readonly string[]; readonly diagnostics: readonly EditDiagnostic[];
  readonly moduleId?: string; readonly implementationId?: string };
const noEdits = { edits: [], messages: [], diagnostics: [] } as const;
const diagnostic = (code: string, path: string): EditDiagnostic => ({ code, path, start: 0, end: 0 });
const error = (code: string, path: string): Plan => ({ ...noEdits, diagnostics: [diagnostic(code, path)] });

function providesDescriptor(project: SourceProject, source: Source, call: ast.CallExpression, descriptor: Declaration): boolean {
  const provides = property(call.arguments[0], "provides");
  return provides !== undefined && ast.isArrayLiteralExpression(provides) && provides.elements.some(node =>
    ast.isCallExpression(node) && ast.isPropertyAccessExpression(node.expression)
    && node.expression.name.getText() === "provide" && ast.isIdentifier(node.expression.expression)
    && declarationKey(project.binding(source, node.expression.expression.getText(), node.expression.expression)) === declarationKey(descriptor));
}

type Selection = Parameters<typeof planFeatureMap>[1] & { readonly kind: "add" };

function selectModule(project: SourceProject, request: ModuleRequest, requireScopedFile: boolean) {
  const { contracts, implementations } = inventory(project);
  const base = featurePath(request.feature);
  const entryPath = `${base}/${request.file}.module.ts`;
  const descriptor = contracts.get(request.provides);
  if (descriptor === undefined) {
    return reject("add.contract-id-not-found", { path: entryPath });
  }
  const ownerPath = descriptor.file.path;
  const ownerName = /^src\/features\/([^/]+)\/composition\/[^/]+\.contracts\.ts$/u.exec(ownerPath)?.[1];
  if (ownerName === undefined || !descriptor.file.exports.has(descriptor.name)) {
    return reject("add.public-descriptor-required", { path: ownerPath, node: descriptor.node });
  }
  const moduleId = request.moduleId ?? `${request.provides.split("/")[0]}/${request.feature}/${request.file}`;
  const implementationId = request.implementationId ?? `${moduleId}/default`;
  const selected = implementations.get(implementationId);
  const entryFile = project.sources.get(entryPath);
  if (entryFile === undefined) {
    if (selected !== undefined) {
      return reject("add.implementation-owned-elsewhere", { path: selected.file.path, node: selected.call });
    }
    return { kind: "missing" as const, entryPath, moduleId, implementationId, descriptorName: descriptor.name };
  }
  const entryName = camel(request.file) + "Module";
  const entry = project.exported(entryFile, entryName);
  if (selected === undefined || selected.moduleId !== moduleId || !hasEntry(project, entry, selected.call, requireScopedFile, descriptor)
    || !providesDescriptor(project, selected.file, selected.call, descriptor)) {
    return reject("add.manual-module", { path: entryPath, node: entry.node });
  }
  const types = title(request.feature);
  const path = `${base}/${request.feature}.contracts.ts`;
  let mapSource: Selection["source"] = { path: ownerPath, exportName: descriptor.name, kind: "descriptor" };
  if (ownerPath !== path) {
    const exportName = title(ownerName) + "Contracts";
    const union = project.exported(descriptor.file, exportName);
    if (!includesDescriptor(project, union, descriptor)) {
      return reject("add.descriptor-not-in-public-union", { path: ownerPath, node: descriptor.node });
    }
    mapSource = { path: ownerPath, exportName, kind: "union" };
  }
  const map = { kind: "add", path, contracts: types + "Contracts", capabilities: types + "Capabilities", source: mapSource } as const;
  const group = {
    kind: "add", path: `${base}/${request.feature}.group.ts`, group: camel(request.feature) + "Group",
    entry: { path: entryPath, exportName: entryName },
  } as const;
  return { kind: "found" as const, moduleId, implementationId, map, group };
}

function replaceSnapshot(sources: readonly SourceFile[], edits: readonly Edit[]): readonly SourceFile[] {
  const changes = new Map(edits.map(edit => [edit.path, edit]));
  return sources.map(source => {
    const edit = changes.get(source.relativePath);
    if (edit === undefined) {
      return source;
    }
    if (source.text !== edit.before) {
      throw new CreateRefusal("add.overlapping-edits", edit.path);
    }
    return { ...source, text: edit.after };
  });
}

async function planModule(sources: readonly SourceFile[], request: ModuleRequest, requireScopedFile = false): Promise<Plan> {
  if (sources.length === 0) {
    return error("add.contract-id-not-found", ".");
  }
  const selection = await inspectSources(sources, project => selectModule(project, request, requireScopedFile));
  const { moduleId, implementationId } = selection;
  const identity = { moduleId, implementationId };
  if (selection.kind === "missing") {
    return {
      ...error("add.authored-module-required", selection.entryPath), ...identity,
      messages: [
        `In its declaration, set provides: [${selection.descriptorName}.provide()]. Use the selected module and implementation IDs.`,
        `In ${selection.entryPath}, export ${camel(request.file)}Module using implement<${title(request.feature)}Capabilities>() with the declaration and real factory.`,
        "Then run this command again to update the contract map and group membership.",
      ],
    };
  }
  const featureSources = sources.filter(source => source.relativePath !== "composition.ts");
  const map = await planFeatureMap(featureSources, selection.map);
  if (!map.complete) {
    return { ...noEdits, ...identity, diagnostics: map.diagnostics };
  }
  const withMap = replaceSnapshot(featureSources, map.edits);
  const group = await planGroupMembership(withMap, selection.group);
  if (!group.complete) {
    return { ...noEdits, ...identity, diagnostics: group.diagnostics };
  }
  const edits = [...map.edits, ...group.edits];
  if (new Set(edits.map(edit => edit.path)).size !== edits.length) {
    return { ...error("add.overlapping-edits", "."), ...identity };
  }
  if (edits.length > 0) {
    const updated = replaceSnapshot(withMap, group.edits);
    const verification = await planFeatureMap(updated, selection.map);
    if (!verification.complete || verification.edits.length !== 0) {
      return { ...error("add.unstable-plan", selection.map.path), ...identity };
    }
  }
  return { ...noEdits, ...identity, edits };
}

async function planFeature(root: string, sources: readonly SourceFile[], request: Extract<AddRequest, { readonly target: "feature" }>): Promise<Plan> {
  if (request.first === undefined) {
    return { ...noEdits, messages: ["Keep a private helper for local code. Select --first-module for a replaceable implementation, composition boundary or independent owner."] };
  }
  const prefix = `${featureRoot}/${request.feature}`;
  const moduleId = `${request.namespace}/${request.feature}/${request.first}`;
  const implementationId = `${moduleId}/default`;
  const edits = tutorialFeature(request.feature, request.first, moduleId);
  const layout = await inspectDirectory(join(root, "src"), true);
  const features = layout.target !== null && layout.names.includes("features")
    ? await inspectDirectory(join(root, featureRoot)) : null;
  if (features !== null) {
    const occupied = await inspectDirectory(join(root, prefix), true);
    if (occupied.target !== null) {
      if (!sources.some(source => source.relativePath.startsWith(prefix + "/composition/"))) {
        return error("add.feature-occupied", prefix);
      }
      const result = await planModule(sources, { kind: "add", mode: request.mode, directory: request.directory,
        target: "module", feature: request.feature, file: request.first, provides: moduleId });
      return result.diagnostics.length === 0 && result.edits.length === 0 ? result : error("add.feature-occupied", prefix);
    }
  }
  if (sources.length !== 0) {
    const claimed = await inspectSources(sources, project => inventory(project));
    if (claimed.moduleIds.has(moduleId) || claimed.contracts.has(moduleId) || claimed.implementations.has(implementationId)) {
      return error("add.identity-collision", prefix);
    }
  }
  return { ...noEdits, moduleId, implementationId, edits, messages: ["Tutorial example. Add a production root only after choosing the real contract and implementation."] };
}

async function planAdditionBase(root: string, sources: readonly SourceFile[], request: ModuleRequest): Promise<Plan> {
  if (!isProjectsFileProvider(request)) {
    return planModule(sources, request);
  }
  const first = await firstFileProvider(root, sources);
  if (first === undefined) {
    return planModule(sources, request);
  }
  const { moduleId, implementationId } = request;
  const ids = { moduleId, implementationId };
  if (first.state === "missing-body") {
    return {
      ...error("add.authored-module-required", fileEntry), ...ids,
      messages: [
        "Write is unavailable until you author the module and its scoped factory with acquisition and cleanup.",
        "The remaining mechanical files are project-store-file.declaration.ts, store-file.contracts.ts and store-file.group.ts.",
      ],
    };
  }

  const edits = fileProviderEdits();
  const completed = [...sources, first.source, ...edits.map(edit => ({ relativePath: edit.path, text: edit.after }))];
  const projected = await planModule(completed, request, true);
  if (projected.diagnostics.length !== 0) {
    return projected;
  }
  if (projected.edits.length !== 0) {
    return error("add.unstable-file-provider-plan", fileEntry);
  }
  return {
    ...noEdits, ...ids, edits,
    messages: [
      "The scoped factory matches a supported shape; run ownership tests to verify acquisition and cleanup.",
      "Select the new group in the separate File root and set independent expectations after applying these files.",
    ],
  };
}

const fileModuleEntry = "projectStoreFileModule";
const fileModuleFactory = "makeProjectStoreFileModule";

// Both refusals below are read-only: the supported generator needs the
// concrete module entry before it can prepare any mechanical file.
type FileIdentity = { readonly moduleId: string; readonly implementationId: string };

function fileEntryRefusal(project: SourceProject, identity: FileIdentity): Plan | undefined {
  const file = project.source(fileEntry);
  if (file.exports.has(fileModuleEntry)) {return undefined;}
  const mechanical = fileProviderEdits().map(edit => edit.path).join(", ");
  const factory = file.exports.has(fileModuleFactory) ? project.exported(file, fileModuleFactory) : undefined;
  if (factory !== undefined && ast.isFunctionDeclaration(factory.node) && factory.node.parameters.length > 0) {
    const parameters = factory.node.parameters.map(parameter => parameter.name.getText()).join(", ");
    return {
      ...noEdits, ...identity,
      diagnostics: [{ code: "add.possible-parameterized-export", path: factory.file.path,
        start: factory.node.getStart(), end: factory.node.end }],
      messages: [
        "An export with this name takes parameters and may need a manual group and composition. Its behavior and resource ownership were not checked.",
        `${fileModuleFactory}(${parameters}) is the only matching export and ${fileModuleEntry} is not exported, so no concrete module entry exists for the declaration or group.`,
        "Write is refused: the tool does not choose call arguments, a composition directory, a mode or a resource owner, and it does not execute project code to check acquisition and cleanup.",
        `Author ${fileModuleEntry} at the call site that owns the composition directory, mode and resource; a later run then previews only ${mechanical}.`,
      ],
    };
  }
  return {
    ...noEdits, ...identity,
    diagnostics: [diagnostic("authoring.unresolved-export", fileEntry)],
    messages: [
      `${fileEntry} does not export the concrete ${fileModuleEntry} entry.`,
      `Write is refused. Export ${fileModuleEntry} from your scoped factory, or complete the declaration, contracts map and group manually.`,
      `This command prepares only ${mechanical}, and only after that entry exists and its supported scoped shape is confirmed.`,
    ],
  };
}

async function planAddition(root: string, sources: readonly SourceFile[], request: ModuleRequest): Promise<Plan> {
  try {
    return await planAdditionBase(root, sources, request);
  } catch (cause) {
    const issue = cause instanceof ManualResolution && cause.diagnostics.length === 1 ? cause.diagnostics[0] : undefined;
    if (!isProjectsFileProvider(request) || issue?.code !== "authoring.unresolved-export" || issue.path !== fileEntry) {throw cause;}
    const identity: FileIdentity = { moduleId: request.moduleId, implementationId: request.implementationId };
    let refusal: Plan | undefined;
    try {
      refusal = await inspectSources(sources, project => fileEntryRefusal(project, identity));
    } catch (inspectionError) {
      if (inspectionError instanceof ManualResolution) {throw cause;}
      throw inspectionError;
    }
    if (refusal === undefined) {throw cause;}
    return refusal;
  }
}

type AddData = Readonly<{
  state: string; moduleId?: string; implementationId?: string;
  edits: readonly { readonly path: string; readonly before: string | null; readonly after: string }[];
  messages: readonly string[];
  applied: readonly string[]; pending: readonly string[]; restored: readonly string[];
  retainedStage?: string;
  recovery: readonly { readonly path: string; readonly backup: string | null }[];
}>;
type AddObservation = Observation & { readonly data?: AddData };

async function applyPlanEdits(
  root: string, request: AddRequest, plan: Plan, findings: Finding[], checks: string[],
): Promise<EditReceipt | undefined> {
  if (findings.length !== 0 || plan.edits.length === 0) {return undefined;}
  if (request.mode === "write") {
    const receipt = await applyEdits(root, plan.edits);
    if (receipt.issue !== undefined) {
      findings.push({ status: "incomplete", issue: receipt.issue });
    } else {
      checks.push("authoring-write");
    }
    return receipt;
  }
  if (request.mode === "check") {
    findings.push({ status: "failed", issue: { code: "add.changes-required" } });
  }
  return undefined;
}

function failureDiagnostics(caught: unknown): readonly EditDiagnostic[] {
  if (caught instanceof ManualResolution) {return caught.diagnostics;}
  if (caught instanceof CreateRefusal) {return [diagnostic(caught.code, caught.path)];}
  return [diagnostic("add.project-unreadable", ".")];
}

export async function addToProject(root: string, request: AddRequest): Promise<AddObservation> {
  try {
    const sources = await sourceFiles(root);
    const plan = request.target === "module" ? await planAddition(root, sources, request) : await planFeature(root, sources, request);
    validateEditPaths(plan.edits);
    const checks = ["authoring-source"];
    const findings: Finding[] = plan.diagnostics.map(({ code, path, start, end }) => ({
      status: "incomplete", issue: { code, path, details: { start, end } },
    }));
    const receipt = await applyPlanEdits(root, request, plan, findings, checks);
    return {
      checks, findings, data: {
        state: findings.some(item => item.status === "incomplete") ? "incomplete" : request.mode,
        ...(plan.moduleId === undefined ? {} : { moduleId: plan.moduleId }),
        ...(plan.implementationId === undefined ? {} : { implementationId: plan.implementationId }),
        edits: plan.edits.map(({ path, before, after }) => ({ path, before, after })),
        messages: plan.messages,
        applied: receipt?.applied ?? [], pending: receipt?.pending ?? [], restored: receipt?.restored ?? [], recovery: receipt?.recovery ?? [],
        ...(receipt?.retainedStage === undefined ? {} : { retainedStage: receipt.retainedStage }),
      },
    };
  } catch (caught) {
    const issues = failureDiagnostics(caught);
    const manualFile = isProjectsFileProvider(request) && issues.some(({ code }) => code === "add.manual-module");
    return { checks: [], findings: issues.map(({ code, path, start, end }) => ({ status: "incomplete", issue: { code, path, details: { start, end } } })),
      ...(manualFile ? { data: { state: "incomplete", edits: [], applied: [], pending: [], restored: [], recovery: [], messages: [
        "File provider wiring could not be confirmed. Complete the declaration, contracts map and group manually, then run ownership and behavior tests.",
      ] } } : {}) };
  }
}

export function formatAdd(result: AddObservation): string {
  const lines = result.findings.map(({ issue }) => [issue.code, issue.path,
    issue.details === undefined ? undefined : JSON.stringify(issue.details)].filter(part => part !== undefined).join(" "));
  const data = result.data;
  if (data !== undefined) {
    if (data.moduleId !== undefined) {lines.push("Module " + data.moduleId);}
    if (data.implementationId !== undefined) {lines.push("Implementation " + data.implementationId);}
    lines.push(...data.messages);
    for (const { path, before } of data.edits) {lines.push((before === null ? "create " : "edit ") + path);}
    for (const path of data.applied) {lines.push("applied " + path);}
    for (const path of data.pending) {lines.push("pending " + path);}
    for (const path of data.restored) {lines.push("restored " + path);}
    for (const { path, backup } of data.recovery) {lines.push("preserved " + path + (backup === null ? "" : " (original at " + backup + ")"));}
    if (data.retainedStage !== undefined) {lines.push("Staging directory retained at " + data.retainedStage);}
    if (data.edits.length === 0 && data.messages.length === 0 && result.findings.length === 0) {lines.push("No edits required.");}
  }
  return lines.join("\n") + "\n";
}
