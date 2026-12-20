---
type: ticket
subtype: feature
title: Mechanical close-out, local tags, and the level-close reconcile
status: stable
workflow_state: ready
blocked_by:
- loop-ticket-chain
size: m
---

## What to build

After a ticket lands, the loop closes it out from code and moves to the next
ready ticket in level order, then reconciles the architecture at the end of the
level.

- The inlined close-out, in order, with the writers called in process by the
  loop's code and no child holding a workflow tool:
  - the CI gate: the project's CI command is detected from the repo tooling and
    the testing guide, run by code, and, when red, a fix-forward agent step
    repairs it on the effort branch and the gate re-runs; a still-red gate stops
    the loop and hands the effort back;
  - the knowledge harvest agent step, returning the documentation updates and
    the ticket note text; the code commits the documentation updates;
  - the changelog entry through the changelog writer;
  - done-marking through the done writer, after the changelog references the
    slug;
  - the finalizable check, with any anomaly surfaced in the report;
  - the state pointer cleared and the ticket note written, committed together
    so the tracked pointer never crosses into the next ticket's checkout dirty;
  - the push step exactly as the profile's push policy renders it, carrying no
    tags;
  - the completion tag, created with `--no-sign`.
- The loop then continues to the next ready ticket in dependency-level order,
  the level barrier holding: level N+1 starts only after every ticket in level
  N is done.
- Level close: after every ticket of a level is done and the level holds
  feature tickets, the reconcile agent names the corrected architecture
  sections and the code writes each through the architecture writer. A
  reconcile failure retries once, then stops to the operator.
- The three close-out agents get their definitions here, with structured
  outputs and no workflow tool in their allowlists.

## Acceptance criteria

- [ ] On a fixture effort with two ready tickets, the command closes out the first, marks it done, tags it, commits the note and cleared pointer together, pushes without tags, and then works the second.
- [ ] The changelog is written before done-marking, and the done writer's refusal order is respected.
- [ ] A red CI gate dispatches the fix-forward step on the effort branch and re-runs; a second red stop hands the effort back.
- [ ] The knowledge harvest's documentation updates are committed and its note reaches the ticket note writer.
- [ ] The push step follows the profile's push policy and the remote carries none of the loop tags.
- [ ] The level barrier holds: a level-1 ticket waits until every level-0 ticket is done.
- [ ] The level-close reconcile writes corrected sections through the architecture writer and retries once before stopping.
- [ ] Tests cover the close-out order, the writer calls, the tags, the push, and the level barrier against a fixture tree and a temp git repository with a bare origin.

## Blocked by

- `loop-ticket-chain`
