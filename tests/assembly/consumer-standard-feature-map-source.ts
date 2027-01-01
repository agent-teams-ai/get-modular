// A downstream author sees the complete public composition surfaces of those features.
export const featureMapSource = `
import type { CapabilitiesOf, CapabilityContract } from "@get-modular/assembly";
import type { AcmeCapabilities } from "../src/composition/acme.root.js";
import type { BillingCapabilities, BillingContracts } from "../src/features/billing/composition/billing.contracts.js";
import type { InfraCapabilities } from "../src/features/infra/composition/infra.contracts.js";
import type { OrdersCapabilities, OrdersContracts } from "../src/features/orders/composition/orders.contracts.js";

type Assert<T extends true> = T;
type Equal<A, B> = [A] extends [B] ? [B] extends [A] ? true : false : false;
type Complete<Actual, Expected> = Equal<keyof Actual, keyof Expected> extends true
  ? Equal<Actual, Expected> : false;

interface ExpectedInfra {
  readonly "acme/infra/clock": CapabilityContract<{ readonly now: () => number }, "acme/infra/clock/r1">;
}
interface ExpectedOrders extends ExpectedInfra {
  readonly "acme/orders/discounts/discounts": CapabilityContract<
    { readonly priceFor: (orderId: string, cents: number) => number }, "acme/orders/discounts/discounts/r1"
  >;
  readonly "acme/orders/order-lines": CapabilityContract<
    { readonly count: (orderId: string) => number }, "acme/orders/order-lines/r1"
  >;
  readonly "acme/orders/orders": CapabilityContract<
    { readonly checkout: (orderId: string, cents: number) => { readonly total: number; readonly at: number } },
    "acme/orders/orders/r1"
  >;
}
interface ExpectedBilling extends ExpectedOrders {
  readonly "acme/billing/invoices": CapabilityContract<
    { readonly issue: (orderId: string, cents: number) => string }, "acme/billing/invoices/r1"
  >;
}

type InfraInterface = Assert<Complete<InfraCapabilities, ExpectedInfra>>;
type OrdersInterface = Assert<Complete<OrdersCapabilities, ExpectedOrders>>;
type OrdersUnion = Assert<Complete<CapabilitiesOf<OrdersContracts>, ExpectedOrders>>;
type BillingInterface = Assert<Complete<BillingCapabilities, ExpectedBilling>>;
type BillingUnion = Assert<Complete<CapabilitiesOf<BillingContracts>, ExpectedBilling>>;
type HostInterface = Assert<Complete<AcmeCapabilities, ExpectedBilling>>;

interface ManualBilling extends BillingCapabilities {
  readonly label: "manual";
  readonly [tag: \`legacy/\${string}\`]: boolean;
  (orderId: string): number;
  new (orderId: string): { readonly orderId: string };
  readonly context: () => this;
}
interface ConsumerBilling extends ManualBilling { readonly consumer: "downstream" }
declare const consumer: ConsumerBilling;
type ManualSurface = Assert<Equal<
  [ConsumerBilling["label"], ConsumerBilling["legacy/visible"], ReturnType<ConsumerBilling>,
    InstanceType<ConsumerBilling>, ReturnType<typeof consumer.context>],
  ["manual", boolean, number, { readonly orderId: string }, ConsumerBilling]
>>;
export type FeatureMapChecks = InfraInterface | OrdersInterface | OrdersUnion
  | BillingInterface | BillingUnion | HostInterface | ManualSurface;
`;

export const featureMapConflicts = `
import { defineContract } from "@get-modular/assembly";

// Billing never uses the clock in a slot. Both collisions must fail in the type aggregate.
const WrongClock = defineContract<{ readonly now: () => string }>()({ id: "acme/infra/clock", revision: 1 });
const RevisedClock = defineContract<{ readonly now: () => number }>()({ id: "acme/infra/clock", revision: 2 });
export interface WrongValue extends CapabilitiesOf<BillingContracts>, CapabilitiesOf<typeof WrongClock> {}
export interface WrongRevision extends CapabilitiesOf<BillingContracts>, CapabilitiesOf<typeof RevisedClock> {}
`;
