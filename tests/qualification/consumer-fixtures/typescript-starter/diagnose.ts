import { formatFailure, type PreparationErrorCode } from "@get-modular/assembly";
import { composeMissingFormat } from "./composition.ts";

const preparation = await composeMissingFormat();
if (preparation.status !== "failed") throw new Error("Expected a missing formatter");
const code: PreparationErrorCode = preparation.error.code;
console.log(code);
console.log(formatFailure(preparation, { includeAuthoringContext: true }));
console.log("Fix the missing formatter: in composeMissingFormat, change modules to [exportGroup, plainGroup], or choose composePlain/composeMarkdown.");
