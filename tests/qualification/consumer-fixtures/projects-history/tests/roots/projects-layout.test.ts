import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join, posix, sep } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { checkModuleLayout, type LayoutExport, type LayoutImport } from "@get-modular/conformance";
import {
  CodemodProject, SyntaxKind, importNames, moduleName, syntax, typeOnly,
} from "../../../../../../architecture/tooling/codemods/project.ts";

const host = fileURLToPath(new URL("../../", import.meta.url));

function runtimeExports(source: syntax.SourceFile): readonly LayoutExport[] {
  return source.statements.flatMap((statement): readonly LayoutExport[] => {
    if (syntax.isExportDeclaration(statement) && statement.isTypeOnly) return [];
    if (syntax.isExportDeclaration(statement) || syntax.isExportAssignment(statement)) {
      return [{ name: "indirect export", kind: "value" }];
    }
    const modifiers = "modifiers" in statement ? statement.modifiers : undefined;
    if (!Array.isArray(modifiers) || !modifiers.some((modifier: unknown) =>
      typeof modifier === "object" && modifier !== null && "kind" in modifier && modifier.kind === SyntaxKind.ExportKeyword
    )) return [];
    if (syntax.isInterfaceDeclaration(statement) || syntax.isTypeAliasDeclaration(statement)) return [];
    if (syntax.isFunctionDeclaration(statement) && statement.name) {
      return [{ name: statement.name.getText(), kind: "function" }];
    }
    return [{ name: "non-function export", kind: "value" }];
  });
}

test("existing compiler reads the actual Projects source layout and exposes an orphan mutant", async () => {
  const files = (await readdir(join(host, "src"), { recursive: true }))
    .filter((name) => name.endsWith(".ts")).map((name) => "src/" + name.split(sep).join("/")).sort();
  const texts = await Promise.all(files.map(async (file) => [join(host, file), await readFile(join(host, file), "utf8")] as const));
  const project = await CodemodProject.create(texts, { directory: host, isolated: true });
  try {
    const imports: LayoutImport[] = [];
    const useCaseExports: Record<string, readonly LayoutExport[]> = {};
    for (const [index, file] of project.files.entries()) {
      const from = files[index];
      assert.ok(from);
      assert.deepEqual(file.diagnostics, []);
      if (from.includes("/application/use-cases/")) useCaseExports[from] = runtimeExports(file.source);
      for (const declaration of file.imports) {
        const specifier = moduleName(declaration);
        assert.ok(specifier);
        const to = specifier.startsWith(".") ? posix.normalize(posix.join(dirname(from).split(sep).join("/"), specifier)) : specifier;
        const named = importNames(declaration);
        const namedTypeOnly = declaration.importClause?.name === undefined &&
          named.length > 0 && named.every((item) => item.isTypeOnly);
        imports.push({ from, to, mode: typeOnly(declaration) || namedTypeOnly ? "type" : "value" });
      }
    }
    const records = { files, imports, useCaseExports };
    assert.deepEqual(checkModuleLayout(records), {
      violations: [], moduleCount: 4, featureCount: 4,
      modulesPerFeature: {
        "src/features/history": 1,
        "src/features/projects": 1,
        "src/features/store-file": 1,
        "src/features/store-memory": 1,
      },
    });

    const ownership = "src/features/store-file/composition/store-file.group.ts";
    const module = "src/features/store-file/composition/project-store-file.module.ts";
    const mutantImports = imports.filter(({ from, to }) => from !== ownership || to !== module);
    assert.equal(imports.length - mutantImports.length, 1);
    assert.throws(() => checkModuleLayout({ ...records, imports: mutantImports }), {
      code: "conformance.layout.violation", message: /orphan-module .*project-store-file\.module\.ts/u,
    });
  } finally {
    await project.close();
  }
});
