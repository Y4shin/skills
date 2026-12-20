---
type: ticket
subtype: feature
title: Effort review, triage, ticket creation, budget, and loopback
status: stable
workflow_state: ready
blocked_by:
- loop-end-of-effort-pass
- review-writer-severity-and-marker
size: l
---

## What to build

The loopback that makes the loop a loop: when no ticket remains, the loop
reviews the effort, turns what the review finds above a nitpick into tickets,
works them, and reviews again until nothing above a nitpick is left.

- The close reconcile runs before the review and its record (done, none, or
  unavailable) goes into the review write the archive gate reads.
- The holistic effort review is read-only and two-level: the effort's claim
  (the map's success test and non-goals still describe what landed) and the
  delivered code. Every finding carries a severity.
- Triage dispositions every finding through the review writer: a major finding
  gets its own ticket, related minor findings combine into one ticket, and a
  nitpick is recorded as informational and never ticketed.
- Ticket creation goes through the ticket creator in dependency order. A fix
  that would live under the task tree and a documentary finding already true in
  code and tests are informational by construction.
- A candidate follow-up effort stops the loop with the proposal; no follow-up is
  created without the operator's explicit yes, and one that is accepted carries
  the origin effort as a field.
- The budget counts tickets created after the first review and compares them to
  `taskWorkflow.loop.ticketBudget`; reaching it stops the loop and hands the
  effort back instead of continuing.
- When tickets were created, the loop returns to the ticket state and works
  them.
- When nothing above a nitpick remains, the loop writes the review with the
  accepted-for-archival marker and deletes the effort's loop tags.
- The two review agents get their definitions here, with structured outputs and
  no workflow tool in their allowlists.

## Acceptance criteria

- [ ] On a fixture effort with findings above a nitpick, the command dispositions every finding, creates the tickets through the ticket creator, returns to the ticket state, works them, and reviews again.
- [ ] A major finding gets one ticket of its own; related minor findings combine into one ticket; nitpicks are informational and never ticketed.
- [ ] A follow-up candidate stops the loop with no creation until the operator's yes.
- [ ] Reaching the budget stops the loop and reports the count against the setting.
- [ ] When nothing above a nitpick remains, the review carries the accepted-for-archival marker and the local tags are gone.
- [ ] The archive gate still accepts the effort: every finding has a disposition and the reconcile record is present.
- [ ] Tests cover the loopback, the severity-to-disposition mapping, the budget count, the follow-up stop, and the accepted marker.

## Blocked by

- `loop-end-of-effort-pass`
- `review-writer-severity-and-marker`
