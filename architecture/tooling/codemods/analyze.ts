import { relative, sep } from "node:path";
import type { Edit } from "../gm-cli-test/contracts.ts";
import type { CodemodFile } from "./project.ts";

export type PreviewLocation = {
  readonly line: number;
  readonly column: number;
  readonly text: string;
  readonly message: string;
};
export type Manual = (message: string, preview?: PreviewLocation) => void;
type Transform = (file: CodemodFile, manual: Manual) => number | void | Promise<number | void>;
type ParseProblem = {
  readonly path: string;
  readonly phase: "original" | "preview";
  readonly line: number;
  readonly column: number;
  readonly code: number;
};
type HandFinding = { readonly path: string; readonly message: string; readonly preview?: PreviewLocation };

function parseProblems(file: CodemodFile, path: string, phase: ParseProblem["phase"]): readonly ParseProblem[] {
  return file.diagnostics.map(diagnostic => {
    const position = file.source.getLineAndCharacterOfPosition(Math.max(0, diagnostic.pos));
    return { path, phase, line: position.line + 1, column: position.character + 1, code: diagnostic.code };
  });
}

/** Transforms edit only the compiler's virtual files. No disk writes occur during analysis. */
export async function analyzeCodemod(
  files: readonly CodemodFile[], directory: string, transforms: readonly Transform[],
  legacyReport?: (file: CodemodFile) => Promise<readonly string[]>,
) {
  const changes: { readonly edit: Edit; readonly count: number; readonly file: CodemodFile }[] = [];
  const manual: HandFinding[] = [];
  const unparsed: ParseProblem[] = [];
  // Capture original diagnostics and text before another file can refresh the compiler snapshot.
  const inputs = files.map(file => {
    const path = relative(directory, file.path).split(sep).join("/");
    return { file, path, before: file.text, invalid: parseProblems(file, path, "original") };
  });
  for (const { file, path, before, invalid } of inputs) {
    if (invalid.length > 0) {unparsed.push(...invalid); continue;}
    let count = 0;
    for (const transform of transforms) {
      count += await transform(file, (message, preview) => {
        if (legacyReport === undefined) {
          manual.push({ path, message, ...(preview === undefined ? {} : { preview }) });
        }
      }) ?? 0;
    }
    if (legacyReport !== undefined) {
      for (const message of await legacyReport(file)) {manual.push({ path, message });}
    }
    unparsed.push(...parseProblems(file, path, "preview"));
    if (count > 0) {
      changes.push({ edit: { path, before, after: file.text }, count, file });
    }
  }
  return { changes, manual, unparsed };
}
