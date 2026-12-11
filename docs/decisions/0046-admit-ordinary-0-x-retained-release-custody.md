---
id: ADR-0046
type: adr
status: accepted
owner: architecture
approved_by: product-owner
accepted_at: 2026-12-11
summary: Bound exact archived Core, complete retained evidence, offline restoration and the existing ordinary publisher without conformance promotion.
related:
  - ADR-0008
  - ADR-0011
  - ADR-0018
  - ADR-0044
  - ADR-0045
  - ARCH-RELEASE-CUSTODY-20261210
---

# ADR-0046: Admit ordinary 0.x retained release custody

## Context

The owner continued the audited module task on 2026-12-11 (Europe/Kiev):
"Доделай модули е2е", with additional research and plan detail where needed;
plugins are assigned to another agent. The remaining Get Modular F work is the
ordinary archive/evidence/recovery handoff described in the
[minimum custody plan](../plans/2026-12-10-release-custody-options.md).
The canonical Core 0.8.0 archive is already published. Fresh exact-source
qualification and a real retained-byte reconciliation are needed; a new version
or a different package archive would not finish this task.

Existing successful runtime diagnostics, hashes of missing tools and expiring
Actions artifacts do not establish durable recovery. The earlier ADR-0011
proposal is broader and remains proposed. This decision admits the bounded
ordinary 0.x implementation needed by the current task.

## Decision

Select Exit B of the linked plan. Its closed report, key, fixed seven realm
cells, six retained assets, source/tool restoration, no cross-run case reuse,
and existing publisher/consumer/promotion handoff are the implementation
contract. This successor supplies only the narrow decision that the plan
previously left open. ADR-0011 is not accepted or edited by implication.

1. Preserve `claim: not-claimed` and `promotion: none`. Private
   `custody: established` describes only the exact prepared inputs, after actual
   restoration and durable read-back. Transaction completion additionally
   requires the real registry, installed-consumer, promotion and retained
   final receipts. No public conformance, Phase8 release eligibility, stable
   1.0, production adoption or hostile-toolchain claim follows.
2. Retain one named evidence-only GitHub prerelease per complete evidence key
   in this repository. Keep its six exact assets indefinitely while the
   repository retains the corresponding public package history. Do not
   overwrite or delete retained bytes. Identical read-back is idempotent;
   mismatching or missing bytes reject custody reuse. Do not change repository
   protection or immutable-release settings.
3. Use the existing M3 semantic validators on all applicable retained outcomes.
   Bind real repository, workflow, commit, run, attempt and producing job,
   selected archive, runtime/OS identities and complete case inventories.
   Expected non-applicability remains distinct from PASS. Re-run every required
   cell for a new source commit; equal trees do not authorize cross-run reuse.
4. Capture a self-contained Git bundle, full selected Linux Node distribution
   including npm, the complete pinned pnpm bootstrap package and the actual
   pnpm store. Restore independently from frozen archive bytes. Preserve the
   existing read-only store/dependency and real network-denial controls,
   separate stage roots, deliberate failure, exact restoration, cold generation
   and direct/generated comparison. Generated output is not recovery authority.
5. Feed the exact selected M3 Core bytes to the existing release preparer.
   Stage its verified dist members only for sibling builds; call the existing
   Assembly build owner directly. Never rebuild, repack or replace this Core
   archive in custody mode. Changesets and the pinned organization publisher
   retain their current sole ownership. Ordinary mode remains available.
6. Rehearsal has no npm/OIDC credentials and never sets publication readiness.
   Repository retention has only the necessary contents permission. Actual
   publication uses the current protected publisher and its source/registry
   guards. Final receipt retention happens after publication; if it fails,
   report the observed publication and incomplete closeout honestly.

The bounded continuation includes this F increment despite the disclosed
ADR-0008 qualification-size review trigger. The canonical census at the
preceding checkpoint is P=1,210 / T=13,319, approximately eleven times; it is
not a twice-production budget PASS. The completed 400-process paired runtime
campaign leaves the 5% limit inconclusive. Comparable full daily/promotion
gate costs remain unmeasured. Preserve all thresholds, report the additional
private code separately and re-count the same scope. This continuation is not
a numeric waiver or authority for unrelated features.

Existing platform-specific qualification controllers retain their finite
captured-command and namespace boundary. New custody orchestration calls
that owner rather than adding a general process executor. The closed
namespace controls and their retained observations are specialized behavior
outside the ordinary `node-or-bun` process contract; this does not authorize
copying that exception into runtime/product modules.

## Consequences

- A lost workspace can be reconstructed from retained source and tool bytes,
  and the publisher consumes the already qualified archive.
- Retention requires storage for complete original evidence and recovery inputs.
  The hosted OS is observed, not preserved as an immutable root filesystem.
- Repository deletion or loss of every retained copy is outside this recovery
  guarantee. Loss of required assets suspends reuse rather than manufacturing
  a replacement statement.
- No plugin, LMU, Runtime, Keeper or real-application integration is added.
  Resource preflight remains a separately researched contract proposal.

## Rejected alternatives

- Closing F using hashes and expiring Actions references cannot demonstrate
  independent restoration or durable read-back.
- Rebuilding Core during release preparation creates another producer and can
  substitute bytes after the runtime matrix.
- A second npm publisher or public conformance API duplicates existing owners.
- Adopting full ADR-0011/Phase8 would add a different trust/claim contract beyond
  this bounded completion task.
