---
type: ticket
subtype: feature
title: Effort review, triage, ticket creation, budget, and loopback
status: deprecated
workflow_state: done
blocked_by:
- loop-end-of-effort-pass
- review-writer-severity-and-marker
size: l
---

## What to build

The loopback that makes the loop a loop: when no ticket remains, the loop
reviews the effort, turns what the review finds above a nitpick into tickets,
works them, and reviews again until nothing above a nitpick is left.

- The close reconcile runs before the review and its record (done, none, or
  unavailable) goes into the review write the archive gate reads.
- The holistic effort review is read-only and two-level: the effort's claim
  (the map's success test and non-goals still describe what landed) and the
  delivered code. Every finding carries a severity.
- Triage dispositions every finding through the review writer: a major finding
  gets its own ticket, related minor findings combine into one ticket, and a
  nitpick is recorded as informational and never ticketed.
- Ticket creation goes through the ticket creator in dependency order. A fix
  that would live under the task tree and a documentary finding already true in
  code and tests are informational by construction.
- A candidate follow-up effort stops the loop with the proposal; no follow-up is
  created without the operator's explicit yes, and one that is accepted carries
  the origin effort as a field.
- The budget counts tickets created after the first review and compares them to
  `taskWorkflow.loop.ticketBudget`; reaching it stops the loop and hands the
  effort back instead of continuing.
- When tickets were created, the loop returns to the ticket state and works
  them.
- When nothing above a nitpick remains, the loop writes the review with the
  accepted-for-archival marker and deletes the effort's loop tags.
- The two review agents get their definitions here, with structured outputs and
  no workflow tool in their allowlists.

## Acceptance criteria

- [ ] On a fixture effort with findings above a nitpick, the command dispositions every finding, creates the tickets through the ticket creator, returns to the ticket state, works them, and reviews again.
- [ ] A major finding gets one ticket of its own; related minor findings combine into one ticket; nitpicks are informational and never ticketed.
- [ ] A follow-up candidate stops the loop with no creation until the operator's yes.
- [ ] Reaching the budget stops the loop and reports the count against the setting.
- [ ] When nothing above a nitpick remains, the review carries the accepted-for-archival marker and the local tags are gone.
- [ ] The archive gate still accepts the effort: every finding has a disposition and the reconcile record is present.
- [ ] Tests cover the loopback, the severity-to-disposition mapping, the budget count, the follow-up stop, and the accepted marker.

## Blocked by

- `loop-end-of-effort-pass`
- `review-writer-severity-and-marker`

## Implementation notes

Landed `src/loop/review-loop.ts` (`runReviewLoop`: close reconcile into the review record, `loop-effort-reviewer` and `loop-triage`, code-enforced severity rules in `mapTriage`, ticket creation through `tw_add_ticket`, the budget comparison, the accepted marker and tag deletion, the follow-up stop), `driveEffort` in `src/loop/command.ts`, and two agent definitions (`agents/loop-effort-reviewer.md`, `agents/loop-triage.md`), with 15 new tests in `tests/loop-review-loop.test.ts` and updates in `tests/loop-agents.test.ts`, `tests/loop-closeout.test.ts`, `tests/loop-effort-pass.test.ts`, and `tests/skills.test.ts`.

Contracts later tickets must honour:

- `ReviewLoopResult` is a discriminated union over `outcome` (`loopback` | `accepted` | `stop`) with a shared base (`reconcile`, `reconcileSections`, `reconcileWholeBody`, `findings`, `effortClaim`, `dispositions`, `ticketsCreated`, `followUp`, `budgetCount`, `ticketBudget`, `reviewPath`, `steps`, `commits`, `tagsDeleted`, `ok`, `reason`); `deps` carries `settingsDeps` and optional `operatorYes`; `input` carries `advisoryReviewPath`. Also exported: `REVIEW_LOOP_STEP_TIMEOUT_MS`, `isTaskTreeFinding`, `ticketSlugForTitle`, and the review/triage types.
- `driveEffort` in `command.ts` owns the loop (work open tickets, end-of-effort pass, review loop, loop back on created tickets, accept or stop). `LoopReport.reviewLoops` holds one result per round; `report.effortPass` keeps only the last round's pass because the pass re-runs in full on every round, coherence refactorer included.
- `LoopCommandDeps.operatorYes` is wired to `ctx.ui.confirm` only when `ctx.hasUI === true`; absent means no. An operator-approved follow-up is created with `origin_effort` set and is reported as a stop (`report.ok === false`, `report.refusal` naming the created follow-up), never as a loopback. A declined follow-up leaves no review artifact behind.
- The review loop commits five kinds of change locally and pushes nothing: the pre-review reconcile (`architecture.md`, `spec.md`), the created tickets, the review write, the accepted marker, and the accepted follow-up effort. Ticket 8's hand-back inherits these as unpushed local commits.
- Triage reads the findings through a transient `docs/tasks/<effort>/.work/effort-review.md` removed after the dispatch.
- `TRIAGE_FIELDS_SCHEMA` has no slug and no dependency field: slugs are derived from titles (`ticketSlugForTitle`, 48-char cap, `review-fix` fallback, `-2`/`-3` suffixes), and "dependency order" is creation order only, with no `blocked_by` edges created.
- Budget timing: counted after this round's tickets are created and before this round's review write, compared only when the round created a ticket, through `ticketsCreatedAfterFirstReview`, which also counts the effort's original pre-review tickets and is 0 on the first round.
- The close reconcile retries once, then records `unavailable: <reason>` and continues; a `blocked` answer or a cancelled delegation stops to the operator. The review and triage steps are not retried and do not use the failure toolbelt.
- The accepted path writes the review twice (dispositions, then `accepted_for_archival: true`) and deletes only loop tags whose slug belongs to the effort's current ticket set. `reviewPath` is computed in the loop as `docs/tasks/<effort>/review.md`.
- The `docs/tasks/` informational class is a regex over the finding and its evidence; "a documentary finding already true in code and tests" is agent judgment only.
- `mapTriage` matches findings by whitespace-collapsed text, so findings differing only in whitespace collide and the round stops with a duplicate-disposition error.
