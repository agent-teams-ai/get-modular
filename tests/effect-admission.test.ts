import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { supportedCompilers } from "../architecture/tooling/test-assembly-types.mjs";
import { invokeFixtureNode } from "./qualification/consumer-fixtures/support/materialize.mjs";
import {
  assertLeafPackageTable, expectedLeafImporter, expectedPeerDependencies, LEAF_PACKAGES,
  leafFiles, leafImportPeers, leafPackageById, PRIVATE_CANDIDATE, PUBLIC_FILES,
  type LeafPackage,
} from "../architecture/checks/leaf-packages.ts";
import { leafManifestViolations } from "../architecture/checks/production-artifacts.mjs";

const effect = leafPackageById("effect");

function replaced(change: Partial<LeafPackage>): readonly LeafPackage[] {
  return LEAF_PACKAGES.map(leaf => leaf.id === effect.id ? { ...leaf, ...change } : leaf);
}

async function manifest(path: string): Promise<Record<string, unknown>> {
  const value: unknown = JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}

test("native Effect admission binds only its explicit catalog peer and paired GM roots", () => {
  assert.deepEqual(leafImportPeers(effect),
    ["@get-modular/assembly", "@get-modular/core", "@get-modular/conformance", "effect"]);
  assert.deepEqual(expectedPeerDependencies(effect), {
    "@get-modular/assembly": "workspace:^", "@get-modular/conformance": "workspace:^",
    "@get-modular/core": "workspace:^", effect: "catalog:",
  });
  assert.deepEqual(expectedLeafImporter(effect), { dependencies: {
    "@get-modular/assembly": { specifier: "workspace:^", version: "link:../assembly" },
    "@get-modular/conformance": { specifier: "workspace:^", version: "link:../conformance" },
    "@get-modular/core": { specifier: "workspace:^", version: "link:../core" },
    effect: { specifier: "catalog:", version: "4.2.2" },
  } });
  assert.doesNotThrow(() => assertLeafPackageTable(LEAF_PACKAGES));
});

test("registry peer admission rejects ranges, tags, prereleases and workspace identities", () => {
  for (const externalPeers of [
    {}, { effect: "^4.2.2" }, { effect: "latest" }, { effect: "workspace:*" },
    { effect: "4.2.2-beta.1" }, { effect: "4.02.2" }, { "effect/Layer": "4.2.2" },
    { "@get-modular/core": "0.7.1" },
  ]) {
    assert.throws(() => assertLeafPackageTable(replaced({ externalPeers })),
      /LEAF_PACKAGE_TABLE_INVALID: effect: externalPeers$/u);
  }
  const privateLeaf = leafPackageById("lifecycle-kernel");
  assert.throws(() => assertLeafPackageTable(LEAF_PACKAGES.map(leaf => leaf.id === privateLeaf.id
    ? { ...leaf, publication: PRIVATE_CANDIDATE, externalPeers: { effect: "4.2.2" } } : leaf)),
  /LEAF_PACKAGE_TABLE_INVALID: lifecycle-kernel: externalPeers$/u);
});

test("shipping practices admits one exact documentation path without broadening other leaves", () => {
  assert.deepEqual(leafFiles(effect), [...PUBLIC_FILES, "docs/practices.md"]);
  for (const documentation of [[], Array<string>(1), ["../secret.md"], ["docs/../secret.md"], ["docs/*.md"],
    ["docs//practices.md"], ["docs/practices.md", "docs/practices.md"]]) {
    assert.throws(() => assertLeafPackageTable(replaced({ documentation })),
      /LEAF_PACKAGE_TABLE_INVALID: effect: documentation$/u);
  }
  assert.deepEqual(leafFiles(leafPackageById("cli")), [...PUBLIC_FILES, "docs/diagnostics.md"]);
  for (const leaf of LEAF_PACKAGES.filter(row => row.id !== effect.id && row.id !== "cli")) {
    assert.deepEqual(leafFiles(leaf), PUBLIC_FILES);
    assert.ok(!leafImportPeers(leaf).includes("effect"), leaf.id);
  }
});

test("the native package cannot make its registry peer optional or replace its curated archive", async () => {
  const original = await manifest("../packages/effect/package.json");
  assert.deepEqual(leafManifestViolations(original), []);
  const cases: readonly [Record<string, unknown>, RegExp][] = [
    [{ dependencies: { effect: "catalog:" } }, /dependencies must be absent or empty/u],
    [{ peerDependencies: { ...expectedPeerDependencies(effect), effect: "^4.2.2" } }, /exactly its row peers/u],
    [{ peerDependencies: { "@get-modular/core": "workspace:^", effect: "catalog:" } }, /exactly its row peers/u],
    [{ peerDependenciesMeta: { effect: { optional: true } } }, /must not declare optional peers/u],
    [{ files: [...PUBLIC_FILES] }, /requires the exact files list/u],
    [{ files: [...PUBLIC_FILES, "docs/**"] }, /requires the exact files list/u],
  ];
  for (const [change, message] of cases) {
    assert.ok(leafManifestViolations({ ...original, ...change }).some((violation: string) => message.test(violation)),
      JSON.stringify(change));
  }
  const resources = await manifest("../packages/resources/package.json");
  assert.ok(leafManifestViolations({ ...resources, peerDependencies: { effect: "catalog:" } })
    .some((violation: string) => /exactly its row peers/u.test(violation)));
  assert.ok(leafManifestViolations({ ...resources, files: [...PUBLIC_FILES, "docs/practices.md"] })
    .some((violation: string) => /requires the exact files list/u.test(violation)));
});

// Keep the typed fixture separate from the runtime suite so the compiler can report
// each intentional error. The line and code checks also reject unrelated errors.
test("descriptor-derived maps preserve exact values and reject invalid maps at Promise and native entry points", async t => {
  const workspace = fileURLToPath(new URL("../", import.meta.url));
  const fixture = "packages/effect/tests/capability-map-diagnostics.ts";
  const source = await readFile(new URL(`../${fixture}`, import.meta.url), "utf8");
  const expected = source.split(/\r?\n/u).flatMap((line, index) => {
    const code = /^\/\/ Expect (TS\d+)$/u.exec(line)?.[1];
    return code === undefined ? [] : [[fixture, index + 2, code]];
  });
  assert.equal(expected.length, 17, "the fixture must keep every rejecting control");

  for (const { path: compiler, version } of supportedCompilers()) {
    for (const [module, resolution] of [["NodeNext", "NodeNext"], ["ESNext", "Bundler"]] as const) {
      for (const exactOptional of ["false", "true"]) {
        const label = `TypeScript ${version} ${resolution} exactOptionalPropertyTypes=${exactOptional}`;
        const result = invokeFixtureNode([
          compiler, "--ignoreConfig", "--strict", "--noEmit", "--skipLibCheck", "false",
          "--target", "ES2024", "--module", module, "--moduleResolution", resolution,
          "--exactOptionalPropertyTypes", exactOptional, "--pretty", "false", fixture,
        ], workspace, label, 30000);
        const output = `${result.stdout}\n${result.stderr}`.replaceAll("\\", "/");
        const diagnostics = [...output.matchAll(/^(.+\.ts)\((\d+),\d+\): error (TS\d+):/gmu)]
          .map(match => [match[1], Number(match[2]), match[3]]);
        assert.notEqual(result.status, 0, label);
        assert.equal([...output.matchAll(/^.*error TS\d+:/gmu)].length, expected.length, `${label}\n${output}`);
        assert.deepEqual(diagnostics, expected, `${label}\n${output}`);
        t.diagnostic(`${label}: ${diagnostics.length} expected diagnostics`);
      }
    }
  }
});
