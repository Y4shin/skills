---
type: ticket
subtype: bug
title: Give the hand-back redeploy option a reachable path and cover resume above the diagnostic rung
status: deprecated
workflow_state: done
blocked_by: []
size: m
review_created: true
---

Two related gaps in the escalation ladder's resume path above the diagnostic rung.

1. The hand-back's `redeploy` option is unreachable. The final hand-back leaves the ticket in progress and writes a rung-3 end row with outcome `escalated` (src/loop/chain.ts, the four `writeRungEnd(... outcome: "escalated" ...)` call sites inside the diagnostic and split branches). `escalated` is in `ADVANCING_RUNG_OUTCOMES` (src/loop/journal.ts), so `startingRung` returns rung + 1 and a re-run of /effort-loop enters the pre-loop branch at `rung > DIAGNOSTIC_RUNG` (src/loop/chain.ts around line 1021). There the diagnostic end row's outcome is `escalated`, not `redeploy`, so the chain takes the `rung === REDEPLOY_RUNG` branch and returns `escalate("diagnostic", "the escalation ladder already ended")` before any dispatch and without writing a new rung row. Every subsequent re-run repeats it: the operator sees a `redeploy` menu item (src/loop/ladder.ts, `ESCALATION_MENU_ITEMS`, described as "one more run with a budget the operator picks") with no way to take it.

What to build: choose and implement one contract so that an operator who picks `redeploy` at the hand-back gets one more dispatched run. Either record the hand-back's redeploy choice in the journal (an end row outcome that does not advance, or a next-rung row carrying the picked budget) and let the existing `rung === REDEPLOY_RUNG` redeploy branch read it, or make the ladder-ended escalation path idempotent and state in the hand-back and docs what the operator must do to get a fresh attempt. The chosen contract must end at the operator rather than looping: a redeploy run that fails still escalates. Update the ladder resume doc comments in src/loop/journal.ts and src/loop/chain.ts to match.

2. Nothing tells the operator that clearing the ticket's journal rows re-enables a run, and the journal is never named to the operator at all. Add one line naming `docs/tasks/<effort>/.work/journal.jsonl` as the absent-safe record that governs resume and what clearing the ticket's rows does, in the escalation hand-back text (src/loop/report.ts, `escalationLines`), the stop hand-back, and the matching operator prose in skills/engineering/implement-ticket/SKILL.md (the escalation section around lines 437-446), docs/engineering/implement-ticket.md (around lines 137-141) and docs/workflow-settings.md (around lines 165-175). If the contract chosen under (1) makes clearing unnecessary, say so instead of naming a manual step.

3. Cover the resume path above the diagnostic rung with tests. No test today starts `runTicketChain` with a starting rung of 4 or more: tests/escalation-ladder.test.ts only drives ladders forward from rung 1, and tests/loop-journal.test.ts only asserts `startingRung`'s arithmetic. Add tests that start a chain from the journal at rung 4 and at rung 5 and assert the leaves at src/loop/chain.ts:1021-1041: the redeploy budget read from the diagnostic end row's `nextBudgetMs`, the clamped `redeployBudgetMs(100, ...)` fallback when `nextBudgetMs` is missing, and each of the three "the escalation ladder already ended" escalations, asserting no dispatch was made and the returned stop is `escalated` with the hand-back menu. Cover both the new redeploy path from (1) and the ladder-ended path.

Both findings are minor. Repository prose rules apply: no em-dashes in prose written into the repository.

## Implementation notes

The hand-back's redeploy option is now reachable: a resumed chain authorises rung 4 when the ticket's last rung 3 end row is `redeploy` (budget from `nextBudgetMs`) or `escalated`, the hand-back itself, which falls back to the clamped 100 percent base budget.
A failed rung 4 ends `failed`, `startingRung` answers 5, and the ladder-ended path escalates to the operator with no dispatch and no new journal row, so clearing the ticket's rung rows stays the only route back to rung 1.
`JOURNAL_RESUME_NOTE` in `src/loop/report.ts` names `docs/tasks/<effort>/.work/journal.jsonl` in `escalationLines` and is appended once by `stopHandOff`; the implement-ticket skill, its docs page and `docs/workflow-settings.md` carry the matching operator prose.
Resume above rung 3 is covered in `tests/escalation-ladder.test.ts` from seeded journal rung rows, and `docs/testing.md` records that seeding pattern plus the rung 4 authorisation and ladder-ended contract.
