---
type: ticket
subtype: bug
title: Charge the whole attempt, not just tdd and the command gate, against the rung's wall-clock budget
status: stable
workflow_state: ready
blocked_by: []
size: s
review_created: true
---

In `src/loop/chain.ts` `runAttempt` (around line 655), the rung's `attemptBudgetMs` is tracked in `remainingMs` and spent down only across the tdd loop and the command gate (`:721`, `:780`). The verify dispatch (`:815`), the feature-only deviation dispatch (`:873`) and the land dispatch (`:922`) each receive the full `attemptBudgetMs` as their own timeout, and the time they take is never deducted from `remainingMs`. A ticket can therefore overrun its rung budget by up to three further full budgets without ever climbing the ladder.

Make the rung budget bound the whole attempt:

- Measure elapsed time around every dispatch and the gate inside `runAttempt` and deduct it from `remainingMs`, so an attempt's total elapsed time never exceeds its rung budget.
- Pass what is left of `remainingMs` as each later dispatch's per-dispatch timeout instead of the full `attemptBudgetMs`; when the budget is already spent before a step starts, climb the ladder exactly as the gate does today (a spent budget climbs; a verifier refusal and a scope stop still do not).
- Keep the existing attribution and gate-record carrying behaviour unchanged.
- Add a test in `tests/escalation-ladder.test.ts` that drives an attempt whose tdd, gate, verify, deviation and land steps together outrun the rung budget and asserts the attempt climbs rather than landing, using a controlled clock or timeout seam rather than real waiting.
- Update `docs/workflow-settings.md` (around line 170) so the rung budget is described as bounding the whole attempt, not only raising the budget of every dispatch.
