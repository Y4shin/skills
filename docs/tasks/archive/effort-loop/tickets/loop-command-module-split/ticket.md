---
type: ticket
subtype: feature
title: Split the loop command module and drop the repeated report literal
status: deprecated
workflow_state: done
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

## Implementation notes

`src/loop/command.ts` was split into four modules: `command.ts` (265 lines), `report.ts` (275), `handback.ts` (127), `drive.ts` (361). All moved public names are re-exported from `command.ts`, so caller and test import paths are unchanged; `chainBriefFor` and `currentChainPosition` sit in `drive.ts` to avoid an import cycle between the two modules.
`emptyReport` is the one `LoopReport` literal and `refuseReport` the one refusal helper; `markStopped` is `stopped = true` plus `refuseReport(report, OPERATOR_STOP_REASON)`. `renderReport` is the renamed module-private `describe`.
The architecture document's `Module layout`, `What to reuse, and not build twice`, and `Per-ticket contracts` sections were updated by the parent through `tw_write_architecture` after the chain landed, because a chain worker has no `tw_write_architecture` and the docs/tasks write lockdown refuses its edit.
