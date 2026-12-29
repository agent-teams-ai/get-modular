#!/usr/bin/env node
import process from "node:process";
import { runCommand } from "./command.ts";
import { checkSnapshot } from "./check-snapshot.ts";
import { inspectCheck, inspectManifest } from "./doctor.ts";
import { executeExplain } from "./explain.ts";
import { inspectFoundation } from "./foundation-mode.mjs";

const output = await runCommand(
  process.argv.slice(2),
  process.cwd(),
  (project, identities, command, cms) =>
    command === "check" ? inspectCheck(project, identities, cms) : inspectManifest(project, identities),
  executeExplain,
  inspectFoundation,
  checkSnapshot,
);
process.stdout.write(output.stdout);
process.exitCode = output.exitCode;
