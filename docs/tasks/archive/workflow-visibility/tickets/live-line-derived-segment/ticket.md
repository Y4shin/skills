---
type: ticket
subtype: feature
title: "Live footer line: phase, position and artifact in flight"
status: deprecated
workflow_state: done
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

## Implementation notes

live-line-derived-segment puts a live footer line under the effort view: the phase a run is in, the position inside it, and the artifact in flight, with how much it says controlled by a setting. Line format, chosen here because the spec named none: `off` clears the line; `phase` draws `implement-ticket`; `position` draws `implement-ticket: beta (ticket 2 of 4)`; `detail` draws `implement-ticket: beta (ticket 2 of 4) · workflow-visibility, 3 remaining`. Children, then note, append after the derived segments with ` · `, so the note is last by construction; this ticket leaves both slots empty and tickets 5 and 6 fill them. The ordinal is `done + (inFlight ? 1 : 0)`, clamped at `total`; with nothing in flight the segment degrades to `2 of 4`, and with `total === 0` it disappears. `remaining` at the `detail` level is `total - done`, so an in-flight artifact still counts as remaining; a phase with no remaining work draws the effort slug alone.

Where the code lives: the pure composition in `src/core/status-line.ts` (`LIVE_DETAIL_LEVELS`, `isLiveDetail`, `composeLiveLine`, cumulative through one `parts` array so `phase` is a prefix of `position`, which is a prefix of `detail`); the settings read in `src/core/repo-gate.ts` as `readStatusSettings(cwd, deps?)` (project before global through the existing `settingsPaths`/`pickSetting` seam, `DEFAULT_LIVE_DETAIL = "position"`, an unknown value returns the default and pushes exactly one diagnostic naming `taskWorkflow.status.live`); the phase mapping plus refresh controller in `src/live-line.ts`; wired from `src/pi.ts` beside `registerEffortStatus`. The status key is `"task-workflow"`.

The phase is never read from disk: `openPhase(activeTools)` maps the active tool set through `openSkillsIn` from `src/disclosure.ts`, the same registry the opener uses, so a nested discipline draws nothing. The position is re-read on every refresh from the phase-state module alone, `effortFacts(scanMemo(root)(), dir, archived)` then `phaseState(facts)`, and `scanMemo` builds a new memo per call, so nothing is remembered between refreshes. No phase, step or count is written to disk; the test snapshots `docs/tasks` byte-identical across a refresh.

Triggers: `tw_open` and `tw_close` are `tw_*` tools, so their completions are the phase-open and phase-close refreshes; there is no separate open or close listener. Any other `tw_*` completion refreshes too (`tw_get`, `tw_next`, `tw_feedback`), including a refusal, and non-workflow tools do not. The session-start refresh rides the entry's existing `session_start` handler instead of adding a second one, so `tests/gate-factory.test.ts` keeps its "exactly one `session_start` handler" assertion. Coalescing is one queued closure behind a single `setTimeout(..., 0)`; the active tool set is read when the queued read runs, so the newest phase wins and a burst produces one read. A queued read whose session is gone fails open and drops the read rather than throwing into the session lifecycle.

Divergences, also in the deviation report: `src/live-line.ts` is a module the architecture's layout does not name (it put the live-line listeners in the entry file, which now only imports and calls them); `LiveLineInput` carries an extra `effort: string`, because the `detail` level draws the slug; `pickSetting` gained an optional `label` so `taskWorkflow.status.live` does not report itself as `taskWorkflow.git.live`; `readStatusSettings` and `statusBlockOf` are new surface in the settings seam, and `statusBlockOf` adds one diagnostic class the ticket did not ask for (a `taskWorkflow.status` that is not an object); the session-start refresh is scheduled unconditionally, including in a repo where the footer would never draw. No foreign test was edited.

Tests: `tests/live-line.test.ts` (25 tests) covers the composition as a pure function including the superset/prefix property and the note-last ordering, `off`/`phase`/`position`/`detail`, settings precedence and the single diagnostic, clearing on close and on a session with no phase, the trigger set and burst coalescing, and artifact-read freshness (write an artifact, refresh, see the new position). The full suite (1687 tests) passes on the merge target.

Residual risks and dead surface: the line is event-driven, so work that produces no `tw_*` completion shows the position as of the last refresh; an unknown `taskWorkflow.status.live` reports one diagnostic per refresh with no cross-refresh dedupe; the coalescer defers through a `setTimeout(0)` one-shot, so a refresh lands just after the turn rather than synchronously inside it; `composeLiveLine` also returns a `LiveLineStructured` payload that nothing in `src/` consumes yet (the effort view shipped on `phaseState` in tickets 2 and 3, and tickets 5 and 6 use the `children`/`note` inputs); and `refreshLiveLine` has no parameter by which tickets 5 and 6 can hand it the two optional strings, so each will edit a function this ticket owns.
