import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { open, readFile, readdir, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { Pool } from "pg";

import type { CandidateDescription } from "live-module-updates";
import { openPostgresAuthorityStore, type PostgresAuthorityConnection } from "live-module-updates/postgres";

import { object } from "./fixtures/native-owner.ts";
import { acquireProjectsOwner, borrowProjectsStore, installProjectsSchema } from "./projects-store.ts";
import { createProjectsLivePreparation } from "./projects/src/composition/create-projects-live-preparation.ts";
import { composeProjectsBorrowed } from "./projects/src/composition/projects-borrowed.root.ts";
import { renameDeclaration } from "./projects/src/features/projects/composition/rename.declaration.ts";

function string(value: unknown) { assert.equal(typeof value, "string"); return value as string; }
const input = object(JSON.parse(string(process.argv[2])));
const domainId = string(input.domainId);
const markerDirectory = string(input.markerDirectory);
const base = object(input.connection);
const connection: PostgresAuthorityConnection = {
  host: string(base.host), port: 5432, database: string(base.database), user: string(base.user), poolSize: 2,
};
const database = new Pool({
  host: string(input.businessSocket), database: connection.database, user: connection.user, max: 2,
  application_name: `projects-store/${process.pid}`,
});
const authority = await openPostgresAuthorityStore(connection);
const root = fileURLToPath(new URL("./projects/src/", import.meta.url));
const files = [
  "composition/create-projects-live-preparation.ts",
  "composition/projects-borrowed.root.ts",
  ...(await readdir(join(root, "features/projects"), { recursive: true }))
    .filter(path => path.endsWith(".ts")).map(path => join("features/projects", path)),
].sort();
const source = createHash("sha256");
for (const path of files) {
  const bytes = await readFile(join(root, path));
  source.update(JSON.stringify([path, bytes.length])).update(bytes);
}
const rootHash = source.digest("hex");
const admitted = new Map<string, CandidateDescription>();
const outputs = [
  { capabilityId: "example/projects/rename", compatibility: { family: "exact", familyVersion: 1, token: "example/projects/rename/r1" } },
  { capabilityId: "example/projects/history", compatibility: { family: "exact", familyVersion: 1, token: "example/projects/history/r1" } },
];
assert.deepEqual(renameDeclaration.provides, outputs);
for (const generationId of ["A", "B"]) {
  const marker = await readFile(join(markerDirectory, generationId));
  const contract = { id: "example/projects/rename", revision: "1" };
  const closureId = createHash("sha256").update(JSON.stringify([rootHash, generationId, contract, outputs])).update(marker).digest("hex");
  admitted.set(generationId, { generationId, closureId, contract, profile: "cooperative-operation-v1" });
}
const initial = admitted.get("A");
assert.ok(initial);
const domain = {
  domainId, incarnation: domainId, initial,
  history: { maxAttempts: 8, maxBytes: 128000 },
  lock: { path: string(input.lock), fd: 3 },
};
type Session = Awaited<ReturnType<typeof authority.create>>;
let session: Session | undefined;
let business: Awaited<ReturnType<typeof acquireProjectsOwner>> | undefined;
const holds = new Map<string, PromiseWithResolvers<void>>();
const handles = new Map<string, FileHandle>();
const counters = { prepared: 0, released: 0 };

async function openHost() {
  assert.equal(session, undefined);
  if (input.create === true) {
    await authority.install();
    await installProjectsSchema(database);
    session = await authority.create(domain);
  } else {
    session = await authority.openExisting(domain);
  }
  business = await acquireProjectsOwner(database, domainId, input.create === true ? "create" : "reopen");
  return { host: session.inspect(), business };
}

function requiredSession() { assert.ok(session); return session; }
function emit(value: unknown) { process.stdout.write(JSON.stringify(value) + "\n"); }

async function attach() {
  assert.ok(business);
  const store = borrowProjectsStore(database, business);
  const compatible = (candidate: CandidateDescription) => isDeepStrictEqual(admitted.get(candidate.generationId), candidate);
  return await requiredSession().attach({
    preparation: createProjectsLivePreparation({
      store, session: { readableProjectIds: ["p1"], writableProjectIds: ["p1"] },
      async resolveAdmittedRoot(candidate, resources) {
        assert.ok(compatible(candidate));
        const { generationId } = candidate;
        const handle = await resources.setup({
          name: `projects/${generationId}`,
          setup: () => open(join(markerDirectory, generationId), "r"),
          cleanup: async file => {
            await file.close();
            assert.equal(file.fd, -1);
            handles.delete(generationId);
            counters.released += 1;
          },
        });
        handles.set(generationId, handle);
        counters.prepared += 1;
        emit({ event: "prepared", generationId, fd: handle.fd });
        await holds.get(generationId)?.promise;
        return composeProjectsBorrowed;
      },
      async beforeInvoke(context) {
        const handle = handles.get(context.generationId);
        assert.ok(handle);
        const { buffer, bytesRead } = await handle.read(Buffer.alloc(16), 0, 16, 0);
        assert.equal(buffer.toString("utf8", 0, bytesRead), context.generationId);
      },
    }),
    compatibility: { check: ({ candidate }) => compatible(candidate)
      ? { status: "compatible" } : { status: "refused", reason: "projects-candidate-unavailable" } },
    limits: { maxAttempts: 8, maxCandidates: 2, maxRetainedPredecessors: 2, maxActiveWork: 8 },
  });
}

type Runtime = Extract<Awaited<ReturnType<typeof attach>>, { status: "attached" }>["runtime"];
let runtime: Runtime | undefined;
function requiredRuntime() { assert.ok(runtime); return runtime; }

const options = new AbortController();
let writesHeld = input.create !== true;
async function command(message: Record<string, unknown>) {
  switch (message.command) {
    case "open": return await openHost();
    case "inspect": return { host: requiredSession().inspect(), counters: { ...counters }, runtime: runtime?.inspect() };
    case "attach": {
      const result = await attach();
      if (result.status === "attached") runtime = result.runtime;
      return { status: result.status, host: requiredSession().inspect() };
    }
    case "hold": {
      const generation = string(message.generation);
      assert.equal(holds.has(generation), false);
      holds.set(generation, Promise.withResolvers<void>());
      return true;
    }
    case "release": {
      const generation = string(message.generation);
      holds.get(generation)?.resolve();
      holds.delete(generation);
      return true;
    }
    case "update": {
      if (writesHeld) return { status: "refused", reason: "projects-recovery-hold" };
      const generation = string(message.generation);
      const candidate = admitted.get(generation);
      assert.ok(candidate);
      const result = requiredRuntime().startUpdate({ attemptId: string(message.attempt), candidate });
      if (result.status === "refused") return result;
      return { status: result.status, first: await result.handle.firstPublication, snapshot: result.handle.inspect() };
    }
    case "original": return await requiredSession().original(string(message.attempt));
    case "reconcile": return await requiredSession().reconcile();
    case "confirm-publication": {
      const selected = requiredSession();
      const proof = message.suppressLookup === true ? undefined : await selected.original(string(message.attempt));
      if (proof?.status !== "known" || proof.receipt?.status !== "committed" ||
        !isDeepStrictEqual(proof.receipt.head, selected.inspect().head)) {
        return { status: "held", reason: "projects-recovery-hold" };
      }
      writesHeld = false;
      return { status: "confirmed" };
    }
    case "read": return await requiredRuntime().invoke({ operation: "history", input: { projectId: "p1" } }, options);
    case "rename": {
      if (writesHeld) return { status: "refused", reason: "projects-recovery-hold" };
      assert.equal(typeof message.revision, "number");
      return await requiredRuntime().invoke({ operation: "rename", input: {
        projectId: "p1", name: string(message.name), expectedRevision: message.revision as number,
      } }, options);
    }
    case "close": {
      if (runtime) {
        const closing = runtime.close();
        await requiredSession().reconcile();
        assert.equal((await closing).complete, true);
        assert.equal(runtime.inspect().ownershipReleased, true);
      }
      assert.equal(handles.size, 0);
      await database.end();
      const closed = await requiredSession().close();
      assert.equal(closed.complete, true);
      await authority.close();
      return { closed, counters: { ...counters }, businessClosed: true };
    }
    default: throw new Error("Unexpected private TEST command");
  }
}

const reader = createInterface({ input: process.stdin });
let pending = 0;
reader.on("line", (text: string) => {
  assert.ok(Buffer.byteLength(text) <= 65536 && pending < 16);
  const message = object(JSON.parse(text));
  assert.equal(typeof message.id, "number");
  pending += 1;
  void command(message).then(
    value => emit({ id: message.id, value }),
    (cause: unknown) => emit({ id: message.id, error: cause instanceof Error ? cause.stack : String(cause) }),
  ).finally(() => { pending -= 1; });
});
emit({ ready: true, pid: process.pid });
