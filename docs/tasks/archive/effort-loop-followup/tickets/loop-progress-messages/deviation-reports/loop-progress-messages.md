---
type: deviation report
title: Deviation report for loop-progress-messages
status: stable
---

## Deviation report: loop-progress-messages

Reviewed at `ticket/loop-progress-messages` against `effort/effort-loop-followup`
(3 commits, 7 files, +728 / -11; 5 source files, +103 / -11) against the
architecture document's per-ticket contract 21 ("Loop progress messages"), the
"Loop progress seam" entry of "Seams and their contracts", the module layout's
`src/loop/*` and `src/core/shape.ts` entries, and the ticket's four acceptance
criteria. `npx vitest run` is 2409 tests passing across 66 files (13 of them in
the new `tests/loop-progress.test.ts`), and `npx tsc --noEmit` is clean.

### API surface changes

- **Planned (contract 21):** "Exports `src/loop/progress.ts`: `LoopProgress`
  (`(event: LoopProgressEvent) => void`), `LoopProgressEvent`,
  `LOOP_PROGRESS_PREFIX` (`"effort-loop:"`) and `progressLine(event)`." The
  event carries `kind`, `effort` and optional `ticket`, `step` and `detail`.
  - **Actual:** exactly those four exports, plus one additive type
    `LoopProgressKind`, the seven-member union the `kind` field is typed by
    (`"effort-start" | "ticket-start" | "step" | "ticket-closed" |
    "level-reconciled" | "effort-pass" | "review"`). The field is inline in the
    contract, so the named alias is a convenience the contract did not ask for.
  - **Impact:** none. The union is exactly the contract's seven kinds; nothing
    keys on the alias name, and a dependent that writes its own union still
    typechecks against `LoopProgressEvent`.

- **Planned (contract 21, rendering):** `progressLine(event)` "renders one line
  starting with `effort-loop:` that names the effort and, where the event has
  them, the ticket, the step and the detail." The exact shape is not specified.
  - **Actual:** `effort-loop: effort <slug>: <kind>[: ticket <slug>][: step
    <step>][: <detail>]`, with the prefix as its own segment so the line begins
    `effort-loop: effort demo: step: ticket one: step tdd`. Each field goes
    through `core/shape.ts`'s `oneLine`, so a multi-line detail (a review stop
    reason, an effort-pass refusal) collapses onto the one line. An absent or
    empty ticket, step or detail is omitted rather than rendered as a gap.
  - **Impact:** none. Every acceptance criterion is phrased in terms of "starts
    with `effort-loop:`", "names the effort" and "carries ticket, step and
    detail where the event has them", all of which the line holds. Any future
    consumer that wants to parse the line rather than display it would need to
    pin the separator (`: `) and the `effort`/`ticket`/`step` labels.

- **Planned (loop progress seam, command wiring):** "`src/loop/command.ts` wires
  `progress` to `ctx.ui.notify(progressLine(event), "info")` when the session
  exposes notify."
  - **Actual:** the handler wires `progress` to the resolved `notify` seam it
    already computes (`deps.notify ?? context?.ui?.notify`), at `"info"`, and
    only when the caller supplied no `progress` of its own: an explicit
    `deps.progress` wins over the wiring, and a session with neither a
    `deps.notify` nor a `ctx.ui.notify` leaves `progress` absent. The wired
    handler object (`withProgress`) is what is handed to `driveEffort`,
    `handBack` and `stopHandOff`, so one notify seam runs the run's progress,
    its hand-back and its stop report. `LoopCommandDeps` already extends
    `DriveDeps`, so no new field was added for this.
  - **Impact:** none on later tickets. A caller that wants to observe progress
    in process (the tests do) passes `progress` and gets no notifications
    wired; a deps-supplied `notify` now also receives the progress lines, which
    is the same behaviour the accepted hand-back already had.

- **Planned (contract 21, emitted detail):** the seam lists the seven kinds and
  the six drive emissions; the value of `detail` per emission is not specified.
  - **Actual:** `level-reconciled` carries the ticket and `level <index>`;
    `effort-pass` carries the pass outcome, with the failing step and reason
    appended when the pass did not succeed; `review` carries the review
    outcome, with the reason appended on a stop. `ticket-start`, `ticket-closed`
    and `effort-start` carry the ticket or nothing and no `detail`. The chain's
    `step` events carry no `detail` (the position call has no per-step message
    to hand).
  - **Impact:** none. Every field is optional and informational; nothing in the
    loop reads a progress event back.

### Abstraction usage

- Used/was specified: **yes**. `progress.ts` renders through
  `src/core/shape.ts`'s `oneLine` rather than a hand-rolled newline strip, so
  the one-rendering-per-line invariant is the shared one; `src/core/shape.ts`'s
  docstring and the `shape-docstring-truth` list in `tests/skills.test.ts` were
  updated to name the new consumer, which is what that repo test demands of any
  new `oneLine` caller. `runTicketChain` emits from its existing `position`
  closure, so the progress step event and the `onPosition` state machine
  cannot drift: `ChainStepName` stays the one list of positions, and the
  `lastStep` guard makes "emits when its step position changes" a property of
  the seam rather than of each call site (all twelve named steps, including
  `planning-work`, `uncertainty`, `command-gate`, `diagnostic` and `split`,
  reach it through the same closure). `driveEffort` emits through the optional
  `deps.progress` seam only, and `drive.ts` forwards that one seam into
  `TicketChainDeps.progress` without a second translation.
- The info-level route is the notify seam alone: no `warn` call, no
  `sendMessage` and no `triggerTurn` appears in `progress.ts`, `drive.ts`'s
  emissions or the command wiring. The two command tests assert that the only
  triggered-turn message an accepted run sends is the hand-back summary and
  that no progress line ever reaches it.
- Nothing in the seam reads the tree, the journal or the delegation bus, and
  `prompt-layers` and the reporting modules are untouched: progress values are
  display text and never enter a prompt or a brief.

### Out-of-scope changes

- `src/core/shape.ts`: the module docstring gains "the loop's progress line" in
  its list of `oneLine` consumers (2 lines changed). Required by the existing
  `shape-docstring-truth` test in `tests/skills.test.ts`, which fails for any
  new `oneLine` consumer left off the list; both the file list and the pattern
  list in that test gained the matching entry.
- Tests: new `tests/loop-progress.test.ts` (13 tests in 5 describes, covering
  the renderer, the chain's step events on the happy and the three stopping
  paths, the drive's transition sequence across an accepted run, the command's
  notify wiring on an accepted and on a stopping run, and the two absent-seam
  cases). No existing test file changed apart from the `shape-docstring-truth`
  list above.
- Nothing removed. No shipped skill, docs page, `README.md`, `CHANGELOG.md` or
  `agents/` preset changed: the progress line is not a user-facing surface with
  a docs page, and the documentation sync for this effort is ticket 16's.
- The working tree carries the loop's unstaged `docs/tasks/state.yaml`
  (`task: loop-progress-messages`) and the pre-existing untracked `prototypes/`
  directory; this ticket committed neither. This report file is also left
  uncommitted.

### Ticket doc update needed?

yes. `## Implementation notes` should record: `progressLine` renders
`effort-loop: effort <slug>: <kind>[: ticket <slug>][: step <step>][: <detail>]`
through `core/shape.ts`'s `oneLine`, so a multi-line detail collapses and an
absent or empty ticket, step or detail is omitted; the module also exports the
additive `LoopProgressKind` union; the kinds and their details are
`level-reconciled` (`level <index>` plus the ticket), `effort-pass` (the pass
outcome, with step and reason on a failure) and `review` (the outcome, with the
reason on a stop), while `ticket-start`, `ticket-closed`, `effort-start` and
the chain's `step` events carry none; `runTicketChain` emits `step` from its
existing `position` closure behind a `lastStep` guard, so one event fires per
change of position across all twelve steps and a re-entry into the same step
(rung 2 back to `tdd`, say) does not repeat; `createLoopCommandHandler` wires
`progress` to the resolved `notify` seam (`deps.notify ?? ctx.ui.notify`) at
info level only when the caller passes no `progress` of its own, and
`LoopCommandDeps` inherits the field from `DriveDeps`; and `src/core/shape.ts`
plus the `shape-docstring-truth` list in `tests/skills.test.ts` now name
`src/loop/progress.ts` as a `oneLine` consumer.

### User attention needed?

no. Scope is unchanged and all four acceptance criteria hold on this checkout:
a registered `/effort-loop` run notifies at info level for effort start, ticket
start, step transitions, ticket close-out, level reconcile, the end-of-effort
pass and the review round (one test walks the full sequence, a second walks a
stopping run); every line starts with `effort-loop:`, names the effort and
carries the ticket, step and detail where they exist, and stays one line even
for a multi-line detail (four renderer tests plus the event-shape assertions in
both run tests); the only notify level used by progress is `"info"`, the
warning seam is never invoked for it, and the only triggered-turn message is
the hand-back summary (asserted on both the accepted and the stopping run); and
a run with no progress seam, and a session with no notify seam, both run
unchanged and emit nothing (two tests). `npx vitest run` is 2409 tests passing
across 66 files and `npx tsc --noEmit` is clean.

One forward note, not blocking: progress fires from the `position` closure, so
a chain step that never calls `position` reports nothing. The twelve steps the
ticket names are all reached; a future step that skips the closure would be
silent, and the test that pins the twelve-step sequence on a happy chain is the
one that would catch it.
