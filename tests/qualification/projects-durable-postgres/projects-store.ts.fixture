import assert from "node:assert/strict";
import type { Pool, PoolClient } from "pg";

import type { ProjectSnapshot, ProjectStorePort } from "./projects/src/features/projects/contracts/project-store.ts";
import { decodeProjectDocument, encodeProjectDocument } from "./projects/src/features/store-file/adapters/outbound/project-document.ts";

export const seed: ProjectSnapshot = Object.freeze({ projectId: "p1", name: "Seed", revision: 0, history: Object.freeze([]) });

type BusinessOwner = Readonly<{ domainId: string; epoch: string }>;

export class StaleProjectsOwner extends Error {
  readonly code = "projects.store.stale-owner";
  constructor() { super("The original Projects store owner has been superseded"); }
}

export async function installProjectsSchema(pool: Pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS projects_test_owners (
      domain_id text PRIMARY KEY,
      schema_revision integer NOT NULL,
      epoch bigint NOT NULL CHECK (epoch > 0)
    );
    CREATE TABLE IF NOT EXISTS projects_test_aggregates (
      domain_id text REFERENCES projects_test_owners ON DELETE RESTRICT,
      project_id text,
      snapshot jsonb NOT NULL,
      PRIMARY KEY (domain_id, project_id)
    );
  `);
}

async function transaction<Result>(
  pool: Pool, action: (client: PoolClient) => Promise<Result>, beforeCommit?: () => void,
) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    const result = await action(client);
    beforeCommit?.();
    await client.query("COMMIT");
    return result;
  } catch (cause) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw cause;
  } finally {
    client.release(discard);
  }
}

async function observeOwner(client: PoolClient, domainId: string) {
  const result = await client.query<{ epoch: string; schema_revision: number }>(
    "SELECT epoch::text, schema_revision FROM projects_test_owners WHERE domain_id=$1 FOR UPDATE", [domainId],
  );
  return result.rows[0];
}

async function load(client: PoolClient, domainId: string, projectId: string) {
  const result = await client.query<{ snapshot: string }>(
    "SELECT snapshot::text FROM projects_test_aggregates WHERE domain_id=$1 AND project_id=$2 FOR UPDATE", [domainId, projectId],
  );
  const row = result.rows[0];
  if (!row) return null;
  const snapshot = decodeProjectDocument(row.snapshot);
  assert.equal(snapshot.projectId, projectId);
  return snapshot;
}

export async function acquireProjectsOwner(pool: Pool, domainId: string, mode: "create" | "reopen") {
  return await transaction(pool, async client => {
    if (mode === "create") {
      await client.query("INSERT INTO projects_test_owners VALUES ($1, 1, 1)", [domainId]);
      await client.query("INSERT INTO projects_test_aggregates VALUES ($1, $2, $3::jsonb)",
        [domainId, seed.projectId, encodeProjectDocument(seed)]);
      return { domainId, epoch: "1" } satisfies BusinessOwner;
    }

    const owner = await observeOwner(client, domainId);
    if (owner?.schema_revision !== 1) throw new Error("Projects durable data or schema is unavailable");
    if (!await load(client, domainId, seed.projectId)) throw new Error("Existing Projects aggregate is unavailable");
    const result = await client.query<{ epoch: string }>(
      "UPDATE projects_test_owners SET epoch=epoch+1 WHERE domain_id=$1 RETURNING epoch::text", [domainId],
    );
    const current = result.rows[0];
    assert.ok(current);
    return { domainId, epoch: current.epoch } satisfies BusinessOwner;
  });
}

/** Existing business port, bounded to one already acquired product owner. TEST barrier controls never mint an epoch. */
export function borrowProjectsStore(pool: Pool, owner: BusinessOwner, hooks: {
  beforeOwnerCheck?: () => Promise<void>;
  afterOwnerCheck?: () => Promise<void>;
} = {}): ProjectStorePort {
  const { domainId, epoch } = owner;

  async function checkOwner(client: PoolClient) {
    const current = await observeOwner(client, domainId);
    if (current?.epoch !== epoch || current.schema_revision !== 1) {
      throw new StaleProjectsOwner();
    }
  }

  return {
    read: ({ projectId }, { signal }) => transaction(pool, async client => {
      signal.throwIfAborted();
      await checkOwner(client);
      const current = await load(client, domainId, projectId);
      signal.throwIfAborted();
      return current;
    }),
    renameProject: ({ projectId, name, expectedRevision }, { signal }) => transaction(pool, async client => {
      signal.throwIfAborted();
      await hooks.beforeOwnerCheck?.();
      await checkOwner(client);
      await hooks.afterOwnerCheck?.();
      const current = await load(client, domainId, projectId);
      signal.throwIfAborted();
      if (!current) return { kind: "rejected", reason: "not-found" };
      if (current.revision !== expectedRevision) return { kind: "rejected", reason: "revision-conflict" };
      if (current.name === name) return { kind: "unchanged", revision: current.revision };
      const revision = current.revision + 1;
      const next = {
        projectId, name, revision, history: [...current.history, { projectId, name, previousName: current.name, revision }],
      };
      await client.query("UPDATE projects_test_aggregates SET snapshot=$3::jsonb WHERE domain_id=$1 AND project_id=$2",
        [domainId, projectId, encodeProjectDocument(next)]);
      return { kind: "applied", revision };
    }, () => signal.throwIfAborted()),
  };
}
