import type { CodemodFile } from "../project.js";
import type { Manual } from "../analyze.js";
import { syntax, SyntaxKind, importNames, importedName, moduleName, namespaceName, replaceNode, symbolDeclarations, typeOnly } from "../project.js";

type Edit = ReturnType<typeof replaceNode>;
const ASSEMBLY = "@get-modular/assembly";
const RESOURCES = "@get-modular/resources";
const annotations: Readonly<Record<string, number>> = { ModuleEntry: 4, PreparedAssembly: 3, AssemblyPreparationResult: 3 };

async function imported(file: CodemodFile, node: syntax.Node, name: string, module: string, valueOnly: boolean): Promise<boolean> {
  const imports = file.imports.filter(declaration => moduleName(declaration) === module && (!valueOnly || !typeOnly(declaration)));
  if (syntax.isPropertyAccessExpression(node) || syntax.isQualifiedName(node)) {
    const [receiver, member] = syntax.isPropertyAccessExpression(node) ? [node.expression, node.name] : [node.left, node.right];
    if (!syntax.isIdentifier(receiver) || member.getText() !== name) {return false;}
    const targets = imports.map(namespaceName).filter(target => target?.getText() === receiver.getText());
    if (targets.length === 0) {return false;}
    const declarations = await symbolDeclarations(receiver);
    return targets.some(target => target !== undefined && (declarations.includes(target) || declarations.includes(target.parent)));
  }
  if (!syntax.isIdentifier(node)) {return false;}
  const targets = imports.flatMap(declaration => importNames(declaration))
    .filter(specifier => importedName(specifier) === name && (!valueOnly || !specifier.isTypeOnly));
  if (!targets.some(target => target.name.getText() === node.getText())) {return false;}
  const declarations = await symbolDeclarations(node);
  return targets.some(target => declarations.includes(target));
}

async function sameDeclaration(left: syntax.Node, right: syntax.Node): Promise<boolean> {
  if (!syntax.isIdentifier(left) || !syntax.isIdentifier(right)) {return false;}
  const declarations = await symbolDeclarations(left);
  const other = await symbolDeclarations(right);
  return declarations.some(declaration => {
    if (!other.includes(declaration)) {return false;}
    if (!syntax.isVariableDeclaration(declaration)) {return true;}
    // An explicit structural type can hide the initializer's implementationId getter.
    if (declaration.type !== undefined) {return false;}
    let value = declaration.initializer;
    while (value !== undefined && syntax.isParenthesizedExpression(value)) {value = value.expression;}
    if (value === undefined || (!syntax.isAsExpression(value) && !syntax.isTypeAssertion(value))) {return true;}
    return value.type.getText() === "const";
  });
}

// Moving the name read past the factory expression is safe only when evaluating
// that expression cannot run user code. Be conservative about unknown bindings
// and property reads (which may invoke getters).
async function inertFactoryExpression(factory: syntax.Node): Promise<boolean> {
  if (syntax.isArrowFunction(factory) || syntax.isFunctionExpression(factory)) {return true;}
  if (!syntax.isIdentifier(factory)) {return false;}
  const declarations = await symbolDeclarations(factory);
  return declarations.length > 0 && declarations.every(declaration =>
    declaration.getSourceFile() === factory.getSourceFile()
    && ((syntax.isVariableDeclaration(declaration) && declaration.initializer !== undefined)
      || (syntax.isFunctionDeclaration(declaration) && declaration.body !== undefined)
      || syntax.isParameterDeclaration(declaration) || syntax.isImportSpecifier(declaration)
      || syntax.isImportClause(declaration)));
}

type PrewrappedCall = { call: syntax.CallExpression; wrapper: syntax.CallExpression; direct: boolean };

// Detect known prewrapped sites independently from safe rewrite eligibility.
async function prewrappedCalls(file: CodemodFile) {
  const sites: PrewrappedCall[] = [];
  for (const call of file.descendants(SyntaxKind.CallExpression).filter(syntax.isCallExpression)) {
    if (!syntax.isCallExpression(call.expression)
      || !await imported(file, call.expression.expression, "implement", ASSEMBLY, true)) {continue;}
    const argument = call.arguments[1];
    if (argument === undefined) {continue;}
    let wrapper = argument;
    // Assertions can obscure a legacy call but must not be removed automatically.
    while (syntax.isParenthesizedExpression(wrapper) || syntax.isAsExpression(wrapper)
      || syntax.isSatisfiesExpression(wrapper) || syntax.isNonNullExpression(wrapper)
      || syntax.isTypeAssertion(wrapper)) {wrapper = wrapper.expression;}
    if (!syntax.isCallExpression(wrapper) || !await imported(file, wrapper.expression, "scoped", RESOURCES, true)) {continue;}
    sites.push({ call, wrapper, direct: wrapper === argument });
  }
  return sites;
}

function reportPreview(file: CodemodFile, node: syntax.Node, message: string, manual: Manual): void {
  const { line, character } = file.source.getLineAndCharacterOfPosition(node.getStart());
  const text = file.text.split(/\r\n|[\n\r\u2028\u2029]/u).at(line) ?? "";
  manual(`line ${String(line + 1)}: ${message}`, { line: line + 1, column: character + 1, text, message });
}

async function factoryForRewrite(file: CodemodFile, { call, wrapper, direct }: PrewrappedCall) {
  const [declaration] = call.arguments;
  if (!direct || call.arguments.length !== 2 || declaration === undefined) {return;}
  const [name, factory] = wrapper.arguments;
  if (name === undefined || !syntax.isPropertyAccessExpression(name) || name.questionDotToken !== undefined
    || name.name.getText() !== "implementationId" || !await sameDeclaration(declaration, name.expression)
    || (await symbolDeclarations(name.name)).some(syntax.isGetAccessorDeclaration)) {return;}
  if (wrapper.arguments.length !== 2 || factory === undefined || !await inertFactoryExpression(factory)
    || wrapper.questionDotToken !== undefined || (wrapper.typeArguments?.length ?? 0) > 0
    || (syntax.isPropertyAccessExpression(wrapper.expression) && wrapper.expression.questionDotToken !== undefined)) {return;}
  const removed = file.text.slice(wrapper.getStart(), factory.getStart()) + file.text.slice(factory.end, wrapper.end);
  return /\/[/*]/u.test(removed) ? undefined : factory;
}

/** Rewrite only an authenticated, direct adapter call whose name is already the declaration's implementation ID. */
export default async function transform(file: CodemodFile, manual: Manual): Promise<number> {
  const edits: Edit[] = [];
  let rewrites = 0;
  for (const site of await prewrappedCalls(file)) {
    const factory = await factoryForRewrite(file, site);
    if (factory === undefined) {continue;}
    const { wrapper } = site;
    // Preserve the factory body in place so nested eligible wrappers have disjoint edits.
    edits.push({ start: wrapper.getStart(), end: factory.getStart(), text: "" },
      { start: factory.end, end: wrapper.end, text: `, ${wrapper.expression.getText()}` });
    rewrites += 1;
  }
  // Reinspect the rewritten source: all remaining manual locations refer to the resulting file.
  await file.apply(edits);
  for (const { wrapper } of await prewrappedCalls(file)) {
    reportPreview(file, wrapper, "verify the scope name and migrate the prewrapped factory to implement()(declaration, factory, scoped) by hand; retain existing type arguments", manual);
  }
  // An annotation cannot establish the lifetime of an implementation. Retain it and ask for a specific scope type.
  for (const reference of file.descendants(SyntaxKind.TypeReference).filter(syntax.isTypeReferenceNode)) {
    for (const [name, arity] of Object.entries(annotations)) {
      if ((reference.typeArguments?.length ?? 0) >= arity || !await imported(file, reference.typeName, name, ASSEMBLY, false)) {continue;}
      reportPreview(file, reference, `retain the exact scope requirement in ${name}, or infer the type; do not assume NoScope`, manual);
    }
  }
  return rewrites;
}
