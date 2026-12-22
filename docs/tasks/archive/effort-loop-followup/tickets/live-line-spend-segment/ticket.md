---
type: ticket
subtype: feature
title: Live-line spend segment
status: deprecated
workflow_state: done
blocked_by:
- run-journal-and-spend-rows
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

## Implementation notes

The live line gains one spend segment: `spendSegment(totals: SpendTotals): LiveSegment | null` in `src/core/status-line.ts`, re-exported from `src/live-line.ts`, rendered as `$<effort> effort · $<ticket> ticket` (two decimals, four then six below a cent) and read at draw time from ticket 7's `spendTotals(state.effort, root)` through the new `LiveSegmentSources.spend` seam, so it changes at the next refresh with no timer. The segment returns null only when the effort cost is zero and no ticket is named (a zero-cost-only journal still draws `$0.00`), and it is pushed after the derived facts and before `children` and the note, so `LiveSegment.priority` (`SPEND_SEGMENT_PRIORITY = 15`) is documentation rather than a comparator. `src/pi.ts` now calls `resetSpendTotals()` at `session_start` beside `resetStatusDiagnosticMemory()`, and docs/testing.md records the seam, the positional ordering convention and the no-timer test pattern.
