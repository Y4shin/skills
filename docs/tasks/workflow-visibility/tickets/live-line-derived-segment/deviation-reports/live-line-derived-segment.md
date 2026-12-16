---
type: deviation report
title: Deviation report for live-line-derived-segment
status: stable
---

## Deviation report: live-line-derived-segment

### API surface changes

- **Planned:** a "status composition" module that composes the line "as a pure
  function of `(phase, position, children, note, detailLevel)`", owns "the
  cumulative level thresholds" and "the segment order", and returns "the string
  to hand to the status surface and, separately, the structured form the effort
  view needs". The detail level is read "through the existing seam... one more
  `pickSetting` call". Refresh is "triggered by: a `tw_*` workflow tool
  completing, a phase opening, a phase closing, and a session starting",
  coalesced, with no timer and no carried count. The extension entry "registers
  ... the live-line listeners". Contract for tickets 5 and 6: "the composition
  takes optional child and note segments, so neither modifies the derived
  segment's code path".
- **Actual:** four surfaces, one of them a module the architecture's layout
  does not name.
  - `src/core/status-line.ts` (the planned composition module):
    `LIVE_DETAIL_LEVELS`, `LiveDetail`, `DEFAULT_LIVE_DETAIL = "position"`,
    `isLiveDetail`, `LiveLineArtifact`, `LiveLinePosition`,
    `LiveLineInput { phase, effort, position, detail, children?, note? }`,
    `LiveLineStructured`, `LiveLineOutput { line, structured }`,
    `composeLiveLine(input)`. Cumulativity is real and structural: one `parts`
    array, `position` guarded by `detail === "position" || "detail"`, `detail`
    by its own level, children then note appended after, so `phase` is a prefix
    of `position`, which is a prefix of `detail`. The note is last by
    construction, and the test asserts the prefix property and the ordering.
    **Input carries an extra `effort: string`**, which the architecture's
    five-field signature omitted (the `detail` level draws the slug, so it has
    to come from somewhere).
  - `src/core/repo-gate.ts`: new `StatusSettings { live, diagnostics }` and
    `readStatusSettings(cwd, deps?)`, a `statusBlockOf` helper, and
    `pickSetting` gains an optional `label?: string`. The git diagnostic text is
    unchanged (the label defaults to the old `taskWorkflow.git.${path}` form).
    Precedence is project, then global, then `DEFAULT_LIVE_DETAIL`; an unknown
    value returns the default and pushes exactly one diagnostic naming
    `taskWorkflow.status.live`.
  - `src/live-line.ts`: a module the architecture's "Module layout" does not
    list (the architecture puts "the live-line listeners" in the extension
    entry). Exports `LIVE_STATUS_KEY = "task-workflow"`,
    `LiveStatusSurface`, `LiveState`, `openPhase(activeTools)` (iterates
    `PHASES` over `openSkillsIn`, so a nested discipline draws nothing),
    `liveStateFor(root, activeTools)`, `refreshLiveLine(root, activeTools, ui)`,
    `LiveLineController { schedule }`, `createLiveLine(pi, refresh?)`,
    `registerLiveLine(pi, refresh?)`.
  - `src/pi.ts`: `registerLiveLine(pi)` called unconditionally beside
    `registerEffortStatus(pi)`; the first read is `liveLine.schedule(ctx)` added
    inside the existing `session_start` handler (not a second handler); one
    `tool_execution_end` listener filtered on `event.toolName.startsWith("tw_")`.
- **Impact:** tickets 5 and 6 get the slots they were promised
  (`children?: string | null`, `note?: string | null`), and the derived segment's
  rendering path is untouched by them, as the architecture requires. What the
  architecture does not provide is the other half of that seam: `refreshLiveLine`
  calls `composeLiveLine` with `phase`, `effort`, `position` and `detail` only,
  and has no hook by which a note store or a subagent client could hand it the
  two optional strings. Ticket 5 and ticket 6 will therefore each edit
  `refreshLiveLine` (a parameter, an injected getter, or a direct import), which
  is exactly one caller-side change per ticket that the contract implies does
  not exist. Separately, `LiveLineStructured` has **no consumer in `src/`** (only
  `tests/live-line.test.ts` reads it): the "structured form the effort view
  needs" was already answered by `renderEffortBlock` over `phaseState` in tickets
  2 and 3, and ticket 3's text result is one line built elsewhere. Tickets 5 and
  6 consume the `children`/`note` **inputs**, not this output, so nothing is
  scheduled to adopt it.

### Abstraction usage

- Used/was specified: **mostly yes, with one seam edit and one unused out-port.**
  - The phase is in-process, as required: `openPhase` maps the active tool set
    through `openSkillsIn` from `src/disclosure.ts`, the same registry the opener
    uses. No phase field is read from `state.yaml` and no phase is inferred from
    artifacts.
  - The position comes from ticket 1 alone: `effortFacts(scanMemo(root)(), dir,
    archived)` then `phaseState(facts).phases.find(...)`, so `done`, `total` and
    `inFlight` are the module's own answers, never recomputed. `total` for
    `implement-ticket` is the ticket count, so "position within the effort's
    total of that kind" holds literally for the phase that matters most.
  - Artifact-read freshness holds: `scanMemo(root)` builds a *new* memo per call
    (`scanMemo`'s own doc says the memo never outlives the invocation), so each
    refresh scans, and the test that writes `beta` as done and re-reads gets
    `done: 2, inFlight: null` and a redrawn line.
  - The effort comes from `loadState(root).map` (the effort pointer) plus the
    shared `resolveEffort`, with a refusal falling back to the pointer text
    instead of throwing.
  - Settings go through the existing seam: `settingsPaths`, `readSettingsJson`,
    `getTaskWorkflow` and `pickSetting`, with no new file reader and no
    environment variable.
  - `ui.setStatus(LIVE_STATUS_KEY, undefined)` on a cleared line matches the
    extension UI signature; `notify` is read as optional on the narrowed surface.
  - The one seam edit: `pickSetting` gained a `label` option. Small and
    backward compatible, but it is a change to the git settings picker's
    diagnostics plumbing, made so `taskWorkflow.status.live` does not report
    itself as `taskWorkflow.git.live`.
  - The one unused out-port: `structured`.

### Out-of-scope changes

- `src/core/repo-gate.ts` gains `readStatusSettings`, `StatusSettings` and
  `statusBlockOf`. The architecture's "Modified" list names the gate family, the
  archive tool family, the extension entry and the disclosure registry, not this
  module (it is the settings seam the architecture says to reuse, so the change
  is where it belongs, but it is not a listed modification).
- `statusBlockOf` adds a second diagnostic class the ticket did not ask for: a
  `taskWorkflow.status` key that is not an object reports
  `taskWorkflow.status is not an object in <scope> settings, using defaults`.
  Defensible (it matches the malformed-profile behaviour), and beyond the
  "unknown value" wording.
- `src/live-line.ts` is a new module where the architecture placed the listeners
  in the entry file. The entry only imports and calls it.
- The refresh is scheduled unconditionally at session start, including a gated
  or workflow-disabled repo, where it reads settings and the effort tree and then
  clears a footer that was never drawn. Harmless, not specified.
- No foreign test was edited. `tests/gate-factory.test.ts` keeps its "exactly one
  `session_start` handler" assertion, and the entry satisfies it by scheduling
  from the existing handler.
- `docs/tasks/state.yaml` is dirty in the worktree (`task:
  live-line-derived-segment`, dispatch's pointer change). It is not part of the
  ticket's commits and nothing is staged.

### Ticket doc update needed?

**Yes.** Append to `## Implementation notes`:

- Line format, chosen here because the spec named none. `off` clears. `phase`:
  `implement-ticket`. `position`: `implement-ticket: beta (ticket 2 of 4)`.
  `detail`: `implement-ticket: beta (ticket 2 of 4) · workflow-visibility, 3
  remaining`. Children then note are appended after the derived segments with
  ` · `, so the note is always last. The ordinal is `done + (inFlight ? 1 : 0)`,
  clamped at `total`; with nothing in flight the segment degrades to
  `2 of 4`, and with `total === 0` the segment disappears.
- `remaining` at the `detail` level is `total - done`, so an in-flight artifact
  still counts as remaining; a phase with no remaining work draws the effort slug
  alone.
- Where the code lives: composition in `src/core/status-line.ts`, the settings
  read in `src/core/repo-gate.ts` as `readStatusSettings`, the phase mapping plus
  refresh controller in `src/live-line.ts`, wired from `src/pi.ts`. The status
  key is `"task-workflow"`.
- Trigger mapping: `tw_open` and `tw_close` *are* `tw_*` tools, so their
  completions are the phase-open and phase-close refreshes; there is no separate
  open/close event listener. Any other `tw_*` completion refreshes too
  (`tw_get`, `tw_next`, `tw_feedback`), including a refusal. The session-start
  refresh rides the entry's existing `session_start` handler.
- Coalescing is one queued closure behind a single `setTimeout(..., 0)`; the
  active tool set is read when the queued read runs, so the newest phase wins. A
  queued read whose session is gone is swallowed, not thrown.
- An unknown `taskWorkflow.status.live` reports **one diagnostic per refresh**,
  not once per session (`ui.notify` at `info`).
- `composeLiveLine` also returns `LiveLineStructured`, which nothing in `src/`
  consumes yet; tickets 5 and 6 use its `children`/`note` inputs instead.
- `tw_archive_effort` clears `state.yaml`'s `map` pointer, so an archive phase
  that is still open draws the phase alone: no effort slug and `0 of 0`.

### User attention needed?

**Yes**, on three points.

1. **`LiveLineStructured` is dead surface** (`src/core/status-line.ts`). The
   architecture assigns it to "the effort view", which shipped in tickets 2 and
   3 on `phaseState` instead. Either a later ticket adopts it (unlikely: 5 and 6
   take inputs) or it should be removed, since the test is currently its only
   reader and a test-only export is a false floor.
2. **"One diagnostic" is per refresh, not per session.** An unknown value in
   `.pi/settings.json` will emit one `info` notification on every `tw_*`
   completion and every session start. The residual-risk note in the
   implementation result acknowledges it; the ticket's wording could be read
   either way, and repeated notifications during a phase are noise the operator
   cannot dismiss.
3. **The children/note seam stops at the composer.** `refreshLiveLine` has no
   parameter for either string, so tickets 5 and 6 each modify a function this
   ticket owns, contrary to "neither modifies the derived segment's code path".
   Cheapest fix is to give `refreshLiveLine` optional `children`/`note` sources
   now, while the function is new.
