---
type: ticket
subtype: feature
title: Add the loop's vocabulary to CONTEXT.md
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

## What to build

`CONTEXT.md` carries the terms the loop's docs and agents already use, so the repository's ubiquitous language matches what shipped.

- Entries for effort loop, loop state (open tickets, ready for review, accepted for archival), ticket budget, hand-back, and accepted for archival, each in the file's existing voice and with the meaning the code and the README give it.
- The terms already in `README.md`, `skills/engineering/README.md`, `docs/engineering`, and `agents/loop-*.md` read against the new entries; a term the loop introduced is either defined or renamed to match.
- No behaviour changes and no other document rewritten.

## Evidence

Finding 7 of `docs/tasks/effort-loop/review.md`; `CONTEXT.md` declares itself the ubiquitous language of the package.

## Implementation notes

`CONTEXT.md` gained five glossary entries in the file's existing voice, each with an `_Avoid_` line: `Effort loop`, `Loop state`, `Ticket budget`, `Hand-back`, `Accepted for archival`, plus two `## Relationships` bullets. `Loop state` is one entry naming all three states rather than three separate entries.
Three one-line prose renames landed to match: `ready for archival` became `accepted for archival` in `README.md` and `skills/engineering/task-workflow-overview/SKILL.md`, and `handback` became `hand-back` in `docs/engineering/implement-ticket.md`. Seven pins in `tests/skills.test.ts` guard the entries and the absence of both variants across the live loop prose (history under `docs/tasks/` and `prototypes/` is outside the guard).
No source or behaviour changed.
