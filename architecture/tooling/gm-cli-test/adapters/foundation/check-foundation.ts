import { realpath, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { FeatureProfile, NodeCheckConfig, NodeReport } from "@agent-teams/feature-module-standard/node";
import type { ModuleLayoutRecords } from "@get-modular/conformance";
import { projectPath } from "../../cms-check.ts";
import type { Finding, Issue, Observation } from "../../contracts.ts";
import { within } from "../../node-esm.ts";
import type { TrustedFoundationModules } from "./load-trusted-foundation.ts";
import type { ModuleLayoutMapping } from "./map-module-layout.ts";
import { incomplete } from "./source-coverage.ts";

interface FoundationCheckRequest {
  readonly projectRoot: string;
  readonly profile: FeatureProfile;
  readonly mapping: ModuleLayoutMapping;
}

const profilePath = "architecture/feature-module-standard.json";

function structurePaths(structure: NodeCheckConfig["structure"]): readonly string[] {
  return "featureRoots" in structure
    ? [...structure.featuresRoots ?? [], ...structure.featureRoots, ...structure.roleRoots.map(({ root }) => root)]
    : [structure.featuresRoot, ...structure.subFeatureRoots ?? []];
}

async function pathIsContained(root: string, path: string, directory: boolean): Promise<boolean> {
  if (path !== "." && projectPath(path) !== path) return false;
  try {
    const target = await realpath(join(root, path));
    return within(root, target) && (!directory || (await stat(target)).isDirectory());
  } catch {
    return false;
  }
}

async function invalidModulePath(root: string, module: FeatureProfile["modules"][number]): Promise<string | undefined> {
  const { config } = module;
  const directories = new Set([
    module.root, module.sourceRoot, ...module.testRoots, ...config.sourceRoots, ...config.testRoots ?? [],
    ...(config.testFeaturesRoot === undefined ? [] : [config.testFeaturesRoot]),
  ]);
  const mapped = new Set([
    ...structurePaths(config.structure), ...config.moduleComposition ?? [],
    ...Object.values(config.surfaces ?? {}).flat(),
  ]);
  // FMS uses mappedFiles as filenames under each feature, not as repository paths.
  const invalidName = config.mappedFiles?.find(name => projectPath(name) !== name || name.includes("/"));
  if (invalidName !== undefined) return invalidName;
  for (const path of directories) {
    if (!await pathIsContained(root, path, true)) return path;
  }
  for (const path of mapped) {
    if (!directories.has(path) && !await pathIsContained(root, path, false)) return path;
  }
  return undefined;
}

function diagnosticIssue(
  module: FeatureProfile["modules"][number], diagnostic: NodeReport["diagnostics"][number],
) {
  return {
    code: diagnostic.code,
    ...(diagnostic.path === undefined ? {} : { path: diagnostic.path }),
    subject: module.id,
    details: {
      severity: diagnostic.severity, message: diagnostic.message,
      ...(diagnostic.line === undefined ? {} : { line: diagnostic.line }),
    },
  } satisfies Issue;
}

function fmsCoverage(report: NodeReport): Finding[] {
  return [
    ...report.parseFailures.map(path => incomplete({ code: "unreadable-file", path })),
    ...report.unresolved.map(({ from, specifier, line, mode, kind }) => incomplete({
      code: "unresolved-reference", path: from, subject: specifier, details: { line, mode, kind },
    })),
    ...report.unresolvedRuntimeReferences.map(({ from, kind, line }) => incomplete({
      code: "unresolved-runtime-reference", path: from, details: { kind, line },
    })),
  ];
}

function layoutViolations(error: unknown): readonly Finding[] | undefined {
  if (typeof error !== "object" || error === null || !("code" in error) ||
      error.code !== "conformance.layout.violation" || !("details" in error) ||
      typeof error.details !== "object" || error.details === null || !("violations" in error.details) ||
      !Array.isArray(error.details.violations) || error.details.violations.length === 0) return undefined;
  const findings: Finding[] = [];
  for (const violation of error.details.violations as readonly unknown[]) {
    if (typeof violation !== "object" || violation === null || !("code" in violation) ||
        typeof violation.code !== "string" || !("path" in violation) || typeof violation.path !== "string" ||
        !("message" in violation) || typeof violation.message !== "string") return undefined;
    const { code, path, message } = violation;
    const relatedPath = "relatedPath" in violation ? violation.relatedPath : undefined;
    if (relatedPath !== undefined && typeof relatedPath !== "string") return undefined;
    findings.push({
      status: "failed",
      issue: { code: error.code, path, subject: code, details: {
        violations: [{ code, path, message, ...(relatedPath === undefined ? {} : { relatedPath }) }],
      } },
    });
  }
  return findings;
}

async function checkLayout(records: ModuleLayoutRecords): Promise<readonly Finding[]> {
  try {
    const { checkModuleLayout } = await import("@get-modular/conformance");
    checkModuleLayout(records);
    return [];
  } catch (error) {
    return layoutViolations(error) ?? [incomplete({ code: "foundation.cms-layout-unavailable" })];
  }
}

/** Run the opt-in checks against the same decoded profile and observed scope. */
export async function checkFoundation(
  request: FoundationCheckRequest,
  trusted: TrustedFoundationModules,
): Promise<Observation> {
  const { mapping, profile, projectRoot } = request;
  const checks = [...mapping.observation.checks];
  const findings = [...mapping.observation.findings];
  const fms = [];
  const root = isAbsolute(projectRoot) ? await realpath(projectRoot).catch(() => undefined) : undefined;
  if (root === undefined || !await pathIsContained(root, ".", true)) {
    findings.push(incomplete({ code: "foundation.project-unavailable" }));
    return { checks, findings };
  }

  let checkCms = Object.values(mapping.coverage).every(Boolean);
  for (const module of profile.modules) {
    const path = await invalidModulePath(root, module);
    if (path !== undefined || module.config.consumerRoot !== root) {
      checkCms = false;
      findings.push(incomplete({
        code: "foundation.fms-path-uncontained",
        path: path !== undefined && projectPath(path) === path ? path : profilePath,
        subject: module.id,
      }));
      fms.push({ module: module.id, status: "incomplete", diagnostics: [], budgetWarnings: [] });
      continue;
    }
    const testsUnmapped = module.testRoots.length > 0 && module.config.testFeaturesRoot === undefined;
    if (testsUnmapped) {
      findings.push(incomplete({ code: "foundation.fms-test-root-unmapped", path: profilePath, subject: module.id }));
    }
    try {
      const report = await trusted.fms.checkFeatureModuleOnDisk(module.config);
      const diagnostics = report.diagnostics.map(diagnostic => diagnosticIssue(module, diagnostic));
      const source = fmsCoverage(report);
      const errors = diagnostics.filter(issue => issue.details.severity === "error");
      findings.push(...source, ...errors.map(issue => ({ status: "failed" as const, issue })));
      if (!report.ok && source.length === 0 && errors.length === 0) {
        findings.push(incomplete({ code: "foundation.fms-unclassified", subject: module.id }));
      }
      fms.push({
        module: module.id,
        status: testsUnmapped || source.length > 0 || (!report.ok && errors.length === 0)
          ? "incomplete" : report.ok ? "ok" : "failed",
        diagnostics: diagnostics.filter(issue => issue.details.severity === "warning"),
        budgetWarnings: report.budgetWarnings.map(({ subject, metric, value, max }) => ({ subject, metric, value, max })),
      });
      checks.push("fms.on-disk:" + module.id);
    } catch {
      findings.push(incomplete({ code: "foundation.fms-unavailable", subject: module.id }));
      fms.push({ module: module.id, status: "incomplete", diagnostics: [], budgetWarnings: [] });
    }
  }

  let cms: "ok" | "failed" | "incomplete" | "skipped" = "skipped";
  if (checkCms) {
    const layout = await checkLayout(mapping.records);
    findings.push(...layout);
    cms = layout.some(({ status }) => status === "incomplete") ? "incomplete" : layout.length > 0 ? "failed" : "ok";
    if (cms !== "incomplete") checks.push("conformance.module-layout");
  }
  const skipped = profile.modules.map(({ id }) => "fms.on-disk:" + id).filter(check => !checks.includes(check));
  if (!checks.includes("conformance.module-layout")) skipped.push("conformance.module-layout");
  return { checks, findings, data: { foundation: {
    fms, cms, coverage: mapping.coverage, skipped, limits: ["fms.empty-directories-unobserved"],
  } } };
}
