import { syntax as ast } from "../../codemods/project.js";
import type { Declaration, SourceProject } from "./source-project.js";
import { declarationKey } from "./source-project.js";
import { property } from "./project-sources.js";
import { fileAdapterImport, fileAdapterSource } from "./projects-file-provider.js";

type CallbackNode = ast.ArrowFunction | ast.FunctionExpression | ast.FunctionDeclaration;

function entryCall(entry: Declaration) {
  const call = ast.isVariableDeclaration(entry.node) ? entry.node.initializer : undefined;
  if (call === undefined || !ast.isCallExpression(call)) {return;}
  if (ast.isCallExpression(call.expression)) {return { call, parameters: [] as string[], wrapper: undefined };}
  if (!ast.isIdentifier(call.expression) || call.arguments.length !== 0) {return;}

  // Recognize a local, synchronous factory with a single direct return.
  const wrapper = entry.file.local(call.expression.getText(), call.expression);
  if (!ast.isFunctionDeclaration(wrapper) || wrapper.asteriskToken !== undefined
    || wrapper.modifiers?.some(modifier => modifier.kind === ast.SyntaxKind.AsyncKeyword) === true
    || wrapper.body?.statements.length !== 1
    || wrapper.parameters.some(parameter => !ast.isIdentifier(parameter.name)
      || (parameter.questionToken === undefined && parameter.initializer === undefined))) {
    return;
  }
  const statement = wrapper.body.statements[0];
  if (statement === undefined || !ast.isReturnStatement(statement) || statement.expression === undefined
    || !ast.isCallExpression(statement.expression)) {return;}
  return { call: statement.expression, parameters: wrapper.parameters.map(parameter => parameter.name.getText()), wrapper };
}

function objectBinding(parameter: ast.ParameterDeclaration | undefined, key: string): string | undefined {
  if (parameter === undefined || !ast.isObjectBindingPattern(parameter.name)) {return;}
  const matches = parameter.name.elements.filter(element =>
    !element.dotDotDotToken && !element.initializer && element.name !== undefined && ast.isIdentifier(element.name)
    && (element.propertyName?.getText() ?? element.name.getText()) === key);
  return matches.length === 1 ? matches[0]!.name?.getText() : undefined;
}

function callbackExpression(callback: ast.ArrowFunction | ast.FunctionExpression, allowAwaitStatement: boolean): ast.Expression | undefined {
  if (!ast.isBlock(callback.body)) {return callback.body;}
  if (callback.body.statements.length !== 1) {return;}
  const statement = callback.body.statements[0]!;
  return ast.isReturnStatement(statement) || (allowAwaitStatement && ast.isExpressionStatement(statement)
    && ast.isAwaitExpression(statement.expression)) ? statement.expression : undefined;
}

function directExpression(expression: ast.Expression | undefined): ast.Expression | undefined {
  let current = expression;
  while (current !== undefined && (ast.isAwaitExpression(current) || ast.isParenthesizedExpression(current))) {
    current = current.expression;
  }
  return current;
}

function bindsName(name: ast.BindingName | undefined, expected: string): boolean {
  if (name === undefined) {return false;}
  if (ast.isIdentifier(name)) {return name.text === expected;}
  return name.elements.some(element => ast.isBindingElement(element) && bindsName(element.name, expected));
}

// Only the selected no-argument wrapper's literal identity default is accepted.
function identityDefault(wrapper: ast.FunctionDeclaration | undefined, name: string): boolean {
  const matches = wrapper?.parameters.filter(parameter => ast.isIdentifier(parameter.name) && parameter.name.text === name) ?? [];
  const initializer = matches.length === 1 ? matches[0]!.initializer : undefined;
  if (initializer === undefined || !ast.isArrowFunction(initializer) || (initializer.modifiers?.length ?? 0) !== 0
    || initializer.parameters.length !== 1) {return false;}
  const argument = initializer.parameters[0]!;
  return ast.isIdentifier(argument.name) && argument.initializer === undefined && !argument.dotDotDotToken
    && ast.isIdentifier(initializer.body) && initializer.body.text === argument.name.text;
}

// Parameter defaults execute left to right before the factory body. Unknown
// expressions could mutate a previously initialized identity callback.
function safeWrapperDefaults(entry: Declaration, wrapper: ast.FunctionDeclaration | undefined): boolean {
  if (wrapper === undefined) {return true;}
  const names = new Set(wrapper.parameters.filter(parameter => ast.isIdentifier(parameter.name))
    .map(parameter => parameter.name.getText()));
  return wrapper.parameters.every(parameter => {
    const value = parameter.initializer;
    if (value === undefined) {return true;}
    if (ast.isArrowFunction(value)) {return ast.isIdentifier(parameter.name) && identityDefault(wrapper, parameter.name.text);}
    if (ast.isStringLiteralLikeNode(value) || ast.isNumericLiteral(value)
      || value.kind === ast.SyntaxKind.TrueKeyword || value.kind === ast.SyntaxKind.FalseKeyword
      || value.kind === ast.SyntaxKind.NullKeyword) {return true;}
    if (!ast.isIdentifier(value) || names.has(value.text)) {return false;}
    const locals = entry.file.locals.get(value.text);
    if (locals?.length !== 1 || !ast.isVariableDeclaration(locals[0]!)) {return false;}
    const declaration = locals[0];
    return ast.isVariableDeclarationList(declaration.parent) && (declaration.parent.flags & ast.NodeFlags.Const) !== 0;
  });
}

function singleConstDeclaration(statement: ast.Statement): ast.VariableDeclaration | undefined {
  if (!ast.isVariableStatement(statement) || (statement.declarationList.flags & ast.NodeFlags.Const) === 0
    || statement.declarationList.declarations.length !== 1) {return;}
  return statement.declarationList.declarations[0];
}

interface ResultContext {
  readonly project: SourceProject;
  readonly entry: Declaration;
  readonly factory: CallbackNode;
  readonly wrapper: ast.FunctionDeclaration | undefined;
  readonly ownedName: string;
  readonly values: Set<string>;
  readonly capturesWrapper: boolean;
  isSource(value: ast.Expression): boolean;
}

function identityInitialization(value: ast.Expression, context: ResultContext): boolean {
  return ast.isCallExpression(value) && ast.isIdentifier(value.expression)
    && value.expression.text !== context.ownedName && !context.values.has(value.expression.text)
    && !context.factory.parameters.some(parameter => bindsName(parameter.name, value.expression.getText()))
    && context.capturesWrapper && value.arguments.length === 1
    && identityDefault(context.wrapper, value.expression.text) && context.isSource(value.arguments[0]!);
}

function validResultLocals(statements: readonly ast.Statement[], context: ResultContext): boolean {
  for (const statement of statements) {
    const declaration = singleConstDeclaration(statement);
    if (declaration === undefined || !ast.isIdentifier(declaration.name) || declaration.initializer === undefined
      || context.values.has(declaration.name.text) || declaration.name.text === context.ownedName) {return false;}
    const value = declaration.initializer;
    if (!context.isSource(value) && !identityInitialization(value, context)) {return false;}
    context.values.add(declaration.name.text);
  }
  return true;
}

function validDescriptorBinding(cap: ast.PropertyAssignment, context: ResultContext, descriptor: Declaration): boolean {
  if (!ast.isComputedPropertyName(cap.name) || !ast.isPropertyAccessExpression(cap.name.expression)
    || cap.name.expression.name.text !== "id" || !ast.isIdentifier(cap.name.expression.expression)) {return false;}
  const descriptorName = cap.name.expression.expression.text;
  if (descriptorName === context.ownedName || context.values.has(descriptorName)
    || context.factory.parameters.some(parameter => bindsName(parameter.name, descriptorName))
    || context.wrapper?.parameters.some(parameter => bindsName(parameter.name, descriptorName)) === true) {return false;}
  return declarationKey(context.project.binding(context.entry.file, descriptorName, cap.name.expression.expression))
    === declarationKey(descriptor);
}

function validResultShape(expression: ast.Expression, context: ResultContext, descriptor: Declaration): boolean {
  if (!ast.isObjectLiteralExpression(expression) || expression.properties.length !== 2) {return false;}
  const caps = property(expression, "capabilities");
  const instance = property(expression, "instance");
  if (caps === undefined || !ast.isObjectLiteralExpression(caps) || caps.properties.length !== 1
    || instance === undefined || !ast.isObjectLiteralExpression(instance) || instance.properties.length !== 1) {return false;}
  const cap = caps.properties[0]!;
  if (!ast.isPropertyAssignment(cap) || !context.isSource(cap.initializer)) {return false;}
  return validDescriptorBinding(cap, context, descriptor) && validResultRead(instance, cap, context);
}

function validResultRead(instance: ast.Expression, cap: ast.PropertyAssignment, context: ResultContext): boolean {
  const read = property(instance, "read");
  return read !== undefined && ast.isPropertyAccessExpression(read) && read.name.text === "read"
    && context.isSource(read.expression) && read.expression.getText() === cap.initializer.getText();
}

// Recognize a straight-line connection from the acquired owner's port to the
// returned descriptor. Unknown syntax is refused, not evaluated or certified.
function hasFileResult(
  project: SourceProject, entry: Declaration, descriptor: Declaration,
  factory: CallbackNode, wrapper: ast.FunctionDeclaration | undefined,
): boolean {
  const body = factory.body;
  if (body === undefined || !ast.isBlock(body) || body.statements.length < 2 || !safeWrapperDefaults(entry, wrapper)) {return false;}
  const owned = singleConstDeclaration(body.statements[0]!);
  if (owned === undefined || !ast.isIdentifier(owned.name)) {return false;}
  const ownedName = owned.name.getText();
  let scope: ast.Node = factory;
  while (scope !== wrapper) {
    const parent = scope.parent as ast.Node | undefined;
    if (parent === undefined) {break;}
    scope = parent;
  }
  const capturesWrapper = wrapper !== undefined && scope === wrapper;
  const values = new Set<string>();
  const isOwnedPort = (value: ast.Expression): boolean => ast.isPropertyAccessExpression(value)
    && ast.isIdentifier(value.expression) && value.expression.text === ownedName && value.name.text === "port";
  const isSource = (value: ast.Expression): boolean => isOwnedPort(value) || (ast.isIdentifier(value) && values.has(value.text));
  const last = body.statements.at(-1)!;
  if (!ast.isReturnStatement(last) || last.expression === undefined) {return false;}
  const context: ResultContext = { project, entry, factory, wrapper, ownedName, values, capturesWrapper, isSource };
  if (!validResultLocals(body.statements.slice(1, -1), context)) {return false;}
  return validResultShape(last.expression, context, descriptor);
}

interface ScopedScan {
  readonly calls: ast.CallExpression[];
  readonly acquisitions: ast.CallExpression[];
  adapterReferences: number;
  shadowed: boolean;
}

function isSetupCall(node: ast.Node, resources: string): node is ast.CallExpression {
  return ast.isCallExpression(node) && ast.isPropertyAccessExpression(node.expression)
    && ast.isIdentifier(node.expression.expression) && node.expression.expression.text === resources
    && node.expression.name.text === "setup";
}

function isAcquisitionCall(node: ast.Node, adapter: string): node is ast.CallExpression {
  return ast.isCallExpression(node) && ast.isIdentifier(node.expression) && node.expression.text === adapter;
}

function bindsAdapterName(node: ast.Node, adapter: string): boolean {
  if (ast.isVariableDeclaration(node) && bindsName(node.name, adapter)) {return true;}
  if (node.kind === ast.SyntaxKind.Parameter && bindsName((node as ast.ParameterDeclaration).name, adapter)) {return true;}
  return (ast.isFunctionDeclaration(node) || ast.isClassDeclaration(node)) && node.name?.getText() === adapter;
}

function visitScoped(node: ast.Node, resources: string, adapter: string, scan: ScopedScan): void {
  if (isSetupCall(node, resources)) {scan.calls.push(node);}
  if (isAcquisitionCall(node, adapter)) {scan.acquisitions.push(node);}
  if (ast.isIdentifier(node) && node.text === adapter) {scan.adapterReferences++;}
  if (bindsAdapterName(node, adapter)) {scan.shadowed = true;}
  node.forEachChild(child => {visitScoped(child, resources, adapter, scan);});
}

function scopedCallDeclaration(factory: CallbackNode, call: ast.CallExpression): ast.VariableDeclaration | undefined {
  if (!ast.isAwaitExpression(call.parent) || !ast.isVariableDeclaration(call.parent.parent)
    || call.arguments.length !== 1) {return undefined;}
  const declaration = call.parent.parent;
  const body = factory.body;
  if (body === undefined || !ast.isBlock(body) || !ast.isVariableDeclarationList(declaration.parent)
    || !ast.isVariableStatement(declaration.parent.parent)
    || declaration.parent.parent.parent !== body || body.statements[0] !== declaration.parent.parent) {
    return undefined;
  }
  return declaration;
}

interface ScopedHandlerShape {
  readonly acquisition: ast.ArrowFunction | ast.FunctionExpression;
  readonly cleanup: ast.ArrowFunction | ast.FunctionExpression;
}

function scopedHandlers(call: ast.CallExpression): ScopedHandlerShape | undefined {
  const acquisition = property(call.arguments[0], "setup");
  const cleanup = property(call.arguments[0], "cleanup");
  if (acquisition === undefined || cleanup === undefined) {return undefined;}
  if (!ast.isArrowFunction(acquisition) && !ast.isFunctionExpression(acquisition)) {return undefined;}
  if (!ast.isArrowFunction(cleanup) && !ast.isFunctionExpression(cleanup)) {return undefined;}
  return { acquisition, cleanup };
}

function matchesScopedHandlers(
  adapter: string, scan: ScopedScan, handlers: ScopedHandlerShape,
): boolean {
  const { acquisition, cleanup } = handlers;
  const signal = objectBinding(acquisition.parameters[0], "signal");
  const acquire = directExpression(callbackExpression(acquisition, false));
  const owner = cleanup.parameters[0]?.name;
  const release = directExpression(callbackExpression(cleanup, true));
  if (signal === undefined || acquire === undefined || !ast.isCallExpression(acquire)) {return false;}
  if (scan.acquisitions.length !== 1 || scan.acquisitions[0] !== acquire) {return false;}
  if (!ast.isIdentifier(acquire.expression) || acquire.expression.text !== adapter) {return false;}
  if (acquire.arguments.length < 2 || !ast.isIdentifier(acquire.arguments[1]!)
    || acquire.arguments[1].text !== signal) {return false;}
  if (owner === undefined || !ast.isIdentifier(owner) || release === undefined) {return false;}
  if (!ast.isCallExpression(release) || !ast.isPropertyAccessExpression(release.expression)) {return false;}
  if (!ast.isIdentifier(release.expression.expression) || release.expression.expression.text !== owner.text) {return false;}
  return release.expression.name.text === "close" && release.arguments.length === 0;
}

function validScopedCallbacks(factory: CallbackNode, adapter: string, scan: ScopedScan): boolean {
  const call = scan.calls[0]!;
  if (scopedCallDeclaration(factory, call) === undefined) {return false;}
  const handlers = scopedHandlers(call);
  if (handlers === undefined) {return false;}
  return matchesScopedHandlers(adapter, scan, handlers);
}

// This is a deliberately narrow recognition of the authored tutorial fixture, not a proof of arbitrary factory semantics.
function hasScopedCallbacks(factory: CallbackNode, adapter: string): boolean {
  const resources = objectBinding(factory.parameters[1], "resources");
  if (resources === undefined || factory.body === undefined || !ast.isBlock(factory.body)
    || factory.parameters.some(parameter => bindsName(parameter.name, adapter))) {return false;}
  const scan: ScopedScan = { calls: [], acquisitions: [], adapterReferences: 0, shadowed: false };
  factory.body.forEachChild(child => {visitScoped(child, resources, adapter, scan);});
  if (scan.shadowed || scan.calls.length !== 1 || scan.adapterReferences !== 1) {return false;}
  return validScopedCallbacks(factory, adapter, scan);
}

function validModuleCall(entry: Declaration, call: ast.CallExpression, parameters: readonly string[]): boolean {
  return ast.isCallExpression(call.expression) && ast.isIdentifier(call.expression.expression)
    && !parameters.includes(call.expression.expression.getText())
    && entry.file.assemblyName(call.expression.expression, "implement", true);
}

function validFactoryArguments(definition: ast.Expression | undefined, factory: ast.Expression | undefined, parameters: readonly string[]): boolean {
  return definition !== undefined && ast.isIdentifier(definition) && !parameters.includes(definition.getText())
    && factory !== undefined && !(ast.isIdentifier(factory) && parameters.includes(factory.getText()));
}

interface ScopedAdapter { readonly valid: boolean; readonly name?: string; }

function scopedFileAdapter(
  project: SourceProject, entry: Declaration, call: ast.CallExpression, adapter: ast.Expression | undefined,
  parameters: readonly string[],
): ScopedAdapter {
  if (!ast.isCallExpression(call.expression)) {return { valid: false };}
  const scope = adapter !== undefined && ast.isIdentifier(adapter) && !parameters.includes(adapter.getText())
    ? entry.file.imports.get(adapter.getText()) : undefined;
  const map = call.expression.typeArguments?.[0];
  const type = map !== undefined && ast.isTypeReferenceNode(map) && ast.isIdentifier(map.typeName)
    ? entry.file.imports.get(map.typeName.getText()) : undefined;
  const bodyAdapter = [...entry.file.imports].find(([, link]) => link.name === "openFileProjectStore"
    && link.specifier === fileAdapterImport && link.typeOnly !== true);
  if (scope?.specifier !== "@get-modular/resources" || scope.name !== "scoped" || scope.typeOnly === true
    || type?.specifier !== "./store-file.contracts.ts" || type.name !== "StoreFileCapabilities" || bodyAdapter === undefined) {
    return { valid: false };
  }
  const [local, link] = bodyAdapter;
  if (parameters.includes(local)) {return { valid: false };}
  const boundAdapter = project.binding(entry.file, local, link.node);
  if (boundAdapter.file.path !== fileAdapterSource || !ast.isFunctionDeclaration(boundAdapter.node)) {
    return { valid: false };
  }
  return { valid: true, name: local };
}

function validCallableFactory(factory: ast.Expression | undefined, project: SourceProject, entry: Declaration) {
  if (factory === undefined) {return;}
  const binding = ast.isIdentifier(factory) ? project.binding(entry.file, factory.getText(), factory).node : factory;
  const factoryNode = ast.isVariableDeclaration(binding) ? binding.initializer : binding;
  return factoryNode !== undefined && (ast.isArrowFunction(factoryNode) || ast.isFunctionExpression(factoryNode)
    || ast.isFunctionDeclaration(factoryNode)) ? factoryNode : undefined;
}

interface FactoryBodyCheck {
  readonly project: SourceProject;
  readonly entry: Declaration;
  readonly descriptor: Declaration;
  readonly factoryNode: CallbackNode;
  readonly wrapper: ast.FunctionDeclaration | undefined;
  readonly adapter: ScopedAdapter;
  readonly requireScopedFile: boolean;
}

function hasFactoryBody(check: FactoryBodyCheck): boolean {
  const { project, entry, descriptor, factoryNode, wrapper, adapter, requireScopedFile } = check;
  const body = factoryNode.body;
  if (body === undefined) {return false;}
  if (requireScopedFile && (adapter.name === undefined || !hasScopedCallbacks(factoryNode, adapter.name)
    || !hasFileResult(project, entry, descriptor, factoryNode, wrapper))) {return false;}
  return !ast.isBlock(body)
    || (body.statements.length > 0 && !(body.statements.length === 1 && body.statements[0]?.kind === ast.SyntaxKind.ThrowStatement));
}

export function hasEntry(
  project: SourceProject, entry: Declaration, declaration: ast.CallExpression, requireScopedFile: boolean, descriptor: Declaration,
): boolean {
  const selected = entryCall(entry);
  if (selected === undefined) {return false;}
  const { call, parameters, wrapper } = selected;
  if (!validModuleCall(entry, call, parameters)) {return false;}
  const [definition, factory, adapter] = call.arguments;
  if (!validFactoryArguments(definition, factory, parameters)) {return false;}
  const bound = project.binding(entry.file, definition!.getText(), definition).node;
  if (!ast.isVariableDeclaration(bound) || bound.initializer !== declaration) {return false;}
  const scoped = requireScopedFile ? scopedFileAdapter(project, entry, call, adapter, parameters) : { valid: true as const };
  if (!scoped.valid) {return false;}
  const factoryNode = validCallableFactory(factory, project, entry);
  if (factoryNode === undefined) {return false;}
  return hasFactoryBody({ project, entry, descriptor, factoryNode, wrapper, adapter: scoped, requireScopedFile });
}
