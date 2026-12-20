---
type: ticket
subtype: feature
title: Mark the two old skills deprecated and document the loop command
status: deprecated
workflow_state: done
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

## Implementation notes

Landed the deprecation in both skills' descriptions, first body paragraphs, docs pages, and the overview router; `README.md` gained the `## The effort loop` section; `package.json` and `src/` are untouched.

Contracts later tickets must honour:

- Two files beyond the architecture's section 9 file list changed because `AGENTS.md` requires them whenever a promoted skill's description or routing changes: `skills/engineering/README.md` and `docs/engineering/task-workflow-overview.md`.
- `tests/deprecation-docs.test.ts` (19 tests) pins exact phrases in the README, the router, the two skill descriptions, the docs pages, the manifest membership, the em-dash ban, and vocabulary. Rewording any of that prose requires updating the pins.
- The README and router prose describe the hand-back, the stop list, and the close tools that tickets 5 through 8 land. Until then the prose leads the code.
- The documented command name `/effort-loop` matches `LOOP_COMMAND = "effort-loop"`; the documented budget setting `taskWorkflow.loop.ticketBudget` with default 5 matches `readLoopSettings`.
