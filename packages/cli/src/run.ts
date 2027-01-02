#!/usr/bin/env node
import process from "node:process";
import { runCommand } from "./command.js";
import { checkSnapshot } from "./check-snapshot.js";
import { inspectCheck, inspectManifest } from "./doctor.js";
import { executeExplain } from "./explain.js";
import { inspectFoundation } from "./foundation-mode.js";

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
