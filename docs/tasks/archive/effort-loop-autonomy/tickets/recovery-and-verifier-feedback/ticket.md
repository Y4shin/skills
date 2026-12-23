---
type: ticket
subtype: feature
title: Shared recovery allowance and verifier refusal feedback
status: deprecated
workflow_state: done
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

## Implementation notes

Built `src/loop/recovery.ts` (`RECOVERY_CAP` 2, one shared `RecoveryAllowance` created per rung attempt) and rewired the verify refusal path: findings reach the next tdd dispatch through the volatile `findings` pointer, implementation, command gate, and verification repeat within the allowance and the rung's remaining budget, and an exhausted allowance or budget climbs with `verification refused: <findings> (<why>)` in the rung end detail. Blocked or cancelled verifiers stay refused stops and the missing-verdict retry is unchanged.
Decision: the remaining wall-clock budget is checked before the allowance is taken, so a budget-exhausted refusal climbs without consuming a unit, and every later climb in the same attempt suffixes `; verifier findings: <findings>` so the diagnostic rung still sees them. Tickets 3 and 7 consume this same allowance object; do not add a second counter.
Recorded divergences: `ChainResult.findings` and its report block are now unreachable on the verify path (kept as the existing stop-feedback contract), and `agents/loop-slice-verifier.md` still describes a stated refusal as final, which ticket 3's edit of that file should correct.
Docs updated in the ticket (README, docs/workflow-settings.md, docs/testing.md, implement-ticket SKILL.md); this harvest added a docs/testing.md bullet on the allowance seam, the detail formats, the `findings` pointer allowlist, and the fixture consequences (a re-run tdd stub must guard its write and commit, an unconditional `refuse` verifier now climbs). Typecheck, typecheck:tests, format:check, and the full suite pass.
