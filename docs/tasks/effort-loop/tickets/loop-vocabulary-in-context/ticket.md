---
type: ticket
subtype: feature
title: Add the loop's vocabulary to CONTEXT.md
status: stable
workflow_state: ready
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
