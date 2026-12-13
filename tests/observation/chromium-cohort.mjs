// Explicit TEST qualification over unchanged archive bytes; no network install or M3 promotion.
// Run with Node 24/26 and one JSON input: chromiumExecutable, expectedBrowserVersion,
// outputDirectory (new absolute path), source commit, archives { core, assembly, resources, observation },
// each archive { path, sha256, integrity }.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, open, readFile, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { bounded, connectCDP } from "../qualification/support/m3-cdp.mjs";
import { readPackageArchive } from "../qualification/support/package-archive.mjs";
import { routeHandler } from "../qualification/m3-chromium-consumer.mjs";
import { expectedPortableCohort } from "./portable-cohort-expected.mjs";

const digest = (bytes, encoding = "hex") => createHash("sha256").update(bytes).digest(encoding);
const json = value => JSON.stringify(value, null, 2) + "\n";
const names = ["core", "assembly", "resources", "observation"];
export async function material(input) {
  const routes = new Map(), imports = {}, archives = {};
  assert.deepEqual(Object.keys(input.archives).sort(), [...names].sort());
  for (const name of names) {
    const { path, sha256, integrity } = input.archives[name];
    assert.ok(isAbsolute(path));
    const archive = readPackageArchive(await readFile(path), { sha256, integrity });
    const manifest = JSON.parse(archive.files.get("package.json").toString("utf8"));
    assert.equal(manifest.name, `@get-modular/${name}`);
    const entries = name === "observation" ? [".", "./testing"] : ["."];
    assert.deepEqual(Object.keys(manifest.exports).sort(), entries.sort());
    for (const entry of entries) {
      const target = manifest.exports[entry];
      assert.equal(target.import.default, target.default);
      assert.match(target.default, /^\.\/dist\/[A-Za-z0-9_-]+\.js$/u);
      assert.ok(archive.files.has(target.default.slice(2)));
      imports[manifest.name + (entry === "." ? "" : entry.slice(1))] = `/archive/${name}/${target.default.slice(2)}`;
    }
    for (const [file, bytes] of archive.files) {
      if (file.startsWith("dist/") && file.endsWith(".js")) {
        routes.set(`/archive/${name}/${file}`, { bytes, type: "text/javascript" });
      }
    }
    archives[name] = { path, version: manifest.version, sha256, integrity };
  }
  assert.equal(archives.core.version, archives.assembly.version);
  const fixture = await readFile(new URL("./portable-cohort.mjs", import.meta.url));
  routes.set("/fixture.mjs", { type: "text/javascript", bytes: fixture });
  const map = JSON.stringify({ imports });
  const html = `<!doctype html><meta charset="utf-8"><script type="importmap">${map}</script>`;
  const serve = routeHandler(routes);
  const server = createServer((request, response) => {
    if (request.url === "/index.html" && request.method === "GET" && request.headers.host === `127.0.0.1:${request.socket.localPort}`) {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
        "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp",
        "Content-Security-Policy": `default-src 'none'; script-src 'self' 'sha256-${digest(map, "base64")}'; connect-src 'self'; base-uri 'none'` });
      response.end(html);
    } else { serve(request, response); }
  });
  const expectedSha256 = digest(await readFile(new URL("./portable-cohort-expected.mjs", import.meta.url)));
  return { server, archives, fixtureSha256: digest(fixture), expectedSha256 };
}

// Like the M3 native driver, check the whole owned POSIX group, not just its leader.
// This attests normal teardown only; an external invocation supervisor owns abrupt termination.
export async function waitForOwnedGroupExit(pid) {
  assert.ok(Number.isSafeInteger(pid) && pid > 0, "expected an owned process group");
  const deadline = performance.now() + 5000;
  for (;;) {
    try { process.kill(-pid, 0); }
    catch (cause) { if (cause.code === "ESRCH") return; throw cause; }
    assert.ok(performance.now() < deadline, "owned native process group teardown timed out");
    await delay(Math.min(50, Math.max(1, deadline - performance.now())));
  }
}

async function run(input) {
  assert.equal(process.platform, "linux", "selected native TEST profile is Linux");
  assert.ok(process.getuid() > 0, "use a non-root sandboxed Chromium runner");
  assert.ok(isAbsolute(input.chromiumExecutable) && isAbsolute(input.outputDirectory));
  assert.match(input.source, /^[a-f0-9]{40}$/u);
  assert.match(input.expectedBrowserVersion, /^(?:HeadlessChrome|Chrome)\/\d+\.\d+\.\d+\.\d+$/u);
  const out = input.outputDirectory;
  await mkdir(out); // exclusive, never consume an earlier profile or result
  const { server, archives, fixtureSha256, expectedSha256 } = await material(input);
  const executable = await realpath(input.chromiumExecutable);
  const profile = join(out, "profile");
  const env = { HOME: join(out, "home"), TMPDIR: join(out, "tmp"), LANG: "C.UTF-8", PATH: "/usr/bin:/bin" };
  await mkdir(env.HOME); await mkdir(env.TMPDIR);
  let child, exited, cdp, version, observed, log;
  try {
    await bounded(new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); }), 5000, "HTTP startup");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const args = ["--headless=new", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
      `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
      "--disable-component-update", "--disable-sync", "--disable-extensions", "--no-proxy-server",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "about:blank"];
    await writeFile(join(out, "launch.json"), json({ source: input.source, executable, args, origin, archives, fixtureSha256, expectedSha256 }), { flag: "wx" });
    log = await open(join(out, "chromium.log"), "wx");
    child = spawn(executable, args, { detached: true, env, cwd: out, stdio: ["ignore", log.fd, log.fd] });
    exited = new Promise((resolve, reject) => { child.once("error", reject); child.once("exit", (code, signal) => resolve({ code, signal })); });
    void exited.catch(() => {});
    let endpoint;
    const deadline = Date.now() + 30000;
    while (endpoint === undefined && Date.now() < deadline) {
      assert.equal(child.exitCode, null, "Chromium exited during startup");
      try {
        const [port, socket] = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).trim().split("\n");
        endpoint = `ws://127.0.0.1:${port}${socket}`;
      } catch (cause) {
        if (cause.code !== "ENOENT") { throw cause; }
        await Promise.race([delay(100), exited.then(() => { throw new Error("Chromium exited"); })]);
      }
    }
    assert.ok(endpoint, "Chromium startup timeout");
    cdp = await connectCDP(endpoint);
    version = await cdp.call("Browser.getVersion");
    await writeFile(join(out, "browser-version.json"), json(version), { flag: "wx" });
    assert.equal(version.product, input.expectedBrowserVersion);
    const { targetId } = await cdp.call("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.call("Target.attachToTarget", { targetId, flatten: true });
    await cdp.call("Page.enable", {}, sessionId);
    const loaded = cdp.event("Page.loadEventFired", sessionId);
    const navigation = await cdp.call("Page.navigate", { url: `${origin}/index.html` }, sessionId);
    await writeFile(join(out, "navigation.json"), json(navigation), { flag: "wx" });
    assert.equal(navigation.errorText, undefined);
    await loaded;
    const evaluated = await cdp.call("Runtime.evaluate", { expression: `import('/fixture.mjs').then(async m => ({
      secureContext: isSecureContext, isolated: crossOriginIsolated, nodeAbsent: typeof process === 'undefined',
      observations: await m.observePortableCohort()
    }))`, awaitPromise: true, returnByValue: true }, sessionId, 30000);
    assert.equal(evaluated.exceptionDetails, undefined, JSON.stringify(evaluated.exceptionDetails));
    observed = evaluated.result.value;
    await writeFile(join(out, "observed.json"), json({ version, observed }), { flag: "wx" });
    assert.deepEqual(observed, { secureContext: true, isolated: true, nodeAbsent: true, observations: expectedPortableCohort(false) });
  } finally {
    cdp?.close();
    try {
      if (child?.pid) {
        // Only the detached process group created above is owned by this test.
        const kill = signal => {
          try { process.kill(-child.pid, signal); } catch (cause) { if (cause.code !== "ESRCH") { throw cause; } }
        };
        kill("SIGTERM");
        try { await bounded(exited, 5000, "Chromium cleanup"); }
        catch { kill("SIGKILL"); await bounded(exited, 5000, "Chromium kill"); }
        kill("SIGKILL");
        await waitForOwnedGroupExit(child.pid);
      }
    } finally {
      try {
        server.closeAllConnections();
        await bounded(new Promise((resolve, reject) => server.close(error =>
          error && error.code !== "ERR_SERVER_NOT_RUNNING" ? reject(error) : resolve())), 5000, "HTTP cleanup");
      } finally { await log?.close(); }
    }
  }
  for (const archive of Object.values(archives)) {
    assert.equal(digest(await readFile(archive.path)), archive.sha256, "archive changed during execution");
  }
  // Publish a result only after actual process and server teardown.
  const result = { status: "passed", claim: "not-claimed", source: input.source, archives, fixtureSha256, expectedSha256, version, observed,
    teardown: { ownedProcessGroupGone: true, serverClosed: true } };
  await writeFile(join(out, "result.json"), json(result), { flag: "wx" });
  console.log(json(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.equal(process.argv.length, 3, "supply one absolute JSON input file");
  assert.ok(isAbsolute(process.argv[2]));
  await run(JSON.parse(await readFile(process.argv[2], "utf8")));
}
