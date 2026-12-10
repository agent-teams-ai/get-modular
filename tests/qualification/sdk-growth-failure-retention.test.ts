import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { retainSdkGrowthFailure } from "./sdk-growth-failure-retention.ts";
import { assertLegacyProvenanceRefusal } from "./sdk-growth-synthetic-predecessor.ts";

const execute = promisify(execFile);
const sha = "8fc8242049442a6c8838146b92dc1cb029ff8280";
const secret = "SYNTHETIC-SECRET-never-retain";
const report = { reportSchemaVersion: 1, capabilities: [{ capabilityId: "package.public-api-compatibility",
  outcome: "failed", problem: { code: "UNEXPECTED_PROCESS_FAILURE", retryable: false, message: secret },
  evidence: { grant: secret }, diagnostics: [secret] }], env: secret };
function launchReport(message: string) {
  return { ...report, foundationVersion: "4.2.5", coverage: "selected", outcome: "failed", capabilities: [{
    ...report.capabilities[0], capabilityId: "package.public-api-compatibility", capabilityConfigSchemaVersion: 2,
    outcome: "failed", problem: { code: "UNEXPECTED_PROCESS_FAILURE", retryable: false,
      phase: "public-api-compatibility-execution", message },
  }] };
}
// HISTORICAL parser-compatibility input only: exact captured Foundation 1.7.2 bytes,
// kept immutable. It is neither the current producer's CLI output nor evidence of the
// old Windows failure; the retained producer metadata below is the current pin.
// SHA-256: 2b45524ae510077d7f76a7ce600d12b276af7286dc0f699e874ec9bf77f1921e.
const publishedReport = `{
  "reportSchemaVersion": 1,
  "foundationVersion": "1.7.2",
  "coverage": "selected",
  "outcome": "failed",
  "summary": {
    "errors": 0,
    "warnings": 0,
    "infos": 0
  },
  "capabilities": [
    {
      "capabilityId": "package.public-api-compatibility",
      "capabilityConfigSchemaVersion": 2,
      "diagnostics": [],
      "outcome": "failed",
      "problem": {
        "code": "UNEXPECTED_PROCESS_FAILURE",
        "message": "An unexpected process failure occurred.",
        "phase": "public-api-compatibility-execution",
        "retryable": false
      },
      "summary": {
        "errors": 0,
        "warnings": 0,
        "infos": 0
      }
    }
  ]
}
`;
// HISTORICAL exact stdout of the published, SRI-verified Foundation 1.7.4 public CLI as captured
// by the owner (exit 3, signal null, installed 1.7.4; valid admission fixture, then a
// job-owned empty-PATH Git lookup fault; cleanup passed). Data only, not current CLI output.
// 674 bytes, SHA-256: 9786d7eff27418851608a667b1b3b2600956deefe6e762af497c041e7a1c5a27.
const historical174Report = `{
  "reportSchemaVersion": 1,
  "foundationVersion": "1.7.4",
  "coverage": "selected",
  "outcome": "failed",
  "summary": {
    "errors": 0,
    "warnings": 0,
    "infos": 0
  },
  "capabilities": [
    {
      "capabilityId": "package.public-api-compatibility",
      "capabilityConfigSchemaVersion": 2,
      "diagnostics": [],
      "outcome": "failed",
      "problem": {
        "code": "UNEXPECTED_PROCESS_FAILURE",
        "message": "The process could not be started.",
        "phase": "public-api-compatibility-execution",
        "retryable": false
      },
      "summary": {
        "errors": 0,
        "warnings": 0,
        "infos": 0
      }
    }
  ]
}
`;
async function fixture(run: (directory: string) => Promise<void>, parent = tmpdir()) {
  const directory = await realpath(await mkdtemp(join(parent, "sdk-retention-TEST-")));
  try {
    await writeFile(join(directory, "package.json"), '{"type":"module"}\n');
    await run(directory);
  } finally { await rm(directory, { recursive: true, force: true }); }
}
const destination = (directory: string) => ({ directory, artifact: join(directory, "sdk-growth-failure.json"),
  checkoutSha: sha, producerVersion: "4.2.5" });
const bytes = (directory: string) => readFile(destination(directory).artifact, "utf8");
async function materializeDriver(directory: string, name: "alias-rejection.ts" | "retention.ts"): Promise<string> {
  const support = [
    ["../../architecture/checks/node-version.mjs", "architecture/checks/node-version.mjs"],
    ["./sdk-growth-failure-retention.ts", "tests/qualification/sdk-growth-failure-retention.ts"],
    [`./fixtures/sdk-growth-retention/${name}`, `tests/qualification/fixtures/sdk-growth-retention/${name}`],
  ] as const;
  for (const [source, path] of support) {
    const target = join(directory, path);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(new URL(source, import.meta.url), target);
  }
  return join(directory, "tests/qualification/fixtures/sdk-growth-retention", name);
}
async function invocation(directory: string, stdout: string, exit: number): Promise<unknown> {
  await writeFile(join(directory, "command.mjs"),
    `process.stdout.write(${JSON.stringify(stdout)}); process.stderr.write(${JSON.stringify(secret)}); process.exit(${exit});`);
  try { return await execute(process.execPath, [join(directory, "command.mjs")]); }
  catch (error) { return error; }
}

// Regression: cleanup used to erase the only report after the real child exit 3.
test("historical 1.7.2 and 1.7.4 reports retain exact selected bytes under the current producer pin before fixture removal; no message admission", async () => {
  for (const [stdout, message] of [
    [publishedReport, "An unexpected process failure occurred."],
    [historical174Report, "The process could not be started."],
  ] as const) {
    await fixture(async directory => {
      const invocationRoot = join(directory, "fixture");
      await mkdir(invocationRoot);
      const result = await invocation(invocationRoot, stdout, 3);
      await retainSdkGrowthFailure(result, destination(directory));
      await rm(invocationRoot, { recursive: true, force: true });
      const retained = await bytes(directory);
      assert.equal(retained, JSON.stringify({ checkoutSha: sha, nodeVersion: process.version,
        capabilityId: "package.public-api-compatibility", producer: {
          package: "@agent-teams/engineering-foundation", version: "4.2.5",
          integrity: "sha512-uWzNwvVOwEZS89h9RfvdeBV+di0T4uCS+I2q7BD11nRr4woApK3563xUIRfgTrYNgW+zaguZuHGqcOLkEfFxHw==",
        }, exit: 3, transportStatus: "exit", messageOmission: "producer-safety-not-admitted",
        reportStatus: "selected", publicCapability: { outcome: "failed", code: "UNEXPECTED_PROCESS_FAILURE", retryable: false },
      }) + "\n");
      assert(!retained.includes(message));
    });
  }
});

// Synthetic privacy cases, not evidence that published EF 4.2.5 emits #534's
// statuses. The separate Windows control exercises actual producer emission.
test("only whole finite launch messages survive as passive evidence and keep the failure outcome", async () => {
  const messages = [
    "An unexpected process failure occurred.",
    "The process could not be started.",
    "The process could not be started. [windows-launch=ENOENT;wrapper-phase=managed-command]",
    ...["invalid-input", "native-acquisition-failed", "command-rejected", "marker-invalid",
      "marker-read-failed", "wrapper-exited-unconfirmed", "confirmation-timed-out"].map(status =>
      `The process could not be started. [windows-launch=unknown;wrapper-phase=unreported;launch-status=${status}]`),
  ];
  for (const message of messages) {
    await fixture(async directory => {
      await retainSdkGrowthFailure({ code: 3, stdout: JSON.stringify(launchReport(message)) }, destination(directory));
      const retained = JSON.parse(await bytes(directory));
      assert.equal(retained.exit, 3);
      assert.deepEqual(retained.publicCapability, {
        outcome: "failed", code: "UNEXPECTED_PROCESS_FAILURE", retryable: false, message,
      });
      assert.equal(retained.messageOmission, undefined);
      assert.equal(retained.publicCapability.launchStatus, undefined);
      assert(!(await bytes(directory)).includes(secret));
    });
  }
});

test("finite launch retention rejects unknown spelling extra text and mismatched producer envelopes", async () => {
  const safe = "The process could not be started. [windows-launch=ENOENT;wrapper-phase=managed-command;launch-status=command-rejected]";
  const sources = [
    ...[secret, `${secret}${safe}`, `${safe}${secret}`, `${safe}\n`,
      safe.replace("ENOENT", "FOREIGN"), safe.replace("managed-command", "foreign-phase"),
      safe.replace("command-rejected", "foreign-status"), safe.replace("ENOENT", "enoent")].map(launchReport),
    ...[undefined, "1.7.4", "3.0.0", "4.2.4", "9.0.0"].map(foundationVersion => ({ ...launchReport(safe), foundationVersion })),
    { ...launchReport(safe), coverage: "full" },
    { ...launchReport(safe), outcome: "passed" },
  ];
  for (const field of ["phase", "code", "retryable", "capabilityConfigSchemaVersion", "outcome"]) {
    const source = launchReport(safe), row = source.capabilities[0]!;
    if (field === "phase") row.problem.phase = "foreign-phase";
    if (field === "code") row.problem.code = "UNEXPECTED_FAILURE";
    if (field === "retryable") row.problem.retryable = true;
    if (field === "capabilityConfigSchemaVersion") row.capabilityConfigSchemaVersion = 1;
    if (field === "outcome") row.outcome = "passed";
    sources.push(source);
  }
  for (const source of sources) {
    await fixture(async directory => {
      await retainSdkGrowthFailure({ code: 3, stdout: JSON.stringify(source) }, destination(directory));
      const retained = JSON.parse(await bytes(directory));
      assert.equal(retained.publicCapability?.message, undefined);
      assert.equal(retained.messageOmission, "producer-safety-not-admitted");
      assert(!(await bytes(directory)).includes(secret));
    });
  }
  await fixture(async directory => {
    let calls = 0;
    await retainSdkGrowthFailure({ code: 3, get stdout() { calls++; throw new Error(secret); } }, destination(directory));
    assert.equal(calls, 0);
    assert.equal(JSON.parse(await bytes(directory)).reportStatus, "missing");
  });
});
// Regression: retaining every captured report would create artifacts for expected exit 2.
test("expected invocation and disabled destination leave no artifact", async () => {
  await fixture(async directory => {
    await retainSdkGrowthFailure(await invocation(directory, JSON.stringify(report), 2), destination(directory));
    await retainSdkGrowthFailure({ code: 3, stdout: JSON.stringify(report) }, { ...destination(directory), artifact: undefined });
    await assert.rejects(bytes(directory), { code: "ENOENT" });
  });
});
// Regression: raw stdout, unknown codes, fields or huge arrays could leak arbitrary text.
test("malformed, oversized, spoofed and unknown-field reports remain bounded", async () => {
  const spoofed = structuredClone(report);
  spoofed.capabilities[0]!.problem.code = secret;
  spoofed.capabilities[0]!.outcome = secret;
  for (const [stdout, status] of [[secret, "malformed"], [secret.repeat(2000), "oversized"],
    ["", "missing"], [JSON.stringify({ ...report, capabilities: Array(2000).fill(secret) }), "oversized"],
    [JSON.stringify({ ...report, capabilities: [report.capabilities[0], report.capabilities[0]] }), "malformed"],
    [JSON.stringify({ ...report, capabilities: [{ ...report.capabilities[0], problem: { code: secret, retryable: secret } }] }), "malformed"],
    [JSON.stringify({ ...report, reportSchemaVersion: 2 }), "malformed"], [JSON.stringify(spoofed), "selected"]] as const) {
    await fixture(async directory => {
      await retainSdkGrowthFailure(await invocation(directory, stdout, 3), destination(directory));
      const retained = await bytes(directory);
      assert.equal(JSON.parse(retained).reportStatus, status);
      assert(!retained.includes(secret));
      assert(Buffer.byteLength(retained) <= 32 * 1024);
      if (status === "selected") assert.deepEqual(JSON.parse(retained).publicCapability, { retryable: false });
      else assert.equal(JSON.parse(retained).publicCapability, undefined);
    });
  }
});
// Regression: a legacy schemaVersion cannot supply or override the canonical version.
test("missing, wrong and spoofed report versions reject without selecting public fields", async t => {
  for (const [name, version] of [
    ["missing canonical version", {}],
    ["legacy schemaVersion 1 only", { schemaVersion: 1 }],
    ["canonical version 2", { reportSchemaVersion: 2 }],
    ["legacy version 1 cannot override canonical version 2", { schemaVersion: 1, reportSchemaVersion: 2 }],
    ["string canonical version", { reportSchemaVersion: "1" }],
  ] as const) {
    await t.test(name, async () => fixture(async directory => {
      await retainSdkGrowthFailure({ code: 3, stdout: JSON.stringify({ ...version, capabilities: report.capabilities }) },
        destination(directory));
      const retained = await bytes(directory);
      assert.equal(JSON.parse(retained).reportStatus, "malformed");
      assert.equal(JSON.parse(retained).publicCapability, undefined);
      assert.equal(JSON.parse(retained).exit, 3);
      assert.equal(JSON.parse(retained).messageOmission, "producer-safety-not-admitted");
      assert(!retained.includes(secret));
      assert(Buffer.byteLength(retained) <= 32 * 1024);
    }));
  }
});
// Regression: inferring a numeric exit or a timeout, or reading stdout getters, fabricates facts.
test("metadata fallbacks never fabricate exits or execute observation getters", async () => {
  await fixture(async directory => {
    for (const [source, options, status] of [
      ["setInterval(() => {}, 1000)", { timeout: 100 }, "signal"],
      ['process.kill(process.pid, "SIGTERM")', {}, process.platform === "win32" ? "exit" : "signal"],
      ['process.stdout.write("x".repeat(4096)); setInterval(() => {}, 1000)', { maxBuffer: 8 }, "buffer-limit"],
    ] as const) {
      await writeFile(join(directory, "transport.mjs"), source);
      let observed: unknown;
      try { observed = await execute(process.execPath, [join(directory, "transport.mjs")], options); }
      catch (error) { observed = error; }
      await retainSdkGrowthFailure(observed, destination(directory));
      const retained = JSON.parse(await bytes(directory));
      assert.equal(retained.transportStatus, status);
      assert.equal(retained.exit, status === "exit" ? 1 : undefined);
      assert.equal(retained.publicCapability, undefined);
      await rm(destination(directory).artifact);
    }
  });
  for (const [result, status] of [[{ killed: true, signal: "SIGTERM" }, "signal"],
    [{ signal: "SIGTERM" }, "signal"], [{ code: "ENOENT" }, "unavailable"], [{ code: NaN }, "unavailable"]] as const) {
    await fixture(async directory => {
      let calls = 0;
      const observed = { ...result, get stdout() { calls++; throw new Error(secret); } };
      await retainSdkGrowthFailure(observed, destination(directory));
      const retained = JSON.parse(await bytes(directory));
      assert.equal(retained.transportStatus, status);
      assert.equal(retained.exit, undefined);
      assert.equal(calls, 0);
      await rm(destination(directory).artifact);
      await retainSdkGrowthFailure({ ...result, stdout: JSON.stringify(report) }, destination(directory));
      assert.equal(JSON.parse(await bytes(directory)).publicCapability, undefined);
    });
  }
});
// Regression: killed records a termination request, never its cause; specific observations survive.
test("killed metadata preserves observed signal and numeric exits without timeout inference", async t => {
  for (const [name, result, status, exit] of [
    ["killed alone", { killed: true }, "killed", undefined],
    ["killed with empty signal", { killed: true, signal: "" }, "killed", undefined],
    ["killed with signal", { killed: true, signal: "SIGTERM" }, "signal", undefined],
    ["killed with numeric code", { killed: true, code: 3 }, "exit", 3],
    ["killed with numeric status", { killed: true, status: 9 }, "exit", 9],
    ["killed with signal and numeric code", { killed: true, code: 3, signal: "SIGTERM" }, "signal", 3],
    ["buffer limit precedes killed and signal", { killed: true, code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER", signal: "SIGTERM" }, "buffer-limit", undefined],
  ] as const) {
    await t.test(name, async () => fixture(async directory => {
      let calls = 0;
      await retainSdkGrowthFailure({ ...result, get stdout() { calls++; throw new Error(); } }, destination(directory));
      const retained = JSON.parse(await bytes(directory));
      assert.equal(retained.transportStatus, status);
      assert.equal(retained.exit, exit);
      assert.equal(retained.publicCapability, undefined);
      assert.equal(calls, 0);
      await rm(destination(directory).artifact);
      await retainSdkGrowthFailure({ ...result, stdout: JSON.stringify(report) }, destination(directory));
      const selected = JSON.parse(await bytes(directory));
      assert.equal(selected.transportStatus, status);
      assert.equal(selected.exit, exit);
      assert.equal(selected.reportStatus, status === "exit" ? "selected" : "unavailable");
      assert.deepEqual(selected.publicCapability, status === "exit"
        ? { outcome: "failed", code: "UNEXPECTED_PROCESS_FAILURE", retryable: false } : undefined);
      assert(!(await bytes(directory)).includes(secret));
    }));
  }
});

// A junction exercises the same directory alias on Windows without a file-symlink privilege waiver.
async function directoryAlias(directory: string): Promise<{ alias: string } | { prohibited: string }> {
  const alias = join(directory, "alias");
  try { await symlink(directory, alias, process.platform === "win32" ? "junction" : "dir"); }
  catch (error) {
    if (error instanceof Error && "code" in error
      && ["EPERM", "EACCES", "ENOSYS", "ENOTSUP", "EOPNOTSUPP"].includes(String(error.code))) {
      return { prohibited: String(error.code) };
    }
    throw error;
  }
  return { alias };
}
test("fixtures canonicalize an aliased temporary root before successful retention", async t => {
  await fixture(async directory => {
    const created = await directoryAlias(directory);
    if ("prohibited" in created) { t.skip(`directory alias creation prohibited: ${created.prohibited}; alias IO not exercised`); return; }
    const { alias } = created;
    await fixture(async canonical => {
      await retainSdkGrowthFailure(await invocation(canonical, JSON.stringify(report), 3), destination(canonical));
      assert.equal(JSON.parse(await bytes(canonical)).reportStatus, "selected");
      assert.equal(canonical, await realpath(canonical));
      assert(!canonical.startsWith(alias));
    }, alias);
  });
});
test("aliased directories are rejected without creating an artifact in the canonical directory", async t => {
  await fixture(async directory => {
    const created = await directoryAlias(directory);
    if ("prohibited" in created) { t.skip(`directory alias creation prohibited: ${created.prohibited}; alias IO not exercised`); return; }
    const { alias } = created;
    assert.equal(await realpath(alias), directory);
    const driver = await materializeDriver(directory, "alias-rejection.ts");
    const target = destination(alias);
    const captured = await execute(process.execPath,
      [driver, target.directory, target.artifact, target.checkoutSha, target.producerVersion]);
    assert.equal(captured.stderr, "sdk-growth-retention-failed\n");
    assert.equal(captured.stdout, "");
    await assert.rejects(bytes(directory), { code: "ENOENT" });
    await retainSdkGrowthFailure({ code: 3 }, destination(directory));
    assert.equal(JSON.parse(await bytes(directory)).exit, 3);
  });
});
// Regression: overwrite, link following, escaping the directory or IO rejection could replace the primary failure.
test("exclusive creation and invalid destinations preserve the primary assertion object", async () => {
  for (const mode of ["collision", "symlink", "missing-directory", "outside", "bad-sha", "wrong-producer"] as const) {
    await fixture(async directory => {
      const target = destination(directory);
      const sentinel = join(directory, "sentinel.json");
      await writeFile(sentinel, "untouched");
      if (mode === "collision") await writeFile(target.artifact, "untouched");
      if (mode === "symlink") await symlink(sentinel, target.artifact);
      if (mode === "missing-directory") target.directory = join(directory, "absent");
      if (mode === "outside") target.artifact = join(directory, "..", "sdk-growth-failure.json");
      if (mode === "bad-sha") target.checkoutSha = secret;
      if (mode === "wrong-producer") target.producerVersion = "9.0.0";
      const result = await invocation(directory, JSON.stringify(report), 3);
      let primary: unknown;
      try { assert.equal(3, 2); } catch (error) { primary = error; }
      await assert.rejects(async () => { await retainSdkGrowthFailure(result, target); throw primary; },
        error => error === primary);
      const driver = await materializeDriver(directory, "retention.ts");
      const captured = await execute(process.execPath,
        [driver, target.directory, target.artifact, target.checkoutSha, target.producerVersion, JSON.stringify(report)]);
      assert.equal(captured.stderr, "sdk-growth-retention-failed\n");
      assert.equal(captured.stdout, "");
      assert.equal(await readFile(sentinel, "utf8"), "untouched");
      if (mode === "collision" || mode === "symlink") assert.equal(await bytes(directory), "untouched");
      else await assert.rejects(bytes(directory), { code: "ENOENT" });
    });
  }
});

// Regression: the legacy refusal control must retain bounded evidence when its
// structured report differs from the expected refusal, then preserve the failure.
test("legacy refusal assertion failure is retained before the original assertion is rethrown", async () => {
  await fixture(async directory => {
    const root = join(directory, "fixture");
    await mkdir(root);
    const cli = join(root, "unexpected-report.mjs");
    const expectedReport = {
      reportSchemaVersion: 1,
      foundationVersion: "4.2.5",
      coverage: "selected",
      outcome: "failed",
      summary: { errors: 0, warnings: 0, infos: 0 },
      capabilities: [{
        capabilityId: "package.public-api-compatibility",
        capabilityConfigSchemaVersion: 2,
        diagnostics: [],
        outcome: "failed",
        problem: {
          code: "UNEXPECTED_PROCESS_FAILURE",
          message: "The process could not be started.",
          phase: "public-api-compatibility-execution",
          retryable: false,
        },
        summary: { errors: 0, warnings: 0, infos: 0 },
      }],
    };
    await writeFile(cli,
      `process.stdout.write(${JSON.stringify(JSON.stringify(expectedReport))}); process.exitCode = 3;\n`);
    const checkoutRoot = resolve(import.meta.dirname, "../..");
    const { stdout: checkoutSha } = await execute("git", ["rev-parse", "HEAD"], { cwd: checkoutRoot });
    const artifact = join(directory, "sdk-growth-failure.json");
    const keys = ["SDK_GROWTH_FAILURE_ARTIFACT", "SDK_GROWTH_CHECKOUT_SHA", "RUNNER_TEMP"] as const;
    const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
    process.env.SDK_GROWTH_FAILURE_ARTIFACT = artifact;
    process.env.SDK_GROWTH_CHECKOUT_SHA = checkoutSha.trim();
    process.env.RUNNER_TEMP = directory;
    try {
      await assert.rejects(
        assertLegacyProvenanceRefusal(root, cli, "4.2.5", checkoutRoot),
        /deepStrictEqual|Expected values to be strictly deep-equal/u,
      );
      const retained = JSON.parse(await readFile(artifact, "utf8"));
      assert.deepEqual(retained.publicCapability, {
        outcome: "failed",
        code: "UNEXPECTED_PROCESS_FAILURE",
        retryable: false,
        message: "The process could not be started.",
      });
      assert.equal(retained.checkoutSha, checkoutSha.trim());
      assert.equal(retained.exit, 3);
      assert.equal(retained.messageOmission, undefined);
      assert.equal(JSON.stringify(retained).includes("The process could not be started."), true);
    } finally {
      for (const key of keys) {
        const value = previous[key];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
