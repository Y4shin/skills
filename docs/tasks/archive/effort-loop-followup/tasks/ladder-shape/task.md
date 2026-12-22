---
type: task
subtype: grilling
title: Settle the escalation ladder for a ticket that outruns its budget
status: deprecated
workflow_state: done
blocked_by: []
---

## The decision to settle

What the escalation ladder is: its rungs, what each rung raises, where the
diagnostic agent enters, and what the last rung does.

## Parent decisions

Settled by `non-negotiables`: every rung is explicit and the last one hands the
ticket to the operator. The local journal will hold the ladder's history, but
the journal waits on this decision, not the other way round.

## What exists today

A per-ticket budget in minutes by size (`src/loop/chain.ts`:
`TICKET_BUDGET_MINUTES`, s 15, m 30, l 45, xl 60), one recovery retry at a 1.5
multiplier (`RETRY_TIMEOUT_FACTOR`), and then the operator question "Two
retries for ticket X failed".

## Choices to put to the operator

- What each rung raises: wall clock, tokens, thinking level, or the retry
  count.
- How many rungs sit between the first dispatch and the diagnostic agent, and
  at which rung the diagnostic agent enters.
- What the diagnostic agent is and is not allowed to do: look and propose, or
  change anything.
- What the last rung ends in: the operator question with the diagnosis attached,
  a re-size, or a split of the ticket.
- Whether the ladder is a workflow setting, per-repository config, or fixed.
- How the ticket's size maps to its starting rung.

## Recommended starting answer

Keep the existing size-derived budget as rung one. Rung two relaunches the
ticket with the same chain under a 1.5x budget. Rung three dispatches a
diagnostic agent that reads the ticket, its chain history, and the failing
evidence, and returns a proposal, without editing code. Rung four puts the
proposal and the history to the operator as the stop. The ladder lives in the
workflow settings beside the ticket budget.

## What the answer may create

The `run-journal` decision (the history the ladder and a resumed run read), and
fog about whether a failing gate command feeds the diagnosis.

## Notes

## Settled, in the operator's terms

**The ladder.** Run 1 at the size-derived wall-clock budget (s 15, m 30, l 45,
xl 60 minutes, unchanged). Run 2 at 1.5x that budget. Run 3 dispatches the
diagnostic agent. A rung raises the wall-clock budget only; the model and the
thinking level are not ladder knobs.

**The diagnostic agent's three outcomes.** Redeploy, escalate to the operator,
or split.

- Redeploy: it authorises one more run with a budget it picks between 100 and
  150 percent of the original, clamped in code. If that run fails, the ticket
  escalates to the operator automatically.
- Escalate: it sends the ticket straight to the operator. The bar is high and
  is expressed as one instruction in its prompt: escalate only when another run
  would not plausibly help.
- Split: the diagnostic agent only says a split is needed. A separate split
  agent carries the split out, so the diagnostic agent's structured result
  stays simple. That split agent replaces the current automatic toolbelt split,
  which ran inside the failure toolbelt whenever a ticket had two or more
  acceptance criteria.

**What climbs a rung.** The ladder replaces the failure toolbelt's retry. It
governs the same failures it handled (a failed implementation, deviation or
landing step) plus a run that exhausts its budget. A verifier refusal and a
scope stop do not climb; they stay where they are.

**Configuration.** Light settings knobs in the workflow settings beside the
ticket budget, with the values above as defaults and per-repository override
through the same seam. It is not a configuration project: no ambition to make
every number settable.

**A resumed run.** The ladder's position lives in memory for one invocation. A
resumed invocation restarts the interrupted ticket at rung 1, and the journal
(decided later, write-only for the loop) shows the operator the earlier
attempts. Storing the position would put a gitignored local file into the
loop's decisions, which the non-negotiable facts rule out.

**The final hand-back.** The operator's menu is the three moves the diagnostic
agent has (redeploy with a budget the operator picks, split through the split
agent) plus the last one: send the effort back to Wayfinder as a new planning
task, because a ticket that climbed every rung is evidence the plan is wrong.
The hand-back carries the attempt history, the last failure's output, and the
diagnostic agent's proposal when there is one. The ticket stays in progress, is
not marked done, and the loop stops rather than moving to the next ticket.

## Alternatives considered and rejected

- Raising the model tier or thinking level per rung (rejected: the model
  belongs to the separate model-config decision).
- The diagnostic agent performing the split itself (rejected: its structured
  result would become complicated; a separate split agent keeps it simple).
- Storing the ladder position so a resumed run continues mid-ladder (rejected:
  it makes a local file part of the loop's decisions).
- A heavily configurable ladder (rejected: a few knobs beside the ticket
  budget, defaults as above).
- The last rung as "operator retries" (rejected: the last rung returns the
  effort to planning).

## Consequences for dependent tasks

- The journal task (`run-journal`) must record the rung per attempt so the
  attempts are visible after a restart.
- A new loop role exists for the split agent, replacing the automatic toolbelt
  split.
- The ladder's settings sit beside `taskWorkflow.loop.ticketBudget`.
- The hand-back text names the Wayfinder return as the last option, which ties
  to the wayfinder escape hatch for a new planning task.
- Fog stays open on whether a failing repository gate command feeds the
  diagnostic agent's evidence.
