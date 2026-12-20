---
type: ticket
subtype: bug
title: Make the ticket budget stop stick across rounds and invocations
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

## What to build

The ticket budget must stop the loop when the tickets created after the first review reach `taskWorkflow.loop.ticketBudget`, both within a round and on a later invocation.

## Defect record

- **Expected:** the specification says reaching the budget stops the loop and hands the effort to the operator.
- **Actual:** `budgetReached` (`src/loop/review-loop.ts:688-690`) is true only when this round created a ticket and only after creating them. A round can overshoot the budget (budget 1 with five proposals creates five tickets), and a re-invocation whose tree already carries `budgetCount >= budget` but creates no new tickets continues on to acceptance instead of stopping.
- **Reproduction:** set `taskWorkflow.loop.ticketBudget` to 1 and let a triage propose five tickets, or reach the budget, re-invoke the command, and let the review find nothing new: the loop runs on to the accepted-for-archival marker.

## Acceptance criteria

- The budget count is compared against the budget before a round creates tickets, so a round creates no more than the budget allows and a count already at or above the budget stops to the operator before any ticket is created.
- An invocation that starts with the budget already reached stops to the operator without writing the accepted-for-archival marker.
- The stop names the budget and the count, the `taskWorkflow.loop.ticketBudget` read is unchanged, and the stop-to-operator path reaches `LoopReport.refusal`.
- Tests cover the overshoot prevention and the already-spent-budget re-invocation.

## Evidence

Finding 2 of `docs/tasks/effort-loop/review.md`; `docs/tasks/effort-loop/spec.md:210-213`; `src/loop/review-loop.ts`.

## Implementation notes

`src/loop/review-loop.ts` reads `ticketsCreatedAfterFirstReview` before a round creates tickets. A count already at or above `taskWorkflow.loop.ticketBudget` returns `outcome: "stop"` before any ticket is created and before the `accepted_for_archival` marker is written, and a round creates at most `ticketBudget - count` proposals so the budget cannot be overshot. When the budget truncates proposals the loop stops after the allowed tickets and before the review write, because the uncreated proposals cannot be validly dispositioned as tickets; the stop reason names the count and the budget, the setting read is unchanged, and `drive.ts` still routes the stop through `refuseReport` to `LoopReport.refusal`. The architecture document's step 7 still describes the post-creation comparison and is left for the end-of-effort reconcile.
