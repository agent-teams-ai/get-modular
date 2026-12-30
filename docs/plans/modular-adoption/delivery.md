---
id: ARCH-MODULAR-ADOPTION-DELIVERY
type: architecture
status: active
owner: architecture
summary: Inputs, recovery and acceptance for the synthetic adoption work cards.
---

# Portable installation and recovery

Use this sequence with [the adoption plan](../modular-adoption.md). Apply the
steps needed by the claim. Reuse one existing fixture and its receipt when the
source, dependencies, runtime, configuration and assertions match. The unit of
delivery is a working user action with a known refusal and owner.

## R0.1 Select the baseline

1. Record the repository, immutable revision and affected entry point. Include
   local source changes when using an unreleased candidate. Record the toolchain,
   package manager, lockfile, target and feature flags that change execution.
2. Identify the last supported installation, the proposed change and what the
   consumer should observe. Write the expected value, reason for rejection and
   any durable effect independently of the implementation. Identify the owner
   of each edited contract and the closest existing test that can fail.
3. Distinguish the working tree, a candidate archive, a public registry version
   and an installed Host. A local fix can unblock another TEST with the same
   archive. It cannot be cited as an available public dependency.
4. Start from the actual command or export listed at the selected revision. If
   it does not exist, report the missing input under its owner. A mock response
   or an empty test selection cannot satisfy the user action.

## R0.2 Review boundaries before changing them

| Change | Authority to inspect | Failure to reproduce |
| --- | --- | --- |
| Module, group, capability, slot or lifecycle | Current CMS, accepted decisions and exact consumer pin | An invalid binding reaches construction or a meaningful boundary is absent from the graph |
| Public API, generated declaration or CLI | Public package entry, consumer types and supported compilers | An external author must import a workspace path or an invalid program type-checks |
| Stored state or update | Owner schema, compatible reader, Host publication and recovery rules | A replay writes twice, a late result mutates the wrong lifetime or recovery consumes a different request |
| Plugin, contribution or view | Owner descriptor, effective authority and opening lifetime | An unadmitted operation executes or a closed view performs a protected effect |
| Source analysis or enforcement | Source graph coverage, adopter configuration and actual command | The check passes an excluded file, unsupported syntax or an empty input as complete |

Compare the retained CMS revision to the selected upstream bytes. Review
changes in rules and examples. Update affected profiles, guidance, evidence
and positive and rejecting fixtures together. Never silently advance a pin or
rewrite an accepted decision. Keep a partially reviewed adoption pending.
A feature-local helper can stay inside its owner. Give a new independent
composition boundary either its own coverage or an explicit classification.

Decide whether the reusable part is a contract, a deterministic policy or a
test kit. Look for the same invariant in distinct scopes. Leave credentials,
storage, retries, admission, product error messages and UI with their owners.
See [the migration map](migration.md) for version-specific conditions.

## R1.1 Reproduce a first external project

- Create a disposable project outside the source tree. Install the published
  package set or the exact candidate archives selected in R2. Include only
  supported public dependencies. Remove source aliases and inherited workspace
  resolution. The consumer must compile from the package's declarations.
- Author one provider and one independent consumer. Bind them in a root, check
  an observable result, then change the provider with no client edits. Compile
  a mistyped dependency and omit one required input in separate negative runs.
  Assert the intended failure location and that the invalid graph acquired
  nothing.
- Exercise partial acquisition and normal shutdown. Count actual releases,
  detached listeners and late effects. Repeat the meaningful action in a
  separately composed TEST with a different policy before claiming reuse
  across Hosts. Keep one source of truth for the algorithm and contract.
- Give a fresh author only public documentation, typed inputs and the expected
  outcome. Capture the first missing step. A maintainer replay and an
  independent attempt answer different questions.

## R1.2 Production transfer is deferred

Current acceptance ends at synthetic consumers. A future adoption needs an
explicitly selected consumer, a reviewed baseline, its real deployment and
recovery owner, and a test of the actual runtime. Neither a synthetic pass nor
a published package changes that status. Do not add a deployment requirement
to R1.1.

## R2.1 Select one compatible set of packages

Build in dependency order. Read the actual dependency and peer ranges of
the chosen archives. Verify the intersection for each consumer and for any
shared identity that must be unique. Include Core, Assembly, Resources, test
helpers and optional adapters only where the scenario imports them. Check
Effect and its peer for the native route. Check LMU and its declared entry
points only for the live route.

When introducing a breaking change during the GM 0.x phase, document the
minor-version boundary, changelog, migration and rejecting old/new pair.
For a compatible change, explain what stays valid. A workspace override,
forced install or hidden compatibility layer is not evidence that public
peers resolve. Keep the old consistent set installable for recovery.

## R2.2 Verify what was packed

1. Produce each archive once. Retain package name, version, source revision,
   archive integrity, lock and runtime. Compare the export map with actual
   JavaScript and declarations. Include the executable or generated SDK if
   that is how authors use the package.
2. Resolve imports from the clean project. Confirm the installed entry belongs
   to that archive and the dependency tree contains the intended identities.
   Compile valid and intentionally invalid consumers on the supported minimum
   and pinned compiler where the public type surface changed.
3. Run the positive action, rejection and shutdown through installed entries.
   Remove a required export or substitute an incompatible peer in an isolated
   control. The control must fail for the expected reason. Restore the original
   bytes before claiming success.
4. For upgrades, keep a user change in an input from the earlier supported
   release. Preview, apply, inspect the diff, run again for idempotence and
   restore the earlier version. Assert the user change and an unrelated file
   both survive. See [CLI D5](cli.md).

## R3.1 Verify the actual change

Use the repository's pinned toolchain. Run the focused package or fixture
check before integration. For this baseline the repository entry points include
`node architecture/tooling/runtime/command.ts run docs:protocol:check` for
documentation, `node architecture/tooling/runtime/command.ts run check:fast` for
the local development gate and `node architecture/tooling/runtime/command.ts run check`
for the complete repository check. Inspect the selected revision's scripts
before use. A separate installed or platform-specific qualification may still
be required. Name the executed cases and inspect skips, subprocess failures
and cleanup. Do not count a different operating system as the requested one.

Reuse prior results for unchanged inputs. After a repair, repeat the failing
case and the affected consumers. Broaden coverage when reachability changes or
the graph is incomplete. Do not treat an advisory affected-set calculation as
permission to omit a required check.

## R3.2 Hand off and recover

Give the integrator the selected revision, artifact identities, actual public
entry, command, positive observation, expected refusal, cleanup outcome and
what remains unverified. Place this in the existing qualification or review.
No additional parallel status ledger is needed.

Restore the previous compatible installation and perform a useful operation
against the preserved data. A rollback that cannot read the new format must
stop before writing. If a durable effect may already have happened, reconcile
the original request with its owner first. Never recreate an operation on the
assumption that a lost acknowledgement means failure. Close this increment
only when the outcome and the remaining recovery obligations are explicit.
