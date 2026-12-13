import type { CodemodFile } from "../project.ts";
import { syntax, SyntaxKind, importNames, importedName, lineNumber, moduleName, replaceNode, symbolDeclarations, typeOnly } from "../project.ts";

type Edit = ReturnType<typeof replaceNode>;
const ASSEMBLY = "@get-modular/assembly";
const RESOURCES = "@get-modular/resources";
const annotations: Readonly<Record<string, number>> = { ModuleEntry: 4, PreparedAssembly: 3, AssemblyPreparationResult: 3 };

async function imported(file: CodemodFile, node: syntax.Node, name: string, module: string, valueOnly: boolean): Promise<boolean> {
  if (!syntax.isIdentifier(node)) {return false;}
  const targets = file.imports.filter(declaration => moduleName(declaration) === module && (!valueOnly || !typeOnly(declaration)))
    .flatMap(declaration => importNames(declaration))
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

/** Rewrite only an authenticated, direct adapter call whose name is already the declaration's implementation ID. */
export default async function transform(file: CodemodFile, manual: (message: string) => void): Promise<number> {
  const edits: Edit[] = [];
  let rewrites = 0;
  for (const call of file.descendants(SyntaxKind.CallExpression).filter(syntax.isCallExpression)) {
    if (!syntax.isCallExpression(call.expression)
      || !await imported(file, call.expression.expression, "implement", ASSEMBLY, true)) {continue;}
    const [declaration, wrapper] = call.arguments;
    if (call.arguments.length !== 2 || declaration === undefined || wrapper === undefined || !syntax.isCallExpression(wrapper)
      || !await imported(file, wrapper.expression, "scoped", RESOURCES, true)) {continue;}
    const [name, factory] = wrapper.arguments;
    const matchingName = name !== undefined && syntax.isPropertyAccessExpression(name)
      && name.name.getText() === "implementationId" && await sameDeclaration(declaration, name.expression);
    if (!matchingName || wrapper.arguments.length !== 2 || factory === undefined || syntax.isSpreadElement(factory)
      || wrapper.questionDotToken !== undefined || wrapper.typeArguments?.length
      || /\/[/\*]/u.test(file.text.slice(wrapper.getStart(), factory.getStart()) + file.text.slice(factory.end, wrapper.end))) {
      manual(`line ${lineNumber(wrapper)}: verify the scope name and migrate the prewrapped factory to implement(declaration, factory, scoped) by hand`);
      continue;
    }
    // Preserve the factory body in place so nested eligible wrappers have disjoint edits.
    edits.push({ start: wrapper.getStart(), end: factory.getStart(), text: "" },
      { start: factory.end, end: wrapper.end, text: `, ${wrapper.expression.getText()}` });
    rewrites += 1;
  }
  // An annotation cannot establish the lifetime of an implementation. Retain it and ask for a specific scope type.
  for (const reference of file.descendants(SyntaxKind.TypeReference).filter(syntax.isTypeReferenceNode)) {
    for (const [name, arity] of Object.entries(annotations)) {
      if ((reference.typeArguments?.length ?? 0) >= arity || !await imported(file, reference.typeName, name, ASSEMBLY, false)) {continue;}
      manual(`line ${lineNumber(reference)}: retain the exact scope requirement in ${name}, or infer the type; do not assume NoScope`);
    }
  }
  await file.apply(edits);
  return rewrites;
}
