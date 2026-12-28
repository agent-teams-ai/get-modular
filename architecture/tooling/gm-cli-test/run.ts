#!/usr/bin/env node
import process from "node:process";
import { runCommand } from "./command.ts";
import { inspectManifest } from "./doctor.ts";
import { executeExplain } from "./explain.ts";

const output = await runCommand(process.argv.slice(2), process.cwd(), inspectManifest, executeExplain);
process.stdout.write(output.stdout);
process.exitCode = output.exitCode;
