---
type: ticket
subtype: feature
title: Shared recovery allowance and verifier refusal feedback
status: stable
workflow_state: ready
blocked_by:
- prettier-and-command-config
size: l
---

## What to build

Give each rung attempt one shared bounded recovery allowance and turn a stated verifier refusal into feedback instead of a terminal stop.

Create the recovery allowance with a cap of 2 automated recovery actions per rung attempt, shared across verifier feedback, later deviation send-back, and later repair, reset when the rung climbs and still bounded by the rung's remaining wall-clock budget. A stated verifier refusal passes its findings back to the implementation worker, repeats implementation, command gate, and verification while the allowance and budget remain, and climbs the escalation ladder with the findings in the failure detail when the allowance or budget is exhausted. A verifier dispatch that is blocked or cancelled remains a refused stop, and the existing missing-verdict retry stays. Update the refusal and ladder tests and the documentation that describes verifier refusal behaviour.

## Acceptance criteria

- [ ] One recovery allowance per rung attempt is created with cap 2, reset on climb, and consumed by verifier feedback.
- [ ] A verifier refusal sends its findings to the implementation worker and repeats implementation, gate, and verification within the allowance and remaining wall-clock budget.
- [ ] Exhausted allowance or budget climbs with the verifier findings in the failure detail so the diagnostic rung sees them.
- [ ] Blocked or cancelled verification remains a refused stop and missing-verdict retry is unchanged.
- [ ] Tests cover allowance reset, refusal feedback, exhausted climb, and unchanged blocked/cancelled behaviour; docs and both typechecks pass.

## Blocked by

- `prettier-and-command-config`
