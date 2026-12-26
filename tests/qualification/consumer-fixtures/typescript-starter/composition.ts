import { open } from "node:fs/promises";
import {
  assemblyFor, declareModule, defineContract, group, implement, input,
  type Assembly, type CapabilitiesOf,
} from "@get-modular/assembly";
import { required } from "@get-modular/core";
import { scoped } from "@get-modular/resources";
import { markdown, plain, type Document, type Formatter } from "./document.ts";

const DocumentInput = defineContract<Document>()({ id: "starter/document", revision: 1 });
const Destination = defineContract<string>()({ id: "starter/destination", revision: 1 });
const Format = defineContract<Formatter>()({ id: "starter/format", revision: 1 });
export interface Ports extends CapabilitiesOf<typeof DocumentInput | typeof Destination | typeof Format> {}
const owner = { authority: "starter", path: ["document"] };

const document = input<Ports>()(declareModule({
  moduleId: "starter/document", implementationId: "starter/document/input", owner,
  provides: [DocumentInput.provide()], slots: [],
}));
const destination = input<Ports>()(declareModule({
  moduleId: "starter/destination", implementationId: "starter/destination/input", owner,
  provides: [Destination.provide()], slots: [],
}));

const plainFormat = implement<Ports>()(declareModule({
  moduleId: "starter/format", implementationId: "starter/format/plain", owner,
  provides: [Format.provide()], slots: [],
}), async () => ({ instance: undefined, capabilities: { "starter/format": plain } }));
const markdownFormat = implement<Ports>()(declareModule({
  moduleId: "starter/format", implementationId: "starter/format/markdown", owner,
  provides: [Format.provide()], slots: [],
}), async () => ({ instance: undefined, capabilities: { "starter/format": markdown } }));

const exporter = implement<Ports>()(declareModule({
  moduleId: "starter/export", implementationId: "starter/export/file", owner,
  provides: [], slots: [
    DocumentInput.slot("document", required()), Destination.slot("destination", required()),
    Format.slot("format", required()),
  ],
}), async (deps, { resources }) => {
  // This module owns this handle. The document and destination are borrowed inputs.
  const file = await resources.setup({
    name: "output-file", setup: () => open(deps.destination, "wx"), cleanup: (held) => held.close(),
  });
  // A bad title demonstrates construction failure after acquisition.
  const text = deps.format.render(deps.document);
  return { instance: { save: async () => { await file.writeFile(text); } }, capabilities: {} };
}, scoped);

const exportGroup = group("export", [exporter]);
const plainGroup = group("format", [plainFormat]);
const markdownGroup = group("format", [markdownFormat]);

// Each variant is one static inventory. No hand-written profile, schema or binding rows.
export function composePlain(api: Assembly<Ports>) {
  return api.prepare({ profileId: "starter/plain", modules: [exportGroup, plainGroup],
    roots: { exporter }, inputs: { document, destination } });
}
export function composeMarkdown(api: Assembly<Ports>) {
  return api.prepare({ profileId: "starter/markdown", modules: [exportGroup, markdownGroup],
    roots: { exporter }, inputs: { document, destination } });
}

// Deliberately invalid: omitting the selected formatter fails before opening a file.
export function composeMissingFormat(api = assemblyFor<Ports>()) {
  return api.prepare({ profileId: "starter/missing-format", modules: [exportGroup],
    roots: { exporter }, inputs: { document, destination } });
}
