---
type: deviation report
title: Deviation report for loop-stop-feedback-row
status: stable
---

## Deviation report: loop-stop-feedback-row

### API surface changes

- **Planned (architecture, per-ticket contract 19, stop feedback seam):**
  `src/loop/stop-feedback.ts` exports `stopFeedbackRow(report)` returning
  `{ kind, data }` and `recordStopFeedback(bus, report)` returning whether it
  emitted, emitting `pi-telemetry:submit-feedback` with
  `{ source: "workflow", kind, data }` on the command's events bus
  (`DelegationEventBus`); the command handler calls it once for every report
  with `ok === false`, before the stop hand-off. Kind is `"expected"` for an
  operator stop and `"bad"` otherwise; the data carries `event`, `effort`,
  `state`, `eligible`, `stopped`, `refusal`, `chain`, `closeout`, `effortPass`,
  `reviewLoop`, and `worked`.
  - **Actual:** exactly that. `src/loop/stop-feedback.ts` exports
    `stopFeedbackRow`, `recordStopFeedback`, and the two supporting types
    `StopFeedbackData` and `StopFeedbackRow`. `kind` is derived from
    `report.stopped`, which `report.ts` defines as "true when an operator stop
    ended the run" (`markStopped` is its only writer), and every other stop is
    `"bad"`. `data.chain` is the whole `ChainResult` narrowed to `ticket`,
    `step`, `outcome`, `reason` or `null`; `data.closeout` is
    `report.closeouts.at(-1)` narrowed to the same four fields or `null`;
    `data.effortPass` is `step`, `outcome`, `reason` or `null`; `data.reviewLoop`
    is the last `reviewLoops` entry's `outcome` and `reason` or `null`;
    `data.worked` is a copy of the report's `worked` list.
    `src/loop/command.ts` imports `recordStopFeedback` and calls it in the `else`
    arm of the accepted-hand-back check, between `renderReport(report)` and
    `await stopHandOff(...)`, so the emit precedes the stop hand-off and the
    stop notification.
  - **Impact:** none on dependent tickets. The module is a leaf: it imports only
    types from `chain`, `closeout`, `delegation`, `effort-pass`, `report`, and
    `review-loop`, and nothing else in the effort reads it yet. The escalation
    ladder's hand-back work (ticket 9) and the main-thread hand-off (ticket 18)
    can read the same report fields without touching this module.

- **Planned:** "An absent events bus is skipped and the call never throws."
  - **Actual:** `recordStopFeedback` accepts `DelegationEventBus | null |
    undefined`, returns `false` for an absent bus or a report with `ok === true`,
    and wraps `bus.emit` in a `try/catch` that returns `false` on a throw (for
    example a telemetry store rejecting the event). The catch is the one place
    the implementation goes slightly beyond the absent-bus check: the spec's
    "never throws" is read to cover a bus whose `emit` throws too.
  - **Impact:** none. A throwing bus cannot change the report, its text, the
    hand-off, or the notification, which the new tests pin down.

### Abstraction usage

- Used/was specified: **yes**. The new module reuses the existing
  `DelegationEventBus` interface from `src/loop/delegation.ts` (no new bus or
  event plumbing) and the existing `LoopReport` and result types from
  `report.ts`, `chain.ts`, `closeout.ts`, `effort-pass.ts`, and
  `review-loop.ts`; it adds no second report renderer, no second stop path, and
  no direct artifact, settings, or git access. The command's events seam is the
  same `DriveDeps.events` object the drive and delegation already use, and the
  single call site in `createLoopCommandHandler` sits beside the existing
  `stopHandOff` call rather than in the drive, so the emit order is fixed by the
  handler's existing branch structure.

### Out-of-scope changes

- None. The diff from `effort/effort-loop-followup` is `src/loop/command.ts`
  (one import, one call in the stop branch), the new
  `src/loop/stop-feedback.ts`, and the new
  `tests/loop-stop-feedback.test.ts` (12 tests covering all five criteria).
  Nothing was removed, renamed, or reworded elsewhere.
- The working tree still carries the loop's unstaged `docs/tasks/state.yaml`
  and the pre-existing untracked `prototypes/` directory; this ticket committed
  neither. This report file is also left uncommitted.
- No docs page, README, skill prose, agent preset, or CHANGELOG entry is
  touched, and the ticket asks for none.

### Ticket doc update needed?

no. The ticket doc already carries a `## Implementation notes` section whose
description matches the build (`stop-feedback.ts` exports, the kind rule, the
emit payload, and the call site before the stop hand-off). The only detail it
does not mention is the `try/catch` guard around `bus.emit`, which is an
implementation nuance within the "never throws" criterion and not required
reading for a later ticket.

### User attention needed?

no. Scope and the exported API surface are unchanged from the architecture. All
five acceptance criteria are covered by `tests/loop-stop-feedback.test.ts`: one
row on a refused report with emit-before-hand-off ordering, kind `"expected"`
for an operator stop and `"bad"` otherwise (both via the module and through the
command), the full data object with the last close-out and review round plus the
null-filled case, no row for an accepted or `ok` run (including an `ok` run that
lands in the stop branch), and an absent or throwing bus leaving the report,
hand-off, and notification intact. Verified on this checkout: the new tests pass
(12/12), the neighbouring loop command and hand-back suites pass (31/31), and
`npm run typecheck` is clean.
