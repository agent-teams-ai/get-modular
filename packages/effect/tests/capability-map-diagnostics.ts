import {
  assemblyFor, declareModule, defineContract, implement, input,
  type AnyContract, type CapabilitiesOf, type CapabilitySchema, type Contract, type IsUnion,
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

type UntypedValue = ReturnType<typeof JSON.parse>;
const Untyped = defineContract<UntypedValue>()({ id: "fixture/impossible", revision: 1 });
const FormatterV2 = defineContract<Format>()({ id: "fixture/format", revision: 2 });
type FormatterAtV2 = Omit<typeof Formatter, "revision"> & { readonly revision: 2 };
interface MatchingProjectedRevision extends CapabilitiesOf<FormatterAtV2 | typeof FormatterV2> {}
// Expect TS2312
interface ProjectedRevisionConflict extends CapabilitiesOf<FormatterAtV2 | typeof Formatter> {}
// Expect TS2312
interface NeverAndUntypedConflict extends CapabilitiesOf<typeof Impossible | typeof Untyped> {}
type RevisionConflict = CapabilitiesOf<typeof Formatter | typeof FormatterV2>["invalid capability contracts"];
type ExactRevisionDiagnostic = Assert<Equal<RevisionConflict, "fixture/format: conflicting value or revision">>;

type FormatterMetadata = Pick<typeof Formatter, "id" | "revision" | "provide" | "slot">;
type RebindFormatterValue<D> = {
  [K in keyof D]: K extends symbol
    ? NonNullable<D[K]> extends (value: Format) => Format ? (value: number) => number : D[K]
    : D[K];
};
type ReboundFormatter = FormatterMetadata & Partial<Readonly<RebindFormatterValue<typeof Formatter>>>;
const NumberFormatter = defineContract<number>()({ id: "fixture/format", revision: 1 });
interface MatchingReboundValue extends CapabilitiesOf<ReboundFormatter | typeof NumberFormatter> {}
type ReboundValue = Assert<Equal<MatchingReboundValue["fixture/format"]["value"], number>>;
// Expect TS2312
interface ReboundValueConflict extends CapabilitiesOf<ReboundFormatter | typeof Formatter> {}

type ErasedFormatter = Omit<AnyContract, "id" | "revision"> & Pick<typeof Formatter, "id" | "revision">;
const UnknownFormatter = defineContract<unknown>()({ id: "fixture/format", revision: 1 });
interface MatchingErasedValue extends CapabilitiesOf<FormatterMetadata | ErasedFormatter | typeof UnknownFormatter> {}
type ErasedProjectionValue = Assert<Equal<MatchingErasedValue["fixture/format"]["value"], unknown>>;
// Expect TS2312
interface ErasedValueConflict extends CapabilitiesOf<ErasedFormatter | typeof Formatter> {}

type UnionOfValues<T extends object, Whole = T[keyof T]> = IsUnion<T[keyof T], Whole>;
type UnionAssertions = [
  Assert<Equal<UnionOfValues<{ left: "left"; right: "right" }>, true>>,
  Assert<Equal<UnionOfValues<{ left?: "left" }>, true>>,
  Assert<Equal<UnionOfValues<{ left: "left" }, "left" | "right">, true>>,
  Assert<Equal<UnionOfValues<{ left: "left" }, "right">, never>>,
  Assert<Equal<IsUnion<"left" | "right", UntypedValue>, false>>,
  Assert<Equal<IsUnion<UntypedValue, "left">, false>>,
  Assert<Equal<IsUnion<unknown, UntypedValue>, false>>,
  Assert<Equal<IsUnion<"left", unknown>, true>>,
  Assert<Equal<IsUnion<never>, never>>,
  Assert<Equal<IsUnion<"left", never>, never>>,
];

export type CapabilityMapAssertions =
  | MatchingValue | OptionalValue | UndefinedValue | NeverValue | PreservedMap | InferredValue
  | MatchingProjectedRevision | ExactRevisionDiagnostic | ReboundValue | ErasedProjectionValue | UnionAssertions;
void metadata; void metadataToken;
