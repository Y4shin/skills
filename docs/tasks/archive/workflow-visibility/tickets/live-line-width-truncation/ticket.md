---
type: ticket
subtype: feature
title: Truncate the rendered lines to the width they are given
status: deprecated
workflow_state: done
blocked_by: []
size: m
---

The architecture's inlined decision says segment text is plain, single-line, and truncated to the terminal width by the renderer. Neither renderer does it: `composeLiveLine` takes no width, and `renderEffortBlock` ignores the `render(width)` argument the tool result renderer receives. A narrow terminal relies on the host to wrap, and a long line can wrap mid-mark.

## What to build

Make the two renderers honour the width they are given.

- `renderEffortBlock(state, width?)`: when a width is supplied, truncate each produced line to it, with an ellipsis (`…` or `...`, choose one and use it consistently) when the line is cut. With no width, return the lines unchanged, so the command path is unaffected.
- The `tw_effort_state` result renderer forwards the width it receives to `renderEffortBlock`, so the block fits the pane the tool draws into.
- The live line is set through `ui.setStatus`; no width is available at composition time. Leave its behaviour to the host's status surface, and record that in the implementation note rather than inventing a width.

## Acceptance criteria

- [ ] `renderEffortBlock` truncates each line to a supplied width and never exceeds it.
- [ ] A truncated line ends with the chosen ellipsis; a line that fits is unchanged.
- [ ] No width means no truncation, so `/effort-status` output is byte-identical to today.
- [ ] The tool result renderer passes its width through.
- [ ] Tests cover a narrow width, an exact-fit width, and the no-width path.

## Context

- `src/core/effort-view.ts` holds `renderEffortBlock` and `renderEffortLine`.
- `src/tools/status.ts` holds `renderEffortStateResult`.
- `src/core/status-line.ts` holds `composeLiveLine`, unchanged by this ticket.
- The effort's architecture, inlined decisions, states the truncation requirement.

## Implementation notes

`renderEffortBlock(state, width?)` now fits each line to a supplied width through a private `fit` and one `ELLIPSIS = "…"` (U+2026, one character), so a cut line is exactly `width` long. Lines that fit are untouched, a non-positive width yields an empty line, and no width returns the lines unchanged, so `/effort-status` output is byte-identical.

`renderEffortStateResult` renders the block inside the component's `render(width)` callback and forwards that width. `src/core/status-line.ts` and `src/live-line.ts` are untouched: the live line is set through `ui.setStatus`, where no width exists at composition time, so wrapping stays the host's job. The entry renderer and the refusal branch also stay unwidthed by design.

Width is measured in string length, not terminal cells. Every block line is ASCII apart from the marker today, so the measure is exact; wide or combining characters would need a display-width measure. Five tests cover a narrow width, an exact fit, a fitting line left whole, the no-width path, and the tool renderer's forwarding.
