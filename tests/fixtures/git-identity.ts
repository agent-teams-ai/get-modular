import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";

const fallback = { name: "Fixture", email: "fixture@example.invalid" };

function checkoutIdentity(role: "author" | "committer"): typeof fallback {
  const result = spawnSync("git", ["-c", "user.useConfigOnly=true", "var", `GIT_${role.toUpperCase()}_IDENT`], {
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C" },
  });
  if (result.error) throw result.error;
  if (result.status === 128 && result.stderr.includes("auto-detection is disabled")) return fallback;
  assert.equal(result.status, 0, result.stderr);
  const identity = /^(.+) <([^<>]+)> -?\d+ [+-]\d{4}$/u.exec(result.stdout.trimEnd());
  const [, name, email] = identity ?? [];
  assert.ok(name && email, `Git did not report a usable ${role} identity`);
  return { name, email };
}

export function configureFixtureGitIdentity(repository: string): void {
  for (const role of ["author", "committer"] as const) {
    const { name, email } = checkoutIdentity(role);
    execFileSync("git", ["config", "--local", `${role}.name`, name], { cwd: repository });
    execFileSync("git", ["config", "--local", `${role}.email`, email], { cwd: repository });
  }
}
