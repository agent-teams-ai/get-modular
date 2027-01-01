import { assertCompilerFloor } from "./compiler-floor.ts";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import { parse } from "yaml";

const execute = promisify(execFile);
const require = createRequire(import.meta.url);

export const PROFILE_PATH = "architecture/sdk-growth/profile.yaml";
const STATUS_PATH = "architecture/sdk-growth/status.json";
const QUALIFICATION_POLICY_PATH = "architecture/sdk-growth/qualification-policy.yaml";
const PUBLIC_API_POLICY_PATH = "architecture/foundation/public-api-compatibility.yaml";
const FOUNDATION_CONFIG_PATH = "foundation.config.yaml";
const WORKFLOW_PATH = "architecture/foundation/repository-agent-workflow.yaml";
const CMS_PATH = "architecture/sdk-growth/evidence/consumer-module-standard.json";
const FEASIBILITY_PATH = "architecture/sdk-growth/evidence/p0-feasibility.json";
const ROOT_CLASSIFICATION_PATH = "architecture/sdk-growth/root-classification.json";
const CMS_SHA256 = "ef5044eef1da7a01f3ca40323cd17d9f2597fc22b5abb905c7c77e5318b408d7";
const PUBLICATION_CMS = Object.freeze({
  commit: "cc90c715ef4ebc0284fb61f37ffab0a1e7565f80",
  gitBlob: "daa5695bc70bf257721595b936d96f0e9fa54d3c",
  sha256: "c54d74ee921f892c0982c7551402e4dcc9b17b5ec10e0d8e5ea191b8756df7e3",
});
const PUBLICATION_EVIDENCE = Object.freeze({
  documentPath: "architecture/sdk-growth/evidence/cms-guidance-lifecycle-release-20261203/common-assembly.txt",
  deltaPath: "architecture/sdk-growth/evidence/cms-guidance-lifecycle-release-20261203/common-assembly.diff",
  deltaSha256: "67036327af3a86b8b08dc176bfd22ec857c58b1f5e5626fbf77efd18a9787684",
  reviewPath: "architecture/sdk-growth/evidence/cms-guidance-lifecycle-release-20261203/review.json",
  reviewSha256: "661a2f78cf340ddf198ee2ab3105ad212f33c97f0b3e4a29cae86fe25e597522",
});
const CANDIDATE_BOUNDS_CMS = Object.freeze({
  "commit": "8c6012fc63e3237120db556856a3b979d2450c61",
  "gitBlob": "8a0c128400f90a65dd7385b9e6153042414bb418",
  "sha256": "10ab5f59997da8163b24fdab534d73782ef3bfe0af6365f110f99ad1b8a2de4c"
});
const CANDIDATE_BOUNDS_EVIDENCE = Object.freeze({
  "documentPath": "architecture/sdk-growth/evidence/cms-guidance-candidate-bounds-20261213/common-assembly.txt",
  "deltaPath": "architecture/sdk-growth/evidence/cms-guidance-candidate-bounds-20261213/common-assembly.diff",
  "deltaSha256": "d29c153c15766f1231c7316594336259311a113959b442923fa5b989f0739ee1",
  "reviewPath": "architecture/sdk-growth/evidence/cms-guidance-candidate-bounds-20261213/review.json",
  "reviewSha256": "4fe05991993f76c12263d7852c66ee20d5f59b9af094d67a54d3ae02ffe6bd72"
});
const SCOPE_PREFLIGHT_CMS = Object.freeze({
  "commit": "753b97712a110f43fa9993f70b8cb821b109d94a",
  "gitBlob": "d5b7f1c9f9a3f5be25469ed112d7d6c75cf4e787",
  "sha256": "2fd49347b46b6b32c57cf3c04021c66116bbfd21311ef7491e38601918920317"
});
const SCOPE_PREFLIGHT_EVIDENCE = Object.freeze({
  "documentPath": "architecture/sdk-growth/evidence/cms-guidance-scope-preflight-20261214/common-assembly.txt",
  "deltaPath": "architecture/sdk-growth/evidence/cms-guidance-scope-preflight-20261214/common-assembly.diff",
  "deltaSha256": "a38343469421e26f27766241503622c7a46b1f3f06753414fd43ea795af399af",
  "reviewPath": "architecture/sdk-growth/evidence/cms-guidance-scope-preflight-20261214/review.json",
  "reviewSha256": "34913578f76c2a42f39309c4829d7207225f8944997beebe30b84676be6cdbb7"
});
const NATIVE_SMOKE_INPUTS_CMS = Object.freeze({
  "commit": "0df6cf8cac15a3269c2c833aaf1f0c9eb5380ccf",
  "gitBlob": "206c0f71800fd5cd90add62a705e131137e64bc4",
  "sha256": "71911b822e9de8ec3124bf53151429a84e48b39f999bcf390bbc75e898ae6f2f"
});
const NATIVE_SMOKE_INPUTS_EVIDENCE = Object.freeze({
  "documentPath": "architecture/sdk-growth/evidence/cms-guidance-native-smoke-inputs-20261228/common-assembly.txt",
  "deltaPath": "architecture/sdk-growth/evidence/cms-guidance-native-smoke-inputs-20261228/common-assembly.diff",
  "deltaSha256": "2b55335958e74c8ac756aec80fc46ef08b51ad87eb68014594d6fb82b7d3f1c5",
  "reviewPath": "architecture/sdk-growth/evidence/cms-guidance-native-smoke-inputs-20261228/review.json",
  "reviewSha256": "3afcd9c6b887c29fb64bb86eea6e3371954807ea469110d78a97014d551bdd93"
});
const CAPABILITY_UNIONS_CMS = Object.freeze({
  "commit": "db4dcbbaecfa23d231d199c5c640e11621e21128",
  "gitBlob": "e80bd5676a387a94a2365376a1e3bc73ecf13f9d",
  "sha256": "3b2b25674363859371f102a3a16a2dba7192e4eab5c96343671290b8b0b99096"
});
const CAPABILITY_UNIONS_EVIDENCE = Object.freeze({
  "documentPath": "architecture/sdk-growth/evidence/cms-guidance-capability-unions-20270101/common-assembly.txt",
  "deltaPath": "architecture/sdk-growth/evidence/cms-guidance-capability-unions-20270101/common-assembly.diff",
  "deltaSha256": "dc760deda04b368a0645f00b5ad1dda0a8555c416ebdc6305175bfdc53d8e477",
  "comparisonPath": "architecture/sdk-growth/evidence/cms-guidance-capability-unions-20270101/comparison.json",
  "comparisonSha256": "a444c6d5469056fd1a6c46767b931ffa165adc42b1efbeba14108d0b52a27c11",
  "reviewPath": "architecture/sdk-growth/evidence/cms-guidance-capability-unions-20270101/review.json",
  "reviewSha256": "3e9951343c03031009b5b7c68b5b0476a4122b2ff33bfee5e381b0ef698867c3"
});
const NATIVE_CMS = Object.freeze({
  "commit": "49f09f5121ea6da544dd98f3c1cf7015e38c66cc",
  "gitBlob": "465c3645a8108205a2026c965e5ff1269f32e75e",
  "sha256": "465af8168f6bf18e1d651e902de778245a65a03e1cb48305db14b530a536d3a8"
});
const DESCRIPTOR_CMS = Object.freeze({
  "commit": "b2fec1fa15fe3998f51449d7df249f302645973f",
  "gitBlob": "df4eff7235ac781ec574903c6b2aec13bcd7bfaa",
  "sha256": "3c5814ebf1ab1bd17688e49955aa0baa2ee91dd3a369adcea4d38aaccd53ba86"
});
const PRE_DRAIN_CMS = Object.freeze({
  "commit": "a7d8db433fb3c4187fbeab4dcec4e6d69a4f70ca",
  "gitBlob": "1da86de15c6def505aa57e212154e4d5ee5d6042",
  "sha256": "8f92029eec9610f6f83afe6f86352557f268b1abd8e2a241f16d86f5f0eaada9"
});
const PREVIOUS_CMS = Object.freeze({
  "commit": "0c2ea846f11532b216520e0e84e19ea1abf58342",
  "gitBlob": "4bd50920f9b81d9f41456ceb3df9500b497e0453",
  "sha256": "d39806eef8e001bb1290e7d7787297ba446ae900dd1e9e217604a99ffa0350ec"
});
const P0_CMS = Object.freeze({
  commit: "24d6557a1b04b01a3a73c64b1d9a9afd83d89c8f",
  gitBlob: "63540f7b0420134ba685002d01770da2f213c65a",
  sha256: "33b41d5babf0a431c97e8e596a56e6ec1557ba1a0b26d39bf23e13d9a19e1fbd",
});
const DRAIN_EVIDENCE = Object.freeze({
  "currentDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-drain-bun-20261022/common-assembly.txt",
  "previousDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-bun-20261020/common-assembly.txt",
  "p0DocumentPath": "architecture/sdk-growth/evidence/cms-guidance-20261020/previous-common-assembly.txt",
  "deltaPath": "architecture/sdk-growth/evidence/cms-guidance-drain-bun-20261022/common-assembly.diff",
  "deltaSha256": "bac7e8717a12fe59c8947c6069a27434d7bb1783ee7f70c3fbb11e9c2329e36d",
  "previousReviewPath": "architecture/sdk-growth/evidence/cms-guidance-drain-bun-20261022/previous-review.json",
  "previousReviewSha256": "4fcb40247d8ddc525b79592e8ed39e42e9466bae63f2f97df6eb070c7b7c75e3",
  "growthPreviousDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-drain-bun-20261022/growth-previous-common-assembly.txt",
  "growthDeltaPath": "architecture/sdk-growth/evidence/cms-guidance-drain-bun-20261022/growth-common-assembly.diff",
  "growthDeltaSha256": "fab73eb3c3d0ae3807e518fc03b5fbb70baebca6d60e93764a1ebc7ded4d10b0",
  "growthPreviousReviewPath": "architecture/sdk-growth/evidence/cms-guidance-drain-bun-20261022/growth-previous-source.ts.txt",
  "growthPreviousReviewSha256": "511ef4cb1875f3b6cde8504a32a77e5031df3653979807f9a5212b4ee543f3d0"
});
const DESCRIPTOR_EVIDENCE = Object.freeze({
  "currentDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-descriptor-unions-bun-20261025/common-assembly.txt",
  "previousDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-drain-bun-20261022/common-assembly.txt",
  "p0DocumentPath": "architecture/sdk-growth/evidence/cms-guidance-20261020/previous-common-assembly.txt",
  "deltaPath": "architecture/sdk-growth/evidence/cms-guidance-descriptor-unions-bun-20261025/common-assembly.diff",
  "deltaSha256": "2806f5a2fee13a6ff06bbebd33867a7fea6989d57f3b113a30d9b04456d9bde2",
  "previousReviewPath": "architecture/sdk-growth/evidence/cms-guidance-descriptor-unions-bun-20261025/previous-review.json",
  "previousReviewSha256": "60ac927f3271ad8af6c1c0ed6095a0a9f51fbc72289b6dd62497f987ce8befec",
  "growthPreviousDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-descriptor-unions-bun-20261025/growth-previous-common-assembly.txt",
  "growthDeltaPath": "architecture/sdk-growth/evidence/cms-guidance-descriptor-unions-bun-20261025/growth-common-assembly.diff",
  "growthDeltaSha256": "6e2482d1c056aec002c3e203ad5b40415c05b4fd86e24ce960a00db41ff2568f",
  "growthPreviousReviewPath": "architecture/sdk-growth/evidence/cms-guidance-descriptor-unions-bun-20261025/growth-previous-source.ts.txt",
  "growthPreviousReviewSha256": "6dfd3cdbdaabf03439a62bca765f150c447e879ff88dc756f4b10945a1382c27"
});
const NATIVE_EVIDENCE = Object.freeze({
  "currentDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-native-effect-20261111/common-assembly.txt",
  "previousDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-descriptor-unions-bun-20261025/common-assembly.txt",
  "p0DocumentPath": "architecture/sdk-growth/evidence/cms-guidance-20261020/previous-common-assembly.txt",
  "deltaPath": "architecture/sdk-growth/evidence/cms-guidance-native-effect-20261111/common-assembly.diff",
  "deltaSha256": "84504a2a316d6ce93e9e02807a91a6e8f736efb12e9f9e8337a7eeb917abff1a",
  "previousReviewPath": "architecture/sdk-growth/evidence/cms-guidance-native-effect-20261111/previous-review.json",
  "previousReviewSha256": "29a20c0b9f4408bc554903fadd6c43a8c823a89ef8c96ad4de890b9a83505ff8",
  "growthPreviousDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-descriptor-unions-bun-20261025/common-assembly.txt",
  "growthDeltaPath": "architecture/sdk-growth/evidence/cms-guidance-native-effect-20261111/common-assembly.diff",
  "growthDeltaSha256": "84504a2a316d6ce93e9e02807a91a6e8f736efb12e9f9e8337a7eeb917abff1a",
  "growthPreviousReviewPath": "architecture/sdk-growth/evidence/cms-guidance-native-effect-20261111/growth-previous-source.ts.txt",
  "growthPreviousReviewSha256": "debec46a5590ff46106201bcd671ef1f7a25196d2cb124a16775a4d99634970f"
});
const PREPARATION_EVIDENCE = Object.freeze({
  "currentDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-preparation-bounds-20261113/common-assembly.txt",
  "previousDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-native-effect-20261111/common-assembly.txt",
  "p0DocumentPath": "architecture/sdk-growth/evidence/cms-guidance-20261020/previous-common-assembly.txt",
  "deltaPath": "architecture/sdk-growth/evidence/cms-guidance-preparation-bounds-20261113/common-assembly.diff",
  "deltaSha256": "51453afb49f2c2aab94e2b5d3c41e6f1bc6f5ecf244e79ac0b7aae111d25dd54",
  "previousReviewPath": "architecture/sdk-growth/evidence/cms-guidance-preparation-bounds-20261113/previous-review.json",
  "previousReviewSha256": "70826c9ea77b66409abf83de4fef7843f3571c60037a66d420f9927db246cf81",
  "growthPreviousDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-native-effect-20261111/common-assembly.txt",
  "growthDeltaPath": "architecture/sdk-growth/evidence/cms-guidance-preparation-bounds-20261113/common-assembly.diff",
  "growthDeltaSha256": "51453afb49f2c2aab94e2b5d3c41e6f1bc6f5ecf244e79ac0b7aae111d25dd54",
  "growthPreviousReviewPath": "architecture/sdk-growth/evidence/cms-guidance-preparation-bounds-20261113/growth-previous-source.ts.txt",
  "growthPreviousReviewSha256": "b850eca94356b196a83b6c6a6b9b3e2e33ed4b3bb4cf8bad345ff4a45500905c"
});
const CMS_NATIVE_REVIEW = Object.freeze({
  "decision": {
    "id": "ADR-0043",
    "path": "docs/decisions/0043-plan-optional-native-effect-composition.md",
    "commit": "49f09f5121ea6da544dd98f3c1cf7015e38c66cc",
    "gitBlob": "2432140f8dc7ad513fdf083f1fb0cd553527eb0d",
    "sha256": "0fc55d28a5b1cdedbba703fa6a438f6787b37188e2906133cdabb70d6bc07ece"
  },
  "neutralPreparation": "one-assembly-owner-inert-wiring",
  "ordinaryPromise": "unchanged",
  "resourceOwnership": "native-scope-distinct-from-promise-custody",
  "interModuleSelection": "gm-slots-only",
  "workLifetime": "application-owned-through-settlement",
  "productionAdoption": "unchanged",
  "publication": "not-claimed",
  "qualification": "fresh-current-source-required"
});
const CMS_AUTHORING_REVIEW = Object.freeze({
  "decision": {
    "id": "ADR-0041",
    "path": "docs/decisions/0041-preserve-complete-feature-maps-with-descriptor-unions.md",
    "commit": "b70ba39304ac71964175c42a77309406a7c30ca2",
    "gitBlob": "1c0060afb1ecbe6ab38289fa7c7969b73c7a97aa",
    "sha256": "747f926982bbf9065fb247c457a70538872a86b96a501a0306a1bf76f272b660"
  },
  "descriptorUnion": "complete-own-transitive-unused-private-child-contracts",
  "capabilityBases": "separate-per-imported-union-plus-own-descriptors",
  "sourceLists": "same-sources-generated-from-one-dependency-list",
  "parity": "exact-keys-values-and-compatibility-tokens",
  "conflicts": "TS2320-at-feature-or-team-before-selection",
  "upwardReferences": "ancestor-descriptor-only",
  "customMaps": "retain-complete-interface-until-separate-equivalence-proof",
  "runtimeAndPublicApi": "unchanged",
  "qualification": "fresh-current-source-required"
});
const PREPARATION_DELTA = Object.freeze({
  "classification": "preparation-envelope-clarification",
  "fromAcceptedCurrent": {
    "commit": "49f09f5121ea6da544dd98f3c1cf7015e38c66cc",
    "gitBlob": "465c3645a8108205a2026c965e5ff1269f32e75e",
    "sha256": "465af8168f6bf18e1d651e902de778245a65a03e1cb48305db14b530a536d3a8"
  },
  "changedHunks": 1,
  "removedLines": 0,
  "addedLines": 6,
  "semanticChanges": [
    "Clarify the existing 4096 selected-entry ceiling: module entries and borrowed input entries count together before metadata collection or profile completion.",
    "The separate 4096 module-tree budget counts module entries and group nodes, not borrowed inputs. Grouping can preserve a valid mixed inventory at the selected-entry limit.",
    "This corrects enforcement of the existing preparation envelope without changing valid composition semantics, public error vocabulary, Core compilation or distinct Promise and native resource ownership.",
    "SDK growth remains fixed development tooling without native Effect adoption; complete descriptor-union authoring, HOLD, four authority blockers, historical evidence and fresh current-source qualification remain unchanged."
  ],
  "changesGetModularCompositionContract": false,
  "pinAction": "advance-reviewed-current-pin-with-historical-pin-retained"
});
const CMS_300E = Object.freeze({
  "commit": "300e7e1c459c08f5e271627e4ca7d2486bdf5e1f",
  "gitBlob": "ae6792543bd19acc948e177e8d55632c9d51134e",
  "sha256": "c2fe582a14ff6e79620b232ca7ffc914afb0474ec21fd43f208251dd7252f4a3"
});
const PREVIOUS_BUN_EVIDENCE = Object.freeze({
  documentPath: "architecture/sdk-growth/evidence/cms-guidance-20261020/common-assembly.txt",
  deltaPath: "architecture/sdk-growth/evidence/cms-guidance-bun-20261020/common-assembly.diff",
  deltaSha256: "1bcf57cb7310df87db515147f23e06a303c3ba6306afa455d8bd97b0210c6064",
  reviewPath: "architecture/sdk-growth/evidence/cms-guidance-bun-20261020/previous-review.json",
  reviewSha256: "c4ecc5751ba0bce47b9d99767df15d66ba61cfa12314ddda211454d75ee9c989",
});
const DRAIN_GROWTH_CMS_SCOPE_REVIEW = Object.freeze({
  "previousCurrent": {
    "commit": "7131d0d7a6bb5dd4c3e8906ccac065c0be0e0333",
    "gitBlob": "dad8b6280cf999d9079d3106094e5626b63d83f4",
    "sha256": "a6dac5d303adf80be3151c6703c919b715fd880a941a4ad68e927c87a7ee5882"
  },
  "classification": "repository-verification-command-guidance",
  "changesSelectedFlatCompositionContract": false,
  "observation": "not-selected",
  "productionAdoption": "unchanged",
  "qualification": "pending-current-subject"
});
const DESCRIPTOR_GROWTH_CMS_SCOPE_REVIEW = Object.freeze({
  "previousCurrent": {
    "commit": "b70ba39304ac71964175c42a77309406a7c30ca2",
    "gitBlob": "bf6c64f5057c18cb3439c6b0e1a97b60428b0c53",
    "sha256": "11a389b223506dc303fa986a7a37350b847013d85beb2de9d74cb8c97363e824"
  },
  "classification": "repository-verification-command-guidance",
  "changesSelectedFlatCompositionContract": false,
  "authoringRepresentation": "complete-descriptor-union-separate-bases",
  "observation": "not-selected",
  "productionAdoption": "unchanged",
  "qualification": "pending-current-subject"
});
const PREPARATION_GROWTH_CMS_SCOPE_REVIEW = Object.freeze({
  "previousCurrent": {
    "commit": "49f09f5121ea6da544dd98f3c1cf7015e38c66cc",
    "gitBlob": "465c3645a8108205a2026c965e5ff1269f32e75e",
    "sha256": "465af8168f6bf18e1d651e902de778245a65a03e1cb48305db14b530a536d3a8"
  },
  "classification": "preparation-envelope-guidance",
  "changesSelectedFlatCompositionContract": false,
  "authoringRepresentation": "complete-descriptor-union-separate-bases",
  "observation": "not-selected",
  "nativeEffect": "not-selected",
  "productionAdoption": "unchanged",
  "qualification": "pending-current-subject"
});
const HISTORICAL_CMS_DELTA = Object.freeze({
  path: "architecture/sdk-growth/evidence/cms-guidance-20261020/common-assembly.diff",
  sha256: "3cc0eac2e324e1b8298370ae0649b3b39c30f285ea8b16b66f6bf0ac6e6b555f",
});
const P0_CMS_REVIEW = Object.freeze({
  path: "architecture/sdk-growth/evidence/cms-guidance-20261020/previous-review.json",
  sha256: "c7b6aae11a8be3ec39479ca3136d195780cbb2cd4b62a5baed8ac9d51cff3e0e",
});
const CMS_SCOPE_REVIEW = Object.freeze({
  "scope": "sdk-growth-development-tooling",
  "classification": "fixed-development-tooling",
  "assemblyRuntime": "not-used",
  "guidanceReview": "complete",
  "qualification": "pending",
  "activation": "hold",
  "outstanding": [
    "trusted-external-authority-transport-unavailable",
    "trusted-pr-base-and-exact-candidate-binding-unavailable",
    "authenticated-released-artifact-source-binding-unavailable",
    "released-growth-observations-and-custody-receipts-unavailable"
  ]
});
const PREPARATION_CMS = Object.freeze({
  "commit": "c25a498e4ac6d959072571e1b2e7cccc95258e23",
  "gitBlob": "3cd861ac20e6ee825c4f54c1ffb325b622f60d08",
  "sha256": "8d07cca2d78dbcf5422a0394425d84ee4833839ae180a5e2133791557e0b735b"
});
const CMS_EVIDENCE = Object.freeze({
  "currentDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-subscriptions-20261124/common-assembly.txt",
  "previousDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-preparation-bounds-20261113/common-assembly.txt",
  "p0DocumentPath": "architecture/sdk-growth/evidence/cms-guidance-20261020/previous-common-assembly.txt",
  "deltaPath": "architecture/sdk-growth/evidence/cms-guidance-subscriptions-20261124/common-assembly.diff",
  "deltaSha256": "84da569e683d3317623df92e5eed52ab696305f5dd55a41482176adf11019def",
  "previousReviewPath": "architecture/sdk-growth/evidence/cms-guidance-subscriptions-20261124/previous-review.json",
  "previousReviewSha256": "c6f90016dc28e08cd050794494fef8cb3c2e16aa0c7f8838b1d624c6829b32de",
  "growthPreviousDocumentPath": "architecture/sdk-growth/evidence/cms-guidance-preparation-bounds-20261113/common-assembly.txt",
  "growthDeltaPath": "architecture/sdk-growth/evidence/cms-guidance-subscriptions-20261124/common-assembly.diff",
  "growthDeltaSha256": "84da569e683d3317623df92e5eed52ab696305f5dd55a41482176adf11019def",
  "growthPreviousReviewPath": "architecture/sdk-growth/evidence/cms-guidance-subscriptions-20261124/growth-previous-source.ts.txt",
  "growthPreviousReviewSha256": "e6d8e168f99340193c92e76e1fc524a8d2c0a970163862249d53364a41a3bed0"
});
const CMS_DELTA = Object.freeze({
  "classification": "external-subscription-acquisition-guidance",
  "fromAcceptedCurrent": {
    "commit": "c25a498e4ac6d959072571e1b2e7cccc95258e23",
    "gitBlob": "3cd861ac20e6ee825c4f54c1ffb325b622f60d08",
    "sha256": "8d07cca2d78dbcf5422a0394425d84ee4833839ae180a5e2133791557e0b735b"
  },
  "changedHunks": 2,
  "removedLines": 3,
  "addedLines": 7,
  "semanticChanges": [
    "Clarify existing Resources acquisition custody: resources.use transfers an already-held disposer, and refusal leaves its cleanup with the caller.",
    "Acquire a subscription through resources.setup when subscribe can call user code before returning; check its signal before acquisition and each synchronous listener effect, with unsubscribe owned by cleanup.",
    "The provider must roll back acquisition that throws before returning a disposer. The linked authoring recipe demonstrates these existing rules without adding transport or task execution.",
    "Update the example qualification link from consumer-standard-examples.test.mjs to its maintained TypeScript filename consumer-standard-examples.test.ts.",
    "Core and Assembly composition, Resources runtime and public APIs, ADR-0041 complete descriptor-union authoring, ADR-0043 native construction and the reviewed preparation envelope remain unchanged.",
    "SDK growth remains fixed development tooling on HOLD with the same four authority blockers. The selected flat growth fixture adds no subscription, Resources, Observation or native Effect use; changed source pin bytes require fresh current-source qualification, not promotion of historical results."
  ],
  "changesGetModularCompositionContract": false,
  "pinAction": "advance-reviewed-current-pin-with-historical-pin-retained"
});
const GROWTH_CMS_SCOPE_REVIEW = Object.freeze({
  "previousCurrent": {
    "commit": "c25a498e4ac6d959072571e1b2e7cccc95258e23",
    "gitBlob": "3cd861ac20e6ee825c4f54c1ffb325b622f60d08",
    "sha256": "8d07cca2d78dbcf5422a0394425d84ee4833839ae180a5e2133791557e0b735b"
  },
  "classification": "external-subscription-acquisition-guidance",
  "changesSelectedFlatCompositionContract": false,
  "authoringRepresentation": "complete-descriptor-union-separate-bases",
  "observation": "not-selected",
  "nativeEffect": "not-selected",
  "productionAdoption": "unchanged",
  "qualification": "pending-current-subject"
});
const SDK_COMMAND = "node architecture/checks/compiler-floor.ts && node architecture/tooling/runtime/command.ts run sdk-growth:typecheck && node architecture/checks/sdk-growth.mjs && node --test tests/sdk-growth.test.mjs && node tests/qualification/sdk-growth-admission.mjs && node tests/qualification/sdk-growth-packed-consumers.mjs && node tests/qualification/sdk-growth-registry-consumer.ts";
const OBSOLETE_ACTIVE_RECORDS = Object.freeze([
  "architecture/sdk-growth/activation.json",
  "architecture/sdk-growth/evidence/completion.json",
  "architecture/sdk-growth/evidence/decisions.json",
  "architecture/sdk-growth/evidence/grant.json",
  "architecture/sdk-growth/evidence/receipt.json",
  "architecture/sdk-growth/evidence/report.json",
  "architecture/sdk-growth/evidence/trusted-base.json",
]);
const FOUNDATION = Object.freeze({
  package: "@agent-teams/engineering-foundation",
  version: "4.4.0",
  integrity: "sha512-Bw1Y/ELTB/fkkI/niclyS+G6FtqAZCzvlQn7sZrYwRQeMSHF4/iY1TbNTmFkVFop0mcCbwMAGY5yAgVpKuw9tA==",
});
const RETAINED_FOUNDATION = Object.freeze({
  package: "@agent-teams/engineering-foundation",
  version: "1.5.1",
  integrity: "sha512-29r5QUvMIFdvsPaJ5m0Yx1Uo6bL85J/teP1p1ThNg7jMEz54cVxyrEnsLx/DN5cc/2CAzq2i8iLnPKgZN1cT8A==",
  tarballSha256: "bd0c476d2940168ac1b020f42726107cce81580b7b1b014e74aceabbafa9e951",
  sourceMergeCommit: "1674c4a9459c286f52861dd9beacbb0421a2118b",
  sourceReleaseCommit: "54424334c2e839a8358cdb88945fb45e20714a88",
});
const PACKAGES = Object.freeze([
  Object.freeze({ packageName: "@get-modular/assembly", packageRoot: "packages/assembly",
    manifestPath: "packages/assembly/package.json", historyPath: "architecture/sdk-growth/evidence/history-assembly.json",
    releasedBaselinePath: "architecture/public-api/assembly.json", exportPath: ".",
    declarationEntryPoint: "packages/assembly/dist/index.d.ts", runtimeEntryPoint: "packages/assembly/dist/index.js" }),
  Object.freeze({ packageName: "@get-modular/core", packageRoot: "packages/core",
    manifestPath: "packages/core/package.json", historyPath: "architecture/sdk-growth/evidence/history-core.json",
    releasedBaselinePath: "architecture/public-api/core.json", exportPath: ".",
    declarationEntryPoint: "packages/core/dist/index.d.ts", runtimeEntryPoint: "packages/core/dist/index.js" }),
]);
const RELEASES = Object.freeze({
  "@get-modular/assembly": Object.freeze({ version: "0.1.0",
    tarball: "https://registry.npmjs.org/@get-modular/assembly/-/assembly-0.1.0.tgz",
    integrity: "sha512-wxK49abnnAWLkCuI8EwL8cJENP2IfDmEm29UHi0w5t0/BL/c2IdTNbOTvQDo/8+hl0ZCJZtwqIqPZ3AnxJ7WNQ==",
    shasum: "d5c0dced8ef754b265276fabbfebe7600e4fa0c5", sha256: "e89207171e44afd5e813aa5e7a0db8abc999b42338559d38b44b4db71da228ab",
    publishedAt: "2026-09-08T00:05:03.721Z" }),
  "@get-modular/core": Object.freeze({ version: "0.1.0",
    tarball: "https://registry.npmjs.org/@get-modular/core/-/core-0.1.0.tgz",
    integrity: "sha512-0aqzW7sbh7O8aAPBGJIPZBbhgeYnk+HuZdVf27dimkQ3d/zb9zpsYIMdLGt3EXi1B8MaBjw09ApzLaiIRiAgIQ==",
    shasum: "df2387f1944afea722cd4244e76a4ac30a4cdd39", sha256: "50803ea69e2fb4078013a897f858908b4d73d26296336ab155a6118809dfb8ba",
    publishedAt: "2026-09-07T18:22:35.862Z" }),
});

function fail(message) { throw new Error(`SDK_GROWTH_PENDING_INVALID: ${message}`); }
function same(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(`${label} drifted`);
}

async function readYaml(root, path) { return parse(await readFile(join(root, path), "utf8")); }
async function readJson(root, path) { return JSON.parse(await readFile(join(root, path), "utf8")); }

export async function loadSdkGrowthModel(root = process.cwd()) {
  const listed = (await execute("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root })).stdout
    .trim().split("\n").filter(Boolean);
  const tracked = [];
  for (const path of listed) {
    try { await access(join(root, path)); tracked.push(path); } catch {}
  }
  const profile = await readYaml(root, PROFILE_PATH);
  const cmsReview = await readJson(root, CMS_PATH);
  return {
    root,
    profile,
    status: await readJson(root, STATUS_PATH),
    qualificationPolicy: await readYaml(root, QUALIFICATION_POLICY_PATH),
    publicApiPolicy: await readYaml(root, PUBLIC_API_POLICY_PATH),
    foundationConfig: await readYaml(root, FOUNDATION_CONFIG_PATH),
    workflow: await readYaml(root, WORKFLOW_PATH),
    packageJson: await readJson(root, "package.json"),
    lockText: await readFile(join(root, "pnpm-lock.yaml"), "utf8"),
    manifests: Object.fromEntries(await Promise.all(PACKAGES.map(async pkg => [pkg.packageName, await readJson(root, pkg.manifestPath)]))),
    baselines: Object.fromEntries(await Promise.all(PACKAGES.map(async pkg => [pkg.packageName, await readJson(root, pkg.releasedBaselinePath)]))),
    histories: Object.fromEntries(await Promise.all(PACKAGES.map(async pkg => [pkg.packageName, await readJson(root, pkg.historyPath)]))),
    cmsReview,
    // Current guidance and frozen P0 inputs have independent identities.
    cmsBytes: await readFile(join(root, CMS_EVIDENCE.currentDocumentPath)),
    cmsPreviousBytes: await readFile(join(root, CMS_EVIDENCE.previousDocumentPath)),
    cmsP0Bytes: await readFile(join(root, CMS_EVIDENCE.p0DocumentPath)),
    cmsSourceBytes: await readFile(join(root, "docs/architecture/common-assembly.md")),
    cmsPublicationBytes: await readFile(join(root, PUBLICATION_EVIDENCE.documentPath)),
    cmsPublicationDeltaBytes: await readFile(join(root, PUBLICATION_EVIDENCE.deltaPath)),
    cmsPublicationReviewBytes: await readFile(join(root, PUBLICATION_EVIDENCE.reviewPath)),
    cmsCandidateBoundsBytes: await readFile(join(root, CANDIDATE_BOUNDS_EVIDENCE.documentPath)),
    cmsCandidateBoundsDeltaBytes: await readFile(join(root, CANDIDATE_BOUNDS_EVIDENCE.deltaPath)),
    cmsCandidateBoundsReviewBytes: await readFile(join(root, CANDIDATE_BOUNDS_EVIDENCE.reviewPath)),
    cmsNativeSmokeInputsBytes: await readFile(join(root, NATIVE_SMOKE_INPUTS_EVIDENCE.documentPath)),
    cmsNativeSmokeInputsDeltaBytes: await readFile(join(root, NATIVE_SMOKE_INPUTS_EVIDENCE.deltaPath)),
    cmsNativeSmokeInputsReviewBytes: await readFile(join(root, NATIVE_SMOKE_INPUTS_EVIDENCE.reviewPath)),
    cmsCapabilityUnionsBytes: await readFile(join(root, CAPABILITY_UNIONS_EVIDENCE.documentPath)),
    cmsCapabilityUnionsDeltaBytes: await readFile(join(root, CAPABILITY_UNIONS_EVIDENCE.deltaPath)),
    cmsCapabilityUnionsComparisonBytes: await readFile(join(root, CAPABILITY_UNIONS_EVIDENCE.comparisonPath)),
    cmsCapabilityUnionsReviewBytes: await readFile(join(root, CAPABILITY_UNIONS_EVIDENCE.reviewPath)),
    cmsScopePreflightBytes: await readFile(join(root, SCOPE_PREFLIGHT_EVIDENCE.documentPath)),
    cmsScopePreflightDeltaBytes: await readFile(join(root, SCOPE_PREFLIGHT_EVIDENCE.deltaPath)),
    cmsScopePreflightReviewBytes: await readFile(join(root, SCOPE_PREFLIGHT_EVIDENCE.reviewPath)),
    cmsDeltaBytes: await readFile(join(root, CMS_EVIDENCE.deltaPath)),
    cmsPreviousReviewBytes: await readFile(join(root, CMS_EVIDENCE.previousReviewPath)),
    cmsHistoricalDeltaBytes: await readFile(join(root, HISTORICAL_CMS_DELTA.path)),
    cmsP0ReviewBytes: await readFile(join(root, P0_CMS_REVIEW.path)),
    cms300eBytes: await readFile(join(root, PREVIOUS_BUN_EVIDENCE.documentPath)),
    cmsBunDeltaBytes: await readFile(join(root, PREVIOUS_BUN_EVIDENCE.deltaPath)),
    cmsBunReviewBytes: await readFile(join(root, PREVIOUS_BUN_EVIDENCE.reviewPath)),
    cmsGrowthPreviousBytes: await readFile(join(root, CMS_EVIDENCE.growthPreviousDocumentPath)),
    cmsGrowthDeltaBytes: await readFile(join(root, CMS_EVIDENCE.growthDeltaPath)),
    cmsGrowthReviewBytes: await readFile(join(root, CMS_EVIDENCE.growthPreviousReviewPath)),
    cmsDrainPreviousBytes: await readFile(join(root, DRAIN_EVIDENCE.previousDocumentPath)),
    cmsDrainDeltaBytes: await readFile(join(root, DRAIN_EVIDENCE.deltaPath)),
    cmsDrainReviewBytes: await readFile(join(root, DRAIN_EVIDENCE.previousReviewPath)),
    cmsDrainGrowthPreviousBytes: await readFile(join(root, DRAIN_EVIDENCE.growthPreviousDocumentPath)),
    cmsDrainGrowthDeltaBytes: await readFile(join(root, DRAIN_EVIDENCE.growthDeltaPath)),
    cmsDrainGrowthReviewBytes: await readFile(join(root, DRAIN_EVIDENCE.growthPreviousReviewPath)),
    cmsAuthoringDecisionBytes: await readFile(join(root, CMS_AUTHORING_REVIEW.decision.path)),
    cmsDescriptorPreviousBytes: await readFile(join(root, DESCRIPTOR_EVIDENCE.previousDocumentPath)),
    cmsDescriptorDeltaBytes: await readFile(join(root, DESCRIPTOR_EVIDENCE.deltaPath)),
    cmsDescriptorReviewBytes: await readFile(join(root, DESCRIPTOR_EVIDENCE.previousReviewPath)),
    cmsDescriptorGrowthPreviousBytes: await readFile(join(root, DESCRIPTOR_EVIDENCE.growthPreviousDocumentPath)),
    cmsDescriptorGrowthDeltaBytes: await readFile(join(root, DESCRIPTOR_EVIDENCE.growthDeltaPath)),
    cmsDescriptorGrowthReviewBytes: await readFile(join(root, DESCRIPTOR_EVIDENCE.growthPreviousReviewPath)),
    cmsNativeDecisionBytes: await readFile(join(root, CMS_NATIVE_REVIEW.decision.path)),
    cmsNativePreviousBytes: await readFile(join(root, NATIVE_EVIDENCE.previousDocumentPath)),
    cmsNativeDeltaBytes: await readFile(join(root, NATIVE_EVIDENCE.deltaPath)),
    cmsNativeReviewBytes: await readFile(join(root, NATIVE_EVIDENCE.previousReviewPath)),
    cmsNativeGrowthPreviousBytes: await readFile(join(root, NATIVE_EVIDENCE.growthPreviousDocumentPath)),
    cmsNativeGrowthDeltaBytes: await readFile(join(root, NATIVE_EVIDENCE.growthDeltaPath)),
    cmsNativeGrowthReviewBytes: await readFile(join(root, NATIVE_EVIDENCE.growthPreviousReviewPath)),
    cmsPreparationPreviousBytes: await readFile(join(root, PREPARATION_EVIDENCE.previousDocumentPath)),
    cmsPreparationDeltaBytes: await readFile(join(root, PREPARATION_EVIDENCE.deltaPath)),
    cmsPreparationReviewBytes: await readFile(join(root, PREPARATION_EVIDENCE.previousReviewPath)),
    cmsPreparationGrowthPreviousBytes: await readFile(join(root, PREPARATION_EVIDENCE.growthPreviousDocumentPath)),
    cmsPreparationGrowthDeltaBytes: await readFile(join(root, PREPARATION_EVIDENCE.growthDeltaPath)),
    cmsPreparationGrowthReviewBytes: await readFile(join(root, PREPARATION_EVIDENCE.growthPreviousReviewPath)),
    feasibility: await readJson(root, FEASIBILITY_PATH),
    rootClassification: await readJson(root, ROOT_CLASSIFICATION_PATH),
    tracked,
  };
}

async function validateInstalledFoundation(model) {
  same(model.profile.foundation, FOUNDATION, "Foundation identity");
  same(model.profile.retainedFoundation, RETAINED_FOUNDATION, "retained Foundation evidence identity");
  if (model.packageJson.devDependencies?.[FOUNDATION.package] !== FOUNDATION.version) fail("Foundation must be an exact dev dependency");
  if (!model.lockText.includes(`'${FOUNDATION.package}@${FOUNDATION.version}':`) || !model.lockText.includes(FOUNDATION.integrity)) {
    fail("lockfile lacks exact Foundation registry identity");
  }
  const manifestPath = require.resolve(`${FOUNDATION.package}/package.json`);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (manifest.version !== FOUNDATION.version || manifest.exports?.["./sdk-growth-authority"] === undefined) {
    fail("installed Foundation SDK authority export drifted");
  }
  const sdkTarget = manifest.exports["./sdk-growth-authority"].import;
  assertCompilerFloor();
  const sdk = await import(pathToFileURL(join(dirname(manifestPath), sdkTarget)));
  if (typeof sdk.createSdkGrowthAuthorityVerifier !== "function") fail("installed Foundation SDK verifier is unavailable");
}

function validatePendingState(model) {
  same(model.status, {
    schemaVersion: 1,
    kind: "get-modular-g1-sdk-adoption-status",
    status: "pending",
    activation: "hold",
    qualified: false,
    activeCompatibilityGate: "package.public-api-compatibility/v1",
    growthQualification: "package.public-api-compatibility/v2",
    authorityProtocol: "reviewrouter:sdk-growth-authority:3",
    blockers: [
      "trusted-external-authority-transport-unavailable",
      "trusted-pr-base-and-exact-candidate-binding-unavailable",
      "authenticated-released-artifact-source-binding-unavailable",
      "released-growth-observations-and-custody-receipts-unavailable",
    ],
    claims: { activation: false, authority: false, qualification: false, releaseEligible: false },
  }, "pending status");
  for (const path of OBSOLETE_ACTIVE_RECORDS) if (model.tracked.includes(path)) fail(`obsolete self-authored active evidence remains: ${path}`);
}

function validateProfiles(model) {
  if (model.profile.schemaVersion !== 1 || model.profile.status !== "pending" || model.profile.activation !== "hold"
    || model.profile.qualificationPolicyPath !== QUALIFICATION_POLICY_PATH || model.profile.statusPath !== STATUS_PATH) {
    fail("pending profile identity drifted");
  }
  if (model.foundationConfig.capabilities?.["package.public-api-compatibility"]?.configPath !== PUBLIC_API_POLICY_PATH
    || model.publicApiPolicy.schemaVersion !== 1) fail("v1 compatibility retention drifted");
  if (model.qualificationPolicy.schemaVersion !== 2
    || model.qualificationPolicy.sdkGrowth?.contractRevision !== "foundation:sdk-growth:c0:5"
    || model.qualificationPolicy.sdkGrowth?.policyVersion !== "foundation:sdk-growth:policy:1") fail("v2 qualification policy drifted");
  const activeNames = model.publicApiPolicy.packages.map(row => row.packageName).toSorted();
  const qualifiedNames = model.qualificationPolicy.packages.map(row => row.packageName).toSorted();
  same(activeNames, PACKAGES.map(row => row.packageName).toSorted(), "v1 package scope");
  same(qualifiedNames, activeNames, "v2 package scope");
  same(model.profile.packages, PACKAGES.map(pkg => ({
    packageName: pkg.packageName,
    packageRoot: pkg.packageRoot,
    manifestPath: pkg.manifestPath,
    historyPath: pkg.historyPath,
    releasedBaselinePath: pkg.releasedBaselinePath,
    exports: [{ exportPath: pkg.exportPath, declarationPath: pkg.declarationEntryPoint,
      runtimePath: pkg.runtimeEntryPoint }],
  })), "packed profile package/export scope");
  const released = model.qualificationPolicy.sdkGrowth.comparison.released;
  same(released.map(row => ({ packageName: row.packageName, kind: row.kind })), PACKAGES.map(row => ({ packageName: row.packageName, kind: "released" })).toSorted((a, b) => a.packageName.localeCompare(b.packageName)), "published release classification");
  if (released.some(row => row.kind === "initial-unreleased")) fail("published package classified as initial-unreleased");
}

function validatePackages(model) {
  for (const pkg of PACKAGES) {
    const manifest = model.manifests[pkg.packageName];
    const active = model.publicApiPolicy.packages.find(row => row.packageName === pkg.packageName);
    const qualified = model.qualificationPolicy.packages.find(row => row.packageName === pkg.packageName);
    if (manifest.name !== pkg.packageName || !Object.hasOwn(manifest.exports, pkg.exportPath)) fail(`${pkg.packageName} manifest scope drifted`);
    for (const policy of [active, qualified]) {
      if (policy?.packageRoot !== pkg.packageRoot || policy?.manifestPath !== pkg.manifestPath
        || policy?.releasedBaselinePath !== pkg.releasedBaselinePath
        || JSON.stringify(policy.entrypoints) !== JSON.stringify([{ exportPath: pkg.exportPath, declarationEntryPoint: pkg.declarationEntryPoint }])) {
        fail(`${pkg.packageName} policy scope drifted`);
      }
    }
    const baseline = model.baselines[pkg.packageName];
    if (baseline.packageName !== pkg.packageName || baseline.packageVersion !== manifest.version) fail(`${pkg.packageName} retained v1 baseline drifted`);
    const history = model.histories[pkg.packageName];
    if (history.kind !== "published-release-history" || history.packageName !== pkg.packageName || history.classification !== "released") {
      fail(`${pkg.packageName} release history classification drifted`);
    }
    same(history.published, RELEASES[pkg.packageName], `${pkg.packageName} published artifact`);
    if (history.sourceBinding.status !== "unavailable" || history.growthObservation.status !== "unavailable") {
      fail(`${pkg.packageName} unverified release evidence was promoted`);
    }
  }
}

export function validateCmsGuidance(model) {
  const cms = model.cmsReview;
  same(cms.pinned, {
    commit: "669a750d8db451e04f075cdeb36576c6606fba6e",
    gitBlob: "7bf511f88d4f3547b107cad9ec85d54b009ed033",
    sha256: "e6cd8d26b4317bf5f94ddd22f6e36bf25e90548f72265d94808eaf20b947e553",
  }, "original CMS pin");
  same(cms.previousAcceptedCurrent, {
    commit: "16d096d23d4a0232c4eab46520d42153baa4e338",
    gitBlob: "12ccc2fa8a6f267d1008bc6fec64a055923d7f78",
    sha256: CMS_SHA256,
  }, "previous accepted CMS pin");
  same(cms.acceptedCurrent, CAPABILITY_UNIONS_CMS, "current CMS pin");
  same(cms.capabilityUnionsReview, CAPABILITY_UNIONS_EVIDENCE, "CMS capability unions review");
  same(cms.nativeSmokeInputsReview, NATIVE_SMOKE_INPUTS_EVIDENCE, "CMS native smoke inputs review");
  same(cms.scopePreflightReview, SCOPE_PREFLIGHT_EVIDENCE, "CMS scope preflight review");
  same(cms.candidateBoundsReview, CANDIDATE_BOUNDS_EVIDENCE, "CMS diagnostic bound review");
  same(cms.publicationReview, PUBLICATION_EVIDENCE, "CMS publication review");
  same(cms.delta.fromAcceptedCurrent, PREPARATION_CMS, "previous CMS pin");
  same(cms.delta, CMS_DELTA, "CMS delta review");
  same(cms.authoringReview, CMS_AUTHORING_REVIEW, "CMS authoring contract review");
  same(cms.nativeReview, CMS_NATIVE_REVIEW, "CMS native construction review");
  same(cms.retainedEvidence, CMS_EVIDENCE, "CMS retained evidence identity");
  same(cms.scopeReview, CMS_SCOPE_REVIEW, "CMS scope review");
  same(cms.growthScopeReview, GROWTH_CMS_SCOPE_REVIEW, "growth CMS scope review");
  for (const [bytes, pin, label] of [
    [model.cmsBytes, cms.previousAcceptedCurrent, "CMS document bytes"],
    [model.cmsPublicationBytes, PUBLICATION_CMS, "CMS publication document bytes"],
    [model.cmsCandidateBoundsBytes, CANDIDATE_BOUNDS_CMS, "CMS diagnostic bound document bytes"],
    [model.cmsScopePreflightBytes, SCOPE_PREFLIGHT_CMS, "CMS scope preflight document bytes"],
    [model.cmsNativeSmokeInputsBytes, NATIVE_SMOKE_INPUTS_CMS, "CMS native smoke inputs document bytes"],
    [model.cmsCapabilityUnionsBytes, cms.acceptedCurrent, "CMS capability unions document bytes"],
    [model.cmsPreviousBytes, PREPARATION_CMS, "previous CMS document bytes"],
    [model.cmsPreparationPreviousBytes, NATIVE_CMS, "CMS preparation predecessor bytes"],
    [model.cmsPreparationGrowthPreviousBytes, NATIVE_CMS, "CMS preparation growth predecessor bytes"],
    [model.cmsNativePreviousBytes, DESCRIPTOR_CMS, "CMS native predecessor bytes"],
    [model.cmsNativeGrowthPreviousBytes, DESCRIPTOR_CMS, "CMS native growth predecessor bytes"],
    [model.cmsDescriptorPreviousBytes, PREVIOUS_CMS, "CMS descriptor predecessor bytes"],
    [model.cmsDescriptorGrowthPreviousBytes, DESCRIPTOR_GROWTH_CMS_SCOPE_REVIEW.previousCurrent, "CMS descriptor growth predecessor bytes"],
    [model.cmsNativeDecisionBytes, CMS_NATIVE_REVIEW.decision, "CMS native construction decision bytes"],
    [model.cmsDrainPreviousBytes, PRE_DRAIN_CMS, "pre-drain CMS document bytes"],
    [model.cmsDrainGrowthPreviousBytes, DRAIN_GROWTH_CMS_SCOPE_REVIEW.previousCurrent, "historical growth CMS document bytes"],
    [model.cmsAuthoringDecisionBytes, CMS_AUTHORING_REVIEW.decision, "CMS authoring decision bytes"],
    [model.cmsP0Bytes, P0_CMS, "historical P0 CMS document bytes"],
    [model.cms300eBytes, CMS_300E, "historical 300e CMS document bytes"],
    [model.cmsGrowthPreviousBytes, GROWTH_CMS_SCOPE_REVIEW.previousCurrent, "growth previous CMS document bytes"],
    [model.cmsSourceBytes, cms.acceptedCurrent, "current source CMS document bytes"],
  ]) {
    if (createHash("sha256").update(bytes).digest("hex") !== pin.sha256
      || createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex") !== pin.gitBlob) fail(`${label} drifted`);
  }
  if (createHash("sha256").update(model.cmsPublicationDeltaBytes).digest("hex") !== PUBLICATION_EVIDENCE.deltaSha256
    || createHash("sha256").update(model.cmsPublicationReviewBytes).digest("hex") !== PUBLICATION_EVIDENCE.reviewSha256) {
    fail("CMS publication review bytes drifted");
  }
  const publication = JSON.parse(model.cmsPublicationReviewBytes.toString("utf8"));
  same(publication.previous, cms.previousAcceptedCurrent, "CMS publication previous pin");
  same(publication.current, PUBLICATION_CMS, "CMS publication current pin");
  if (publication.deltaSha256 !== PUBLICATION_EVIDENCE.deltaSha256 || publication.g1Activation !== "hold"
    || publication.productAdoption !== "unchanged") fail("CMS publication review changed adoption");
  if (createHash("sha256").update(model.cmsCandidateBoundsDeltaBytes).digest("hex") !== CANDIDATE_BOUNDS_EVIDENCE.deltaSha256
    || createHash("sha256").update(model.cmsCandidateBoundsReviewBytes).digest("hex") !== CANDIDATE_BOUNDS_EVIDENCE.reviewSha256) {
    fail("CMS diagnostic bound review bytes drifted");
  }
  const candidateBounds = JSON.parse(model.cmsCandidateBoundsReviewBytes.toString("utf8"));
  same(candidateBounds.previous, PUBLICATION_CMS, "CMS diagnostic bound previous pin");
  same(candidateBounds.current, CANDIDATE_BOUNDS_CMS, "CMS diagnostic bound current pin");
  if (candidateBounds.deltaSha256 !== CANDIDATE_BOUNDS_EVIDENCE.deltaSha256
    || candidateBounds.changesSelectedFlatCompositionContract !== false || candidateBounds.g1Activation !== "hold"
    || candidateBounds.productAdoption !== "unchanged") fail("CMS diagnostic bound review changed adoption");
  if (createHash("sha256").update(model.cmsScopePreflightDeltaBytes).digest("hex") !== SCOPE_PREFLIGHT_EVIDENCE.deltaSha256
    || createHash("sha256").update(model.cmsScopePreflightReviewBytes).digest("hex") !== SCOPE_PREFLIGHT_EVIDENCE.reviewSha256) {
    fail("CMS scope preflight review bytes drifted");
  }
  const scopePreflight = JSON.parse(model.cmsScopePreflightReviewBytes.toString("utf8"));
  same(scopePreflight.previous, CANDIDATE_BOUNDS_CMS, "CMS scope preflight previous pin");
  same(scopePreflight.current, SCOPE_PREFLIGHT_CMS, "CMS scope preflight current pin");
  if (scopePreflight.decisionId !== "ADR-0047" || scopePreflight.deltaSha256 !== SCOPE_PREFLIGHT_EVIDENCE.deltaSha256
    || scopePreflight.changesSelectedFlatCompositionContract !== false || scopePreflight.g1Activation !== "hold"
    || scopePreflight.productAdoption !== "unchanged") fail("CMS scope preflight review changed adoption");
  if (createHash("sha256").update(model.cmsNativeSmokeInputsDeltaBytes).digest("hex") !== NATIVE_SMOKE_INPUTS_EVIDENCE.deltaSha256
    || createHash("sha256").update(model.cmsNativeSmokeInputsReviewBytes).digest("hex") !== NATIVE_SMOKE_INPUTS_EVIDENCE.reviewSha256) {
    fail("CMS native smoke inputs review bytes drifted");
  }
  const nativeSmokeInputs = JSON.parse(model.cmsNativeSmokeInputsReviewBytes.toString("utf8"));
  same(nativeSmokeInputs.previous, SCOPE_PREFLIGHT_CMS, "CMS native smoke inputs previous pin");
  same(nativeSmokeInputs.current, NATIVE_SMOKE_INPUTS_CMS, "CMS native smoke inputs current pin");
  if (nativeSmokeInputs.deltaSha256 !== NATIVE_SMOKE_INPUTS_EVIDENCE.deltaSha256
    || nativeSmokeInputs.classification !== "native-test-input-record-recipe"
    || nativeSmokeInputs.changesSelectedFlatCompositionContract !== false || nativeSmokeInputs.g1Activation !== "hold"
    || nativeSmokeInputs.productAdoption !== "unchanged") fail("CMS native smoke inputs review changed adoption");
  if (createHash("sha256").update(model.cmsCapabilityUnionsDeltaBytes).digest("hex") !== CAPABILITY_UNIONS_EVIDENCE.deltaSha256
    || createHash("sha256").update(model.cmsCapabilityUnionsComparisonBytes).digest("hex") !== CAPABILITY_UNIONS_EVIDENCE.comparisonSha256
    || createHash("sha256").update(model.cmsCapabilityUnionsReviewBytes).digest("hex") !== CAPABILITY_UNIONS_EVIDENCE.reviewSha256) {
    fail("CMS capability unions comparison or review bytes drifted");
  }
  const capabilityUnions = JSON.parse(model.cmsCapabilityUnionsReviewBytes.toString("utf8"));
  same(capabilityUnions.previous, NATIVE_SMOKE_INPUTS_CMS, "CMS capability unions previous pin");
  same(capabilityUnions.current, cms.acceptedCurrent, "CMS capability unions current pin");
  if (capabilityUnions.decisionId !== "ADR-0050" || capabilityUnions.deltaSha256 !== CAPABILITY_UNIONS_EVIDENCE.deltaSha256
    || capabilityUnions.comparisonSha256 !== CAPABILITY_UNIONS_EVIDENCE.comparisonSha256
    || capabilityUnions.classification !== "descriptor-union-conflict-validation"
    || capabilityUnions.changesDescriptorTypeValidation !== true || capabilityUnions.changesSelectedFlatCompositionContract !== false
    || capabilityUnions.g1Activation !== "hold" || capabilityUnions.productAdoption !== "unchanged") {
    fail("CMS capability unions review changed growth scope or adoption");
  }
  if (createHash("sha256").update(model.cmsDeltaBytes).digest("hex") !== CMS_EVIDENCE.deltaSha256
    || createHash("sha256").update(model.cmsPreviousReviewBytes).digest("hex") !== CMS_EVIDENCE.previousReviewSha256) {
    fail("CMS retained delta or previous review bytes drifted");
  }
  const preparationReview = JSON.parse(model.cmsPreviousReviewBytes.toString("utf8"));
  same(preparationReview.delta, PREPARATION_DELTA, "historical CMS preparation delta review");
  same(preparationReview.retainedEvidence, PREPARATION_EVIDENCE, "historical CMS preparation evidence identity");
  same(preparationReview.growthScopeReview, PREPARATION_GROWTH_CMS_SCOPE_REVIEW, "historical CMS preparation growth scope review");
  if (createHash("sha256").update(model.cmsHistoricalDeltaBytes).digest("hex") !== HISTORICAL_CMS_DELTA.sha256
    || createHash("sha256").update(model.cmsP0ReviewBytes).digest("hex") !== P0_CMS_REVIEW.sha256) {
    fail("CMS historical delta or P0 review bytes drifted");
  }
  if (createHash("sha256").update(model.cmsBunDeltaBytes).digest("hex") !== PREVIOUS_BUN_EVIDENCE.deltaSha256
    || createHash("sha256").update(model.cmsBunReviewBytes).digest("hex") !== PREVIOUS_BUN_EVIDENCE.reviewSha256
    || createHash("sha256").update(model.cmsGrowthDeltaBytes).digest("hex") !== CMS_EVIDENCE.growthDeltaSha256
    || createHash("sha256").update(model.cmsGrowthReviewBytes).digest("hex") !== CMS_EVIDENCE.growthPreviousReviewSha256) {
    fail("CMS Bun or growth historical evidence bytes drifted");
  }
  for (const [bytes, expected] of [
    [model.cmsDrainDeltaBytes, DRAIN_EVIDENCE.deltaSha256],
    [model.cmsDrainReviewBytes, DRAIN_EVIDENCE.previousReviewSha256],
    [model.cmsDrainGrowthDeltaBytes, DRAIN_EVIDENCE.growthDeltaSha256],
    [model.cmsDrainGrowthReviewBytes, DRAIN_EVIDENCE.growthPreviousReviewSha256],
    [model.cmsDescriptorDeltaBytes, DESCRIPTOR_EVIDENCE.deltaSha256],
    [model.cmsDescriptorReviewBytes, DESCRIPTOR_EVIDENCE.previousReviewSha256],
    [model.cmsDescriptorGrowthDeltaBytes, DESCRIPTOR_EVIDENCE.growthDeltaSha256],
    [model.cmsDescriptorGrowthReviewBytes, DESCRIPTOR_EVIDENCE.growthPreviousReviewSha256],
    [model.cmsNativeDeltaBytes, NATIVE_EVIDENCE.deltaSha256],
    [model.cmsNativeReviewBytes, NATIVE_EVIDENCE.previousReviewSha256],
    [model.cmsNativeGrowthDeltaBytes, NATIVE_EVIDENCE.growthDeltaSha256],
    [model.cmsNativeGrowthReviewBytes, NATIVE_EVIDENCE.growthPreviousReviewSha256],
    [model.cmsPreparationDeltaBytes, PREPARATION_EVIDENCE.deltaSha256],
    [model.cmsPreparationReviewBytes, PREPARATION_EVIDENCE.previousReviewSha256],
    [model.cmsPreparationGrowthDeltaBytes, PREPARATION_EVIDENCE.growthDeltaSha256],
    [model.cmsPreparationGrowthReviewBytes, PREPARATION_EVIDENCE.growthPreviousReviewSha256],
  ]) {
    if (createHash("sha256").update(bytes).digest("hex") !== expected) fail("CMS historical successor evidence bytes drifted");
  }
  const evidence = model.feasibility;
  if (evidence.schemaVersion !== 1 || evidence.kind !== "g1-p0-feasibility-not-qualification"
    || evidence.sourceCommit !== P0_CMS.commit || evidence.disposition !== "hold"
    || evidence.standard?.currentSha256 !== P0_CMS.sha256 || evidence.standard?.reviewPath !== CMS_PATH) fail("P0 disposition or standard drifted");
}

function validateP0Evidence(model) {
  validateCmsGuidance(model);
  const evidence = model.feasibility;
  if (evidence.foundation?.installedPublishedVersion !== RETAINED_FOUNDATION.version
    || evidence.foundation?.semanticC0Revision !== 6
    || evidence.foundation?.frozenConsumerPolicyLiteral !== "foundation:sdk-growth:c0:5"
    || evidence.foundation?.currentSourcePublication !== "unverified"
    || evidence.foundation?.pinAction !== "retain-1.5.1-until-published-v3-archive-verified"
    || evidence.foundation?.authorityProtocol !== model.status.authorityProtocol) fail("P0 EF contract drifted");
  if (model.profile.contractRevision !== evidence.foundation.frozenConsumerPolicyLiteral) fail("P0 frozen policy literal drifted");
  same(evidence.identityMatrix.map(row => row.identity), [
    "registry-transport-archive", "canonical-archive-inventory", "trusted-source-binding", "installed-observation",
  ], "P0 distinct proof identities");
  if (evidence.identityMatrix.some(row => !row.owner || !row.proof || !row.notEquivalentTo)
    || evidence.ownerDecisionRequired?.length !== 4) fail("P0 proof limits or owner decisions missing");
  same(evidence.releases.map(row => ({ packageName: row.packageName, version: row.version,
    historyPath: row.historyPath, transportSha256: row.transportSha256 })).toSorted((a, b) => a.packageName.localeCompare(b.packageName)),
  PACKAGES.map(pkg => ({ packageName: pkg.packageName, version: RELEASES[pkg.packageName].version,
    historyPath: pkg.historyPath, transportSha256: RELEASES[pkg.packageName].sha256 })).toSorted((a, b) => a.packageName.localeCompare(b.packageName)), "P0 release identities");
  const core = evidence.releases.find(row => row.packageName === "@get-modular/core");
  const assembly = evidence.releases.find(row => row.packageName === "@get-modular/assembly");
  if (core.sourceLead?.kind !== "actions-build-artifact" || core.sourceLead?.runId !== 34140432571
    || core.sourceLead?.sourceCommit !== "bbc5053c2f2f96e7c524bd65c42288fc88cd7358"
    || core.sourceLead?.artifactId !== 10025685624 || core.sourceLead?.zipSha256 !== "28bd843ea264dace196ba992504549585eb558145e3d9ef529a722014012d4f8"
    || core.sourceLead?.containedFile !== "core.tgz" || core.sourceLead?.containedBytes !== 48013
    || core.sourceLead?.containedSha256 !== core.transportSha256
    || core.sourceLead?.diagnosticsArtifactId !== 10025686345 || core.sourceLead?.collectorArtifactId !== 10025871778
    || core.sourceLead?.collectorClaim !== "not-claimed" || core.sourceLead?.buildArtifactExpires !== "2026-12-06") fail("Core recovery lead drifted");
  if (assembly.sourceLead?.kind !== "plausible-pr-without-retained-artifact" || assembly.sourceLead?.prNumber !== 99
    || assembly.sourceLead?.candidateCommit !== "a05f2cb51553e1efc5ba89be352e4aba04675088"
    || assembly.sourceLead?.ciRunId !== 34169464634 || assembly.sourceLead?.retainedArtifactCount !== 0) fail("Assembly recovery lead drifted");
  for (const row of evidence.releases) {
    const history = model.histories[row.packageName];
    if (row.registryGitHead !== "absent" || row.registryAttestation !== "absent" || row.publisherCustody !== "unavailable"
      || row.sourceBinding !== "unavailable" || row.growthObservation !== "unavailable"
      || history.sourceBinding.status !== row.sourceBinding || history.growthObservation.status !== row.growthObservation) {
      fail(`${row.packageName} P0 cannot promote release evidence`);
    }
  }
  same(evidence.scope.releasedPackageRoots, PACKAGES.map(pkg => pkg.packageRoot), "P0 released roots");
  if (evidence.scope.metadataRoot !== ROOT_CLASSIFICATION_PATH || evidence.scope.metadataRootPath !== model.rootClassification.rootPath
    || model.rootClassification.kind !== "non-release-metadata-root" || model.rootClassification.releaseHistory !== "none"
    || evidence.scope.lifecycleRoot !== "packages/lifecycle-kernel" || evidence.scope.lifecycleClassification !== "private-candidate-pending-separate-admission"
    || evidence.scope.productionHostRoot !== "none-in-this-repository") fail("P0 root classification drifted");
  if (evidence.checks.pendingGate !== "pnpm sdk-growth:check" || evidence.checks.currentCompatibility !== model.status.activeCompatibilityGate
    || evidence.checks.futureGrowthQualification !== `${model.status.growthQualification}-pending`
    || evidence.checks.fastGate !== "pnpm check:fast" || evidence.checks.fullGate !== "pnpm check"
    || evidence.deployment?.renderIsolationPreflight !== "pending-live-readback") fail("P0 gate or deployment claim drifted");
}

function validateWiring(model) {
  if (model.packageJson.scripts?.["sdk-growth:check"] !== SDK_COMMAND) fail("pending SDK command is missing or a no-op");
  for (const command of ["check", "check:fast"]) if (!model.packageJson.scripts?.[command]?.includes("node architecture/tooling/runtime/command.ts run sdk-growth:check")) fail(`${command} bypasses pending SDK guard`);
  const required = ["architecture/checks/sdk-growth.mjs", "architecture/sdk-growth", "tests/sdk-growth.test.mjs",
    "tests/qualification/sdk-growth-admission.mjs", "tests/qualification/sdk-growth-packed-consumers.mjs",
    "tests/qualification/sdk-growth-registry-consumer.ts", "tests/qualification/sdk-growth-public-import.ts", "tests/qualification/sdk-growth-synthetic-predecessor.ts",
    "tests/tsconfig.sdk-growth-registry.json"];
  for (const path of required) {
    const covered = model.workflow.fullScanPaths?.some(entry => typeof entry === "string"
      && (path === entry || path.startsWith(`${entry}/`)));
    if (!covered) fail(`changed-file routing omits ${path}`);
  }
}

function validateScope(model) {
  for (const path of model.tracked) if (path.startsWith("packages/ownership/")) fail("ownership package surface was added");
}

export async function validateSdkGrowth(model) {
  await validateInstalledFoundation(model);
  validatePendingState(model);
  validateProfiles(model);
  validatePackages(model);
  validateP0Evidence(model);
  validateWiring(model);
  validateScope(model);
  return { packages: PACKAGES.length, releasedPackages: PACKAGES.length, compatibility: "v1-retained",
    growthQualification: "v2", activation: "pending", status: "hold" };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await validateSdkGrowth(await loadSdkGrowthModel());
  process.stdout.write(`${JSON.stringify({ result: "passed", ...result })}\n`);
}
