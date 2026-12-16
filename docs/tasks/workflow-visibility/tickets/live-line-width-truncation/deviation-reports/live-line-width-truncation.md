---
type: deviation report
title: Deviation report for live-line-width-truncation
status: stable
---

## Deviation report: live-line-width-truncation

### API surface changes
- **Planned:** `renderEffortBlock(state, width?)` truncates each produced line
  to a supplied width with one ellipsis marker and returns the lines unchanged
  when the width is absent; `renderEffortStateResult` forwards the
  `ToolRenderInput`/component width; `composeLiveLine` and the live line are
  untouched.
- **Actual:** Exactly that, in `src/core/effort-view.ts` and
  `src/tools/status.ts`. The new parameter is optional and trailing, so every
  existing caller compiles unchanged and the no-width path returns the same
  array contents as before (`/effort-status` output is byte-identical). One
  module-private `fit(line, width)` and `ELLIPSIS = "…"` (U+2026) carry the cut;
  neither is exported, so no public surface grew beyond the optional parameter.
  `renderEffortStateResult` now evaluates the block inside the component's
  `render(width)` callback, which is where the pane width already arrived.
  `src/core/status-line.ts` and `src/live-line.ts` are unchanged, and the
  live-line-no-width decision is recorded in `renderEffortBlock`'s docblock as
  the ticket asked.
- **Impact:** None on dependent tickets. The remaining follow-ons
  (`child-capability-gate`, `child-goal-bound`,
  `status-setting-diagnostic-dedupe`, `shared-status-helpers`) touch other
  modules. `ELLIPSIS` lives privately in `effort-view.ts`; if a later ticket
  wants one repository-wide marker (the `child-goal-bound` wording only claims
  one marker shared with its own singular form), it must be lifted into a
  shared module rather than reached for in place.

### Abstraction usage
- Used/was specified: yes. The existing pure-renderer idiom was reused: a pure
  function returning lines, asserted as strings at the same test seam
  (`tests/effort-status-command.test.ts`), and the tool renderer went through
  the existing `ToolResultComponent.render(width)` seam from
  `src/tools/support.ts` rather than a new one.

### Out-of-scope changes
- None in `src/`. Two test files gained five tests in total, all at existing
  seams. No documentation surface outside the renderer's docblock was touched;
  the ticket asked only for the implementation note.
- Deliberately not done: the refusal/error branch of `renderEffortStateResult`
  still draws the result content lines verbatim and untruncated. The ticket
  scoped width forwarding to `renderEffortBlock`; widening it to the refusal
  text would change the command's own wording surface and is unspecified.
- Pre-existing, not this ticket's: the worktree carried an uncommitted
  `docs/tasks/state.yaml` change before the branch started. It was left
  unstaged and unmodified.

### Ticket doc update needed?
Yes. Append to `## Implementation notes`:

- The marker is `…` (U+2026), one character, so a cut line is exactly `width`
  long rather than `width + 2`. Lines that fit are returned untouched; a
  non-positive width yields an empty line.
- Width is measured in string length (UTF-16 code units), not terminal cells.
  Every string the block currently emits is ASCII apart from the markers, so
  this is exact today; a future block line carrying wide or combining
  characters would need a display-width measure.
- The live line is set through `ui.setStatus`; no width exists at composition
  time, so `composeLiveLine` still returns an unbounded line and wrapping is
  left to the host's status surface. No width was invented for it.
- The `/effort-status` entry renderer still calls `renderEffortBlock(state)`
  without a width, so the stored block is drawn as before and the transcript
  pane keeps relying on the host to wrap. Only the tool result renderer is
  bounded.
- The refusal branch of the tool result renderer stays untruncated by design.

### User attention needed?
No. The signature change is additive and optional, the command path is
byte-identical, and no scope moved. The two items a reviewer may want to see
named are in the notes above: width is code units rather than display cells,
and the refusal text is not bounded.
