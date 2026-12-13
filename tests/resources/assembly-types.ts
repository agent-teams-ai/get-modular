import { required } from "@get-modular/core";
import {
  assemblyFor, declareModule, defineContract, group, implement, wrapEntry,
  type AnyModuleEntry, type AssemblyPreparationResult, type CapabilitiesOf, type FactoryContext, type ModuleEntry, type ModuleFactory, type NoScope, type RequiredScopeOf,
} from "@get-modular/assembly";
import { createScope, scoped, type ModuleContext, type Resources } from "@get-modular/resources";

// ADR-0030 with ADR-0031 and ADR-0032: scoped() infers the Assembly context and
// the typed dependency record through the real entry constructor.
type Query = { query(text: string): number };
type List = { list(): number };
const Db = defineContract<Query>()({ id: "acme/db", revision: 1 });
const Orders = defineContract<List>()({ id: "acme/orders", revision: 1 });
interface Capabilities extends CapabilitiesOf<typeof Db | typeof Orders> {}
const orders = declareModule({
  moduleId: "acme/orders", implementationId: "acme/orders/default",
  owner: { authority: "acme", path: ["orders"] },
  provides: [Orders.provide()], slots: [Db.slot("db", required())],
});
const api = assemblyFor<Capabilities>();

implement<Capabilities>()(orders, async (deps, context) => {
  const rows: number = deps.db.query("select 1");
  const module: ModuleContext = context;
  const connection = await context.resources.setup({
    name: "conn", setup: ({ signal }) => ({ signal, rows }), cleanup: (value, { escalate }) => { void value.rows; void escalate; },
  });
  // @ts-expect-error the run scope is stripped from the module context
  void context.scope;
  // @ts-expect-error a slot the declaration does not have
  void deps.cache;
  return { instance: connection, capabilities: { "acme/orders": { list: () => rows + (module.signal.aborted ? 0 : 1) } } };
}, scoped);

// A module package types its unbound factory with its own map and ModuleContext.
export const createOrders: ModuleFactory<CapabilitiesOf<typeof Db | typeof Orders>, typeof orders, number, ModuleContext> =
  async (deps, { resources }) => {
    const rows = await resources.setup({ name: "conn", setup: () => deps.db.query("x"), cleanup: () => {} });
    return { instance: rows, capabilities: { "acme/orders": { list: () => rows } } };
  };
implement<Capabilities>()(orders, createOrders, scoped);
const metadataFactory = Object.assign((...args: Parameters<typeof createOrders>) => createOrders(...args), { validateRunScope: "unrelated" });
// @ts-expect-error the adapter overload also reserves the raw factory property
implement<Capabilities>()(orders, metadataFactory, scoped);
// @ts-expect-error an unwrapped ModuleContext factory cannot bind: FactoryContext has no resources
implement<Capabilities>()(orders, createOrders);
const context: FactoryContext = { signal: new AbortController().signal, scope: undefined };
void context;

const db = declareModule({ moduleId: "acme/db", implementationId: "acme/db/default", owner: orders.owner,
  provides: [Db.provide()], slots: [] });
const dbEntry = implement<Capabilities>()(db, async () => ({ instance: 1, capabilities: { "acme/db": { query: () => 7 } } }));
const resourceEntry = implement<Capabilities>()(orders, createOrders, scoped);
const wrapped = wrapEntry(resourceEntry, factory => factory);
const modules = [group("outer", [group("inner", [wrapped])]), dbEntry] as const;
const roots = { orders: wrapped };
const scope = createScope({ name: "host" });
async function typeControls(): Promise<void> {
  const ready = await api.prepare({ profileId: "acme/resources", modules, roots });
  if (ready.status === "prepared") {
    void ready.prepared.run({ scope: scope.resources });
    // @ts-expect-error a scoped non-root or nested entry makes scope mandatory
    void ready.prepared.run();
    // @ts-expect-error the scope must be an authenticated Resources-shaped facet
    void ready.prepared.run({ scope: scope.control });
    // @ts-expect-error undefined is not Resources
    void ready.prepared.run({ scope: undefined });
    // @ts-expect-error the prepared witness forbids erasing a real requirement into purity
    const erased: AssemblyPreparationResult<typeof roots, {}, NoScope> = ready;
    void erased;
    const exact: AssemblyPreparationResult<typeof roots, {}, Resources> = ready;
    if (exact.status === "prepared") { void exact.prepared.run({ scope: scope.resources }); }
    const wide: readonly AnyModuleEntry<Capabilities>[] = [dbEntry, resourceEntry];
    const unknown = await api.prepare({ composition: ready.composition, modules: wide, roots: { orders: resourceEntry } });
    if (unknown.status === "prepared") {
      // @ts-expect-error a widened collection cannot silently confer purity
      void unknown.prepared.run();
      void unknown.prepared.run({ scope: scope.resources });
    }
  }
  const pure = await api.prepare({ profileId: "acme/pure", modules: [dbEntry], roots: { db: dbEntry } });
  if (pure.status === "prepared") { void pure.prepared.run(); }
  // @ts-expect-error a directly prewrapped factory cannot silently bind as a pure entry
  implement<Capabilities>()(orders, scoped(orders.implementationId, createOrders));
  // @ts-expect-error passing the adapter cannot make a previously wrapped factory valid
  implement<Capabilities>()(orders, scoped(orders.implementationId, createOrders), scoped);
}
void typeControls;

// The generic adapter boundary can express different constraints. This is a
// type-only control, not admission of another production adapter. A union in
// one entry's scope is intentional; separate entries must all be satisfied.
type ScopeA = { readonly a: string };
type ScopeB = { readonly b: number };
type ScopeEither = ScopeA | { readonly alternate: boolean };
type EntryA = ModuleEntry<Capabilities, typeof db, number, ScopeA>;
type EntryB = ModuleEntry<Capabilities, typeof orders, number, ScopeB>;
type EntryEither = ModuleEntry<Capabilities, typeof db, number, ScopeEither>;
type Both = RequiredScopeOf<readonly [EntryA, EntryB]>;
type EitherAndB = RequiredScopeOf<readonly [EntryEither, EntryB]>;
const both: Both = { a: "ready", b: 1 };
const alternative: EitherAndB = { alternate: true, b: 1 };
// @ts-expect-error one selected entry's requirement does not satisfy both
const onlyA: Both = { a: "ready" };
// @ts-expect-error the other selected entry's requirement is insufficient too
const onlyB: Both = { b: 1 };
// @ts-expect-error a valid alternative still needs the separate B requirement
const onlyAlternative: EitherAndB = { alternate: true };
type MixedWithErased = RequiredScopeOf<readonly [typeof resourceEntry, AnyModuleEntry<Capabilities>]>;
const retained: MixedWithErased = scope.resources;
// @ts-expect-error widening another entry cannot erase the known Resources requirement
const lost: MixedWithErased = undefined;
type Impossible = RequiredScopeOf<readonly [ModuleEntry<Capabilities, typeof db, number, never>]>;
// @ts-expect-error an impossible requirement is not an explicitly pure entry
const impossible: Impossible = undefined;
void [both, alternative, onlyA, onlyB, onlyAlternative, retained, lost, impossible];
