---
type: ticket
subtype: feature
title: Every loop stop records a workflow feedback row
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

## What to build

Every time `/effort-loop` ends at the stop outcome (a report with `ok === false`: a refused derivation, a preflight hold, any chain stop, a close-out failure, an effort-pass stop, a review stop, or an operator stop), record exactly one workflow-feedback row before the report is handed off. The accepted hand-back and every `ok` run record nothing.

Add `src/loop/stop-feedback.ts` exporting `stopFeedbackRow(report)` returning `{ kind, data }` and `recordStopFeedback(bus, report)` returning whether it emitted. The command handler calls `recordStopFeedback` once in its stop branch. The row is emitted as `pi-telemetry:submit-feedback` with `{ source: "workflow", kind, data }` on the command's events bus (the existing `DelegationEventBus` seam). `kind` is `"expected"` for an operator stop and `"bad"` otherwise. `data` is the object the stop feedback seam names: `event: "effort-loop-stop"`, `effort`, `state`, `eligible`, `stopped`, `refusal`, `chain` (the chain's `ticket`, `step`, `outcome`, `reason`, or null), `closeout` (the last close-out's `ticket`, `step`, `outcome`, `reason`, or null), `effortPass` (`step`, `outcome`, `reason`, or null), `reviewLoop` (the last review round's `outcome`, `reason`, or null), and `worked`.

A missing events bus (print mode, tests without a bus) or a telemetry-less session skips the emit silently: recording feedback never throws and never changes the stop, its report text, the hand-off, or the notification.

## Acceptance criteria

- [ ] Every report with `ok === false` emits exactly one `pi-telemetry:submit-feedback` row on the events bus before the stop hand-off, with `{ source: "workflow", kind, data }`.
- [ ] An operator stop uses kind `"expected"`; every other stop uses kind `"bad"`.
- [ ] The data object carries the settled fields: `event`, `effort`, `state`, `eligible`, `stopped`, `refusal`, `chain`, `closeout`, `effortPass`, `reviewLoop`, `worked`.
- [ ] Accepted and `ok` runs emit no feedback row.
- [ ] An absent events bus is skipped and the call never throws; the stop report and notification are unchanged.

## Blocked by

- None (can start immediately)

## Implementation notes

Implemented: `src/loop/stop-feedback.ts` exports `stopFeedbackRow(report)` returning `{ kind, data }` (kind `expected` for an operator stop, `bad` otherwise) and `recordStopFeedback(bus, report)` emitting `pi-telemetry:submit-feedback` with `{ source: "workflow", kind, data }`; the command handler calls it for every report with `ok === false` before the stop hand-off. The row lands in the same pi-telemetry feedback store as the `tw_feedback` tool, via the events bus because a command handler has no `executeTool` seam.

Landed `src/loop/stop-feedback.ts` (`stopFeedbackRow`, `recordStopFeedback`), called once from the command handler's stop branch before `stopHandOff`, so every `ok === false` report emits one `pi-telemetry:submit-feedback` row on the events bus; an operator stop is kind `expected`, every other stop `bad`, and accepted or `ok` runs record nothing. A command handler has no `executeTool` seam, so the row goes over the `DelegationEventBus` rather than through `tw_feedback`; an absent or throwing bus skips silently. Tests are in `tests/loop-stop-feedback.test.ts`. The kind-guidance corpus sweep now exempts `deviation-reports/` (recorded in `docs/testing.md`) because a deviation report describing the new `kind` field tripped it, and the bypass sweep still covers them.
