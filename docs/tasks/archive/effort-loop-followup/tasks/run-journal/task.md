---
type: task
subtype: grilling
title: "Settle the local run journal: what it holds, where it lives, and what a resumed run reads"
status: deprecated
workflow_state: done
blocked_by:
- ladder-shape
- spend-surface
---

## The decision to settle

The per-run journal that records what the loop already dispatched, what a crash
interrupted, and why a level was reconciled twice, together with the ladder
history and the spend rows.

## Parent decisions

Settled by `non-negotiables`: the tree stays the only source of workflow state,
so the journal is write-only for the loop; the local record stays per checkout.

## What the answer rests on

`ladder-shape` (what the ladder's history holds) and `spend-surface` (the spend
row's fields and its file).

## Choices to put to the operator

- Where the journal lives: under the checkout's gitignored work directory
  (`.work/`), one file per effort or one per run.
- What it holds: dispatch records, the ladder's rung per attempt, the spend
  rows, interruptions, and reconciliations.
- What a resumed run reads from it and what it shows the operator.
- Its format: newline-delimited JSON, or a small readable markdown file.
- How it stays clear of "never stores state in `docs/tasks/state.yaml`" and of
  the archive gate.
- How it is rotated or pruned, since it is per checkout.

## Recommended starting answer

One newline-delimited JSON file per effort under the checkout's gitignored
`.work/` directory, holding the spend rows and the ladder history, appended at
each dispatch and each rung. A resumed run reads it only to show the operator
what was already attempted and never to choose the next step. Nothing gates on
it.

## What the answer may create

The loop's report line that points the operator at the journal, and any fog
about showing the journal to a resumed operator.

## Notes

## Round 2, the journal earns its stay

The operator chose to keep the journal and let it carry what the tree cannot
hold, with one addition: it also decides which ticket a resumed run continues.

**The boundary.** The tree decides what is done and what is ready. The journal
carries the attempt history, the ladder position of a ticket in flight, and the
identity of the unfinished ticket.

**Ticket continuation.** When the journal records an unfinished ticket (its last
rung row is not terminal and the tree does not mark it done), the loop works
that ticket first, whatever the tree's own selection order would pick. The
operator's reason: the selection order is an algorithm that can change between
versions, so a crash followed by an upgrade could otherwise switch tickets
mid-flight and disrupt the work. When the journal's ticket is done in the tree
or the journal is absent, the tree decides as today.

**Rung resumption.** An unterminated rung restarts that rung with its full
budget, because the old process and its clock are gone. An ended rung advances
to the next rung. No rows means rung 1. Losing the file costs a re-attempt, not
correctness. The report names the ticket and rung it resumed from.

**Amended non-negotiable fact.** The artifact tree is the source of what is
done and what is ready. The local journal may carry what the tree cannot hold:
the attempt history, the ladder position of a ticket in flight, and the
identity of the unfinished ticket, so a resumed or updated run continues that
ticket rather than re-selecting. The journal is absent-safe: without it the
loop selects from the tree and starts at rung 1. The local spend record stays
write-only for the loop.

## Alternatives considered and rejected

- Removing the journal entirely and keeping only the spend record (rejected:
  the file earns its stay by resuming an interrupted ticket instead of
  re-burning its budget).
- Keeping the journal only as a report line (rejected: machinery with no effect
  on what the loop does).
- Re-deriving the in-flight ticket from the tree's selection order on resume
  (rejected: the selection algorithm can change between versions, switching
  tickets mid-flight).

## Consequences for dependent tasks

- The amended non-negotiable fact goes into the map's `## Non-negotiable facts`.
- The journal's `rung` rows carry the ticket, so the unfinished ticket is
  readable from the last non-terminal row.
- The loop's ticket selection reads the journal first, then the tree.

## Round 1, the answers in the operator's terms

**Where it lives (Q1).** Beside the effort at
`docs/tasks/<effort>/.work/journal.jsonl`, following the `.work/` convention
the review triage input already uses, gitignored, and travelling with the
effort into the archive.

**The format and the rows (Q2).** Newline-delimited JSON, each row with a
`kind`: `dispatch` for the spend row, `rung` for a ladder attempt, and `note`
for anything else the loop leaves. One row per line so a crash cannot corrupt
earlier rows.

**Crash evidence and pruning (Q4).** A `rung` row at start and another at end,
so a start row with no end row reads as an interrupted attempt. No pruning and
no rotation in this effort.

**An open challenge (Q3).** The operator rejected the idea of keeping the
journal only so a resumed run can print a line: a record that does not change
what the loop does does not earn the machinery. The fork is now explicit:
either remove the journal entirely, or use it for real resuming behaviour. A
resuming journal would amend the settled non-negotiable fact that the tree is
the only source of workflow state and that the loop never decides its next move
from a local record.
