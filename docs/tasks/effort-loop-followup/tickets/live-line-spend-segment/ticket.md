---
type: ticket
subtype: feature
title: Live-line spend segment
status: stable
workflow_state: ready
blocked_by: [run-journal-and-spend-rows]
size: s
---

## What to build

The live line gains one segment showing the effort total and the current
ticket's total, built from the spend rows the journal records. The totals update
when a dispatch finishes, with no timer or polling redraw.

## Acceptance criteria

- [ ] The line shows an effort total and a current ticket total as one new segment.
- [ ] The segment updates at the next redraw after a dispatch finishes, with no timer.
- [ ] An effort with no spend yet shows no invented total.
- [ ] The segment never displaces the derived facts the line already carries.

## Blocked by

- `run-journal-and-spend-rows`
