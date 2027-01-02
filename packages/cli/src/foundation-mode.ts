import { lstat, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Observation } from "./contracts.js";

// Foundation analysis is optional and must come from a separately trusted
// installation inside this package's own tree. Without it every Foundation
// check stays withheld: the CLI never loads Foundation from the checked project.
const pins = [
  { subject: "@agent-teams/engineering-foundation", version: "4.5.0" },
  { subject: "@agent-teams/feature-module-standard", version: "0.5.0" },
] as const;

const skipped = ["source-coverage", "export-coverage", "fms.on-disk", "conformance.module-layout"] as const;

function incomplete(code: string, subject?: string): Observation {
  return {
    checks: [],
    findings: [{ status: "incomplete", issue: subject === undefined ? { code } : { code, subject } }],
    data: { foundation: { fms: [], cms: "skipped", skipped: [...skipped] } },
  };
}

export async function inspectFoundation(_project: string): Promise<Observation> {
  const toolRoot = fileURLToPath(new URL("../", import.meta.url));
  for (const pin of pins) {
    const directory = join(toolRoot, "node_modules", pin.subject);
    let installed = false;
    try {
      installed = (await lstat(directory)).isDirectory() && await realpath(directory) === directory;
    } catch {
      installed = false;
    }
    if (!installed) {return incomplete("foundation.package-missing", pin.subject);}
    try {
      const manifest = JSON.parse(await readFile(join(directory, "package.json"), "utf8")) as {
        readonly name?: unknown; readonly version?: unknown;
      };
      if (manifest.name !== pin.subject || manifest.version !== pin.version) {
        return incomplete("foundation.package-incompatible", pin.subject);
      }
    } catch {
      return incomplete("foundation.package-unverified", pin.subject);
    }
  }
  return incomplete("foundation.unavailable");
}
