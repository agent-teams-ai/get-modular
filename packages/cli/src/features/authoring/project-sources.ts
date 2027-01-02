import { join } from "node:path";
import { syntax as ast } from "../../codemods/project.js";
import type { SourceFile } from "../../contracts.js";
import { inspectDirectory, readRegularText } from "./create-files.js";
import { reject, type Declaration, type Source, type SourceProject } from "./source-project.js";

const sourceName = /\.(?:[mc]?ts|tsx)$/u;
export const featureRoot = "src/features";
export const featurePath = (feature: string) => `${featureRoot}/${feature}/composition`;

export async function sourceFiles(root: string): Promise<readonly SourceFile[]> {
  const files: SourceFile[] = [];
  const read = async (relativePath: string) => {
    files.push({ relativePath, text: await readRegularText(join(root, relativePath), relativePath) });
  };
  const collect = async (base: string, names: readonly string[]) => {
    for (const entry of names.filter(candidate => sourceName.test(candidate))) {
      await read(`${base}/${entry}`);
    }
  };
  const rootDirectory = await inspectDirectory(root);
  if (rootDirectory.names.includes("composition.ts")) {
    await read("composition.ts");
  }
  if (!rootDirectory.names.includes("src")) {
    return files;
  }
  const src = await inspectDirectory(join(root, "src"));
  if (src.names.includes("composition")) {
    await collect("src/composition", (await inspectDirectory(join(root, "src/composition"))).names);
  }
  if (src.names.includes("features")) {
    const features = (await inspectDirectory(join(root, featureRoot))).names;
    for (const feature of features) {
      if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u.test(feature)) {
        continue;
      }
      const folder = await inspectDirectory(join(root, featureRoot, feature));
      if (folder.names.includes("composition")) {
        const base = featurePath(feature);
        await collect(base, (await inspectDirectory(join(root, base))).names);
      }
    }
  }
  return files;
}

export function property(node: ast.Expression | undefined, name: string): ast.Expression | undefined {
  if (node === undefined || !ast.isObjectLiteralExpression(node)) {
    return undefined;
  }
  let value: ast.Expression | undefined;
  for (const item of node.properties) {
    if (!ast.isPropertyAssignment(item) && !ast.isShorthandPropertyAssignment(item)) {
      return undefined;
    }
    if (!ast.isIdentifier(item.name) && !ast.isStringLiteralLikeNode(item.name)) {
      return undefined;
    }
    const key = ast.isIdentifier(item.name) ? item.name.getText() : item.name.text;
    if (key === name) {
      if (value !== undefined || !ast.isPropertyAssignment(item)) {
        return undefined;
      }
      value = item.initializer;
    }
  }
  return value;
}

function contractId(file: Source, node: ast.Node): string | undefined {
  const call = ast.isVariableDeclaration(node) ? node.initializer : undefined;
  if (call === undefined || !ast.isCallExpression(call) || !ast.isCallExpression(call.expression)
    || !file.assemblyName(call.expression.expression, "defineContract", true)) {
    return undefined;
  }
  const id = property(call.arguments[0], "id");
  if (id === undefined || !ast.isStringLiteralLikeNode(id)) {
    return reject("add.manual-contract-id", { path: file.path, node });
  }
  return id.text;
}

function declarationId(project: SourceProject, file: Source, value: ast.Expression | undefined, call: ast.CallExpression): string {
  if (value !== undefined && ast.isStringLiteralLikeNode(value)) {
    return value.text;
  }
  if (value !== undefined && ast.isPropertyAccessExpression(value) && value.name.getText() === "id" && ast.isIdentifier(value.expression)) {
    const descriptor = project.binding(file, value.expression.getText(), value.expression);
    const id = contractId(descriptor.file, descriptor.node);
    if (id !== undefined) {
      return id;
    }
  }
  return reject("add.manual-module-id", { path: file.path, node: call });
}

export function inventory(project: SourceProject) {
  const contracts = new Map<string, Declaration>();
  const moduleIds = new Set<string>();
  const implementations = new Map<string, { readonly file: Source; readonly call: ast.CallExpression; readonly moduleId: string }>();
  for (const file of project.sources.values()) {
    for (const [name, nodes] of file.locals) {
      for (const node of nodes) {
        const id = contractId(file, node);
        if (id === undefined) {continue;}
        const prior = contracts.get(id);
        if (prior !== undefined && prior.node !== node) {
          reject("add.contract-id-collision", { path: prior.file.path, node: prior.node }, { path: file.path, node });
        }
        contracts.set(id, { file, name, node });
      }
    }
    const visit = (node: ast.Node): void => {
      if (ast.isCallExpression(node) && file.assemblyName(node.expression, "declareModule", true)) {
        const record = node.arguments[0];
        const moduleId = declarationId(project, file, property(record, "moduleId"), node);
        const implementation = property(record, "implementationId");
        if (implementation === undefined || !ast.isStringLiteralLikeNode(implementation)) {
          reject("add.manual-implementation-id", { path: file.path, node });
        }
        if (implementations.has(implementation.text)) {
          reject("add.implementation-id-collision", { path: file.path, node });
        }
        implementations.set(implementation.text, { file, call: node, moduleId });
        moduleIds.add(moduleId);
      }
      node.forEachChild(visit);
    };
    file.file.source.forEachChild(visit);
  }
  return { contracts, moduleIds, implementations };
}
