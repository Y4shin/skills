---
type: ticket
subtype: feature
title: Hand back to the main-thread agent with the close tools enabled
status: stable
workflow_state: ready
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
