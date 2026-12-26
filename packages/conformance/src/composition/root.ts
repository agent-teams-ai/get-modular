/** Public assembly seam for the package's owned features. */
export { isolate } from "../features/harness/isolate.js";
export { smoke } from "../features/harness/smoke.js";
export { contractSuite, runContractSuite } from "../features/suites/suite.js";
export { guardHandles } from "../features/handles/guard.js";
export { checkNamespaces } from "../features/namespaces/check.js";
export { checkWiring } from "../features/wiring/check.js";
export { describeWiring } from "../features/wiring/describe.js";
export { checkModuleLayout } from "../features/layout/check.js";
export { fakeDependencies } from "../features/harness/fakes.js";
export {
  ownMemberViolations as portMemberViolations, portViolationError,
} from "../features/ports/own-members.js";
