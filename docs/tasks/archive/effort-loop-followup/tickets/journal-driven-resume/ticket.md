---
type: ticket
subtype: feature
title: Journal-driven resume of the unfinished ticket and rung
status: deprecated
workflow_state: done
blocked_by:
- run-journal-and-spend-rows
- escalation-ladder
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

## Implementation notes

Resume lands in `src/loop/drive.ts` as the private `journalResumeFor(root, effort, facts)`: `unfinishedTicket(effort, root)` names the ticket, it is looked up over `allTickets(facts)`, and a ticket the tree no longer holds or marks done (`itemDone`) drops the resume so `nextTicket(facts)` decides. The rung is `resumed?.rung ?? startingRung(effort, ticket.slug, root)`, so "unterminated restarts, ended advances, no rows means rung 1" applies to every selection (that is how an escalated ticket continues its ladder on the next run), and it reaches the chain through `runChainForTicket`'s new trailing `rung` argument into `TicketChainInput.rung`.
`src/loop/report.ts` adds `ResumeRecord` and `LoopReport.resume` (default `null` in `emptyReport`, so hand-built report literals need the field), rendered as `  resume: <ticket> at rung <rung>` between the `next:` and `preflight:` lines and set only when the journal drove the selection or the rung exceeds 1.
A later ticket should know `command.ts` still derives the pre-run `eligible` from `nextTicket(facts)`, so a run resuming a different ticket shows the tree's pick on the `next:` line until `workTickets` sets `report.eligible`; tests: 7 in `tests/loop-drive.test.ts` (journal-first selection, unterminated rung 2 and rung 1 restarts asserted on the tdd dispatch `timeoutMs`, ended rung advancing, absent journal, the report line, a done ticket never resumed) and 1 in `tests/loop-report.test.ts`.
