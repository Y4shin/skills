---
type: ticket
subtype: bug
title: Review ticket budget semantics
status: deprecated
workflow_state: done
blocked_by:
- prettier-and-command-config
size: s
---

## What to build

Fix the review loop's ticket budget so a spent budget never blocks acceptance when no new ticket is proposed.

Count only tickets the review round would actually create against the remaining allowance. Create at most the remaining allowance, and stop for budget only when the triage proposals exceed that allowance, including the zero-allowance case with non-empty proposals. When proposals fit the allowance, including a spent budget with no proposals, proceed through the existing follow-up, waived-disposition, loopback, and acceptance outcomes. Keep the default budget of 5 and the malformed-setting diagnostic and fallback. Add tests for a spent budget with zero proposals, proposals exactly filling the allowance, proposals exceeding the allowance at zero and nonzero allowance, and acceptance without a budget increase, and update the documentation.

## Acceptance criteria

- [ ] A spent budget with zero triage proposals does not stop the review and can reach acceptance.
- [ ] Proposals exactly filling the remaining allowance proceed without a budget stop.
- [ ] Proposals exceeding the remaining allowance stop with the budget reason and only the allowance number of tickets are created.
- [ ] The default budget of 5 and malformed-setting diagnostic and fallback are unchanged.
- [ ] Tests cover the budget outcomes, docs are updated, and both typechecks pass.

## Blocked by

- `prettier-and-command-config`

## Implementation notes

Fixed the review loop's ticket budget so a spent budget no longer stops a round on its own: `runReviewLoop` computes the remaining allowance as `Math.max(0, ticketBudget - budgetBefore)` and stops for budget only in the truncated-proposal branch before the review write, when triage proposes more tickets than the allowance permits; it creates at most the allowance and stops with the existing `budgetStopReason`.
Proposals within the allowance, including zero proposals at zero allowance, proceed through the existing follow-up, waived-disposition, loopback, and acceptance outcomes, so an accepted round is never a budget stop. Default 5, the malformed-setting diagnostic and fallback, and the `ticket(s) created after the first review` reason text are unchanged.
Tests now cover a spent budget with zero proposals, exact-fit proposals at zero and nonzero allowance, over-allowance stops at zero and nonzero allowance, and acceptance without a budget increase; CONTEXT.md, README.md, docs/workflow-settings.md, the task-workflow-overview SKILL.md, and docs/testing.md (the review-budget fixture convention) were updated.
A later ticket touching this budget should know the count comes from `ticketsCreatedAfterFirstReview` (a `review_created` ticket or one a review's `## Dispositions` names), so a spent-budget fixture states its count through the review body.
