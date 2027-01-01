import {
  assemblyFor, declareModule, defineContract, implement, input,
  type AnyContract, type CapabilitiesOf, type CapabilitySchema, type Contract,
} from "@get-modular/assembly";
import { implement as implementEffect } from "../dist/index.js";
import { Effect } from "effect";

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Format = (source: string) => string;

const Formatter = defineContract<Format>()({ id: "fixture/format", revision: 1 });
const Equivalent = defineContract<(text: string) => string>()({ id: "fixture/format", revision: 1 });
const Narrower = defineContract<(source: string) => "fixed">()({ id: "fixture/format", revision: 1 });
const MaybeFormatter = defineContract<Format | undefined>()({ id: "fixture/format", revision: 1 });
const Nothing = defineContract<undefined>()({ id: "fixture/nothing", revision: 1 });
const Impossible = defineContract<never>()({ id: "fixture/impossible", revision: 1 });

interface Matching extends CapabilitiesOf<typeof Formatter | typeof Equivalent> {}
type MatchedFormat = Matching["fixture/format"]["value"];
type MatchingValue = Assert<[MatchedFormat, Format] extends [Format, MatchedFormat] ? true : false>;
type OptionalValue = Assert<Equal<CapabilitiesOf<typeof MaybeFormatter>["fixture/format"]["value"], Format | undefined>>;
type UndefinedValue = Assert<Equal<CapabilitiesOf<typeof Nothing>["fixture/nothing"]["value"], undefined>>;
type NeverValue = Assert<Equal<CapabilitiesOf<typeof Impossible>["fixture/impossible"]["value"], never>>;

declare const chooseNarrower: boolean;
const Inferred = chooseNarrower ? Formatter : Narrower;
// Expect TS2312
interface InferredFunctionConflict extends CapabilitiesOf<typeof Inferred> {}
// Expect TS2312
interface UndefinedConflict extends CapabilitiesOf<typeof Formatter | typeof MaybeFormatter> {}

declare const widenedId: string;
declare const templateId: `fixture/${string}`;
declare const unionId: "fixture/format" | "fixture/nothing";
declare const widenedRevision: number;
declare const unionRevision: 1 | 2;
const WidenedId = defineContract<Format>()({ id: widenedId, revision: 1 });
const TemplateId = defineContract<Format>()({ id: templateId, revision: 1 });
const UnionId = defineContract<Format>()({ id: unionId, revision: 1 });
const WidenedRevision = defineContract<Format>()({ id: "fixture/format", revision: widenedRevision });
const UnionRevision = defineContract<Format>()({ id: "fixture/format", revision: unionRevision });
// Expect TS2312
interface WidenedIdMap extends CapabilitiesOf<typeof WidenedId> {}
// Expect TS2312
interface TemplateIdMap extends CapabilitiesOf<typeof TemplateId> {}
// Expect TS2312
interface UnionIdMap extends CapabilitiesOf<typeof UnionId> {}
// Expect TS2312
interface WidenedRevisionMap extends CapabilitiesOf<typeof WidenedRevision> {}
// Expect TS2312
interface UnionRevisionMap extends CapabilitiesOf<typeof UnionRevision> {}

const preserve = <T extends AnyContract>(descriptor: T): T => descriptor;
const opaque = (descriptor: AnyContract): AnyContract => descriptor;
const Preserved = preserve(Formatter);
const Erased = opaque(Formatter);
const metadata: { readonly id: string; readonly revision: number } = Erased;
const metadataToken: `${string}/r${number}` = Erased.provide().compatibility.token;
type PreservedMap = Assert<Equal<CapabilitiesOf<typeof Preserved>, CapabilitiesOf<typeof Formatter>>>;
type ValueOf<T extends AnyContract> = T extends Contract<string, infer V, number> ? V : never;
type InferredValue = Assert<Equal<ValueOf<typeof MaybeFormatter>, Format | undefined>>;
// Expect TS2312
interface ErasedMap extends CapabilitiesOf<typeof Erased> {}
// Expect TS2344
type WidenedValue = Assert<typeof Formatter extends Contract<"fixture/format", unknown, 1> ? true : false>;

type Invalid = CapabilitiesOf<typeof Formatter | typeof MaybeFormatter>;
const empty = declareModule({
  moduleId: "fixture/empty", implementationId: "fixture/empty/default",
  owner: { authority: "fixture", path: ["empty"] }, provides: [], slots: [],
});
const promiseFactory = async () => ({ instance: "ready", capabilities: {} });
const effectFactory = () => Effect.succeed({ instance: "ready", capabilities: {} });

const host = <C extends CapabilitySchema<C>>() => assemblyFor<C>();
void host<Matching>();
implement<Matching>()(empty, promiseFactory);
input<Matching>()(empty);
implementEffect<Matching>()(empty, effectFactory);

// The empty declaration makes each boundary check the map itself.
// Expect TS2344
assemblyFor<Invalid>();
// Expect TS2345
implement<Invalid>()(empty, promiseFactory);
// Expect TS2345
input<Invalid>()(empty);
// Expect TS2345
implementEffect<Invalid>()(empty, effectFactory);

export type CapabilityMapAssertions = MatchingValue | OptionalValue | UndefinedValue | NeverValue | PreservedMap | InferredValue;
void metadata; void metadataToken;
