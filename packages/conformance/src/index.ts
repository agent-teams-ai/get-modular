export {
  checkModuleLayout, checkNamespaces, checkWiring, contractSuite, describeWiring, fakeDependencies, guardHandles,
  isolate, portMemberViolations, portViolationError, runContractSuite, smoke,
} from "./composition/root.js";
export { ConformanceError } from "./features/errors/errors.js";
export type { ConformanceErrorCode } from "./features/errors/errors.js";
export type { FakeDependencies, FakeModule } from "./features/harness/fakes.js";
export type { Isolated, SmokeInjection, SmokeStep } from "./features/harness/types.js";
export type { NamespaceViolation } from "./features/namespaces/check.js";
export type { PortViolation } from "./features/ports/own-members.js";
export type {
  WiringDifference, WiringDifferenceRule, WiringOptions, WiringOracle, WiringRow,
} from "./features/wiring/types.js";
export type {
  LayoutExport, LayoutExportKind, LayoutImport, LayoutImportMode, LayoutViolation, LayoutViolationCode,
  ModuleLayoutMetrics, ModuleLayoutRecords, ModuleLayoutReport, ModulesPerFeature,
} from "./features/layout/types.js";
export type { HandleGuard } from "./features/handles/guard.js";
export type {
  CaseContext, ContractCase, ContractSubject, ContractSuite, ContractValue, TestFn,
} from "./features/suites/types.js";
