---
type: ticket
subtype: feature
title: "Live footer line: phase, position and artifact in flight"
status: stable
workflow_state: ready
blocked_by:
- extract-phase-state
size: l
---

## What to build

While a workflow skill runs, the footer names where the run is: the phase, the position inside it, and the artifact in flight. The line clears when the phase closes, and how much it says is a setting.

The phase comes from the extension's own open state, never from disk. The counts come from one bounded read of the effort's artifacts per refresh, never from a remembered number. A refresh runs on a workflow tool completing, on a phase opening, on a phase closing, and on a session start, and a burst of completions produces one read.

Detail is read from `taskWorkflow.status.live`, with `off`, `phase`, `position` and `detail`, defaulting to `position`. The project settings file wins over the user file, an unknown value falls back to the default with one diagnostic, and the levels are cumulative: `detail` is a superset of `position`, which is a superset of `phase`.

Composition is a pure function of the phase, the position, an optional children segment and an optional note segment, drawn in that fixed order. This ticket leaves the last two empty, and defines the slots the next two tickets fill.

## Acceptance criteria

- [ ] With a phase open and detail `position`, the footer reads like a sentence naming the phase, the artifact in flight and the position within the effort's total of that kind.
- [ ] `off` clears the line; `phase` drops the position; `detail` adds the effort slug and any remaining count.
- [ ] The project settings file overrides the user file; an unknown value falls back to the default and reports one diagnostic.
- [ ] Closing the phase clears the line; a session with no phase shows nothing.
- [ ] A refresh happens on a workflow tool completing, a phase opening, a phase closing and a session start, and only then; a burst is coalesced into one read.
- [ ] After a workflow tool writes an artifact, the position on the next refresh reflects the artifact, not a counter held in memory.
- [ ] The composition function is tested as a pure function, including that each level is a superset of the level below and that the note slot is last.
- [ ] No phase, step or count is written to disk.

## Blocked by

- `extract-phase-state`: the position and the per-phase counts come from the one phase-state module.
