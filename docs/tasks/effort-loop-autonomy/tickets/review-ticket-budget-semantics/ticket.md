---
type: ticket
subtype: bug
title: Review ticket budget semantics
status: stable
workflow_state: ready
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
