import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Pool } from "pg";

import { startCluster, sql } from "./fixtures/cluster.ts";
import { descriptors, flockProof, object, observed, processGone, startOwner } from "./fixtures/native-owner.ts";
import { startPostgresHostProxy } from "./fixtures/postgres-host-proxy.ts";
import { acquireProjectsOwner, borrowProjectsStore, StaleProjectsOwner } from "./projects-store.ts";

const root = import.meta.dirname;
assert.equal(root, process.env["PROJECTS_DURABLE_TEST_STAGE"]);
assert.equal(process.platform, "linux");
assert.equal(process.arch, "x64");
assert.equal(process.version, "v26.12.1");
const lockfile = object(JSON.parse(await readFile(join(root, "package-lock.json"), "utf8")));
const packages = object(lockfile.packages);
const identities: unknown = JSON.parse(await readFile(join(root, "archive-identities.json"), "utf8"));
assert.ok(Array.isArray(identities));
assert.equal(identities.length, 5);
for (const entry of identities) {
  const { name, version, file, sha256, integrity } = object(entry);
  assert.equal(typeof name, "string");
  assert.equal(typeof file, "string");
  const bytes = await readFile(join(root, "archives", file as string));
  const locked = object(packages["node_modules/" + name]);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256);
  assert.equal("sha512-" + createHash("sha512").update(bytes).digest("base64"), integrity);
  assert.equal(locked.integrity, integrity);
  assert.equal(locked.version, version);
  const installed = object(JSON.parse(await readFile(join(root, "node_modules", name as string, "package.json"), "utf8")));
  assert.equal(installed.version, version);
}
const fixtureRoot = join(root, "projects/src");
const fixtureEntries = await readdir(fixtureRoot, { recursive: true, withFileTypes: true });
assert.ok(fixtureEntries.every(entry => entry.isDirectory() || entry.isFile()), "Expected regular files in the staged Projects sources");
const fixturePaths = fixtureEntries.filter(entry => entry.isFile())
  .map(entry => relative(fixtureRoot, join(entry.parentPath, entry.name))).sort();
assert.ok(fixturePaths.length > 0);
const fixtureFiles = [];
for (const path of fixturePaths) {
  const bytes = await readFile(join(fixtureRoot, path));
  fixtureFiles.push({ path, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
}
const fixtureIdentity = { sha256: createHash("sha256").update(JSON.stringify(fixtureFiles)).digest("hex"), files: fixtureFiles };
await writeFile(join(root, "fixture-sources.json"), JSON.stringify(fixtureIdentity, null, 2) + "\n", { mode: 0o600 });
await mkdir(join(root, "run"), { mode: 0o700 });
const cluster = await startCluster(root);
let proxy: Awaited<ReturnType<typeof startPostgresHostProxy>>;
try {
  await mkdir(join(root, "run/proxy"), { mode: 0o700 });
  proxy = await startPostgresHostProxy(cluster.socket, join(root, "run/proxy"));
} catch (cause) {
  await cluster.close();
  throw cause;
}

const witness = new Pool({
  host: cluster.socket, database: cluster.connection.database, user: cluster.connection.user,
  max: 3, application_name: "projects-l33-test-witness",
});
const script = join(root, "projects-owner.ts");
const started: ReturnType<typeof startOwner>[] = [];
const results: Record<string, unknown>[] = [];
const cleanupErrors: string[] = [];
const callOptions = new AbortController();
type Owner = ReturnType<typeof startOwner>;

async function domain(name: string) {
  const markerDirectory = join(root, "run", name);
  await mkdir(markerDirectory, { mode: 0o700 });
  for (const generation of ["A", "B"]) await writeFile(join(markerDirectory, generation), generation, { mode: 0o600 });
  const lock = join(markerDirectory, "lock");
  await writeFile(lock, "", { mode: 0o600 });
  return {
    domainId: name, lock, markerDirectory, businessSocket: cluster.socket,
    connection: { host: proxy.host, database: cluster.connection.database, user: cluster.connection.user },
  };
}
type Domain = Awaited<ReturnType<typeof domain>>;

async function openProcess(config: Domain, create: boolean) {
  const owner = startOwner(config.lock, script, { ...config, create });
  started.push(owner);
  assert.deepEqual(await owner.event(), { ready: true, pid: owner.pid });
  const lease = await flockProof(owner.pid, config.lock);
  return { owner, lease };
}

async function attach(owner: Owner, config: Domain, generationId: string) {
  const result = object(await owner.ask("attach"));
  assert.equal(result.status, "attached");
  const event = await owner.event();
  assert.equal(event.event, "prepared");
  assert.equal(event.generationId, generationId);
  assert.equal((await descriptors(owner.pid, join(config.markerDirectory, generationId))).length, 1);
}

const entry = (name: string, previousName = "Seed", revision = 1) => ({ projectId: "p1", previousName, name, revision });
async function use(owner: Owner, generationId: string, entries: readonly ReturnType<typeof entry>[]) {
  assert.deepEqual(await owner.ask("read"), {
    status: "returned", generationId,
    value: { operation: "history", result: { kind: "found", projectId: "p1", revision: entries.length, entries } },
  });
}
async function apply(owner: Owner, generationId: string, name: string, revision: number) {
  assert.deepEqual(await owner.ask("rename", { name, revision }), {
    status: "returned", generationId,
    value: { operation: "rename", result: { kind: "applied", revision: revision + 1 } },
  });
}
async function kill(owner: Owner) {
  assert.ok(owner.child.kill("SIGKILL"));
  assert.deepEqual(await observed(owner.exited), { code: null, signal: "SIGKILL" });
  assert.equal(await processGone(owner.pid), true);
}

async function finish(owner: Owner, config: Domain) {
  const result = object(await owner.ask("close"));
  assert.equal(object(result.closed).complete, true);
  assert.equal(result.businessClosed, true);
  const counts = object(result.counters);
  assert.equal(counts.prepared, counts.released);
  for (const id of ["A", "B"]) assert.equal((await descriptors(owner.pid, join(config.markerDirectory, id))).length, 0);
  const noBackends = await sql(cluster.connection, "SELECT count(*) FROM pg_stat_activity WHERE application_name IN (:'business', :'lmu')",
    { business: `projects-store/${owner.pid}`, lmu: `lmu-authority/${owner.pid}` });
  assert.equal(noBackends, "0");
  await flockProof(owner.pid, config.lock);
  owner.child.stdin.end();
  assert.deepEqual(await observed(owner.exited), { code: 0, signal: null });
  assert.equal(await processGone(owner.pid), true);
  assert.equal(spawnSync("flock", ["--nonblock", config.lock, "true"]).status, 0);
  return result;
}

async function nativeState(config: Domain) {
  const data = await sql(cluster.connection, "SELECT document::text FROM lmu_authority_domains_v1 WHERE domain_id=:'domain'",
    { domain: config.domainId });
  return object(JSON.parse(data));
}
async function businessState(config: Domain) {
  const data = await sql(cluster.connection,
    "SELECT (snapshot->'projects'->0)::text FROM projects_test_aggregates WHERE domain_id=:'domain' AND project_id='p1'",
    { domain: config.domainId });
  return object(JSON.parse(data));
}
const original = "original-B";
async function countOriginal(config: Domain) {
  const state = await nativeState(config);
  assert.ok(Array.isArray(state.originals));
  const originals = state.originals.map(object);
  assert.equal(originals.length, 1);
  return originals[0];
}
async function waitFor(check: () => Promise<boolean>) {
  const expires = Date.now() + 10000;
  do {
    if (await check()) return;
    await delay(20);
  } while (Date.now() < expires);
  throw new Error("Expected native database barrier was not reached");
}

async function installWitnesses() {
  await witness.query(`
    CREATE TABLE projects_test_commit_witness (domain_id text NOT NULL, effect text NOT NULL);
    CREATE FUNCTION projects_test_count_commits() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_ARGV[0] = 'publication' THEN
        IF NEW.document->'head' IS DISTINCT FROM OLD.document->'head' THEN
          INSERT INTO projects_test_commit_witness VALUES (NEW.domain_id, 'publication');
        END IF;
      ELSIF NEW.snapshot IS DISTINCT FROM OLD.snapshot THEN
        INSERT INTO projects_test_commit_witness VALUES (NEW.domain_id, 'business');
      END IF;
      RETURN NEW;
    END; $$;
    CREATE TRIGGER projects_test_lmu_commit AFTER UPDATE ON lmu_authority_domains_v1
      FOR EACH ROW EXECUTE FUNCTION projects_test_count_commits('publication');
    CREATE TRIGGER projects_test_business_commit AFTER UPDATE ON projects_test_aggregates
      FOR EACH ROW EXECUTE FUNCTION projects_test_count_commits('business');
  `);
}
async function committedEffects(scope: Domain, expected: { publicationCommits: number; businessWrites: number }) {
  const result = await witness.query<{ effect: string; count: number }>(
    "SELECT effect, count(*)::integer AS count FROM projects_test_commit_witness WHERE domain_id=$1 GROUP BY effect",
    [scope.domainId],
  );
  const counts = new Map(result.rows.map(({ effect, count }) => [effect, count]));
  const actual = { publicationCommits: counts.get("publication") ?? 0, businessWrites: counts.get("business") ?? 0 };
  assert.deepEqual(actual, expected);
  return actual;
}

try {
  {
    const scope = await domain("projects-reserved-stop");
    const { owner: first, lease } = await openProcess(scope, true);
    const initialized = object(await first.ask("open"));
    assert.equal(object(initialized.business).epoch, "1");
    await installWitnesses();
    await attach(first, scope, "A");
    await apply(first, "A", "First", 0);
    const fault = proxy.arm("reserve-commit");
    const update = first.ask("update", { attempt: original, generation: "B" });
    void update.catch(() => {});
    assert.deepEqual(await observed(fault), { fault: "reserve-commit", commitObserved: true, commitReplyForwarded: false });
    const before = await nativeState(scope);
    assert.equal(object(before.head).generationId, "A");
    const persisted = await countOriginal(scope);
    assert.ok(persisted);
    assert.equal(object(persisted.request).attemptId, original);
    assert.ok(persisted.receipt == null);
    assert.equal((await descriptors(first.pid, join(scope.markerDirectory, "B"))).length, 0);
    await kill(first);

    const { owner: next, lease: reopenedLease } = await openProcess(scope, false);
    assert.equal(reopenedLease.inode, lease.inode);
    const opened = object(await next.ask("open"));
    assert.equal(object(opened.business).epoch, "2");
    assert.equal(object(object(opened.host).head).generationId, "A");
    await next.ask("reconcile");
    const found = object(await next.ask("original", { attempt: original }));
    assert.equal(found.status, "known");
    assert.equal(found.disposition, "interrupted");
    assert.deepEqual(found.request, persisted.request);
    assert.equal(found.receipt, undefined);
    await attach(next, scope, "A");
    await use(next, "A", [entry("First")]);
    assert.deepEqual(await next.ask("rename", { name: "Never replayed", revision: 1 }),
      { status: "refused", reason: "projects-recovery-hold" });
    assert.deepEqual(await next.ask("update", { attempt: original, generation: "B" }),
      { status: "refused", reason: "projects-recovery-hold" });
    assert.equal((await businessState(scope)).revision, 1);
    await finish(next, scope);
    results.push({ name: "intent-before-publication-real-kill", original: found, oldPid: first.pid, newPid: next.pid, ...await committedEffects(scope, { publicationCommits: 0, businessWrites: 1 }) });
  }
  {
    const scope = await domain("projects-commit-stop");
    const { owner: first, lease } = await openProcess(scope, true);
    const initial = object(await first.ask("open"));
    const captured = object(initial.business);
    assert.equal(captured.epoch, "1");
    await attach(first, scope, "A");
    await apply(first, "A", "First", 0);
    await first.ask("hold", { generation: "B" });
    const update = first.ask("update", { attempt: original, generation: "B" });
    void update.catch(() => {});
    assert.equal((await first.event()).generationId, "B");
    const fault = proxy.arm("publish-commit");
    await first.ask("release", { generation: "B" });
    assert.deepEqual(await observed(fault), { fault: "publish-commit", commitObserved: true, commitReplyForwarded: false });
    assert.equal(object(object(await update).first).status, "unknown");
    const persisted = await countOriginal(scope);
    assert.ok(persisted);
    assert.equal(object(persisted.receipt).status, "committed");
    assert.equal(object((await nativeState(scope)).head).generationId, "B");
    await kill(first);

    const staleArrived = Promise.withResolvers<void>();
    const releaseStale = Promise.withResolvers<void>();
    const stale = borrowProjectsStore(witness, { domainId: scope.domainId, epoch: "1" }, {
      async beforeOwnerCheck() { staleArrived.resolve(); await releaseStale.promise; },
    });
    const late = stale.renameProject({ projectId: "p1", name: "Stale", expectedRevision: 1 }, callOptions);
    void late.catch(() => {});
    try {
      await observed(staleArrived.promise);
      const { owner: next, lease: reopenedLease } = await openProcess(scope, false);
      assert.equal(reopenedLease.inode, lease.inode);
      const opened = object(await next.ask("open"));
      assert.equal(object(opened.business).epoch, "2");
      assert.equal(object(object(opened.host).head).generationId, "B");
      await next.ask("reconcile");
      const unknown = object(await next.ask("original", { attempt: "missing-original" }));
      assert.equal(unknown.status, "unknown");
      assert.throws(() => requireCommit(unknown, persisted.receipt), /Unproven original publication/u);
      assert.deepEqual(await next.ask("confirm-publication", { attempt: original, suppressLookup: true }),
        { status: "held", reason: "projects-recovery-hold" });
      assert.deepEqual(await next.ask("rename", { name: "Never replayed", revision: 1 }),
        { status: "refused", reason: "projects-recovery-hold" });
      const recovered = object(await next.ask("original", { attempt: original }));
      assert.deepEqual(recovered.request, persisted.request);
      requireCommit(recovered, persisted.receipt);
      assert.deepEqual(await next.ask("confirm-publication", { attempt: original }), { status: "confirmed" });
      releaseStale.resolve();
      await assert.rejects(late, StaleProjectsOwner);
      await attach(next, scope, "B");
      await use(next, "B", [entry("First")]);
      assert.deepEqual(object(await countOriginal(scope)).receipt, persisted.receipt);
      assert.equal((await businessState(scope)).revision, 1);
      const beforeNewWrite = await committedEffects(scope, { publicationCommits: 1, businessWrites: 1 });
      await apply(next, "B", "After recovery", 1);
      const history = [entry("First"), entry("After recovery", "First", 2)];
      await use(next, "B", history);
      assert.deepEqual(await businessState(scope), { projectId: "p1", name: "After recovery", revision: 2 });
      await finish(next, scope);
      const { owner: third } = await openProcess(scope, false);
      assert.equal(object(object(await third.ask("open")).business).epoch, "3");
      await attach(third, scope, "B");
      await use(third, "B", history);
      await finish(third, scope);
      results.push({ name: "commit-before-ack-real-kill", original: recovered, oldPid: first.pid, newPid: next.pid, thirdPid: third.pid,
        beforeNewWrite, ...await committedEffects(scope, { publicationCommits: 1, businessWrites: 2 }),
        missingOriginalRejected: true, originalLookupUnavailableHeld: true, staleBusinessWriteRejected: true });
    } finally {
      releaseStale.resolve();
      await late.catch(() => {});
    }
  }
  {
    const scope = await domain("projects-owner-row-order");
    const { owner: first } = await openProcess(scope, true);
    const initialized = object(await first.ask("open"));
    const captured = object(initialized.business);
    assert.equal(captured.epoch, "1");
    await attach(first, scope, "A");
    const locked = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const old = borrowProjectsStore(witness, { domainId: scope.domainId, epoch: "1" }, {
      async afterOwnerCheck() { locked.resolve(); await release.promise; },
    });
    const commit = old.renameProject({ projectId: "p1", name: "Before takeover", expectedRevision: 0 }, callOptions);
    void commit.catch(() => {});
    try {
      await observed(locked.promise);
      await kill(first);
      const { owner: successor } = await openProcess(scope, false);
      const opening = successor.ask("open");
      void opening.catch(() => {});
      await waitFor(async () => await sql(cluster.connection,
        "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name=:'app' AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0)",
        { app: `projects-store/${successor.pid}` }) === "t");
      release.resolve();
      assert.deepEqual(await commit, { kind: "applied", revision: 1 });
      assert.equal(object(object(await opening).business).epoch, "2");
      await attach(successor, scope, "A");
      await use(successor, "A", [entry("Before takeover")]);
      await finish(successor, scope);
      results.push({ name: "takeover-waits-for-old-business-row-lock", oldPid: first.pid, newPid: successor.pid, backendWitness: true,
        ...await committedEffects(scope, { publicationCommits: 0, businessWrites: 1 }) });
    } finally {
      release.resolve();
      await commit.catch(() => {});
    }
  }
  {
    const scope = await domain("projects-authority-row-order");
    const { owner: first } = await openProcess(scope, true);
    await first.ask("open");
    await attach(first, scope, "A");
    await apply(first, "A", "First", 0);
    const duplicate = spawnSync("flock", ["--no-fork", "--nonblock", "--conflict-exit-code=73", scope.lock, "true"]);
    assert.equal(duplicate.status, 73);

    await first.ask("hold", { generation: "B" });
    const update = first.ask("update", { attempt: original, generation: "B" });
    void update.catch(() => {});
    assert.equal((await first.event()).generationId, "B");
    const hold = proxy.arm("held-publish-commit");
    await first.ask("release", { generation: "B" });
    assert.deepEqual(await observed(hold), { fault: "held-publish-commit", commitObserved: false, commitReplyForwarded: false });
    const oldBackend = proxy.heldBackend();
    assert.equal(object((await nativeState(scope)).head).generationId, "A");
    await kill(first);

    const { owner: successor } = await openProcess(scope, false);
    const opening = successor.ask("open");
    void opening.catch(() => {});
    await waitFor(async () => await sql(cluster.connection,
      "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name=:'app' AND wait_event_type='Lock' AND :'old'::integer=ANY(pg_blocking_pids(pid)))",
      { app: `lmu-authority/${successor.pid}`, old: String(oldBackend) }) === "t");
    assert.equal(await observed(proxy.releaseHeldCommit()), oldBackend);
    const opened = object(await opening);
    assert.equal(object(opened.business).epoch, "2");
    assert.equal(object(object(opened.host).head).generationId, "B");
    await successor.ask("reconcile");
    const persisted = await countOriginal(scope);
    assert.ok(persisted);
    const recovered = object(await successor.ask("original", { attempt: original }));
    requireCommit(recovered, persisted.receipt);
    await attach(successor, scope, "B");
    await use(successor, "B", [entry("First")]);
    await finish(successor, scope);
    results.push({ name: "takeover-waits-for-old-public-lmu-backend", oldPid: first.pid, newPid: successor.pid,
      oldBackend, contenderRefused: 73, backendWitness: true, original: recovered,
      ...await committedEffects(scope, { publicationCommits: 1, businessWrites: 1 }) });
  }
  await assert.rejects(acquireProjectsOwner(witness, "projects-does-not-exist", "reopen"), /durable data or schema is unavailable/u);
  const rejectedData = "projects-reopen-reject";
  await acquireProjectsOwner(witness, rejectedData, "create");
  await witness.query("UPDATE projects_test_owners SET schema_revision=2 WHERE domain_id=$1", [rejectedData]);
  await assert.rejects(acquireProjectsOwner(witness, rejectedData, "reopen"), /durable data or schema is unavailable/u);
  await witness.query("UPDATE projects_test_owners SET schema_revision=1 WHERE domain_id=$1", [rejectedData]);
  await witness.query("UPDATE projects_test_aggregates SET snapshot='{}'::jsonb WHERE domain_id=$1", [rejectedData]);
  await assert.rejects(acquireProjectsOwner(witness, rejectedData, "reopen"), /expected one project/u);
  const unchanged = await witness.query<{ epoch: string }>("SELECT epoch::text FROM projects_test_owners WHERE domain_id=$1", [rejectedData]);
  assert.equal(unchanged.rows[0]?.epoch, "1");
  results.push({ name: "reopen-fails-closed-for-missing-corrupt-incompatible-data", epochUnchanged: true });
  await writeFile(join(root, "results.json"), JSON.stringify({ results, postgres: cluster.versions, fixtureSourceSha256: fixtureIdentity.sha256 }, null, 2) + "\n", { mode: 0o600 });
} finally {
  for (const owner of started) {
    if (owner.running()) owner.child.kill("SIGKILL");
    try { await observed(owner.exited); } catch (cause) { cleanupErrors.push(String(cause)); }
    if (!await processGone(owner.pid)) cleanupErrors.push(`owner ${owner.pid} remains`);
  }
  try { await witness.end(); } catch (cause) { cleanupErrors.push(String(cause)); }
  try { await proxy.close(); } catch (cause) { cleanupErrors.push(String(cause)); }
  try { await cluster.close(); } catch (cause) { cleanupErrors.push(String(cause)); }
  const postgresGone = await processGone(cluster.pid);
  if (!postgresGone) cleanupErrors.push("private PostgreSQL remains");
  await writeFile(join(root, "cleanup.json"), JSON.stringify({ ownerPids: started.map(owner => owner.pid),
    postgresPid: cluster.pid, postgresGone, cleanupErrors }, null, 2) + "\n", { mode: 0o600 });
  assert.deepEqual(cleanupErrors, []);
}

function requireCommit(observation: Record<string, unknown>, expectedReceipt: unknown) {
  if (observation.status !== "known" || observation.disposition !== "completed") {
    throw new Error("Unproven original publication");
  }
  assert.deepEqual(observation.receipt, expectedReceipt);
}
