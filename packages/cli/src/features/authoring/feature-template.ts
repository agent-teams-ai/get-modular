import type { Edit } from "../../contracts.js";

export const title = (name: string) => name.split("-").map(part => part.charAt(0).toUpperCase() + part.slice(1)).join("");
export const camel = (name: string) => name.charAt(0) + title(name).slice(1);

export function tutorialFeature(feature: string, first: string, moduleId: string): readonly Edit[] {
  const prefix = `src/features/${feature}/`;
  const name = title(first);
  const types = title(feature);
  // The descriptor is imported as a value alongside the generated capability type.
  const contract = ["CapabilitiesOf", types + "Contracts", types + "Capabilities"].includes(name)
    ? name + "Descriptor" : name;
  const entry = camel(first);
  const group = camel(feature) + "Group";
  const edit = (file: string, after: string): Edit => ({ path: prefix + file, before: null, after });
  return [
    edit(`contracts/${first}.ts`, `// Tutorial port. Replace it only when you have a real application contract.
export interface ${name}Port {
  readonly describe: () => string;
}
`),
    edit(`composition/${feature}.contracts.ts`, `import { defineContract, type CapabilitiesOf } from "@get-modular/assembly";
import type { ${name}Port } from "../contracts/${first}.js";

export const ${contract} = defineContract<${name}Port>()({ id: "${moduleId}", revision: 1 });
export type ${types}Contracts = typeof ${contract};
export interface ${types}Capabilities extends CapabilitiesOf<${types}Contracts> {}
`),
    edit(`composition/${first}.declaration.ts`, `import { declareModule } from "@get-modular/assembly";
import { ${contract} } from "./${feature}.contracts.js";

export const ${entry}Declaration = declareModule({
  moduleId: ${contract}.id,
  implementationId: "${moduleId}/default",
  owner: { authority: "${moduleId.split("/")[0]}", path: ["${feature}"] },
  provides: [${contract}.provide()],
  slots: [],
});
`),
    edit(`composition/${first}.module.ts`, `import { implement } from "@get-modular/assembly";
import { ${contract}, type ${types}Capabilities } from "./${feature}.contracts.js";
import { ${entry}Declaration } from "./${first}.declaration.js";

export const ${entry}Module = implement<${types}Capabilities>()(${entry}Declaration, async () => {
  const port = { describe: () => ${entry}Declaration.moduleId };
  return { instance: port, capabilities: { [${contract}.id]: port } };
});
`),
    edit(`composition/${feature}.group.ts`, `import { group } from "@get-modular/assembly";
import { ${entry}Module } from "./${first}.module.js";

export const ${group} = group("${feature}", [
  ${entry}Module,
]);
`),
    edit(`tests/${first}.test.ts`, `import assert from "node:assert/strict";
import test from "node:test";
import { assemblyFor } from "@get-modular/assembly";
import type { ${types}Capabilities } from "../composition/${feature}.contracts.js";
import { ${group} } from "../composition/${feature}.group.js";
import { ${entry}Module } from "../composition/${first}.module.js";

void test("the tutorial module describes its identity", async () => {
  const prepared = await assemblyFor<${types}Capabilities>().prepare({
    profileId: "${moduleId}/tutorial", modules: [${group}], roots: { tutorial: ${entry}Module },
  });
  assert.equal(prepared.status, "prepared");
  const outcome = await prepared.prepared.run();
  assert.equal(outcome.status, "succeeded");
  assert.equal(outcome.roots.tutorial.describe(), "${moduleId}");
});
`),
  ];
}
