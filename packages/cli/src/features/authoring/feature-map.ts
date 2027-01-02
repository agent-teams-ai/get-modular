import { syntax as ast } from "../../codemods/project.js";
import type { SourceFile } from "../../contracts.js";
import {
  AUTHORING_ASSEMBLY, declarationKey, planAuthoringChange, reject,
  type Declaration, type Source, type SourceProject, type TextChange,
} from "./source-project.js";

interface MapTarget {
  readonly path: string;
  readonly contracts: string;
  readonly capabilities: string;
}

interface MapSource {
  readonly path: string;
  readonly exportName: string;
  readonly kind: "descriptor" | "union";
}

type MapRequest =
  | (MapTarget & { readonly kind: "validate" })
  | (MapTarget & { readonly kind: "add"; readonly source: MapSource });

interface Part {
  readonly declaration: Declaration;
  readonly kind: "own" | "imported";
}
interface Aggregate {
  readonly parts: readonly Part[];
  readonly ownAlias?: ast.TypeAliasDeclaration;
}

const isAlias = (node: ast.Node): node is ast.TypeAliasDeclaration =>
  ast.isTypeAliasDeclaration(node) && (node.typeParameters === undefined || node.typeParameters.length === 0);

function isDescriptor({ file, node }: Declaration): boolean {
  if (!ast.isVariableDeclaration(node) || !node.initializer || !ast.isCallExpression(node.initializer)) {return false;}
  const builder = node.initializer.expression;
  return ast.isCallExpression(builder) && file.assemblyName(builder.expression, "defineContract", true);
}

function aliasAggregate(
  project: SourceProject, declaration: Declaration, ancestors: ReadonlySet<string>,
): Aggregate {
  const { file, node } = declaration;
  if (!isAlias(node)) {reject("authoring.unsupported-union", { path: file.path, node });}
  const key = declarationKey(declaration);
  if (ancestors.has(key)) {reject("authoring.union-cycle", { path: file.path, node });}
  return aggregate(project, file, node.type, new Set([...ancestors, key]));
}

export function includesDescriptor(project: SourceProject, union: Declaration, descriptor: Declaration): boolean {
  const target = declarationKey(descriptor);
  const includes = (source: Declaration, seen: ReadonlySet<string>): boolean => {
    const key = declarationKey(source);
    if (seen.has(key)) {
      reject("authoring.union-cycle", { path: source.file.path, node: source.node });
    }
    return aliasAggregate(project, source, new Set()).parts.some(part =>
      part.kind === "own" ? declarationKey(part.declaration) === target
        : includes(part.declaration, new Set([...seen, key])));
  };
  return includes(union, new Set());
}

function aggregate(project: SourceProject, file: Source, type: ast.TypeNode, ancestors: ReadonlySet<string> = new Set()): Aggregate {
  const terms = ast.isUnionTypeNode(type) ? type.types : [type];
  const parts: Part[] = [];
  let ownAlias: ast.TypeAliasDeclaration | undefined;
  for (const term of terms) {
    if (ast.isTypeQueryNode(term) && ast.isIdentifier(term.exprName)
      && (term.typeArguments === undefined || term.typeArguments.length === 0)) {
      const declaration = project.binding(file, term.exprName.getText(), term);
      if (!isDescriptor(declaration)) {reject("authoring.unsupported-descriptor", { path: file.path, node: term });}
      parts.push({ declaration, kind: "own" });
      continue;
    }
    if (!ast.isTypeReferenceNode(term) || !ast.isIdentifier(term.typeName)
      || (term.typeArguments !== undefined && term.typeArguments.length > 0))
      {reject("authoring.unsupported-union", { path: file.path, node: term });}
    const name = term.typeName.getText();
    const declaration = project.binding(file, name, term);
    const imported = file.imports.has(name);
    const nested = aliasAggregate(project, declaration, ancestors);
    if (imported) {
      parts.push({ declaration, kind: "imported" });
    } else {
      if (ownAlias || nested.ownAlias || nested.parts.some(part => part.kind !== "own") || !isAlias(declaration.node))
        {reject("authoring.unsupported-own-alias", { path: file.path, node: term });}
      ownAlias = declaration.node;
      parts.push(...nested.parts);
    }
  }
  if (new Set(parts.map(part => declarationKey(part.declaration))).size !== parts.length)
    {reject("authoring.duplicate-source", { path: file.path, node: type });}
  return { parts, ...(ownAlias ? { ownAlias } : {}) };
}

function validateMapHeader(
  project: SourceProject, file: Source, target: MapTarget, contracts: ast.Node, capabilities: ast.Node,
): void {
  if (!isAlias(contracts) || project.exported(file, target.contracts).node !== contracts) {
    reject("authoring.unsupported-union", { path: file.path, node: contracts });
  }
  const noTypeParameters = ast.isInterfaceDeclaration(capabilities)
    && (capabilities.typeParameters === undefined || capabilities.typeParameters.length === 0);
  if (!ast.isInterfaceDeclaration(capabilities) || capabilities.members.length > 0 || !noTypeParameters
    || project.exported(file, target.capabilities).node !== capabilities) {
    reject("authoring.manual-map", { path: file.path, node: capabilities });
  }
}

function collectBases(
  project: SourceProject, file: Source, bases: readonly ast.ExpressionWithTypeArguments[],
): { readonly mapParts: Part[]; readonly ownBase?: { readonly type: ast.TypeNode; readonly aggregate: Aggregate } } {
  const mapParts: Part[] = [];
  let ownBase: { readonly type: ast.TypeNode; readonly aggregate: Aggregate } | undefined;
  for (const base of bases) {
    const typeArguments = base.typeArguments;
    const type = typeArguments?.[0];
    if (typeArguments === undefined || type === undefined || typeArguments.length !== 1
      || !file.assemblyName(base.expression, "CapabilitiesOf")) {
      reject("authoring.manual-map", { path: file.path, node: base });
    }
    const projection = aggregate(project, file, type);
    const own = projection.parts.every(part => part.kind === "own");
    if (own && !ownBase) {
      ownBase = { type, aggregate: projection };
    } else if (own || projection.parts.length !== 1) {
      reject("authoring.separate-bases-required", { path: file.path, node: base });
    }
    mapParts.push(...projection.parts);
  }
  return { mapParts, ...(ownBase === undefined ? {} : { ownBase }) };
}

function partKeys(parts: readonly Part[]): Set<string> {
  return new Set(parts.map(part => `${part.kind}:${declarationKey(part.declaration)}`));
}

function inspectMap(project: SourceProject, target: MapTarget) {
  const file = project.source(target.path);
  const contracts = file.local(target.contracts);
  const capabilities = file.local(target.capabilities);
  validateMapHeader(project, file, target, contracts, capabilities);
  if (!isAlias(contracts)) {reject("authoring.unsupported-union", { path: file.path, node: contracts });}
  if (!ast.isInterfaceDeclaration(capabilities)) {reject("authoring.manual-map", { path: file.path, node: capabilities });}
  const heritage = capabilities.heritageClauses;
  if (contracts.type.kind === ast.SyntaxKind.NeverKeyword && (heritage === undefined || heritage.length === 0)) {
    return { kind: "empty" as const, file, contracts, capabilities };
  }
  if (heritage === undefined || heritage.length !== 1 || heritage[0]?.token !== ast.SyntaxKind.ExtendsKeyword) {
    reject("authoring.manual-map", { path: file.path, node: capabilities });
  }
  const union = aliasAggregate(project, { file, name: target.contracts, node: contracts }, new Set());
  const bases = heritage[0].types;
  const { mapParts, ownBase } = collectBases(project, file, bases);
  const expected = partKeys(union.parts);
  const actual = partKeys(mapParts);
  if (actual.size !== mapParts.length || actual.size !== expected.size || [...expected].some(key => !actual.has(key))) {
    reject("authoring.map-diverges", { path: file.path, node: contracts.type }, { path: file.path, node: capabilities });
  }
  return { kind: "complete" as const, file, contracts, union, bases, ownBase, mapEnd: capabilities.members.pos };
}

function append(file: Source, node: ast.Node, bound: number, text: string): TextChange {
  if (/\/\/|\/\*/u.test(file.text.slice(node.end, bound))
    || /^[\t ]*;?[\t ]*(?:\/\/|\/\*)/u.test(file.text.slice(node.end)))
    {reject("authoring.ambiguous-comment", { path: file.path, node });}
  return { start: node.end, end: node.end, text };
}

function selectedDeclaration(project: SourceProject, file: Source, selection: MapSource) {
  const selectedFile = project.source(selection.path);
  const selected = selectedFile === file && selection.kind === "descriptor"
    ? project.binding(file, selection.exportName) : project.exported(selectedFile, selection.exportName);
  if (selection.kind === "descriptor") {
    if (!isDescriptor(selected)) {reject("authoring.unsupported-descriptor", { path: selected.file.path, node: selected.node });}
  } else {
    if (selectedFile === file || selected.file === file) {
      reject("authoring.unsupported-own-alias", { path: selected.file.path, node: selected.node });
    }
    aliasAggregate(project, selected, new Set());
  }
  return { selectedFile, selected };
}

interface MapComplete {
  readonly file: Source;
  readonly contracts: ast.TypeAliasDeclaration;
  readonly union: Aggregate;
  readonly bases: readonly ast.ExpressionWithTypeArguments[];
  readonly ownBase: { readonly type: ast.TypeNode; readonly aggregate: Aggregate } | undefined;
  readonly mapEnd: number;
}

function emptyMapChanges(file: Source, contracts: ast.TypeAliasDeclaration, map: { readonly capabilities: ast.InterfaceDeclaration }, term: string): TextChange[] | undefined {
  const aliases = [...file.imports].filter(([, link]) =>
    link.specifier === AUTHORING_ASSEMBLY && link.name === "CapabilitiesOf");
  if (aliases.length !== 1) {
    reject("authoring.capabilities-import-required", { path: file.path, node: map.capabilities });
  }
  const base = aliases[0]![0];
  file.local(base, map.capabilities);
  return [
    { start: contracts.type.getStart(), end: contracts.type.end, text: term },
    append(file, map.capabilities.name, map.capabilities.members.pos, ` extends ${base}<${term}>`),
  ];
}

interface CompleteChanges {
  readonly file: Source;
  readonly map: MapComplete;
  readonly request: MapRequest;
  readonly descriptor: boolean;
  readonly term: string;
  readonly changes: TextChange[];
}

function completeMapChanges(options: CompleteChanges): TextChange[] {
  const { file, map, request, descriptor, term, changes } = options;
  const { union, bases, ownBase, mapEnd, contracts } = map;
  const ownerAlias = descriptor ? union.ownAlias : undefined;
  const authoritativeType = ownerAlias?.type ?? contracts.type;
  if (!descriptor && ownBase?.aggregate.ownAlias === contracts) {
    if (/(?:\/\/|\/\*)/u.test(file.text.slice(contracts.type.pos, contracts.type.getStart()))) {
      reject("authoring.ambiguous-comment", { path: file.path, node: contracts.type });
    }
    const ownName = file.freeName("Own" + request.contracts);
    changes.push(append(file, contracts, contracts.end,
      `${file.newline}type ${ownName} = ${contracts.type.getText()};`));
    changes.push({ start: contracts.type.getStart(), end: contracts.type.end, text: ownName + " | " + term });
    changes.push({ start: ownBase.type.getStart(), end: ownBase.type.end, text: ownName });
  } else {
    changes.push(append(file, authoritativeType, (ownerAlias ?? contracts).end, " | " + term));
  }
  if (!descriptor || ownBase === undefined) {
    const last = bases.at(-1)!;
    changes.push(append(file, last, mapEnd, `, ${last.expression.getText()}<${term}>`));
    return changes;
  }
  const derivedAlias = ownBase.aggregate.ownAlias;
  const derivedType = derivedAlias?.type ?? ownBase.type;
  if (derivedType !== authoritativeType) {
    if (derivedAlias) {changes.push(append(file, derivedType, derivedAlias.end, " | " + term));}
    else {changes.push(append(file, derivedType, derivedType.parent.end, " | " + term));}
  }
  return changes;
}

function planFeatureMapChange(project: SourceProject, request: MapRequest) {
  const map = inspectMap(project, request);
  const { file, contracts } = map;
  if (request.kind === "validate") {return { file, changes: [] };}
  const selection = request.source;
  const { selectedFile, selected } = selectedDeclaration(project, file, selection);
  if (map.kind === "complete" && map.union.parts.some(part => declarationKey(part.declaration) === declarationKey(selected))) {
    return { file, changes: [] };
  }
  const { name, change: namedImport } = selectedFile === file ? { name: selection.exportName }
    : project.reference(file, { ...selected, file: selectedFile, name: selection.exportName }, true);
  const changes: TextChange[] = namedImport ? [namedImport] : [];
  const descriptor = selection.kind === "descriptor";
  const term = descriptor ? `typeof ${name}` : name;
  if (map.kind === "empty") {
    changes.push(...(emptyMapChanges(file, contracts, map, term) ?? []));
    return { file, changes };
  }
  return { file, changes: completeMapChanges({ file, map, request, descriptor, term, changes }) };
}

export function planFeatureMap(sources: readonly SourceFile[], request: MapRequest) {
  return planAuthoringChange(sources, project => planFeatureMapChange(project, request));
}
