---
type: ticket
subtype: feature
title: Mark the two old skills deprecated and document the loop command
status: stable
workflow_state: ready
blocked_by:
- loop-command-and-state
size: s
---

## What to build

The operator can see that the loop is the preferred path and that the two old
skills stay reachable as the fallback.

- `implement-ticket` and `finalize-effort` are marked deprecated in their
  descriptions and in their docs pages, naming `/effort-loop` as the preferred
  path. Both skills stay shipped, registered in the package manifest, and
  reachable; nothing about their toolset or behaviour changes.
- The README lists the two skills as deprecated and documents the
  `/effort-loop` command: what it does, when to run it, and that the archive,
  changesets, and landing stay with the operator's yes after the loop hands
  back.
- The overview router names `/effort-loop` as the preferred implementation and
  close path and routes to the two skills only as the fallback.

## Acceptance criteria

- [ ] Both skills' descriptions and docs pages carry the deprecation note and name the loop as preferred.
- [ ] Both skills remain in the package manifest and their existing structure tests pass.
- [ ] The README documents the `/effort-loop` command and marks the two skills deprecated.
- [ ] The overview router points at the loop first and the two skills as fallback.
- [ ] Prose checks pass: no em-dashes, project vocabulary from the glossary.

## Blocked by

- `loop-command-and-state`
