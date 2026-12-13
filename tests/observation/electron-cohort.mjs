// Diagnostic only: the identical archived cohort in Electron main and sandboxed renderer.
// Requires the selected native Electron distribution and its working platform sandbox.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, open, readFile, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { bounded } from "../qualification/support/m3-cdp.mjs";
import { readPackageArchive } from "../qualification/support/package-archive.mjs";
import { resolveNpmCli } from "../qualification/support/npm-cli.mjs";
import { material, waitForOwnedGroupExit } from "./chromium-cohort.mjs";
import { expectedPortableCohort } from "./portable-cohort-expected.mjs";

const json = value => JSON.stringify(value, null, 2) + "\n";
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const preload = `
const { contextBridge } = require('electron');
contextBridge.exposeInMainWorld('nativeIdentity', { type: process.type, sandboxed: process.sandboxed,
  contextIsolated: process.contextIsolated, versions: { ...process.versions },
  os: process.platform, arch: process.arch, pid: process.pid });
`;
const main = `
import assert from 'node:assert/strict';
import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { observePortableCohort } from './portable-cohort.mjs';
const config = JSON.parse(readFileSync(new URL('./config.json', import.meta.url), 'utf8'));
const save = (name, value) => writeFileSync(join(config.out, name), JSON.stringify(value), { flag: 'wx' });
assert.equal(app.isReady(), false);
app.setPath('userData', config.userData);
app.setPath('sessionData', config.sessionData);
app.enableSandbox();
app.commandLine.appendSwitch('disable-background-networking');
async function execute() {
  let window;
  const watchdog = setTimeout(() => app.exit(1), 60000);
  try {
    assert.equal(process.type, 'browser');
    assert.equal(process.versions.electron, config.expectedElectronVersion);
    await app.whenReady();
    const roots = {};
    for (const name of ['core', 'assembly', 'resources', 'observation']) {
      roots[name] = import.meta.resolve('@get-modular/' + name);
      assert.equal(roots[name], new URL('./node_modules/@get-modular/' + name + '/dist/index.js', import.meta.url).href);
    }
    roots.testing = import.meta.resolve('@get-modular/observation/testing');
    assert.equal(roots.testing, new URL('./node_modules/@get-modular/observation/dist/testing.js', import.meta.url).href);
    const main = { type: process.type, pid: process.pid, os: process.platform, arch: process.arch,
      versions: { ...process.versions }, roots,
      observations: await observePortableCohort() };
    save('main.json', main);
    window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, nodeIntegration: false,
      contextIsolation: true, preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)) } });
    const preferences = window.webContents.getLastWebPreferences();
    assert.equal(preferences.sandbox, true);
    assert.equal(preferences.nodeIntegration, false);
    assert.equal(preferences.contextIsolation, true);
    window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    window.webContents.session.setPermissionCheckHandler(() => false);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    await window.loadURL(config.origin + '/index.html');
    const renderer = await window.webContents.executeJavaScript("import('/fixture.mjs').then(async m => ({ secureContext: isSecureContext, isolated: crossOriginIsolated, nodeAbsent: typeof process === 'undefined', requireAbsent: typeof require === 'undefined', identity: globalThis.nativeIdentity, observations: await m.observePortableCohort() }))");
    renderer.hostPid = window.webContents.getOSProcessId();
    assert.ok(renderer.hostPid > 0 && renderer.hostPid !== process.pid);
    renderer.preferences = { sandbox: preferences.sandbox, nodeIntegration: preferences.nodeIntegration, contextIsolation: preferences.contextIsolation };
    save('renderer.json', renderer);
    window.destroy();
    clearTimeout(watchdog);
    app.exit(0);
  } catch (cause) {
    save('failure.json', { error: String(cause?.stack ?? cause).slice(0, 16000) });
    window?.destroy();
    clearTimeout(watchdog);
    app.exit(1);
  }
}
void execute();
`;

async function verifyInstalled(application, archives) {
  for (const [name, row] of Object.entries(archives)) {
    const archive = readPackageArchive(await readFile(row.path), { sha256: row.sha256, integrity: row.integrity });
    const directory = join(application, "node_modules/@get-modular", name);
    assert.equal(await realpath(directory), directory);
    for (const [path, bytes] of archive.files) {
      assert.deepEqual(await readFile(join(directory, path)), bytes, `${name}/${path}`);
    }
  }
}

async function installConsumer(out, archives) {
  const application = join(out, "application");
  await mkdir(application);
  await writeFile(join(application, "package.json"), json({ name: "portable-electron-test", private: true, type: "module",
    main: "main.mjs", dependencies: Object.fromEntries(Object.entries(archives).map(([name, row]) => [`@get-modular/${name}`, `file:${row.path}`])) }));
  const npm = await resolveNpmCli();
  const result = spawnSync(process.execPath, [npm, "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--package-lock=false"], {
    cwd: application, env: { ...process.env, NODE_OPTIONS: "", npm_config_cache: join(out, "npm-cache"), npm_config_engine_strict: "true" },
    encoding: "utf8", timeout: 120000,
  });
  await writeFile(join(out, "install.log"), `${result.stdout ?? ""}\n${result.stderr ?? ""}`);
  assert.ifError(result.error); assert.equal(result.status, 0, result.stderr);
  await verifyInstalled(application, archives);
  await writeFile(join(application, "portable-cohort.mjs"), await readFile(new URL("./portable-cohort.mjs", import.meta.url)));
  await writeFile(join(application, "main.mjs"), main);
  await writeFile(join(application, "preload.cjs"), preload);
  return application;
}

async function run(input) {
  assert.ok(process.platform === "linux" || process.platform === "darwin", "selected native TEST hosts");
  assert.ok(process.getuid() > 0, "non-root Electron runner required");
  assert.ok(isAbsolute(input.electronExecutable) && isAbsolute(input.outputDirectory));
  assert.match(input.source, /^[a-f0-9]{40}$/u); assert.match(input.expectedElectronVersion, /^\d+\.\d+\.\d+$/u);
  await mkdir(input.outputDirectory);
  const out = await realpath(input.outputDirectory);
  const { server, archives, fixtureSha256, expectedSha256 } = await material(input);
  const executable = await realpath(input.electronExecutable);
  const executableSha256 = sha256(await readFile(executable));
  const application = await installConsumer(out, archives);
  const userData = join(out, "profile"), sessionData = join(out, "session");
  const env = { HOME: join(out, "home"), TMPDIR: join(out, "tmp"), LANG: "C.UTF-8", PATH: "/usr/bin:/bin" };
  for (const path of [userData, sessionData, env.HOME, env.TMPDIR]) await mkdir(path);
  let child, exited, log;
  try {
    await bounded(new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); }), 5000, "HTTP startup");
    const origin = `http://127.0.0.1:${server.address().port}`;
    await writeFile(join(application, "config.json"), json({ out, origin, userData, sessionData, expectedElectronVersion: input.expectedElectronVersion }));
    const command = process.platform === "linux" ? "/usr/bin/xvfb-run" : executable;
    const args = process.platform === "linux" ? ["-a", executable, application] : [application];
    await writeFile(join(out, "launch.json"), json({ source: input.source, executable, executableSha256,
      os: process.platform, arch: process.arch, command, args, archives, fixtureSha256, expectedSha256, origin }));
    log = await open(join(out, "electron.log"), "wx");
    child = spawn(command, args, { detached: true, cwd: application, env, stdio: ["ignore", log.fd, log.fd] });
    exited = new Promise((resolve, reject) => { child.once("error", reject); child.once("exit", (code, signal) => resolve({ code, signal })); });
    void exited.catch(() => {});
    assert.deepEqual(await bounded(exited, 75000, "Electron execution"), { code: 0, signal: null }, "inspect electron.log and failure.json");
  } finally {
    try {
      if (child?.pid) {
        // Use only the process group created for this invocation.
        const kill = signal => { try { process.kill(-child.pid, signal); } catch (cause) { if (cause.code !== "ESRCH") throw cause; } };
        kill("SIGTERM");
        try { await bounded(exited, 5000, "Electron cleanup"); }
        catch { kill("SIGKILL"); await bounded(exited, 5000, "Electron kill"); }
        kill("SIGKILL");
        await waitForOwnedGroupExit(child.pid);
      }
    } finally {
      try {
        server.closeAllConnections();
        await bounded(new Promise((resolve, reject) => server.close(error => error && error.code !== "ERR_SERVER_NOT_RUNNING" ? reject(error) : resolve())), 5000, "HTTP cleanup");
      } finally { await log?.close(); }
    }
  }
  const observed = { main: JSON.parse(await readFile(join(out, "main.json"), "utf8")), renderer: JSON.parse(await readFile(join(out, "renderer.json"), "utf8")) };
  assert.equal(observed.main.versions.electron, input.expectedElectronVersion);
  assert.equal(observed.main.type, "browser");
  assert.equal(observed.main.os, process.platform); assert.equal(observed.main.arch, process.arch);
  assert.ok(Number.isSafeInteger(observed.main.pid) && observed.main.pid > 0);
  assert.deepEqual(observed.main.observations, expectedPortableCohort(true));
  const renderer = observed.renderer;
  assert.equal(renderer.identity.type, "renderer"); assert.equal(renderer.identity.sandboxed, true);
  assert.equal(renderer.identity.contextIsolated, true); assert.equal(renderer.identity.versions.electron, input.expectedElectronVersion);
  assert.deepEqual(renderer.preferences, { sandbox: true, nodeIntegration: false, contextIsolation: true });
  for (const flag of ["secureContext", "isolated", "nodeAbsent", "requireAbsent"]) assert.equal(renderer[flag], true, flag);
  assert.notEqual(renderer.hostPid, observed.main.pid);
  assert.equal(renderer.identity.os, process.platform); assert.equal(renderer.identity.arch, process.arch);
  if (process.platform === "darwin") assert.equal(renderer.identity.pid, renderer.hostPid);
  assert.deepEqual(renderer.observations, expectedPortableCohort(false));
  await verifyInstalled(application, archives);
  assert.equal(sha256(await readFile(executable)), executableSha256);
  const result = { status: "passed", claim: "not-claimed", source: input.source, archives, fixtureSha256, expectedSha256, executableSha256, observed,
    teardown: { ownedProcessGroupGone: true, serverClosed: true } };
  await writeFile(join(out, "result.json"), json(result), { flag: "wx" }); console.log(json(result));
}
assert.equal(process.argv.length, 3, "supply one absolute JSON input file"); assert.ok(isAbsolute(process.argv[2]));
await run(JSON.parse(await readFile(process.argv[2], "utf8")));
