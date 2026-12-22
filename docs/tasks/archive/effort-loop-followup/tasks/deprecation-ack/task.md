---
type: task
subtype: grilling
title: Settle the yes/no acknowledgement when a skill with a command successor is opened
status: deprecated
workflow_state: done
blocked_by:
- pi-command-surface-research
---

## The decision to settle

When a skill that now has a command successor is opened, `tw_open` asks the
operator a yes/no question. Which skills are gated, what the question says, and
what a no does.

## Parent decisions

Settled by `non-negotiables`: the skills stay usable as they are, and the
deprecated route needs an explicit acknowledgement.

## What the answer rests on

`pi-command-surface-research` reports whether a tool can pose an interactive
confirm to the operator and what it returns.

## Choices to put to the operator

- Which skills are gated: `wayfinder` (once `/wayfinder` exists),
  `implement-ticket` and `finalize-effort` (once `/effort-loop` exists), or all
  three.
- Which command the question names for each skill.
- What a no does: refuse the open, open anyway with a recorded acknowledgement,
  or open and record that the deprecated route was chosen.
- What happens where no operator can answer: print mode, a non-interactive
  session, a sub-agent.
- Whether the acknowledgement is recorded anywhere (workflow feedback, the task
  note) so the deprecated route's use is visible.

## Recommended starting answer

Gate the three skills that have a command successor. The question names the
command as the intended way and asks whether to continue on the deprecated
route. A no refuses the open with the legal next call being the command. In a
session where nobody can answer, record the deprecated route and open.

## What the answer may create

The wayfinder skill text change and the `tw_open` gate change.

## Notes

## Round 1, the answers in the operator's terms

**Which skills are gated, and what the question says (Q1).** All three:
`wayfinder` (successor `/wayfinder`) and `implement-ticket` and
`finalize-effort` (successor `/effort-loop`). The question says the workflow is
normally driven by that command and asks whether to continue on the skill route
anyway. The skill text stays as it is, so the gate at open time is the only
place the successor is announced.

**What a no does (Q2).** A no refuses the open, with the refusal naming the
command as the legal next call, the same shape the opener already uses when a
phase precondition fails. A yes opens the phase and records that the skill route
was chosen.

**When nobody can answer (Q3).** Print mode, a session with no UI, or a
sub-agent: the open proceeds and the record says the skill route was taken
without an answer. Refusing there would make the skill unusable in the batch or
scripted case where no operator is watching.

**How often it is asked and where the answer is recorded (Q4).** Once per
session per skill, remembered in memory for that session; a fresh session asks
again. The outcome (a yes, a no that stopped the open, or a no-answer that let
it through) is recorded as one workflow feedback row naming the skill, so the
deprecated route's use is visible in telemetry without adding a file or a note.

## The settled decision

- `tw_open` asks a yes/no question for `wayfinder`, `implement-ticket` and
  `finalize-effort`, naming `/wayfinder` or `/effort-loop` as the intended
  route.
- Yes opens and records; no refuses and names the command as the legal next
  call; no answer (print mode, no UI, sub-agent) opens and records.
- Asked once per session per skill, held in memory.
- Each outcome is one `tw_feedback` row naming the skill.
