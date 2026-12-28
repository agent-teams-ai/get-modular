import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { EditResult, SourceFile } from "../../architecture/tooling/gm-cli-test/contracts.ts";
import { planFeatureMap } from "../../architecture/tooling/gm-cli-test/features/authoring/feature-map.ts";
import { planGroupMembership } from "../../architecture/tooling/gm-cli-test/features/authoring/group.ts";
import { qualifyProjectsAuthoring } from "./projects-authoring-fixture.ts";

const source = (relativePath: string, text: string): SourceFile => Object.freeze({ relativePath, text });
const billingPath = "billing/billing.contracts.ts";
const infra = source("infra/infra.contracts.ts", `import { defineContract } from "@get-modular/assembly";
const Clock = defineContract<{ readonly now: () => number }>()({ id: "sample/infra/clock", revision: 1 });
export type InfraContracts = typeof Clock;
`);
const orders = source("orders/orders.contracts.ts", `import { defineContract } from "@get-modular/assembly";
import type { InfraContracts as Infra } from "../infra/infra.contracts.js";
const Orders = defineContract<number>()({ id: "sample/orders/orders", revision: 1 });
export type OrdersContracts = Infra | typeof Orders;
`);
const billing = `import { defineContract, type CapabilitiesOf } from "@get-modular/assembly";
import type { OrdersContracts as Orders } from "../orders/orders.contracts.js"; // keep this comment

const Invoice = defineContract<number>()({ id: "sample/billing/invoice", revision: 1 });
const Credit = defineContract<string>()({ id: "sample/billing/credit", revision: 1 });
interface LedgerContracts { readonly custom: string }
export type BillingContracts = Orders | typeof Invoice;
export interface BillingCapabilities extends CapabilitiesOf<Orders>, CapabilitiesOf<typeof Invoice> {}

export const unrelated = () => "user-authored body";
throw new Error("authoring must only inspect this input");
`;
const ledger = source("ledger/ledger.contracts.ts", `import { defineContract } from "@get-modular/assembly";
const Ledger = defineContract<string>()({ id: "sample/ledger/ledger", revision: 1 });
export type LedgerContracts = typeof Ledger;
`);
const mapTarget = { path: billingPath, contracts: "BillingContracts", capabilities: "BillingCapabilities" };
const mapFiles = (text = billing) => [source(billingPath, text), orders, infra, ledger];
const addLedger = { ...mapTarget, kind: "add", source: {
  path: ledger.relativePath, exportName: "LedgerContracts", kind: "union",
} } as const;
const noChange: EditResult = { complete: true, edits: [], diagnostics: [] };

test("the Projects file-store draft reaches the independently authored complete map and group", async () => {
  const fixture = fileURLToPath(new URL("../qualification/consumer-fixtures/projects-history/", import.meta.url));
  await qualifyProjectsAuthoring(fixture);
});

function refused(result: EditResult, ...codes: string[]) {
  assert.equal(result.complete, false);
  assert.deepEqual(result.edits, []);
  assert.deepEqual(result.diagnostics.map(diagnostic => diagnostic.code), codes);
}

test("complete source unions survive inspection and an add is idempotent under input reordering", async () => {
  assert.deepEqual(await planFeatureMap(mapFiles(), { ...mapTarget, kind: "validate" }), noChange);
  const expected = billing
    .replace("// keep this comment\n", '// keep this comment\nimport type { LedgerContracts as LedgerContracts2 } from "../ledger/ledger.contracts.js";\n')
    .replace("BillingContracts = Orders | typeof Invoice", "BillingContracts = Orders | typeof Invoice | LedgerContracts2")
    .replace("CapabilitiesOf<typeof Invoice> {}", "CapabilitiesOf<typeof Invoice>, CapabilitiesOf<LedgerContracts2> {}");
  const expectedResult: EditResult = { complete: true, edits: [{ path: billingPath, before: billing, after: expected }], diagnostics: [] };
  assert.deepEqual(await planFeatureMap(Object.freeze(mapFiles()), addLedger), expectedResult);
  assert.deepEqual(await planFeatureMap(mapFiles().reverse(), addLedger), expectedResult);
  assert.deepEqual(await planFeatureMap(mapFiles(expected), addLedger), noChange);
});

test("an author-owned descriptor updates both direct projections, or the single shared own alias", async () => {
  const add = { ...mapTarget, kind: "add", source: { path: billingPath, exportName: "Credit", kind: "descriptor" } } as const;
  const expected = billing.replace("Orders | typeof Invoice", "Orders | typeof Invoice | typeof Credit")
    .replace("CapabilitiesOf<typeof Invoice>", "CapabilitiesOf<typeof Invoice | typeof Credit>");
  assert.deepEqual(await planFeatureMap(mapFiles(), add), {
    complete: true, edits: [{ path: billingPath, before: billing, after: expected }], diagnostics: [],
  });
  const own = billing.replace("export type BillingContracts = Orders | typeof Invoice;",
    "type Own = typeof Invoice;\nexport type BillingContracts = Orders | Own;")
    .replace("CapabilitiesOf<typeof Invoice>", "CapabilitiesOf<Own>");
  const after = own.replace("type Own = typeof Invoice;", "type Own = typeof Invoice | typeof Credit;");
  assert.deepEqual(await planFeatureMap(mapFiles(own), add), {
    complete: true, edits: [{ path: billingPath, before: own, after }], diagnostics: [],
  });
});

test("an existing type-only import alias is retained without adding a second import", async () => {
  const before = `import type { LedgerContracts as ExistingLedger } from "../ledger/ledger.contracts.js";\n${billing}`;
  const result = await planFeatureMap(mapFiles(before), addLedger);
  assert.deepEqual(result, { complete: true, diagnostics: [], edits: [{ path: billingPath, before, after: before
    .replace("Orders | typeof Invoice", "Orders | typeof Invoice | ExistingLedger")
    .replace("CapabilitiesOf<typeof Invoice> {}", "CapabilitiesOf<typeof Invoice>, CapabilitiesOf<ExistingLedger> {}"),
  }] });
});

test("adding a first imported union splits a full own-only base without duplicating its descriptors", async () => {
  const before = billing.replace('import type { OrdersContracts as Orders } from "../orders/orders.contracts.js";',
    'import type { OrdersContracts as Orders } from "../orders/orders.contracts.ts";')
    .replace("BillingContracts = Orders | typeof Invoice", "BillingContracts = typeof Invoice | typeof Credit")
    .replace("CapabilitiesOf<Orders>, CapabilitiesOf<typeof Invoice>", "CapabilitiesOf<BillingContracts>");
  const after = before.replace("// keep this comment\n",
    '// keep this comment\nimport type { LedgerContracts as LedgerContracts2 } from "../ledger/ledger.contracts.ts";\n')
    .replace("BillingContracts = typeof Invoice | typeof Credit;",
      "BillingContracts = OwnBillingContracts | LedgerContracts2;\ntype OwnBillingContracts = typeof Invoice | typeof Credit;")
    .replace("CapabilitiesOf<BillingContracts>", "CapabilitiesOf<OwnBillingContracts>, CapabilitiesOf<LedgerContracts2>");
  assert.deepEqual(await planFeatureMap(mapFiles(before), addLedger), {
    complete: true, edits: [{ path: billingPath, before, after }], diagnostics: [],
  });
  assert.deepEqual(await planFeatureMap(mapFiles(after), addLedger), noChange);
});

test("diverged projections, combined bases and handwritten interfaces refuse edits at source ranges", async () => {
  const before = billing.replace("Orders | typeof Invoice;", "typeof Invoice;");
  const drift = await planFeatureMap(mapFiles(before), addLedger);
  refused(drift, "authoring.map-diverges", "authoring.map-diverges");
  assert.deepEqual(drift.diagnostics.map(issue => before.slice(issue.start, issue.end)),
    ["typeof Invoice", "export interface BillingCapabilities extends CapabilitiesOf<Orders>, CapabilitiesOf<typeof Invoice> {}"]);
  const flattened = billing.replace("CapabilitiesOf<Orders>, CapabilitiesOf<typeof Invoice>", "CapabilitiesOf<Orders | typeof Invoice>");
  refused(await planFeatureMap(mapFiles(flattened), addLedger), "authoring.separate-bases-required");
  const manual = billing.replace("CapabilitiesOf<typeof Invoice> {}", "CapabilitiesOf<typeof Invoice> { (name: string): number; }");
  refused(await planFeatureMap(mapFiles(manual), addLedger), "authoring.manual-map");
  const commented = billing.replace("Orders | typeof Invoice;", "Orders | typeof Invoice /* own */;");
  refused(await planFeatureMap(mapFiles(commented), addLedger), "authoring.ambiguous-comment");
  const trailing = billing.replace("Orders | typeof Invoice;", "Orders | typeof Invoice // own");
  refused(await planFeatureMap(mapFiles(trailing), addLedger), "authoring.ambiguous-comment");
});

test("unknown, moved, ambiguous, duplicate and out-of-input source cases fail closed", async () => {
  const validate = { ...mapTarget, kind: "validate" } as const;
  refused(await planFeatureMap([], validate), "authoring.empty-input");
  const moved = source("archive/infra.contracts.ts", infra.text);
  refused(await planFeatureMap([source(billingPath, billing), orders, moved, ledger], validate), "authoring.unresolved-import");
  refused(await planFeatureMap([...mapFiles(), source("infra/infra.contracts.tsx", infra.text)], validate), "authoring.ambiguous-import");
  refused(await planFeatureMap([...mapFiles(), infra], validate), "authoring.duplicate-path");
  refused(await planFeatureMap(mapFiles(billing.replace("../orders/orders.contracts.js", "../../../outside.js")), validate),
    "authoring.outside-input");
  refused(await planFeatureMap(mapFiles(billing + "\nexport type BillingContracts = never;"), validate), "authoring.duplicate-export");
  const rebound = billing.replace("export type BillingContracts", "type BillingContracts")
    + "\ntype Alternative = typeof Credit;\nexport { type Alternative as BillingContracts };";
  refused(await planFeatureMap(mapFiles(rebound), validate), "authoring.unsupported-union");
  refused(await planFeatureMap(mapFiles(billing.replace(
    "import type { OrdersContracts as Orders }",
    "import type { OrdersContracts as Orders, OrdersContracts as Orders }",
  )), validate), "authoring.ambiguous-symbol");
});

test("parse error ranges are bounded original UTF-16 offsets (not code-point counts)", async () => {
  const malformed = 'const emoji = "🚀";\nexport type LedgerContracts = ;\n';
  const result = await planFeatureMap([...mapFiles().slice(0, -1), source(ledger.relativePath, malformed)], addLedger);
  refused(result, "authoring.parse-error");
  assert.deepEqual(result.diagnostics, [{
    code: "authoring.parse-error", path: ledger.relativePath,
    start: malformed.lastIndexOf(";"), end: malformed.lastIndexOf(";") + 1,
  }]);
});

const groupPath = "reports/reports.group.ts";
const group = `import { group as makeGroup } from "@get-modular/assembly";
import { zuluEntry as zulu } from "./zulu.module.js";
export const reports = makeGroup("reports", [
  // comment stays attached to zulu
  zulu,
]);
`;
const entry = source("reports/alpha.module.ts", "export const alphaEntry = () => 'alpha';");
const zulu = source("reports/zulu.module.ts", "export const zuluEntry = () => 'zulu';");
const groupFiles = (text = group) => [source(groupPath, text), entry, zulu];
const addMember = { kind: "add", path: groupPath, group: "reports", entry: {
  path: entry.relativePath, exportName: "alphaEntry",
} } as const;

test("group add preserves a leading comment, inserts a sorted static entry and is idempotent", async () => {
  const after = group
    .replace('from "./zulu.module.js";\n', 'from "./zulu.module.js";\nimport { alphaEntry } from "./alpha.module.js";\n')
    .replace("  // comment stays", "  alphaEntry,\n  // comment stays");
  assert.deepEqual(await planGroupMembership(groupFiles(), addMember), {
    complete: true, diagnostics: [], edits: [{ path: groupPath, before: group, after }],
  });
  assert.deepEqual(await planGroupMembership(groupFiles(after), addMember), noChange);
  assert.deepEqual(await planGroupMembership(groupFiles(after), { ...addMember, kind: "validate" }), noChange);
  const aliased = { ...addMember, entry: { path: zulu.relativePath, exportName: "zuluEntry" } };
  assert.deepEqual(await planGroupMembership(groupFiles(), aliased), noChange);
});

test("group add reuses a static alias and appends in compact or multiline style", async () => {
  const imported = group.replace("export const reports", 'import { alphaEntry as zz } from "./alpha.module.js";\nexport const reports');
  for (const [before, after] of [
    [imported, imported.replace("  zulu,\n", "  zulu,\n  zz,\n")],
    [imported.replace("  zulu,\n", "  zulu\n"), imported.replace("  zulu,\n", "  zulu,\n  zz\n")],
    [imported.replace("[\n  // comment stays attached to zulu\n  zulu,\n]", "[zulu]"),
      imported.replace("[\n  // comment stays attached to zulu\n  zulu,\n]", "[zulu, zz]")],
  ] as const) {
    assert.deepEqual(await planGroupMembership(groupFiles(before), addMember), {
      complete: true, diagnostics: [], edits: [{ path: groupPath, before, after }],
    });
  }
});

test("unsupported groups, ambiguous comments and duplicate custody never yield partial edits", async () => {
  const current = groupFiles();
  refused(await planGroupMembership(current, { ...addMember, kind: "validate" }), "authoring.entry-missing");
  refused(await planGroupMembership(groupFiles(group.replace("  zulu,", "  ...zulu,")), addMember),
    "authoring.manual-group-member");
  refused(await planGroupMembership(groupFiles(group.replace("makeGroup(\"reports\"", "createGroup(\"reports\"")), addMember),
    "authoring.manual-group");
  refused(await planGroupMembership(groupFiles(group.replace("// comment stays attached to zulu", "/* ambiguous */")), addMember),
    "authoring.ambiguous-comment");
  const other = source("reports/another.group.ts", `import { group } from "@get-modular/assembly";
import { alphaEntry as alternate } from "./alpha.module.js";
export const other = group("other", [alternate]);
`);
  refused(await planGroupMembership([...current, other], addMember), "authoring.entry-owned-elsewhere", "authoring.entry-owned-elsewhere");
  const duplicate = source("reports/duplicate.group.ts", other.text
    .replace("alphaEntry as alternate", "zuluEntry as alternate").replace("alpha.module.js", "zulu.module.js"));
  refused(await planGroupMembership([...current, duplicate], addMember), "authoring.duplicate-membership", "authoring.duplicate-membership");
  const conditional = source(other.relativePath, other.text.replace('= group("other", [alternate]);',
    '= true ? group("other", [alternate]) : undefined;'));
  refused(await planGroupMembership([...current, conditional], addMember), "authoring.manual-group");
});
