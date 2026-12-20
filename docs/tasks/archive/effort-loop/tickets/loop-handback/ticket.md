---
type: ticket
subtype: feature
title: Hand back to the main-thread agent with the close tools enabled
status: deprecated
workflow_state: done
blocked_by:
- loop-review-triage-loopback
size: s
---

## What to build

When the loop deems the effort ready to archive, it returns control to the
session's main-thread agent with the finishing tools enabled, so the operator's
yes can carry the last three acts.

- The handler enables the close tools on the session: the changeset writer, the
  archive tool, and the release helpers landing needs, added to the active set
  without dropping what is already active.
- A timeline entry records the run: the state reached, the tickets worked, the
  tickets the loop created, and what the operator needs to decide.
- A compact summary goes to the main-thread agent with a triggered turn: the
  state reached, what ran, what the loop created, and what needs the operator.
  Archival, changesets, and landing stay with the operator's yes.
- The hand-back happens only in a live session. In print mode the summary is
  returned as the command's output and no turn is triggered.
- The cancel path shares this ticket's surface: an operator stop cancels the
  in-flight delegation, halts at the next step boundary, leaves the tree
  re-derivable, and reports the stop.

## Acceptance criteria

- [ ] After the loop marks an effort accepted, the handler activates the close tools and leaves the rest of the active set in place.
- [ ] A timeline entry and a triggered summary message are sent in a live session, naming the state, what ran, what was created, and what needs the operator.
- [ ] In a non-live session the summary is returned as output and no turn is triggered.
- [ ] An operator stop cancels the in-flight delegation at the next step boundary and reports, with the tree left re-derivable.
- [ ] Tests cover the active-tool call, the message and entry payloads, the live-session guard, and the stop path against injected seams.

## Blocked by

- `loop-review-triage-loopback`

## Implementation notes

Landed the hand-back in `src/loop/command.ts` (tool activation, timeline entry, triggered summary, print-mode guard, operator stop) with `HAND_BACK_CLOSE_TOOLS` declared once in `src/disclosure.ts` and 6 tests in `tests/loop-handback.test.ts`; `src/pi.ts`'s stale read-only comment was corrected.

Contracts later work must honour:

- `HAND_BACK_CLOSE_TOOLS` is `tw_write_changesets`, `tw_archive_effort`, `tw_release_plan`, `tw_release_apply`. The release pair is already `activeByDefault`, so the effective activation is the changeset writer and the archive tool. `activateCloseTools` reads `getActiveTools()` and unions onto it with a Set, so nothing already active is dropped; `registerLoopCommand` wires the active-tool seams only when both `getActiveTools` and `setActiveTools` are functions.
- The entry and the triggered message happen on the accepted live hand-back only: `appendEntry("task-workflow.effort-loop", { effort, state, ran, worked, created, needsOperator, accepted })` and `sendMessage({ customType: "task-workflow.effort-loop-summary", content, display: true }, { triggerTurn: true })`. A stop reports through `report.stopped`, `report.refusal`, and notify, with no timeline entry.
- Print mode (`hasUI` false or absent) returns the summary on `LoopReport.summary` and in the report text, and activates, appends, and sends nothing.
- `LoopCommandDeps` carries `getActiveTools`, `setActiveTools`, `appendEntry`, `sendMessage`, `hasUI`, `stop`; `LoopReport` carries `stopped` and `summary`.
- The operator stop is `LoopCommandDeps.stop?: AbortSignal`, falling back to `ctx.signal`, threaded into `chain`, `closeout`, `effort-pass`, `review-loop`, and `delegate` deps; `delegate` emits `prompt-template:subagent:cancel` itself and settles `cancelled`, so `cancelDelegation` has no production caller. Production wiring is inert while the session is not streaming, since `ctx.signal` is undefined then.
- The four loop module deps interfaces gained an optional `signal?` solely to plumb the stop; no behaviour changes when it is absent.
- Re-invoking `/effort-loop` on an already accepted effort hands back again, appending another entry and sending another triggered turn.
