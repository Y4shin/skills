---
type: ticket
subtype: feature
title: Split the loop command module and drop the repeated report literal
status: stable
workflow_state: ready
blocked_by: []
size: m
---

## What to build

`src/loop/command.ts` stops being the one place every loop behaviour change touches, and the refusal path builds its report object once.

- The module holds the command registration and handler, report derivation, five renderers, the handler, ticket driving, close-out and review driving, tool activation, and the hand-back. The seams that belong to one concern (the drive loop, the hand-back, the report rendering) move to their own modules with the architecture document updated to match.
- The sixteen-field `LoopReport` literal is built once on the refusal path instead of being repeated for the renderer and the return.
- Public behaviour, report text, and the seams the tests use are unchanged; the existing loop tests keep passing without rewrites beyond import paths.
- `src/loop/command.ts`'s line count drops substantially, and the change is a move, not a rewrite: no behaviour change rides along.

## Evidence

Finding 11 of `docs/tasks/effort-loop/review.md`; `src/loop/command.ts` at 950 lines.
