import { posix } from "node:path";
import {
  CodemodProject, importNames, importedName, moduleName, namespaceName, syntax as ast, type CodemodFile,
} from "../../codemods/project.js";
import type { EditDiagnostic, EditResult, SourceFile } from "../../contracts.js";

export interface TextChange { readonly start: number; readonly end: number; readonly text: string }
interface ImportLink {
  readonly specifier: string; readonly name: string; readonly node: ast.Node; readonly typeOnly?: boolean;
}
interface ExportLink { readonly local: string; readonly remote?: ImportLink; readonly node: ast.Node }
export interface Declaration {
  readonly file: Source;
  readonly name: string;
  readonly node: ast.Node;
}

type Location = { readonly path: string; readonly node?: ast.Node };

export const AUTHORING_ASSEMBLY = "@get-modular/assembly";
const identifier = /^[A-Za-z_$][A-Za-z0-9_$]*$/u;
const declarationExtensions = /\.(?:[mc]?ts|tsx)$/u;
const compare = (a: SourceFile, b: SourceFile) => a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0;

export class ManualResolution extends Error {
  readonly diagnostics: readonly EditDiagnostic[];
  constructor(diagnostics: readonly EditDiagnostic[]) {
    super(diagnostics[0]?.code);
    this.diagnostics = diagnostics;
  }
}

export function reject(code: string, ...places: readonly Location[]): never {
  throw new ManualResolution(places.map(({ path, node }) => ({
    code, path, start: node?.getStart() ?? 0, end: node?.end ?? 0,
  })));
}

const isSourcePath = (path: string) => declarationExtensions.test(path)
  && !/[:\\]|\p{Cc}/u.test(path)
  && path.split("/").every(segment => segment !== "" && segment !== "." && segment !== "..");
const syntheticRoot = "/__gm_authoring_input__";

function importCandidates(path: string): readonly string[] {
  const extension = posix.extname(path);
  const base = path.slice(0, path.length - extension.length);
  return extension === ".js" ? [base + ".ts", base + ".tsx"] : extension === ".mjs" ? [base + ".mts"]
    : extension === ".cjs" ? [base + ".cts"] : extension === "" ? [path + ".ts", path + ".tsx", posix.join(path, "index.ts")]
    : [path];
}

export class Source {
  readonly path: string;
  readonly file: CodemodFile;
  readonly imports = new Map<string, ImportLink>();
  readonly exports = new Map<string, ExportLink>();
  readonly locals = new Map<string, ast.Node[]>();
  constructor(path: string, file: CodemodFile) {
    this.path = path;
    this.file = file;
    for (const statement of file.source.statements) {this.#statement(statement);}
  }

  #record(name: string, node: ast.Node): void {
    const prior = this.locals.get(name) ?? [];
    this.locals.set(name, [...prior, node]);
  }

  #addExport(name: string, link: ExportLink): void {
    if (this.exports.has(name)) {reject("authoring.duplicate-export", { path: this.path, node: link.node });}
    this.exports.set(name, link);
  }

  #statement(statement: ast.Statement): void {
    if (ast.isImportDeclaration(statement)) {
      this.#importDeclaration(statement);
    } else if (ast.isExportDeclaration(statement)) {
      this.#exportDeclaration(statement);
    } else if (ast.isVariableStatement(statement)) {
      this.#variableStatement(statement);
    } else if (ast.isTypeAliasDeclaration(statement) || ast.isInterfaceDeclaration(statement)
      || ast.isFunctionDeclaration(statement) || ast.isClassDeclaration(statement) || ast.isEnumDeclaration(statement)
      || ast.isModuleDeclaration(statement)) {
      this.#namedDeclaration(statement);
    }
  }

  #importDeclaration(statement: ast.ImportDeclaration): void {
    const specifier = moduleName(statement);
    if (statement.importClause?.name) {this.#record(statement.importClause.name.getText(), statement.importClause.name);}
    const namespace = namespaceName(statement);
    if (namespace) {this.#record(namespace.getText(), namespace);}
    for (const binding of importNames(statement)) {
      const local = binding.name.getText();
      this.#record(local, binding);
      if (this.imports.has(local)) {reject("authoring.ambiguous-symbol", { path: this.path, node: binding });}
      if (specifier !== undefined) {
        this.imports.set(local, { specifier, name: importedName(binding), node: binding,
          typeOnly: binding.isTypeOnly || statement.importClause?.phaseModifier === ast.SyntaxKind.TypeKeyword });
      }
    }
  }

  #exportDeclaration(statement: ast.ExportDeclaration): void {
    if (!statement.exportClause || !ast.isNamedExports(statement.exportClause)) {
      reject("authoring.unsupported-export", { path: this.path, node: statement });
    }
    const specifier = moduleName(statement);
    for (const binding of statement.exportClause.elements) {
      const original = importedName(binding);
      this.#addExport(binding.name.getText(), {
        local: original, node: binding,
        ...(specifier === undefined ? {} : { remote: { specifier, name: original, node: binding } }),
      });
    }
  }

  #boundName(node: ast.BindingName, declaration: ast.VariableDeclaration, exported: boolean): void {
    if (ast.isIdentifier(node)) {
      this.#record(node.getText(), declaration);
      if (exported) {this.#addExport(node.getText(), { local: node.getText(), node });}
      return;
    }
    for (const element of node.elements) {
      if (ast.isBindingElement(element) && element.name !== undefined) {
        this.#boundName(element.name, declaration, exported);
      }
    }
  }

  #variableStatement(statement: ast.VariableStatement): void {
    const exported = statement.modifiers?.some(node => node.kind === ast.SyntaxKind.ExportKeyword) === true;
    for (const declaration of statement.declarationList.declarations) {
      this.#boundName(declaration.name, declaration, exported);
    }
  }

  #namedDeclaration(
    statement: ast.TypeAliasDeclaration | ast.InterfaceDeclaration | ast.FunctionDeclaration
      | ast.ClassDeclaration | ast.EnumDeclaration | ast.ModuleDeclaration,
  ): void {
    const name = statement.name?.getText();
    if (name === undefined || name === "") {return;}
    this.#record(name, statement);
    if (statement.modifiers?.some(node => node.kind === ast.SyntaxKind.ExportKeyword) === true) {
      this.#addExport(name, { local: name, node: statement });
    }
  }

  get text(): string { return this.file.text; }
  get newline(): string { return this.text.includes("\r\n") ? "\r\n" : "\n"; }

  local(name: string, at?: ast.Node): ast.Node {
    const candidates = this.locals.get(name) ?? [];
    if (candidates.length !== 1) {reject(candidates.length ? "authoring.ambiguous-symbol" : "authoring.unresolved-symbol",
      { path: this.path, ...(at ? { node: at } : {}) });}
    return candidates[0]!;
  }

  assemblyName(node: ast.Node, name: string, value = false): boolean {
    if (!ast.isIdentifier(node)) {return false;}
    const link = this.imports.get(node.getText());
    return this.locals.get(node.getText())?.length === 1 && link?.specifier === AUTHORING_ASSEMBLY
      && link.name === name && (!value || link.typeOnly !== true);
  }

  freeName(preferred: string): string {
    const used = new Set<string>();
    const visit = (node: ast.Node): void => {
      if (ast.isIdentifier(node)) {used.add(node.getText());}
      node.forEachChild(visit);
    };
    this.file.source.forEachChild(visit);
    let name = preferred;
    let suffix = 2;
    while (used.has(name)) {name = preferred + suffix++;}
    return name;
  }

  importFor(target: Declaration, typeOnly: boolean): { readonly name: string; readonly change?: TextChange } {
    if (!identifier.test(target.name)) {reject("authoring.unsupported-name", { path: target.file.path, node: target.node });}
    const name = this.freeName(target.name);
    const local = name === target.name ? name : `${target.name} as ${name}`;
    const extensions = [...this.imports.values()].filter(link => link.specifier.startsWith("."))
      .map(link => posix.extname(link.specifier));
    const styles = new Set(extensions.map(ext => ext === "" ? "bare" : declarationExtensions.test(ext) ? "source" : "emitted"));
    if (styles.size > 1) {reject("authoring.ambiguous-import-style", { path: this.path });}
    const relative = posix.relative(posix.dirname(this.path), target.file.path);
    const from = styles.has("source") ? relative : styles.has("bare") ? relative.replace(declarationExtensions, "")
      : relative.replace(/\.mts$/u, ".mjs").replace(/\.cts$/u, ".cjs").replace(/\.tsx?$/u, ".js");
    const specifier = from.startsWith(".") ? from : "./" + from;
    const last = this.file.imports.at(-1);
    if (!last) {reject("authoring.unsupported-import-block", { path: this.path });}
    const lineEnd = this.text.indexOf("\n", last.end);
    if (lineEnd === -1) {reject("authoring.unsupported-import-block", { path: this.path, node: last });}
    const tail = this.text.slice(last.end, lineEnd).trim();
    if (tail !== "" && !tail.startsWith("//"))
      {reject("authoring.unsupported-import-block", { path: this.path, node: last });}
    return { name, change: { start: lineEnd + 1, end: lineEnd + 1,
      text: `import ${typeOnly ? "type " : ""}{ ${local} } from ${JSON.stringify(specifier)};${this.newline}` } };
  }
}

export const declarationKey = ({ file, node }: Declaration): string => `${file.path}:${node.getStart()}`;

export class SourceProject {
  readonly sources: ReadonlyMap<string, Source>;
  constructor(files: readonly CodemodFile[]) {
    this.sources = new Map(files.map(file => {
      const path = file.path.slice(file.path.indexOf(syntheticRoot) + syntheticRoot.length + 1);
      if (file.diagnostics.length) {
        throw new ManualResolution(file.diagnostics.map(diagnostic => ({ code: "authoring.parse-error", path,
          start: diagnostic.pos, end: diagnostic.end })));
      }
      return [path, new Source(path, file)];
    }));
  }

  source(path: string, place: Location = { path }): Source {
    const file = this.sources.get(path);
    if (!file) {reject("authoring.unresolved-source", place);}
    return file;
  }

  imported(file: Source, link: ImportLink, seen: ReadonlySet<string> = new Set()): Declaration {
    const place = { path: file.path, node: link.node };
    if (!link.specifier.startsWith("./") && !link.specifier.startsWith("../"))
      {reject("authoring.unresolved-import", place);}
    const path = posix.normalize(posix.join(posix.dirname(file.path), link.specifier));
    if (path === ".." || path.startsWith("../")) {reject("authoring.outside-input", place);}
    const found = importCandidates(path).filter(name => this.sources.has(name));
    if (found.length !== 1) {reject(found.length ? "authoring.ambiguous-import" : "authoring.unresolved-import", place);}
    return this.exported(this.source(found[0]!), link.name, place, seen);
  }

  binding(file: Source, name: string, at?: ast.Node, seen: ReadonlySet<string> = new Set()): Declaration {
    const node = file.local(name, at);
    const link = file.imports.get(name);
    return link ? this.imported(file, link, seen) : { file, name, node };
  }

  reference(file: Source, target: Declaration, typeOnly: boolean): { readonly name: string; readonly change?: TextChange } {
    const existing = [...file.imports].filter(([, link]) => link.name === target.name
      && (typeOnly || link.typeOnly !== true) && link.specifier.startsWith(".")
      && importCandidates(posix.join(posix.dirname(file.path), link.specifier)).includes(target.file.path));
    if (existing.length > 1)
      {reject("authoring.ambiguous-symbol", ...existing.map(([, link]) => ({ path: file.path, node: link.node })));}
    const match = existing[0];
    if (!match) {return file.importFor(target, typeOnly);}
    this.binding(file, match[0], match[1].node);
    return { name: match[0] };
  }

  exported(file: Source, name: string, place: Location = { path: file.path }, seen: ReadonlySet<string> = new Set()): Declaration {
    const link = file.exports.get(name);
    if (!link) {reject("authoring.unresolved-export", place);}
    const key = `${file.path}:${name}`;
    if (seen.has(key)) {reject("authoring.export-cycle", place);}
    const visited = new Set([...seen, key]);
    const value = link.remote ? this.imported(file, link.remote, visited) : this.binding(file, link.local, link.node, visited);
    return { ...value, name };
  }
}

export async function inspectSources<T>(sources: readonly SourceFile[], read: (project: SourceProject) => T): Promise<T> {
  if (!sources.length) {reject("authoring.empty-input", { path: "" });}
  const files = new Map<string, string>();
  for (const { relativePath, text } of sources.toSorted(compare)) {
    if (!isSourcePath(relativePath)) {reject("authoring.invalid-path", { path: relativePath });}
    if (files.has(relativePath)) {reject("authoring.duplicate-path", { path: relativePath });}
    files.set(relativePath, text);
  }
  const nativeProject = await CodemodProject.create([...files].map(([path, text]) =>
    [syntheticRoot + "/" + path, text]), { directory: syntheticRoot, isolated: true });
  try { return read(new SourceProject(nativeProject.files)); }
  finally { await nativeProject.close(); }
}

export function applyTextChanges(file: Source, changes: readonly TextChange[]): string {
  let text = file.text;
  let boundary = file.text.length;
  for (const change of changes.toSorted((a, b) => b.start - a.start || b.end - a.end)) {
    if (!(0 <= change.start && change.start <= change.end && change.end <= boundary))
      {reject("authoring.overlapping-edits", { path: file.path });}
    text = text.slice(0, change.start) + change.text + text.slice(change.end);
    boundary = change.start;
  }
  return text;
}

export async function planAuthoringChange(
  sources: readonly SourceFile[], inspect: (project: SourceProject) => { readonly file: Source; readonly changes: readonly TextChange[] },
): Promise<EditResult> {
  try {
    const proposal = await inspectSources(sources, project => {
      const { file, changes } = inspect(project);
      return { path: file.path, before: file.text, after: applyTextChanges(file, changes) };
    });
    if (proposal.before === proposal.after) {return { complete: true, edits: [], diagnostics: [] };}
    await inspectSources(sources.map(source => source.relativePath === proposal.path
      ? { ...source, text: proposal.after } : source), project => {
      if (inspect(project).changes.length) {reject("authoring.unstable-plan", { path: proposal.path });}
    });
    return { complete: true, edits: [proposal], diagnostics: [] };
  } catch (error) {
    if (!(error instanceof ManualResolution)) {throw error;}
    return { complete: false, edits: [], diagnostics: error.diagnostics };
  }
}
