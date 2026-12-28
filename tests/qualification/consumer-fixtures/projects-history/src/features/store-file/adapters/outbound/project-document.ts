import type { RenameHistoryEntry } from "../../../projects/contracts/project-history.ts";
import type { ProjectSnapshot } from "../../../projects/contracts/project-store.ts";

type Project = Readonly<{ projectId: string; name: string; revision: number }>;

export type ProjectDocument = Readonly<{
  projects: readonly [Project];
  history: readonly RenameHistoryEntry[];
}>;

export function encodeProjectDocument({ projectId, name, revision, history }: ProjectSnapshot): string {
  const document: ProjectDocument = { projects: [{ projectId, name, revision }], history };
  return JSON.stringify(document);
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function project(value: unknown): Project {
  if (!record(value)) throw new TypeError("Projects store expected a project record");
  const { projectId, name, revision } = value;
  if (typeof projectId !== "string" || typeof name !== "string" || typeof revision !== "number" ||
    !Number.isSafeInteger(revision) || revision < 0) {
    throw new TypeError("Projects store found invalid project fields");
  }
  return { projectId, name, revision };
}

function historyEntry(value: unknown): RenameHistoryEntry {
  if (!record(value) || typeof value.previousName !== "string") {
    throw new TypeError("Projects store expected a rename history entry");
  }
  return Object.freeze({ ...project(value), previousName: value.previousName });
}

export function decodeProjectDocument(text: string): ProjectSnapshot {
  const document: unknown = JSON.parse(text);
  if (!record(document) || !Array.isArray(document.projects) || document.projects.length !== 1 ||
    !Array.isArray(document.history)) {
    throw new TypeError("Projects store expected one project and a history array");
  }
  const history = Object.freeze(document.history.map(historyEntry));
  return Object.freeze({ ...project(document.projects[0]), history });
}
