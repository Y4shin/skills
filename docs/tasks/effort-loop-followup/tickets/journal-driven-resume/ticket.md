---
type: ticket
subtype: feature
title: Journal-driven resume of the unfinished ticket and rung
status: stable
workflow_state: ready
blocked_by: [run-journal-and-spend-rows, escalation-ladder]
size: m
---

## What to build

A resumed loop reads the journal before the tree's selection order. When the
journal records an unfinished ticket (its last rung row is not terminal and the
tree does not mark it done), the loop works that ticket first. The starting rung
follows the rows: an unterminated rung restarts that rung with its full budget,
an ended rung advances to the next rung, and no rows means rung 1. Without the
journal the loop selects from the tree as today and starts at rung 1. The report
names the ticket and the rung it resumed from.

## Acceptance criteria

- [ ] An unfinished ticket in the journal is worked first, whatever the tree's selection would pick.
- [ ] An unterminated rung restarts with its full budget; an ended rung advances; no rows starts at rung 1.
- [ ] A missing journal files leaves the tree's selection and rung 1 in charge.
- [ ] The report names the ticket and the rung resume used.
- [ ] A ticket done in the tree is never resumed from the journal.

## Blocked by

- `run-journal-and-spend-rows`
- `escalation-ladder`
