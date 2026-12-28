import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export interface PgConnection { readonly bin: string; readonly socket: string; readonly database: string; readonly user: string }
const environment = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("PG"))), PGCONNECT_TIMEOUT: "5", PGCLIENTENCODING: "UTF8", LC_ALL: "C" });
async function command(file: string, args: readonly string[], input?: string): Promise<string> {
  return await new Promise((resolve, reject) => {
    const child = execFile(file, args, { env: environment(), encoding: "utf8", maxBuffer: 1_048_576, timeout: 30000 }, (cause, stdout) => cause ? reject(cause) : resolve(stdout.trim()));
    child.stdin?.end(input);
  });
}
export async function sql(connection: PgConnection, text: string, variables: Readonly<Record<string, string>> = {}): Promise<string> {
  assert.ok(Object.keys(variables).every(name => /^[a-z][a-z0-9_]*$/i.test(name)));
  return await command(join(connection.bin, "psql"), ["--no-psqlrc", "--no-password", "--quiet", "--tuples-only", "--no-align", "--host", connection.socket, "--port", "5432", "--username", connection.user, "--dbname", connection.database, ...Object.entries(variables).flatMap(([name, value]) => ["--set", `${name}=${value}`]), "--set", "ON_ERROR_STOP=1"], text + "\n");
}
/** Same isolated PG19 engine/durability contract as the owning native fixture; no shared service. */
export async function startCluster(root: string) {
  const bin = process.env["PROJECTS_DURABLE_POSTGRES_BIN"] ?? join(root, "tools/pg19/bin"); const directory = join(root, "run/cluster");
  const data = join(directory, "data"); const socket = join(directory, "socket"); const logPath = join(directory, "server.log");
  const versions: Record<string, string> = {};
  for (const name of ["postgres", "psql", "initdb", "pg_ctl"]) { const value = await command(join(bin, name), ["--version"]); assert.match(value, /\(PostgreSQL\) 19\.0(?: |$)/); versions[name] = value; }
  await mkdir(socket, { recursive: true, mode: 0o700 });
  await command(join(bin, "initdb"), ["--pgdata", data, "--username", "lmu_owner", "--auth-local=trust", "--auth-host=reject", "--encoding=UTF8", "--no-locale"]);
  await appendFile(join(data, "postgresql.conf"), `\nlisten_addresses = ''\nunix_socket_directories = '${socket}'\nunix_socket_permissions = 0700\nfsync = on\nfull_page_writes = on\nsynchronous_commit = on\n`);
  let stopped = false;
  const connection: PgConnection = { bin, socket, database: "postgres", user: "lmu_owner" };
  const close = async () => {
    if (stopped) return;
    const state = spawnSync(join(bin, "pg_ctl"), ["status", "--pgdata", data], { env: environment(), encoding: "utf8" });
    assert.ok(state.status === 0 || state.status === 3, "Private PG custody status unavailable");
    if (state.status === 0) await command(join(bin, "pg_ctl"), ["stop", "--pgdata", data, "--mode=fast", "--wait", "--timeout=20"]);
    const after = spawnSync(join(bin, "pg_ctl"), ["status", "--pgdata", data], { env: environment(), encoding: "utf8" });
    assert.equal(after.status, 3, "Private PG still running after stop"); stopped = true;
  };
  try {
    await command(join(bin, "pg_ctl"), ["start", "--pgdata", data, "--log", logPath, "--wait", "--timeout=20"]);
    const settings = await sql(connection, "SELECT current_setting('fsync'), current_setting('full_page_writes'), current_setting('synchronous_commit'), current_setting('listen_addresses');");
    assert.equal(settings, "on|on|on|");
    assert.equal(await sql(connection, "SELECT current_setting('server_version_num');"), "190000");
    versions["server"] = await sql(connection, "SELECT version();");
    const pid = Number((await readFile(join(data, "postmaster.pid"), "utf8")).split("\n")[0]); assert.ok(pid > 0);
    return { connection, versions, data, socket, pid, close, log: () => readFile(logPath, "utf8") };
  } catch (cause) { await close(); throw cause; }
}
