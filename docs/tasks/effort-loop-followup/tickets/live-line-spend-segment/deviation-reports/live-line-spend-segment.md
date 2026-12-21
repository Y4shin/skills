---
type: deviation report
title: Deviation report for live-line-spend-segment
status: stable
---

## Deviation report: live-line-spend-segment

Reviewed at `ticket/live-line-spend-segment` against `effort/effort-loop-followup`
(4 commits, 4 files, +379 / -4; 3 source files, +68 / -4) against the
architecture document's per-ticket contract 8 ("Live-line spend segment"), the
"Live-line seam" entry of "Seams and their contracts", the module layout's
"`src/live-line.ts` and `src/core/status-line.ts` own the live line and its
segment sources; the spend segment is one more source" entry, and the ticket's
four acceptance criteria. `npx vitest run` is 2396 tests passing across 65
files (11 of them in the new `tests/live-line-spend.test.ts`), and
`npx tsc --noEmit` is clean.

### API surface changes

- **Planned (contract 8, live-line seam):** "Exports the spend segment source
  over `SpendTotals` from `src/loop/journal.ts`, the in-memory totals the
  journal append updates, with `resetSpendTotals()` as the fresh-session seam."
  The seam adds that a source "returns `{ text, priority }`".
  - **Actual:** the source is
    `spendSegment(totals: SpendTotals): LiveSegment | null` in
    `src/core/status-line.ts`, re-exported from `src/live-line.ts`, with
    `LiveSegment = { text, priority }` and
    `SPEND_SEGMENT_PRIORITY = 15` in the composition module. `LiveLineInput`
    gains `spend?: string | null`, and `LiveSegmentSources` (the one segment
    map) gains `spend?: () => string | LiveSegment | null`, defaulting to
    `spendSegment(spendTotals(state.effort, root))` at draw time.
  - **Impact:** none. No dependent ticket consumes this surface; contract 8 is
    the whole of ticket 8 and no later contract names the segment. The
    architecture named no module or export names for it, and the module
    placement follows the module layout's own assignment of the segment
    sources.

- **Planned (live-line seam, segment shape):** a source owns a `priority` that
  "keeps it after the derived facts".
  - **Actual:** the priority is carried on the segment but has no consumer.
    `composeLiveLine` takes the segment as the pre-rendered `spend?: string`
    and pushes it after the derived facts and before `children` and `note`, as
    it already did for the other two optional segments, so the order is by
    composition rather than by comparing priorities. `readSegment` unwraps a
    `LiveSegment` to its `text` and drops the priority.
  - **Impact:** none today, since the spend segment is the only
    priority-carrying source. A future source that hands a bare `{ text,
    priority }` cannot reorder itself against the spend segment without a
    comparator in `composeLiveLine`, so the number is documentation rather than
    a mechanism.

- **Planned (ticket, criterion 1):** "an effort total and a current ticket
  total as one new segment". The total's rendering is not specified.
  - **Actual:** `$1.87 effort · $0.42 ticket`, the two totals joined with the
    line's existing ` · ` separator. `formatSpendCost` prints two decimals and
    escalates to four, then six, for totals below one cent, so a run's first
    sub-cent dispatches do not all read `$0.00`.

- **Planned (live-line seam):** "it is refreshed when the journal append
  happens ... with no timer and no redraw".
  - **Actual:** `appendJournalRow` updates the in-memory totals and schedules
    nothing; the segment is computed on the next scheduled refresh (a `tw_*`
    completion or session start). That is the ticket's own criterion 2 ("updates
    at the next redraw after a dispatch finishes, with no timer"), which the
    two phases of the seam sentence read together support, and two tests assert
    it: one spies on `setTimeout` across a journal append and a refresh, one
    drives a real `dispatchStep` and refreshes.
  - **Impact:** none. A dispatch that finishes with no `tw_*` completion after
    it shows the new total at the next tool completion or session start, not
    on its own.

- **Planned (live-line seam):** "An effort with no spend yet shows no invented
  total" (criterion 3).
  - **Actual:** `spendSegment` answers `null` when `effortCost` is zero and
    `currentTicket` is null, so a missing journal, a note-only journal and an
    empty totals bag all draw nothing. A journal whose only dispatch rows are
    zero-cost (a failed or unpriced dispatch) does draw `$0.00 effort · $0.00
    ticket`, because a ticket is named and its cost is a recorded zero rather
    than an invented one.
  - **Impact:** the one edge a reader should know: zero-cost rows produce a
    visible zero total; no rows produce no segment.

- **Planned (module layout, `src/pi.ts`):** the session-start handler resets
  the status diagnostic memory; `resetSpendTotals()` is ticket 7's export for
  "a fresh session".
  - **Actual:** `src/pi.ts` calls `resetSpendTotals()` beside
    `resetStatusDiagnosticMemory()` in the existing `session_start` handler.
    This is the first production call; without it a replacement session would
    keep the previous session's in-memory totals and draw a total for an effort
    that had not spent in it.
  - **Impact:** none. Two lines in a file other tickets also touch (`exec` and
    `sendMessage` wiring, `/wayfinder`); the import and the call do not
    conflict with them.

### Abstraction usage

- Used/was specified: **yes**. The segment reads `spendTotals` from
  `src/loop/journal.ts` (no second total, no second journal read and no
  `JSON.parse` of the journal here); it is written into the composition module
  the other two segments already go through, so the ` · ` join, the `off`
  level's cleared line and the note-last guarantee stay owned by
  `src/core/status-line.ts`; it rides the existing `LiveSegmentSources` map
  rather than adding a fourth trailing parameter to `refreshLiveLine`,
  `createLiveLine` and `registerLiveLine`; nothing in `src/loop/journal.ts`
  changed, so the append-to-totals wiring stays the one ticket 7 built; and no
  timer or polling exists anywhere in the change (one test asserts no
  `setTimeout` fires).
- The derived facts are untouched: the segment is appended after
  `positionSegment` and `detailSegment` and before the children and the note,
  so the line still starts with the phase, position and detail, and clears to
  `""` at the `off` level. A refresh with no spend renders the byte-identical
  line three existing test files already assert.
- `readSegment` still catches a throwing source, so a journal read that fails
  loses the segment and not the line, which is the guarantee the children
  source set in the previous effort.
- The spend lookup is skipped when the state pointer names no effort
  (`state.effort === ""`), so a session in a repository with no effort draws no
  journal read at all.

### Out-of-scope changes

- `src/pi.ts`: the one call to `resetSpendTotals()` in the existing
  `session_start` handler, plus its import. Required to honour the
  fresh-session half of `resetSpendTotals()` that ticket 7 exported and the
  "no invented total" criterion across a session replacement.
- Tests: new `tests/live-line-spend.test.ts` (11 tests in 4 describes, one per
  acceptance criterion). No existing test file changed.
- Nothing removed. No shipped skill, docs page, `README.md` or `CHANGELOG.md`
  changed: the live line has no user-facing docs page (the workflow docs pages
  describe skills, not the footer), and the settings documentation for this
  effort is ticket 16's.
- The working tree carries the loop's unstaged `docs/tasks/state.yaml`
  (`task: live-line-spend-segment`) and the pre-existing untracked `prototypes/`
  directory; this ticket committed neither. This report file is also left
  uncommitted.

### Ticket doc update needed?

yes. `## Implementation notes` should record: the segment source is
`spendSegment(totals: SpendTotals): LiveSegment | null` in
`src/core/status-line.ts`, re-exported from `src/live-line.ts`, with
`LiveSegment = { text, priority }` and `SPEND_SEGMENT_PRIORITY = 15`; the two
totals render as `$<effort> effort · $<ticket> ticket` with two decimals
(four, then six, below one cent); the segment draws nothing when the effort
total is zero and no ticket is named, so a zero-cost-only journal still shows a
`$0.00` line; `LiveSegmentSources.spend` is overridable and unwraps either a
string or a `LiveSegment` (the priority is not compared, ordering is positional
in `composeLiveLine`); the totals come from ticket 7's in-memory `spendTotals`
(seeded from the journal on first read, updated by each append), so the segment
changes at the next scheduled refresh with no timer, and the `ticket` total is
the last ticket a dispatch row named, not the artifact in flight when the two
differ; and `src/pi.ts` now calls `resetSpendTotals()` at session start.

### User attention needed?

no. Scope is unchanged and all four acceptance criteria hold on this checkout:
the source renders both totals and the refreshed footer carries
`$0.85 effort · $0.60 ticket` as one new segment (two tests); the segment
updates on the next refresh after a journal append and after a real
`dispatchStep`, with no `setTimeout` fired (two tests); an effort with no
journal, a note-only journal, and empty totals each draw no dollar sign and no
segment (three tests); and at `phase`, `position` and `detail` the line with a
spend segment starts with the unchanged derived line, the segment sits between
the derived facts and the children, the note stays last, and the `off` level
still draws nothing (four tests). `npx vitest run` is 2396 tests passing across
65 files and `npx tsc --noEmit` is clean.

One forward note, not blocking: `LiveSegment.priority` is the architecture's
seam shape but not a mechanism. If a later source needs to sit ahead of or
behind the spend segment, `composeLiveLine` needs to take `LiveSegment`s (or a
sorted optional-segment list) instead of the four pre-rendered strings it takes
today; the number already exported is the value to sort on.
