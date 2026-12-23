---
type: ticket
subtype: bug
title: Treat a repaired landing conflict as the ticket landing and stop re-entering implementation
status: deprecated
workflow_state: done
blocked_by: []
size: m
review_created: true
---

Two connected defects on the landing-conflict repair path in `src/loop/chain.ts` leave the effort branch history without a ticket commit and waste a recovery rung on a ticket whose diff has already landed.

What to build:

1. Give the landing-conflict repair commit the ticket's semantic landing commit instead of `fix(repair): repair the landing failure for <ticket>`. The repairer has resolved the conflicted squash merge left in progress by the land worker, and after `git.add(accepted)` plus `git.commit(...)` (src/loop/chain.ts:1243-1248) the whole staged squash is on the effort branch. On this path the commit must carry the same `ticket(<slug>): <title>` subject the normal squash landing produces, so the effort branch keeps a ticket commit for every landed ticket. Keep `fix(repair): ...` for mechanical gate and refresh repairs, which are not landings.
2. Make the `repair` journal row and the commit agree. Today the row's `changed_paths` holds only the conflict-resolved paths while the commit carries the whole staged squash. Either record every path the commit actually carried (the staged squash paths) or record the conflicted paths explicitly as the repair evidence alongside the committed path set, and make the row's shape match whatever the commit contains, so a reader of the journal is not misled about what landed.
3. Stop re-entering the full implementation cycle after a repaired landing conflict. When the loop re-runs the gate and `runVerifyPhase({ refresh: false })` after a landing-conflict repair and verification returns `feedback` (src/loop/chain.ts:1808-1814), control falls back to `continue implementationCycle` (src/loop/chain.ts:1577-1586), which checks the ticket branch out again and re-runs tdd, gate, verify, deviation, refresh and land over a diff that is already committed on the effort branch. That re-implementation is wasted work, and the retried land worker is asked to squash-merge a branch whose diff already landed, which can climb with `the land step did not land the ticket` at src/loop/chain.ts:1818-1825. Instead, verification feedback received on this repaired, already-committed state must be handled within the existing per-rung recovery allowance: feed the findings back to the repair/repair-fix path against the effort branch content, or climb with the findings when the allowance or rung budget is spent. Never dispatch tdd again for a ticket whose diff is already committed on the effort branch, and never re-apply the already-applied squash.

Constraints and notes:

- Reuse the existing per-rung RecoveryAllowance; do not add a new allowance or loosen the bound.
- Keep the normal (non-conflict) landing path, the squash-convention, and the profile's final effort merge mode unchanged.
- Update the pinned chain tests: tests/loop-chain.test.ts:873-877 currently pins `logSubjects` as `["fix(repair): repair the landing failure for one", "ticket(zero): concurrent", "fixture"]` and must instead pin the semantic ticket subject for the repaired landing, plus add coverage that a verifier refusal after a landing-conflict repair does not re-enter the implementation cycle (no second tdd dispatch, no duplicate squash).
- The architecture document records the current commit/row mismatch as accepted drift; the behaviour changes here so update docs/tasks/ through the `tw_*` writers if the landing seam contract text needs to follow, and keep the loop architecture contracts intact otherwise.

## Implementation notes

A landing-conflict repair is now the ticket's landing: `repairGateway` takes a `landing` option, that commit carries `ticket(<slug>): <title>` (title from the ticket doc through `readArtifactTitle`, slug fallback), and the repair row's `changed_paths` is the union of accepted paths and the new `LoopGit.stagedPaths()` minus the loop's dirty state pointer, so commit and journal agree. Verifier feedback on a repaired landing goes through the new `recheckLandedState` (`runVerifyPhase({ refresh: false, landed: true })`) and dispatches the repairer against the effort-branch content with trigger `landing` and no `landing` option (so that follow-up commit keeps `fix(repair)`), climbing at step `verify` once the shared allowance or rung budget is spent; tdd is never dispatched again for an already-landed diff. Because the allowance is one pool per rung, a conflict repair plus one verifier-feedback repair spends the rung's two units, so the next refusal climbs. A later ticket should know the architecture landing seam prose in `docs/tasks/effort-loop-autonomy/architecture.md` still records the old accepted drift (`fix(repair)` landing commit, resolved-paths-only row and the claim that a landing-conflict repair re-enters implementation) and needs the reconcile writers to follow; I changed no file under `docs/tasks/`.
