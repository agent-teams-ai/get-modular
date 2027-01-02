import { syntax as ast } from "../../codemods/project.js";
import type { SourceFile } from "../../contracts.js";
import { declarationKey, planAuthoringChange, reject, type Source, type SourceProject, type TextChange } from "./source-project.js";

interface GroupRequest {
  readonly kind: "validate" | "add";
  readonly path: string;
  readonly group: string;
  readonly entry: { readonly path: string; readonly exportName: string };
}

function groupCall(file: Source, node: ast.Node) {
  const call = ast.isVariableDeclaration(node) ? node.initializer : undefined;
  return call && ast.isCallExpression(call) && file.assemblyName(call.expression, "group", true) ? call : undefined;
}

function readGroup(project: SourceProject, file: Source, node: ast.Node) {
  const call = groupCall(file, node);
  const segment = call?.arguments[0];
  const array = call?.arguments[1];
  if (!segment || !ast.isStringLiteralLikeNode(segment) || !array || !ast.isArrayLiteralExpression(array)
    || call.arguments.length !== 2)
    {reject("authoring.manual-group", { path: file.path, node });}
  const members = array.elements.map(element => {
    if (!ast.isIdentifier(element)) {reject("authoring.manual-group-member", { path: file.path, node: element });}
    const local = element.getText();
    const link = file.imports.get(local);
    if (link === undefined || link.typeOnly === true) {reject("authoring.manual-group-member", { path: file.path, node: element });}
    const entry = project.binding(file, local, element);
    if (!ast.isVariableDeclaration(entry.node) || !entry.node.initializer)
      {reject("authoring.manual-entry", { path: file.path, node: element });}
    return { local, key: declarationKey(entry), node: element };
  });
  return { array, members };
}

function lineStart(text: string, index: number): number { return text.lastIndexOf("\n", index - 1) + 1; }

function insertBeforeNext(
  file: Source, array: ast.ArrayLiteralExpression, previous: ReturnType<typeof readGroup>["members"][number] | undefined,
  next: ReturnType<typeof readGroup>["members"][number], name: string,
): readonly TextChange[] {
  const gapStart = previous?.node.end ?? array.getStart() + 1;
  const gap = file.text.slice(gapStart, next.node.getStart());
  if (gap.includes("/*")) {reject("authoring.ambiguous-comment", { path: file.path, node: next.node });}
  const breakAt = gap.indexOf("\n");
  if (breakAt === -1) {
    const at = next.node.getStart();
    return [{ start: at, end: at, text: name + ", " }];
  }
  const at = gapStart + breakAt + 1;
  const indent = file.text.slice(lineStart(file.text, next.node.getStart()), next.node.getStart());
  if (!/^[\t ]*$/u.test(indent)) {reject("authoring.ambiguous-comment", { path: file.path, node: next.node });}
  return [{ start: at, end: at, text: indent + name + "," + file.newline }];
}

function insertMember(
  file: Source, { array, members }: ReturnType<typeof readGroup>, name: string,
): readonly TextChange[] {
  if (members.some(({ local }, index) => index > 0 && members[index - 1]!.local >= local)) {
    reject("authoring.unsorted-group", { path: file.path, node: array });
  }
  const nextIndex = members.findIndex(({ local }) => name < local);
  const previous = nextIndex < 0 ? members.at(-1) : members[nextIndex - 1];
  const next = nextIndex < 0 ? undefined : members[nextIndex];
  if (next !== undefined) {return insertBeforeNext(file, array, previous, next, name);}
  const close = array.end - 1;
  const gapStart = previous?.node.end ?? array.getStart() + 1;
  const gap = file.text.slice(gapStart, close);
  if (!/^\s*,?\s*$/u.test(gap)) {reject("authoring.ambiguous-comment", { path: file.path, node: array });}
  if (!gap.includes("\n")) {return [{ start: gapStart, end: gapStart, text: previous ? ", " + name : name }];}
  const closeStart = lineStart(file.text, close);
  const indentAt = previous?.node.getStart() ?? close;
  const baseIndent = file.text.slice(lineStart(file.text, indentAt), indentAt);
  if (!/^[\t ]*$/u.test(baseIndent)) {reject("authoring.manual-group", { path: file.path, node: array });}
  const indent = previous ? baseIndent : baseIndent + "  ";
  const trailingComma = !previous || gap.includes(",");
  const prefix = previous && !trailingComma ? [{ start: gapStart, end: gapStart, text: "," }] : [];
  return [...prefix, { start: closeStart, end: closeStart, text: indent + name + (trailingComma ? "," : "") + file.newline }];
}

interface OwnerScan {
  readonly project: SourceProject;
  readonly selected: ReturnType<typeof readGroup>;
  readonly group: ast.Node;
  readonly owners: Map<string, { readonly file: Source; readonly group: ast.Node }>;
}

function recordGroupMembership(scan: OwnerScan, source: Source, definition: ast.Node): void {
  const membership = definition === scan.group ? scan.selected : readGroup(scan.project, source, definition);
  for (const member of membership.members) {
    const other = scan.owners.get(member.key);
    if (other) {
      reject("authoring.duplicate-membership", { path: other.file.path, node: other.group },
        { path: source.path, node: definition });
    }
    scan.owners.set(member.key, { file: source, group: definition });
  }
}

export function planGroupMembership(sources: readonly SourceFile[], request: GroupRequest) {
  return planAuthoringChange(sources, project => {
    const file = project.source(request.path);
    const group = file.local(request.group);
    const selected = readGroup(project, file, group);
    const entryFile = project.source(request.entry.path);
    const entry = project.exported(entryFile, request.entry.exportName);
    if (!ast.isVariableDeclaration(entry.node) || !entry.node.initializer)
      {reject("authoring.manual-entry", { path: entry.file.path, node: entry.node });}
    const key = declarationKey(entry);
    const owners = new Map<string, { readonly file: Source; readonly group: ast.Node }>();
    const scan: OwnerScan = { project, selected, group, owners };

    for (const source of project.sources.values()) {
      const calls = new Set<ast.CallExpression>();
      for (const declarations of source.locals.values()) {
        for (const definition of declarations) {
          const call = groupCall(source, definition);
          if (!call) {continue;}
          calls.add(call);
          recordGroupMembership(scan, source, definition);
        }
      }
      const visit = (node: ast.Node): void => {
        if (ast.isIdentifier(node) && source.assemblyName(node, "group", true)) {
          const parent = node.parent;
          if (!ast.isImportSpecifier(parent) && !ast.isTypeQueryNode(parent)
            && !(ast.isCallExpression(parent) && parent.expression === node && calls.has(parent))) {
            reject("authoring.manual-group", { path: source.path, node });
          }
        }
        node.forEachChild(visit);
      };
      source.file.source.forEachChild(visit);
    }
    const owner = owners.get(key);
    if (owner?.group === group) {return { file, changes: [] };}
    if (owner) {reject("authoring.entry-owned-elsewhere", { path: owner.file.path, node: owner.group },
      { path: file.path, node: group });}
    if (request.kind === "validate") {reject("authoring.entry-missing", { path: file.path, node: selected.array });}
    if (entryFile === file) {reject("authoring.manual-entry", { path: entryFile.path, node: entry.node });}
    const { name, change } = project.reference(file, { ...entry, file: entryFile, name: request.entry.exportName }, false);
    return { file, changes: [...(change ? [change] : []), ...insertMember(file, selected, name)] };
  });
}
