---
type: ticket
subtype: bug
title: Count only the tickets created after the first review against the budget
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

## What to build

`ticketsCreatedAfterFirstReview` counts the tickets the review loop itself created, not the effort's original tickets.

Defect: the helper counts every ticket whose slug is not a target in the first finalize review's dispositions, so it includes the effort's pre-review tickets and returns zero on the first round. An effort with several original tickets can therefore trip a default budget of 5 early, and the tickets the first review creates never count.

- The count is the tickets created after the first review, as `spec.md:210-213` states.
- The first review's own created tickets are counted on the round they are created.
- Existing behaviour that the budget setting and the stop keep (the `taskWorkflow.loop.ticketBudget` read, the stop-to-operator path) is unchanged.
- The review-loop budget tests cover an effort with pre-review tickets and a first round that creates tickets.

## Evidence

Finding 4 of `docs/tasks/effort-loop/review.md`; `src/core/loop-state.ts` `ticketsCreatedAfterFirstReview` and its call site in `src/loop/review-loop.ts`.

## Implementation notes

`ticketsCreatedAfterFirstReview` (`src/core/loop-state.ts`) counts the tickets the review loop created: those whose frontmatter carries `review_created: true`, plus, as the fallback for trees written before the mark, the tickets named as targets in the first finalize review's disposition record. Pre-review tickets no longer count, and a review-created ticket counts on the round it is created, before any review artifact exists.
`src/loop/review-loop.ts` passes `review_created: true` to `tw_add_ticket`, which accepts the optional boolean and writes it to frontmatter only when true. A ticket split from a review-created ticket with `tw_split_ticket` is not marked, though the superseded original stays marked and counted.
Still stale in `docs/tasks/effort-loop/architecture.md` (lines 543-549 and 1070-1072): the old "every ticket not a disposition target" semantics. Belongs to the architecture reconcile.
