---
type: deviation report
title: Deviation report for escalation-ladder
status: stable
---

## Deviation report: escalation-ladder

Reviewed at `ticket/escalation-ladder` against `effort/effort-loop-followup`
(2 commits, 18 files, +2386 / -465; 11 source files, +1598 / -416) against the
architecture document's per-ticket contract 9 ("Escalation ladder"), the
"Settings seam", "Journal seam" and "Prompt builder seam" entries of "Seams and
their contracts", the module-layout entries for `src/core/repo-gate.ts`,
`src/loop/chain.ts`, `src/loop/steps.ts`, `src/loop/report.ts` and the two new
`agents/` presets, and the ticket's nine acceptance criteria. This is a re-check
after the scope stop: the ticket's `## Implementation notes` already records the
first round's blessed deviations, and the implementation matches the reconciled
architecture on every one of them. `npx vitest run` is 2380 tests passing in 64
files (14 of them in the new `tests/escalation-ladder.test.ts`), `npx tsc
--noEmit` is clean, and `node scripts/sync-loop-agents.mjs --check` reports the
loop agents in sync.

### API surface changes

- **Planned (module layout, contract 9):** a new ladder module exporting the
  rung constants, the ladder state, the budget arithmetic, the rung rows read
  back, the hand-back menu and its types.
  - **Actual:** `src/loop/ladder.ts` exports exactly the settled list:
    `FIRST_RUNG` (1), `SECOND_RUNG` (2), `DIAGNOSTIC_RUNG` (3), `REDEPLOY_RUNG`
    (4), `LADDER_DEFAULTS`, `LadderState`, `ladderState`, `rungBudgetMs`,
    `clampRedeployPercent`, `redeployBudgetMs`, `writeRungStart`,
    `writeRungEnd`, `ticketRungRows`, `ladderAttempts`, `ladderHistoryText`,
    `lastFailureOf`, `escalationSummary`, `escalationMenu`,
    `ESCALATION_MENU_ITEMS`, and the types `LadderAttempt`, `RungStartInput`,
    `RungEndInput`, `EscalationMenuItem`, `EscalationSummary`. `LADDER_DEFAULTS`
    is `LADDER_SETTINGS_DEFAULTS` from `src/core/repo-gate.ts` re-exported.
    The architecture fixed no `id` values for the three menu items; they are
    `redeploy`, `split` and `planning`, and `escalationMenu()` returns fresh
    copies so a caller cannot mutate `ESCALATION_MENU_ITEMS`.
  - **Impact:** none. Ticket 10 has `writeRungStart`/`writeRungEnd` rows to
    resume from and `rungBudgetMs`/`redeployBudgetMs` to restart a rung with.

- **Planned (contract 9, settings):** the ladder settings nested at
  `taskWorkflow.loop.ladder.{rungTwoMultiplier, redeployMinPercent,
  redeployMaxPercent, sizeMinutes.{s,m,l,xl}}` with the settled defaults,
  read by `readLadderSettings` and the `ladder` field on `LoopSettings`.
  - **Actual:** `LadderSettings`, `LADDER_SETTINGS_DEFAULTS` (1.5, 100, 150, s
    15 / m 30 / l 45 / xl 60) beside `LOOP_SETTINGS_DEFAULTS` in
    `src/core/repo-gate.ts`, `ladder` on `LoopSettings`, and
    `readLadderSettings(cwd, deps)` returning
    `readLoopSettings(cwd, deps).ladder`. A non-object `ladder` or
    `sizeMinutes` block, a non-number, non-finite or non-positive value, and
    `redeployMinPercent > redeployMaxPercent` are each diagnosed and fall back
    to defaults (both percentages reset together in the last case). The
    diagnostics ride `readLoopSettings`' list, which `src/loop/command.ts`
    already passes into the report's `budgetDiagnostics`.
  - **Impact:** none. Ticket 16 documents the block as built.

- **Planned (module layout, chain):** `ticketBudgetMs(size, settings?)` takes
  the ladder settings the drive reads through
  `readLoopSettings(root, settingsDeps).ladder`; `TICKET_BUDGET_MINUTES` is now
  `LADDER_SETTINGS_DEFAULTS.sizeMinutes`; `ChainStepName` gains `diagnostic`;
  `ChainResult` gains `escalation?`; `TicketChainInput.rung` is the starting
  rung carried on every dispatch row; `escalationQuestion(ticket)` names
  redeploy, split and return to planning.
  - **Actual:** all as specified, and `ChainBrief` keeps its four fields. The
    `splitSeedsFor`, `acceptanceCriteriaOf` and `RETRY_TIMEOUT_FACTOR` exports
    and the private `ticketBodyAt` are gone from `src/loop/chain.ts`, and no
    reference to them survives in `src`, `tests` or `agents`.
  - **Impact:** any caller of the removed three must take the ladder's path;
    none existed in repo.

- **Planned (module layout, steps):** `DIAGNOSTIC_FIELDS_SCHEMA`,
  `SPLIT_FIELDS_SCHEMA`, `diagnosticRequest` (step `diagnostic`, agent
  `loop-diagnostic`, phase `implement-ticket`, role label `diagnostician`,
  pointers `architecture`, `attempts`, `gate`, `last_failure`, `ticket_doc`)
  and `splitRequest` (step `split`, agent `loop-split`, phase
  `implement-ticket`, role label `splitter`, pointers `architecture`,
  `attempts`, `last_failure`, `proposal`, `ticket_doc`); `StepPointers` gains
  `attempts`, `last_failure` and `proposal`.
  - **Actual:** exactly those, in `src/loop/steps.ts`. All four new pointer
    keys are absent from `EFFORT_STABLE_POINTERS`, so they default to the task
    layer. The two presets join `LOOP_AGENTS` in
    `src/agents/loop-agent-sources.ts` (fifteen entries) and their frontmatter
    output schemas match `DIAGNOSTIC_FIELDS_SCHEMA` and `SPLIT_FIELDS_SCHEMA`.
  - **Impact:** none. Both agents resolve through `roleModelFor` by agent
    name, as contract 6 requires.

- **New, not fixed by the architecture:** the chain reads the ladder settings
  itself. `TicketChainInput` carries no ladder field (the architecture adds
  only `level`), so `runTicketChain` calls
  `readLoopSettings(root, deps.settingsDeps ?? {}).ladder` for rung 2's
  multiplier and the redeploy clamp window while the drive reads the same block
  for the rung 1 budget.
  - **Impact:** the loop block is parsed twice per ticket, both times through
    the one settings seam, so the two answers cannot disagree. Ticket 10's
    resume path reads the same seam.

- **Not covered by the architecture:** `refs` is cleared at the start of each
  rung attempt, so `ChainResult.refs` on a landed rung 2 or rung 4 carries only
  that attempt's node ids (`tdd-2.<ticket>`, and so on). The earlier attempts'
  node ids survive in the journal's `dispatch` rows.
  - **Impact:** a consumer of `refs` sees the final attempt's dispatch ids
    only; the full history is in the journal and in `escalation.attempts`.

- **Not covered by the architecture:** verify, deviation and land receive the
  current rung's budget (`attemptBudgetMs`), which is `input.budgetMs` at rung 1
  and the raised budget on rungs 2 and 4. Contract 4's note that "verify,
  deviation and land still receive the full `input.budgetMs`" now reads as the
  full budget of the rung the attempt is running on.
  - **Impact:** a later ticket or the settings documentation should say a rung
    raises the wall-clock budget of every dispatch in the attempt, not of the
    implementation dispatch alone.

- **Not covered by the architecture:** a resumed attempt of the same rung.
  Restarting a rung (ticket 10's `startingRung`, per the spec's "an
  unterminated rung restarts that rung with its full budget") appends a second
  `start` row for that rung and one `end` row; `ladderAttempts` pairs rows by
  rung, so the aborted `start` is reported as a `running` attempt.
  - **Impact:** the diagnostic's `attempts` pointer filters `running` attempts
    out, while `report.ts`'s `escalationLines` renders them, so a resumed rung's
    hand-back history can name an interrupted attempt. Ticket 10 should expect
    that, and a filter in `escalationLines` would close it.

### Abstraction usage

- Used/was specified: **yes**. Both settings reads go through
  `readLoopSettings` and `pickSetting` in `src/core/repo-gate.ts`, with the
  project-beats-global precedence and diagnostic string shape it already owns;
  no second settings reader and no direct `JSON.parse`. The rung rows are
  appended through `appendJournalRow` only, and `writeRungStart`/`writeRungEnd`
  swallow a write failure so a local record never breaks an attempt. The split
  runs through the named writer in process (`tw_split_ticket` with the split
  agent's seeds alone; no second copy of the split logic and no automatic
  split). Both new composers go through the landed layered prompt builder with
  their values in the task layer; `src/loop/handback.ts` is untouched and
  `src/loop/command-gate.ts`, `src/loop/journal.ts` and `src/loop/delegation.ts`
  are unmodified. `ladderHistoryText` cuts through `oneLine` from
  `src/core/shape.ts`, whose docstring swapped the removed chain split titles for
  the ladder's attempt history and is pinned by `tests/skills.test.ts`.
- The climb boundary is one helper: a failed tdd, deviation or land dispatch
  and a spent budget return a `climb` from `runAttempt`, a verifier refusal and
  a scope stop return a `stop` that never reaches the ladder, and the outer loop
  owns the rung row, the partial diff and the auto-escalation past rung 4. The
  diff is read through `LoopGit.diff()`, so nothing shells out directly.
- A diagnostic or split dispatch whose reason is `cancelled` returns a refused
  stop; every other diagnostic or split dispatch failure, including `blocked`,
  and a failed `tw_split_ticket` call settle into an escalation stop naming the
  failure, and a failed redeploy escalates at rung 4.
- The ladder governs the same failures the toolbelt did plus a spent budget, so
  the `recover` helper and its retry path are gone rather than left beside the
  ladder, and `TICKET_BUDGET_MINUTES` now reads the ladder defaults instead of
  a second copy of the four minute values.

### Out-of-scope changes

- `src/loop/git.ts`: one doc-comment line renamed from the failure toolbelt's
  diagnosis to the escalation ladder's evidence. Nothing else in the module.
- `src/core/shape.ts`: the module docstring drops the chain split titles (the
  `cutTo`/`ELLIPSIS` use left with `splitSeedsFor`) and gains the ladder's
  attempt history; `tests/skills.test.ts`'s `shape-docstring-truth` test swaps
  `src/loop/chain.ts` for `src/loop/ladder.ts` to match.
- `src/loop/drive.ts`: the one wiring line that reads the ladder settings and
  hands them to `ticketBudgetMs`; nothing else in the drive, so ticket 10's
  resume wiring is still open.
- Tests: new `tests/escalation-ladder.test.ts` (735 lines, 14 tests in 7
  describes), and updates to `tests/loop-chain.test.ts` (the toolbelt tests
  rewritten as ladder tests), `tests/command-gate.test.ts` (the spent-budget
  case now climbs rung 1 to rung 2 and dispatches the diagnostic agent),
  `tests/loop-journal.test.ts` (dispatch rows carry rung 1 and the rung rows
  sit beside them), `tests/loop-agents.test.ts` and
  `tests/loop-delegation.test.ts` (the two new presets and fifteen roles), and
  `tests/skills.test.ts` (docstring truth).
- No shipped skill, docs page, `README.md` or `CHANGELOG.md` changed: the
  settings documentation for `taskWorkflow.loop.ladder` and the fifteen-agent
  per-role model map are ticket 16's, and the ladder ships no skill behaviour.
- Nothing removed beyond the contract's `splitSeedsFor`, `acceptanceCriteriaOf`,
  `RETRY_TIMEOUT_FACTOR` and `ticketBodyAt`.
- The working tree carries the loop's unstaged `docs/tasks/state.yaml`
  (`task: escalation-ladder`) and the pre-existing untracked `prototypes/`
  directory; this ticket committed neither. This report file is also left
  uncommitted.

### Ticket doc update needed?

yes. `## Implementation notes` should append: the ladder's loop lives inside
`runTicketChain` around a private `runAttempt(rung, attemptBudgetMs)` helper,
with the rung row, the partial diff and the rung 4 auto-escalation in the outer
loop; the chain reads the ladder settings itself through `readLoopSettings` (the
loop block is parsed once by the drive for the rung 1 budget and once by the
chain for the rung arithmetic), so `TicketChainInput` gains no ladder field;
verify, deviation and land receive the current rung's budget and `refs` is
cleared per rung so `ChainResult.refs` names the final attempt's node ids only;
every attempt writes both rung rows, including a landed one (`outcome:
"landed"`), a non-climbing stop (`outcome` is the chain outcome kind) and a
climb (`outcome: "failed"` with `step`, `reason`, `detail`), while the
diagnostic rung writes `outcome: "redeploy"` with `nextBudgetMs`,
`"escalated"`, `"split"` or `"cancelled"`; the gate brief rides the `gate`
pointer only when the gate itself failed to pass, and the partial diff is folded
into `last_failure`; the resumed-rung case leaves the aborted `start` row
visible as a `running` attempt in `ladderAttempts` (filtered from the diagnostic
pointer, not from `escalationLines`); `escalationLines` in `src/loop/report.ts`
is module-private and the menu item ids are `redeploy`, `split` and `planning`.

### User attention needed?

no. Scope is unchanged and no API surface differs from the reconciled
architecture. All nine acceptance criteria hold on this checkout: rung 1 runs
the size budget, rung 2 runs it at 1.5 and rung 3 dispatches `loop-diagnostic`
(two tests, one over the chain and one over the budgets); the diagnostic's
redeploy outcome clamps its percentage into the configured window, its
`nextBudgetMs` is written on the end row and a failed redeploy escalates with no
further rung, with escalate and split the other two outcomes (three tests); the
split is carried out by `loop-split` through `tw_split_ticket` and the toolbelt's
automatic split is gone, so a non-atomic ticket no longer splits on its first
failure (two tests); a verifier refusal and a scope stop each stop at rung 1 with
no second rung and no diagnostic dispatch (two tests); a spent budget climbs to
the next rung (two tests, one in `tests/command-gate.test.ts`), and in the
ladder's own test the failing gate's output and its `commands ran:` brief reach
the diagnostic agent's task block; the ladder settings read beside the ticket
budget with the settled defaults, the project override winning over global and a
malformed value diagnosed back to defaults, and the chain reading the override
for rung 2 (three tests); each attempt writes its start and end journal rung
rows, landed ones included (two tests); and the final hand-back offers redeploy,
split and return to planning, carries the attempt history, the last failure's
output and the diagnostic proposal, leaves the ticket in progress and stops the
loop (one test, through the command handler, including the stop hand-off
message). `npx vitest run` is 2380 passing, `npx tsc --noEmit` is clean and
`node scripts/sync-loop-agents.mjs --check` reports the agents in sync.

Three forward notes, none blocking. Ticket 10 owns the drive's resume wiring
(`startingRung` into `TicketChainInput.rung` and `unfinishedTicket` ahead of the
tree selection), and should know that an aborted rung's `start` row reads back
as a `running` attempt. Ticket 16 should document that a rung raises the budget
of every dispatch in the attempt and that the loop block is read through the one
settings seam twice per ticket. The report's `escalationLines` renders a
`running` attempt where the diagnostic pointer does not filter it; a one-line
filter would make the resumed hand-back read cleanly.
