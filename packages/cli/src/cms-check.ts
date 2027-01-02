import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import semver from "semver";
import { isPackageName, type Finding, type Observation } from "./contracts.js";
import { object } from "./dependency-graph.js";
import { errorCode, within } from "./node-esm.js";

export interface CmsRequest {
  readonly path: string;
  readonly format: string;
}

interface Standard {
  readonly repository: "agent-teams-ai/get-modular";
  readonly revision: string;
  readonly path: "docs/architecture/common-assembly.md";
  readonly anchor: "consumer-module-standard";
  readonly sha256: string;
}

interface Evidence {
  readonly path: string;
  readonly sha256: string;
}

export interface ReviewedCms {
  readonly standard: Standard;
  readonly evidence: Evidence;
}

type Profile = ReviewedCms & {
  readonly scope: readonly string[];
  readonly roots: readonly string[];
  readonly enforcement: string;
};

type File =
  | { readonly kind: "file"; readonly absolute: string }
  | { readonly kind: "missing" | "unreadable" | "outside" | "not-file" };

const sha256 = /^[a-f0-9]{64}$/u;
const commit = /^[a-f0-9]{40}$/u;
const script = /^[a-z0-9][a-z0-9:._-]*$/u;

export function projectPath(value: unknown): string | undefined {
  if (typeof value !== "string" || /[\\:\p{Cc}]/u.test(value)) return undefined;
  const relative = value.replace(/^\.\//u, "");
  return relative.split("/").every(part => part !== "" && part !== "." && part !== "..") ? relative : undefined;
}

function paths(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const normalized: string[] = [];
  for (const item of value) {
    const path = projectPath(item);
    if (path === undefined || normalized.includes(path)) return undefined;
    normalized.push(path);
  }
  return normalized;
}

function parseStandard(value: unknown): Standard | undefined {
  if (!object(value)) return undefined;
  const { repository, revision, path, anchor, sha256: digest } = value;
  if (repository !== "agent-teams-ai/get-modular" || path !== "docs/architecture/common-assembly.md"
    || anchor !== "consumer-module-standard" || typeof revision !== "string" || !commit.test(revision)
    || typeof digest !== "string" || !sha256.test(digest)) return undefined;
  return { repository, revision, path, anchor, sha256: digest };
}

function parseProfile(value: Record<string, unknown>): Profile | undefined {
  const standard = parseStandard(value["standard"]);
  const scope = paths(value["scope"]);
  const roots = paths(value["roots"]);
  const cohort = value["cohort"];
  const enforcement = value["enforcement"];
  const evidence = value["evidence"];
  if (!standard || !scope || !roots || !object(cohort) || Object.keys(cohort).length === 0
    || !Object.entries(cohort).every(([name, version]) => isPackageName(name) && name.startsWith("@get-modular/")
      && typeof version === "string" && semver.valid(version) === version)
    || typeof enforcement !== "string" || !script.test(enforcement)
    || !object(evidence) || typeof evidence["sha256"] !== "string" || !sha256.test(evidence["sha256"])) return undefined;
  const path = projectPath(evidence["path"]);
  return path === undefined ? undefined : { standard, scope, roots, enforcement, evidence: { path, sha256: evidence["sha256"] } };
}

function problem(status: Finding["status"], code: string, path: string, subject?: string): Finding {
  return { status, issue: { code, path, ...(subject === undefined ? {} : { subject }) } };
}

async function inspectFile(root: string, path: string): Promise<File> {
  try {
    const absolute = await realpath(join(root, path));
    if (!within(root, absolute)) return { kind: "outside" };
    return (await stat(absolute)).isFile() ? { kind: "file", absolute } : { kind: "not-file" };
  } catch (error) {
    return { kind: errorCode(error) === "ENOENT" ? "missing" : "unreadable" };
  }
}

function fileProblem(file: Exclude<File, { readonly kind: "file" }>, subject: string, path: string): Finding {
  return problem(file.kind === "unreadable" ? "incomplete" : "failed", `cms.${subject}-${file.kind}`, path);
}

async function contentDigest(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function sameReview(profile: Profile, review: ReviewedCms): boolean {
  return profile.standard.repository === review.standard.repository
    && profile.standard.revision === review.standard.revision
    && profile.standard.path === review.standard.path
    && profile.standard.anchor === review.standard.anchor
    && profile.standard.sha256 === review.standard.sha256
    && profile.evidence.path === review.evidence.path
    && profile.evidence.sha256 === review.evidence.sha256;
}

// A trusted caller may supply independently reviewed identity. A profile never
// authorizes its own pin and this operation never runs its declared script.
export async function inspectCms(
  project: string, request: CmsRequest, manifest?: Record<string, unknown>, review?: ReviewedCms,
): Promise<Observation> {
  const path = projectPath(request.path);
  const early = (finding: Finding): Observation => ({
    checks: ["cms-profile"], findings: [finding], data: { review: "not-assessed", enforcementExecuted: false },
  });
  if (path === undefined) return early(problem("failed", "cms.profile-outside", "package.json"));
  if (request.format !== "ef-host-v1") return early(problem("incomplete", "cms.unsupported-format", path));
  let location: string;
  try {
    location = await realpath(project);
  } catch (error) {
    return errorCode(error) === "ENOENT"
      ? early(problem("failed", "cms.profile-missing", path))
      : early(problem("incomplete", "cms.project-unreadable", path));
  }
  const selected = await inspectFile(location, path);
  if (selected.kind !== "file") return early(fileProblem(selected, "profile", path));

  let contents: unknown;
  try {
    const text = await readFile(selected.absolute, "utf8");
    try {
      contents = JSON.parse(text);
    } catch {
      return early(problem("failed", "cms.profile-invalid-json", path));
    }
  } catch {
    return early(problem("incomplete", "cms.profile-unreadable", path));
  }
  if (!object(contents) || contents["schemaVersion"] !== 1) {
    return early(problem("incomplete", "cms.unsupported-schema", path));
  }
  const parsed = parseProfile(contents);
  if (parsed === undefined) return early(problem("failed", "cms.profile-invalid", path));

  const checks = ["cms-profile", "cms-root-files", "cms-enforcement-declaration", "cms-evidence-integrity"];
  const findings: Finding[] = [];
  const scope = parsed.scope.map(item => join(location, item));
  for (const root of parsed.roots) {
    const expected = join(location, root);
    if (!scope.some(directory => directory !== expected && within(directory, expected))) {
      findings.push(problem("failed", "cms.root-outside-scope", root));
      continue;
    }
    const file = await inspectFile(location, root);
    if (file.kind !== "file") findings.push(fileProblem(file, "root", root));
    else if (!scope.some(directory => directory !== file.absolute && within(directory, file.absolute))) {
      findings.push(problem("failed", "cms.root-outside-scope", root));
    }
  }

  const scripts = manifest?.["scripts"];
  const declared = object(scripts) && Object.hasOwn(scripts, parsed.enforcement);
  const enforcement = declared ? scripts[parsed.enforcement] : undefined;
  if (manifest === undefined) findings.push(problem("incomplete", "cms.enforcement-manifest-unavailable", "package.json"));
  else if ((scripts !== undefined && !object(scripts)) || (declared && typeof enforcement !== "string")) {
    findings.push(problem("incomplete", "cms.enforcement-declaration-unsupported", "package.json", parsed.enforcement));
  } else if (typeof enforcement !== "string" || enforcement.trim() === "") {
    findings.push(problem("failed", "cms.enforcement-script-missing", "package.json", parsed.enforcement));
  }

  const evidence = await inspectFile(location, parsed.evidence.path);
  if (evidence.kind !== "file") findings.push(fileProblem(evidence, "evidence", parsed.evidence.path));
  else {
    const digest = await contentDigest(evidence.absolute).catch(() => undefined);
    if (digest === undefined) findings.push(problem("incomplete", "cms.evidence-unreadable", parsed.evidence.path));
    else if (digest !== parsed.evidence.sha256) findings.push({
      status: "failed", issue: {
        code: "cms.evidence-digest-mismatch", path: parsed.evidence.path,
        details: { expectedSha256: parsed.evidence.sha256, actualSha256: digest },
      },
    });
  }

  const matches = review !== undefined && sameReview(parsed, review);
  if (review !== undefined) {
    checks.push("cms-reviewed-identity");
    if (!matches) findings.push({
      status: "failed", issue: {
        code: "cms.reviewed-identity-mismatch", path,
        details: {
          expected: { standard: { ...review.standard }, evidence: { ...review.evidence } },
          actual: { standard: { ...parsed.standard }, evidence: { ...parsed.evidence } },
        },
      },
    });
  }
  return {
    checks, findings,
    data: {
      review: review === undefined ? "not-supplied" : matches && findings.length === 0 ? "matched" : "not-confirmed",
      enforcementExecuted: false,
    },
  };
}
