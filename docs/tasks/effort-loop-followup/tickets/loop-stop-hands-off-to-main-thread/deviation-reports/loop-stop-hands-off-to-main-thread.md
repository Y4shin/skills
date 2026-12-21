---
type: deviation report
title: Deviation report for loop-stop-hands-off-to-main-thread
status: stable
---

## Deviation report: loop-stop-hands-off-to-main-thread

### API surface changes

- **Planned (architecture, per-ticket contract 18, module layout):** the
  hand-back module carries the stop hand-off for every ending that is not the
  accepted one, and `report.ts` renders `chain.findings` for a verification
  refusal. Print mode sends no message and the accepted hand-back keeps its
  shape.
  - **Actual:** exactly that. `src/loop/handback.ts` gains
    `stopHandOff(deps, report, live)` beside the unchanged `handBack`, plus two
    additive exports: `EFFORT_LOOP_STOP_MESSAGE`
    (`"task-workflow.effort-loop-stop"`) and `STOP_HAND_OFF_INSTRUCTION` (the
    one instruction sentence). `src/loop/command.ts` re-exports both constants
    and calls `stopHandOff` in the `else` arm of the accepted-hand-back check.
    `src/loop/report.ts`'s `chainLines` gains an explicit `case "refused"` that
    emits the refused line and, when `chain.findings` is non-empty, a
    `verifier findings:` block with one `- <finding>` line each.
  - **Impact:** none on dependent tickets. The two new constants are additive
    and nothing existing changed shape; the escalation ladder's final hand-back
    can refine the message by editing one function and one constant. The
    `refused` line's first line is byte-identical to what the `default` arm
    already produced (`chain: refused <ticket>: <reason>`), so no existing
    report assertion moved; the new output is the findings block underneath.

- **Planned:** the stop hand-off runs over the handler's existing `sendMessage`
  and `appendEntry` seams.
  - **Actual:** it appends the run's timeline entry under the existing
    `EFFORT_LOOP_ENTRY` type (`accepted: false`, `needsOperator` carrying the
    refusal) and sends the rendered report text plus the instruction as a
    `display: true` message with `{ triggerTurn: true }`. It reuses
    `handBackData` for the entry rather than a second entry builder. No new
    entry type was introduced; the timeline distinguishes the two endings by
    `accepted`.
  - **Impact:** none. A reader of a run's timeline sees the same entry shape
    for both endings.

- **Planned:** "the report text with the refusal reason".
  - **Actual:** `stopHandOff` builds its content from `report.text` as rendered
    by `renderReport`, not from the compact `handBackData(...).text` summary
    the accepted hand-back sends. The handler renders `report.text` before
    calling it, so the message, the operator's `notify` text, and the report
    the command returns are one string. `stopHandOff` returns its assembled text
    but the handler does not use the return value; in print mode `notify` still
    prints `report.text` alone, so no instruction sentence leaks into the
    non-live output. The return value exists for the module's own callers and
    tests.
  - **Impact:** none.

### Abstraction usage

- Used/was specified: **yes**. The new path is a second caller of the existing
  `HandBackDeps` seams (`sendMessage`, `appendEntry`) and the existing
  `handBackData` entry builder; it introduces no new seam, no new message
  plumbing, no second report renderer (`renderReport` is the one renderer and
  `report.text` is rendered once in the handler before the hand-off), and no
  direct settings, remote, or artifact write. `report.ts`'s `chainLines` keeps
  the existing one-line-per-outcome shape and the existing multi-line
  indentation convention the uncertainty block already uses (`  verifier
  findings:` then `    - <finding>`).
- One small note: the `else` arm now re-renders `report.text` for every
  non-accepted ending. Most paths already rendered it (`refuseReport`,
  `markStopped`, and `driveEffort`'s round-end renders), so this is a redundant
  render on those paths and the missing render on the paths that mutated the
  report without one. Correct either way, mildly redundant.

### Out-of-scope changes

- None. The diff from `effort/effort-loop-followup` is `src/loop/handback.ts`
  (the two constants and `stopHandOff`), `src/loop/command.ts` (one import,
  the two re-exports, the `live` hoist, the `else` arm), `src/loop/report.ts`
  (the `refused` case), plus `tests/loop-handback-module.test.ts`,
  `tests/loop-handback.test.ts` and `tests/loop-report.test.ts`. Nothing was
  removed, renamed, or reworded elsewhere.
- The working tree still carries the loop's unstaged `docs/tasks/state.yaml`
  and the pre-existing untracked `prototypes/` directory; this ticket committed
  neither. This report file is also left uncommitted.
- No docs page, README, skill prose, agent preset, or CHANGELOG entry is
  touched, and the ticket asks for none.

### Ticket doc update needed?

yes. The ticket doc has no `## Implementation notes` section (its
`workflow_state` is still `ready`), so append one recording: `stopHandOff` plus
the `EFFORT_LOOP_STOP_MESSAGE` / `STOP_HAND_OFF_INSTRUCTION` constants live in
`src/loop/handback.ts` and are re-exported from `src/loop/command.ts`; the stop
path appends the same `EFFORT_LOOP_ENTRY` timeline entry with `accepted: false`;
the message content is `report.text` plus the instruction, so the operator's
warning, the command's returned report, and the model's message are one string;
print mode appends and sends nothing; and `chainLines` gained the explicit
`refused` case with the findings block. Also worth recording that the
escalation stop is not special-cased here, so the ladder's final hand-back can
refine the message later.

### User attention needed?

no. Scope is unchanged and all six acceptance criteria are covered: 6 new tests
in `tests/loop-handback.test.ts` (a refusal derived before the drive, a
preflight hold, a chain failure carrying the verifier's findings, an operator
stop, a non-accepted end state, and print mode sending nothing and appending
nothing), 2 new tests in `tests/loop-handback-module.test.ts` for `stopHandOff`
itself in both modes, and 2 new tests in `tests/loop-report.test.ts` for the
`refused` chain line with and without findings. Verified on this checkout: the
full suite passes 2196/2196 across 53 files, and `npm run typecheck` and
`npm run typecheck:tests` are clean.
