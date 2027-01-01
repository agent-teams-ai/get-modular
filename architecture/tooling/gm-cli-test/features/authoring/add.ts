import { join } from "node:path";
import { syntax as ast } from "../../../codemods/project.ts";
import type { Edit, EditDiagnostic, Finding, Observation, SourceFile } from "../../contracts.ts";
import type { AddRequest } from "./add-request.ts";
import { CreateRefusal, inspectDirectory, validateEditPaths } from "./create-files.ts";
import { applyEdits, type EditReceipt } from "./edit-files.ts";
import { includesDescriptor, planFeatureMap } from "./feature-map.ts";
import { camel, title, tutorialFeature } from "./feature-template.ts";
import { planGroupMembership } from "./group.ts";
import { declarationKey, inspectSources, ManualResolution, reject, type Declaration, type Source, type SourceProject } from "./source-project.ts";

import { featurePath, featureRoot, inventory, property, sourceFiles } from "./project-sources.ts";
import { fileAdapterImport, fileAdapterSource, fileEntry, fileProviderEdits, firstFileProvider, isProjectsFileProvider } from "./projects-file-provider.ts";

type ModuleRequest = Extract<AddRequest, { readonly target: "module" }>;
type Plan = { readonly edits: readonly Edit[]; readonly messages: readonly string[]; readonly diagnostics: readonly EditDiagnostic[];
  readonly moduleId?: string; readonly implementationId?: string };
const noEdits = { edits: [], messages: [], diagnostics: [] } as const;
const diagnostic = (code: string, path: string): EditDiagnostic => ({ code, path, start: 0, end: 0 });
const error = (code: string, path: string): Plan => ({ ...noEdits, diagnostics: [diagnostic(code, path)] });

function entryCall(entry: Declaration) {
  const call = ast.isVariableDeclaration(entry.node) ? entry.node.initializer : undefined;
  if (call === undefined || !ast.isCallExpression(call)) return undefined;
  if (ast.isCallExpression(call.expression)) return { call, parameters: [] as string[], wrapper: undefined };
  if (!ast.isIdentifier(call.expression) || call.arguments.length !== 0) return undefined;

  // Recognize a local, synchronous factory with a single direct return.
  const wrapper = entry.file.local(call.expression.getText(), call.expression);
  if (!ast.isFunctionDeclaration(wrapper) || wrapper.asteriskToken !== undefined
    || wrapper.modifiers?.some(modifier => modifier.kind === ast.SyntaxKind.AsyncKeyword)
    || wrapper.body?.statements.length !== 1
    || wrapper.parameters.some(parameter => !ast.isIdentifier(parameter.name)
      || (parameter.questionToken === undefined && parameter.initializer === undefined))) {
    return undefined;
  }
  const statement = wrapper.body.statements[0];
  if (statement === undefined || !ast.isReturnStatement(statement) || statement.expression === undefined
    || !ast.isCallExpression(statement.expression)) return undefined;
  return { call: statement.expression, parameters: wrapper.parameters.map(parameter => parameter.name.getText()), wrapper };
}

function objectBinding(parameter: ast.ParameterDeclaration | undefined, key: string): string | undefined {
  if (parameter === undefined || !ast.isObjectBindingPattern(parameter.name)) return undefined;
  const matches = parameter.name.elements.filter(element =>
    !element.dotDotDotToken && !element.initializer && element.name !== undefined && ast.isIdentifier(element.name)
    && (element.propertyName?.getText() ?? element.name.getText()) === key);
  return matches.length === 1 ? matches[0]!.name?.getText() : undefined;
}

function callbackExpression(callback: ast.ArrowFunction | ast.FunctionExpression, allowAwaitStatement: boolean): ast.Expression | undefined {
  if (!ast.isBlock(callback.body)) return callback.body;
  if (callback.body.statements.length !== 1) return undefined;
  const statement = callback.body.statements[0]!;
  return ast.isReturnStatement(statement) || (allowAwaitStatement && ast.isExpressionStatement(statement)
    && ast.isAwaitExpression(statement.expression)) ? statement.expression : undefined;
}

function directExpression(expression: ast.Expression | undefined): ast.Expression | undefined {
  while (expression !== undefined && (ast.isAwaitExpression(expression) || ast.isParenthesizedExpression(expression))) {
    expression = expression.expression;
  }
  return expression;
}

function bindsName(name: ast.BindingName | undefined, expected: string): boolean {
  if (name === undefined) return false;
  if (ast.isIdentifier(name)) return name.text === expected;
  return name.elements.some(element => ast.isBindingElement(element) && bindsName(element.name, expected));
}

// Only the selected no-argument wrapper's literal identity default is accepted.
function identityDefault(wrapper: ast.FunctionDeclaration | undefined, name: string): boolean {
  const matches = wrapper?.parameters.filter(parameter => ast.isIdentifier(parameter.name) && parameter.name.text === name) ?? [];
  const initializer = matches.length === 1 ? matches[0]!.initializer : undefined;
  if (initializer === undefined || !ast.isArrowFunction(initializer) || (initializer.modifiers?.length ?? 0) !== 0
    || initializer.parameters.length !== 1) return false;
  const argument = initializer.parameters[0]!;
  return ast.isIdentifier(argument.name) && argument.initializer === undefined && !argument.dotDotDotToken
    && ast.isIdentifier(initializer.body) && initializer.body.text === argument.name.text;
}

// Parameter defaults execute left to right before the factory body. Unknown
// expressions could mutate a previously initialized identity callback.
function safeWrapperDefaults(entry: Declaration, wrapper: ast.FunctionDeclaration | undefined): boolean {
  if (wrapper === undefined) return true;
  const names = new Set(wrapper.parameters.filter(parameter => ast.isIdentifier(parameter.name))
    .map(parameter => parameter.name.getText()));
  return wrapper.parameters.every(parameter => {
    const value = parameter.initializer;
    if (value === undefined) return true;
    if (ast.isArrowFunction(value)) return ast.isIdentifier(parameter.name) && identityDefault(wrapper, parameter.name.text);
    if (ast.isStringLiteralLikeNode(value) || ast.isNumericLiteral(value)
      || value.kind === ast.SyntaxKind.TrueKeyword || value.kind === ast.SyntaxKind.FalseKeyword
      || value.kind === ast.SyntaxKind.NullKeyword) return true;
    if (!ast.isIdentifier(value) || names.has(value.text)) return false;
    const locals = entry.file.locals.get(value.text);
    if (locals?.length !== 1 || !ast.isVariableDeclaration(locals[0]!)) return false;
    const declaration = locals[0];
    return ast.isVariableDeclarationList(declaration.parent) && (declaration.parent.flags & ast.NodeFlags.Const) !== 0;
  });
}

// Recognize a straight-line connection from the acquired owner's port to the
// returned descriptor. Unknown syntax is refused, not evaluated or certified.
function hasFileResult(
  project: SourceProject, entry: Declaration, descriptor: Declaration,
  factory: ast.ArrowFunction | ast.FunctionExpression | ast.FunctionDeclaration,
  wrapper: ast.FunctionDeclaration | undefined,
): boolean {
  const body = factory.body;
  if (body === undefined || !ast.isBlock(body) || body.statements.length < 2 || !safeWrapperDefaults(entry, wrapper)) return false;
  const first = body.statements[0]!;
  if (!ast.isVariableStatement(first) || (first.declarationList.flags & ast.NodeFlags.Const) === 0
    || first.declarationList.declarations.length !== 1) return false;
  const owned = first.declarationList.declarations[0]!;
  if (!ast.isIdentifier(owned.name)) return false;
  let scope: ast.Node | undefined = factory;
  while (scope !== undefined && scope !== wrapper) scope = scope.parent;
  const capturesWrapper = wrapper !== undefined && scope === wrapper;
  const values = new Set<string>();
  const isOwnedPort = (value: ast.Expression): boolean => ast.isPropertyAccessExpression(value)
    && ast.isIdentifier(value.expression) && value.expression.text === owned.name.getText() && value.name.text === "port";
  const isSource = (value: ast.Expression): boolean => isOwnedPort(value) || (ast.isIdentifier(value) && values.has(value.text));
  const last = body.statements.at(-1)!;
  if (!ast.isReturnStatement(last) || last.expression === undefined) return false;
  for (const statement of body.statements.slice(1, -1)) {
    if (!ast.isVariableStatement(statement) || (statement.declarationList.flags & ast.NodeFlags.Const) === 0
      || statement.declarationList.declarations.length !== 1) return false;
    const declaration = statement.declarationList.declarations[0]!;
    if (!ast.isIdentifier(declaration.name) || declaration.initializer === undefined
      || values.has(declaration.name.text) || declaration.name.text === owned.name.text) return false;
    const value = declaration.initializer;
    const direct = isSource(value);
    const identity = ast.isCallExpression(value) && ast.isIdentifier(value.expression)
      && value.expression.text !== owned.name.text && !values.has(value.expression.text)
      && !factory.parameters.some(parameter => bindsName(parameter.name, value.expression.getText()))
      && capturesWrapper && value.arguments.length === 1 && identityDefault(wrapper, value.expression.text) && isSource(value.arguments[0]!);
    if (!direct && !identity) return false;
    values.add(declaration.name.text);
  }
  if (!ast.isObjectLiteralExpression(last.expression) || last.expression.properties.length !== 2) return false;
  const caps = property(last.expression, "capabilities");
  const instance = property(last.expression, "instance");
  if (caps === undefined || !ast.isObjectLiteralExpression(caps) || caps.properties.length !== 1
    || instance === undefined || !ast.isObjectLiteralExpression(instance) || instance.properties.length !== 1) return false;
  const cap = caps.properties[0]!;
  if (!ast.isPropertyAssignment(cap) || !ast.isComputedPropertyName(cap.name)
    || !ast.isPropertyAccessExpression(cap.name.expression) || cap.name.expression.name.text !== "id"
    || !ast.isIdentifier(cap.name.expression.expression) || !isSource(cap.initializer)) return false;
  const descriptorName = cap.name.expression.expression.text;
  if (descriptorName === owned.name.text || values.has(descriptorName)
    || factory.parameters.some(parameter => bindsName(parameter.name, descriptorName))
    || wrapper?.parameters.some(parameter => bindsName(parameter.name, descriptorName))) return false;
  if (declarationKey(project.binding(entry.file, cap.name.expression.expression.text, cap.name.expression.expression))
    !== declarationKey(descriptor)) return false;
  const read = property(instance, "read");
  if (read === undefined || !ast.isPropertyAccessExpression(read) || read.name.text !== "read") return false;
  return isSource(read.expression) && read.expression.getText() === cap.initializer.getText();
}

// This is a deliberately narrow recognition of the authored tutorial fixture, not a proof of arbitrary factory semantics.
function hasScopedCallbacks(factory: ast.ArrowFunction | ast.FunctionExpression | ast.FunctionDeclaration, adapter: string): boolean {
  const resources = objectBinding(factory.parameters[1], "resources");
  if (resources === undefined || factory.body === undefined || !ast.isBlock(factory.body)
    || factory.parameters.some(parameter => bindsName(parameter.name, adapter))) return false;
  const calls: ast.CallExpression[] = [];
  const acquisitions: ast.CallExpression[] = [];
  let adapterReferences = 0;
  let shadowed = false;
  const visit = (node: ast.Node): void => {
    if (ast.isCallExpression(node) && ast.isPropertyAccessExpression(node.expression)
      && ast.isIdentifier(node.expression.expression) && node.expression.expression.text === resources
      && node.expression.name.text === "setup") calls.push(node);
    if (ast.isCallExpression(node) && ast.isIdentifier(node.expression) && node.expression.text === adapter) acquisitions.push(node);
    if (ast.isIdentifier(node) && node.text === adapter) adapterReferences++;
    if (ast.isVariableDeclaration(node) && bindsName(node.name, adapter)) shadowed = true;
    if (node.kind === ast.SyntaxKind.Parameter && bindsName((node as ast.ParameterDeclaration).name, adapter)) shadowed = true;
    if ((ast.isFunctionDeclaration(node) || ast.isClassDeclaration(node)) && node.name?.getText() === adapter) shadowed = true;
    node.forEachChild(visit);
  };
  factory.body.forEachChild(visit);
  if (shadowed || calls.length !== 1 || adapterReferences !== 1) return false;
  const call = calls[0]!;
  if (!ast.isAwaitExpression(call.parent) || !ast.isVariableDeclaration(call.parent.parent)
    || call.arguments.length !== 1) return false;
  const declaration = call.parent.parent;
  if (!ast.isVariableDeclarationList(declaration.parent) || !ast.isVariableStatement(declaration.parent.parent)
    || declaration.parent.parent.parent !== factory.body || factory.body.statements[0] !== declaration.parent.parent) return false;
  const acquisition = property(call.arguments[0], "setup");
  const cleanup = property(call.arguments[0], "cleanup");
  if (acquisition === undefined || cleanup === undefined
    || (!ast.isArrowFunction(acquisition) && !ast.isFunctionExpression(acquisition))
    || (!ast.isArrowFunction(cleanup) && !ast.isFunctionExpression(cleanup))) return false;
  const signal = objectBinding(acquisition.parameters[0], "signal");
  const acquire = directExpression(callbackExpression(acquisition, false));
  const owner = cleanup.parameters[0]?.name;
  const release = directExpression(callbackExpression(cleanup, true));
  return signal !== undefined && acquire !== undefined && ast.isCallExpression(acquire)
    && acquisitions.length === 1 && acquisitions[0] === acquire
    && ast.isIdentifier(acquire.expression) && acquire.expression.text === adapter
    && acquire.arguments.length >= 2 && ast.isIdentifier(acquire.arguments[1]!) && acquire.arguments[1]!.text === signal
    && owner !== undefined && ast.isIdentifier(owner) && release !== undefined && ast.isCallExpression(release)
    && ast.isPropertyAccessExpression(release.expression) && ast.isIdentifier(release.expression.expression)
    && release.expression.expression.text === owner.text && release.expression.name.text === "close" && release.arguments.length === 0;
}

function hasEntry(
  project: SourceProject, entry: Declaration, declaration: ast.CallExpression, requireScopedFile: boolean, descriptor: Declaration,
): boolean {
  const selected = entryCall(entry);
  if (selected === undefined) return false;
  const { call, parameters, wrapper } = selected;
  if (!ast.isCallExpression(call.expression) || !ast.isIdentifier(call.expression.expression)
    || parameters.includes(call.expression.expression.getText())
    || !entry.file.assemblyName(call.expression.expression, "implement", true)) {
    return false;
  }
  const [definition, factory, adapter] = call.arguments;
  if (definition === undefined || !ast.isIdentifier(definition) || parameters.includes(definition.getText())
    || factory === undefined || (ast.isIdentifier(factory) && parameters.includes(factory.getText()))) {
    return false;
  }
  const bound = project.binding(entry.file, definition.getText(), definition).node;
  if (!ast.isVariableDeclaration(bound) || bound.initializer !== declaration) {
    return false;
  }
  let fileAdapter: string | undefined;
  if (requireScopedFile) {
    const scope = adapter !== undefined && ast.isIdentifier(adapter) && !parameters.includes(adapter.getText())
      ? entry.file.imports.get(adapter.getText()) : undefined;
    const map = call.expression.typeArguments?.[0];
    const type = map !== undefined && ast.isTypeReferenceNode(map) && ast.isIdentifier(map.typeName)
      ? entry.file.imports.get(map.typeName.getText()) : undefined;
    const bodyAdapter = [...entry.file.imports].find(([, link]) => link.name === "openFileProjectStore"
      && link.specifier === fileAdapterImport && link.typeOnly !== true);
    if (scope?.specifier !== "@get-modular/resources" || scope.name !== "scoped" || scope.typeOnly === true
      || type?.specifier !== "./store-file.contracts.ts" || type.name !== "StoreFileCapabilities" || bodyAdapter === undefined) {
      return false;
    }
    const [local, link] = bodyAdapter;
    if (parameters.includes(local)) return false;
    const boundAdapter = project.binding(entry.file, local, link.node);
    if (boundAdapter.file.path !== fileAdapterSource || !ast.isFunctionDeclaration(boundAdapter.node)) {
      return false;
    }
    fileAdapter = local;
  }
  const binding = ast.isIdentifier(factory) ? project.binding(entry.file, factory.getText(), factory).node : factory;
  const factoryNode = ast.isVariableDeclaration(binding) ? binding.initializer : binding;
  if (factoryNode === undefined || (!ast.isArrowFunction(factoryNode) && !ast.isFunctionExpression(factoryNode)
    && !ast.isFunctionDeclaration(factoryNode))) {
    return false;
  }
  const body = factoryNode.body;
  return body !== undefined && (!requireScopedFile || (fileAdapter !== undefined && hasScopedCallbacks(factoryNode, fileAdapter)
    && hasFileResult(project, entry, descriptor, factoryNode, wrapper))) && (!ast.isBlock(body)
    || (body.statements.length > 0 && !(body.statements.length === 1 && body.statements[0]?.kind === ast.SyntaxKind.ThrowStatement)));
}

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
function fileEntryRefusal(project: SourceProject, request: ModuleRequest): Plan | undefined {
  const file = project.source(fileEntry);
  if (file.exports.has(fileModuleEntry)) return undefined;
  const identity = { moduleId: request.moduleId, implementationId: request.implementationId };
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
    if (!isProjectsFileProvider(request) || !(cause instanceof ManualResolution) || cause.diagnostics.length !== 1
      || cause.diagnostics[0]?.code !== "authoring.unresolved-export" || cause.diagnostics[0]?.path !== fileEntry) throw cause;
    let refusal: Plan | undefined;
    try {
      refusal = await inspectSources(sources, project => fileEntryRefusal(project, request));
    } catch (inspectionError) {
      if (!(inspectionError instanceof ManualResolution)) throw inspectionError;
    }
    return refusal ?? {
      ...noEdits, moduleId: request.moduleId, implementationId: request.implementationId,
      diagnostics: [diagnostic("authoring.unresolved-export", fileEntry)],
    };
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

export async function addToProject(root: string, request: AddRequest): Promise<AddObservation> {
  try {
    const sources = await sourceFiles(root);
    const plan = request.target === "module" ? await planAddition(root, sources, request) : await planFeature(root, sources, request);
    validateEditPaths(plan.edits);
    const checks = ["authoring-source"];
    const findings: Finding[] = plan.diagnostics.map(({ code, path, start, end }) => ({
      status: "incomplete", issue: { code, path, details: { start, end } },
    }));
    let receipt: EditReceipt | undefined;
    if (findings.length === 0 && plan.edits.length > 0) {
      if (request.mode === "write") {
        receipt = await applyEdits(root, plan.edits);
        if (receipt.issue !== undefined) {
          findings.push({ status: "incomplete", issue: receipt.issue });
        } else {
          checks.push("authoring-write");
        }
      } else if (request.mode === "check") {
        findings.push({ status: "failed", issue: { code: "add.changes-required" } });
      }
    }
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
    const issues = caught instanceof ManualResolution ? caught.diagnostics
      : caught instanceof CreateRefusal ? [diagnostic(caught.code, caught.path)]
      : [diagnostic("add.project-unreadable", ".")];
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
    if (data.moduleId !== undefined) lines.push("Module " + data.moduleId);
    if (data.implementationId !== undefined) lines.push("Implementation " + data.implementationId);
    lines.push(...data.messages);
    for (const { path, before } of data.edits) lines.push((before === null ? "create " : "edit ") + path);
    for (const path of data.applied) lines.push("applied " + path);
    for (const path of data.pending) lines.push("pending " + path);
    for (const path of data.restored) lines.push("restored " + path);
    for (const { path, backup } of data.recovery) lines.push("preserved " + path + (backup === null ? "" : " (original at " + backup + ")"));
    if (data.retainedStage !== undefined) lines.push("Staging directory retained at " + data.retainedStage);
    if (data.edits.length === 0 && data.messages.length === 0 && result.findings.length === 0) lines.push("No edits required.");
  }
  return lines.join("\n") + "\n";
}
