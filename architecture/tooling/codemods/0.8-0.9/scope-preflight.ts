import type { CodemodFile } from "../project.ts";
import { syntax, SyntaxKind, importNames, importedName, lineNumber, moduleName, namespaceName, replaceNode, symbolDeclarations, typeOnly } from "../project.ts";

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
    return targets.some(target => target !== undefined && (declarations.includes(target) || declarations.includes(target.parent!)));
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
  return declarations.some(declaration => other.includes(declaration));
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

// Detect known prewrapped sites independently from safe rewrite eligibility.
async function prewrappedCalls(file: CodemodFile) {
  const sites: { call: syntax.CallExpression; wrapper: syntax.CallExpression; direct: boolean }[] = [];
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

/** Rewrite only an authenticated, direct adapter call whose name is already the declaration's implementation ID. */
export default async function transform(file: CodemodFile, manual: (message: string) => void): Promise<number> {
  const edits: Edit[] = [];
  let rewrites = 0;
  for (const { call, wrapper, direct } of await prewrappedCalls(file)) {
    const [declaration] = call.arguments;
    if (!direct || call.arguments.length !== 2 || declaration === undefined) {continue;}
    const [name, factory] = wrapper.arguments;
    const matchingName = name !== undefined && syntax.isPropertyAccessExpression(name)
      && name.name.getText() === "implementationId" && await sameDeclaration(declaration, name.expression);
    if (!matchingName || wrapper.arguments.length !== 2 || factory === undefined || !await inertFactoryExpression(factory)
      || wrapper.questionDotToken !== undefined || wrapper.typeArguments?.length
      || (syntax.isPropertyAccessExpression(wrapper.expression) && wrapper.expression.questionDotToken !== undefined)
      || /\/[/\*]/u.test(file.text.slice(wrapper.getStart(), factory.getStart()) + file.text.slice(factory.end, wrapper.end))) {
      continue;
    }
    // Preserve the factory body in place so nested eligible wrappers have disjoint edits.
    edits.push({ start: wrapper.getStart(), end: factory.getStart(), text: "" },
      { start: factory.end, end: wrapper.end, text: `, ${wrapper.expression.getText()}` });
    rewrites += 1;
  }
  // Reinspect the rewritten source: all remaining manual locations refer to the resulting file.
  await file.apply(edits);
  for (const { wrapper } of await prewrappedCalls(file)) {
    manual(`line ${lineNumber(wrapper)}: verify the scope name and migrate the prewrapped factory to implement()(declaration, factory, scoped) by hand; retain existing type arguments`);
  }
  // An annotation cannot establish the lifetime of an implementation. Retain it and ask for a specific scope type.
  for (const reference of file.descendants(SyntaxKind.TypeReference).filter(syntax.isTypeReferenceNode)) {
    for (const [name, arity] of Object.entries(annotations)) {
      if ((reference.typeArguments?.length ?? 0) >= arity || !await imported(file, reference.typeName, name, ASSEMBLY, false)) {continue;}
      manual(`line ${lineNumber(reference)}: retain the exact scope requirement in ${name}, or infer the type; do not assume NoScope`);
    }
  }
  return rewrites;
}
