import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { assemblyFor, formatFailure } from "@get-modular/assembly";
import { createScope } from "@get-modular/resources";
import { composePlain, type Ports } from "./composition.ts";
import type { Document } from "./document.ts";

export async function runStarter(
  compose = composePlain,
  document: Document = Object.freeze({ title: "Hello modules", body: "One selected formatter, one file owner." }),
  signal?: AbortSignal,
) {
  const preparation = await compose(assemblyFor<Ports>());
  if (preparation.status === "failed") {
    throw new Error(formatFailure(preparation, { includeAuthoringContext: true }));
  }
  const host = createScope({ name: "starter-host" });
  // asyncDispose checks the close report and preserves a primary failure with SuppressedError.
  await using lifetime = host.control;
  const directory = await host.resources.setup({
    name: "workspace", setup: () => mkdtemp(join(tmpdir(), `gm-starter-TEST-${process.pid}-`)),
    cleanup: (path) => rm(path, { recursive: true }),
  });
  const attempt = host.resources.child({ name: "export-attempt" });
  const path = join(directory, "document.txt");
  const outcome = await preparation.prepared.run({
    signal: signal ? AbortSignal.any([signal, attempt.resources.signal]) : attempt.resources.signal,
    scope: attempt.resources, inputs: {
    document: { "starter/document": document }, destination: { "starter/destination": path },
  } });
  if (outcome.status !== "succeeded") throw new Error("Export construction did not succeed", { cause: outcome });
  await outcome.roots.exporter.save();
  return { text: await readFile(path, "utf8"), path }; // inert summary; roots never escape their lifetime
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log((await runStarter()).text);
}
