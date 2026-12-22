---
type: deviation report
title: Deviation report for command-gate
status: stable
---

## Deviation report: command-gate

Reviewed at `ticket/command-gate` against `effort/effort-loop-followup`
(2 commits, 17 files, +1449 / -111; 8 source files, +662 / -92) against the
architecture document's per-ticket contract 4 ("Command gate"), the
"Command runner seams" and "Gate record" entries of "Seams and their
contracts", the module layout's "a command-config module (config reading, gate
runner, gate record)" entry, and the ticket's eight acceptance criteria.
`npx vitest run` on the eight affected test files is 801 tests passing (18 of
them in the new `tests/command-gate.test.ts`), and `npx tsc --noEmit` is clean.

### API surface changes

- **Planned (module layout, contract 4):** a new command-config module owning
  config reading, the gate runner, the gate record, and the absent-config stop.
  - **Actual:** `src/loop/command-gate.ts`. It exports `readCommandConfig`,
    `runCommandGate`, `gateBrief`, `gateDetailLines`, `gateOutputFilePath`,
    `absentCommandConfigReason`, `recommendedCommands`, `CONVENTIONAL_COMMANDS`,
    `RECOMMENDED_COMMANDS`, the `CommandConfig` / `CommandConfigEntry` /
    `GateRecord` / `GateCommandRecord` / `GateRunInput` / `GateRunResult` types,
    and the one runner seam `CommandRun` with its `CommandOutcome`.
    `GateRecord` is exactly the architecture's shape
    (`{ commands: [{ name, ok, exitCode, output?, outputFile? }], line }`).
    The architecture named no file or export names for this module.
  - **Impact:** none adverse. Ticket 5 has `gateBrief` and `ChainResult.gate`
    to render; ticket 9 has the escalation branch of contract 4 to replace.

- **Planned (seams, command runner):** "The chain gains `runCommand(line,
  timeoutMs)` that returns exit status, combined output, and duration, with a
  written file path when the output is long; the gate and the close-out CI gate
  run through it."
  - **Actual:** one `CommandRun = (command: string, timeoutMs: number) =>
    Promise<{ code, output, durationMs, outputFile? }>`, defined in
    `src/loop/command-gate.ts` and re-exported from `src/loop/closeout.ts` so
    the close-out's existing import path keeps working. `closeout.ts`'s
    previous `CommandRun` (`(command, cwd)`) and `CommandOutcome`
    (`{ code, stdout, stderr }`) are gone; the `cwd` the close-out used to pass
    per call is now closed over in `shellRunner(exec, findRoot(ctx.cwd))` in
    `src/loop/command.ts`. `DriveDeps.run` keeps its name and changes meaning
    from a cwd-arg runner to a timeout-arg runner, and the chain's
    `TicketChainDeps.runCommand` defaults to it in `src/loop/drive.ts` when a
    caller passes no separate gate runner.
  - **Impact:** a breaking change to an existing exported type, forced by the
    shared seam. The only in-repo callers are `command.ts`, `drive.ts` and the
    tests, all updated here; no other module constructed a `CommandRun`. Any
    future caller must supply the new shape.

- **Planned (spec, gate record):** "a long output keeps its first lines plus the
  path of a file the gate wrote."
  - **Actual:** the gate writes it, not the runner: `shapeOutput` writes
    `tmpdir()/task-workflow-gate/<effort>/<ticket>/<name>.log` when the output
    exceeds 1200 characters and keeps the first 12 lines (capped at 800
    characters through `cutTo`) inline. A runner that reports its own
    `outputFile` has that path used instead of a second write, so the seam may
    supply the path as the contract describes; `shellRunner` supplies none.
    The file lives in the OS temp directory, not under the effort's `.work/`,
    so it is not archived with the effort.
  - **Impact:** none on ticket 5, which renders the record as it is. Worth a
    deliberate decision later if the output file should travel with the effort.

- **Planned (spec, "an entry is a command line plus an optional timeout"):** the
  entry object's shape and timeout unit are not stated.
  - **Actual:** a string entry is the command line; an object entry is
    `{ command: string, timeout?: number }` with the timeout in **seconds**
    (`Math.round(timeout * 1000)`), validated as finite and positive; `null`
    runs nothing and silences the name's warning; anything else is diagnosed
    and skipped. An empty string command, an empty `command`, or a non-positive
    timeout is diagnosed and skipped rather than run.
  - **Impact:** ticket 16 documents `taskWorkflow.commands` and must state the
    seconds unit and the `null` value, which no other artifact records.

- **Planned (contract 4, chain result):** the chain's remaining budget is one
  mutable value handed to both the implementation dispatch and the gate.
  - **Actual:** `let remainingMs = input.budgetMs` in `runTicketChain`, spent
    down by the wall-clock measured around each tdd dispatch and by
    `runCommandGate`'s reported or measured command durations. The remaining
    budget is the tdd dispatch timeout and the `budget:` pointer, and the gate's
    bound. Verify, deviation and land still receive the full `input.budgetMs`,
    as the architecture scopes the shared value to implementation and gate.
    `ChainResult` gains `gate?`, `gate_warnings?`, `gate_diagnostics?` and
    `recommended_commands?`; `ChainStepName` gains `command-gate` and
    `ChainOutcomeKind` gains `command-config`.
  - **Impact:** ticket 9 inherits a budget that only tdd and the gate share;
    sizing the rung's remaining budget across the later steps is still open.
    Ticket 5 should read `chain.gate`, not the warnings fields, for the record.

- **Planned (contract 4, absent-config stop):** a repository with no command
  config stops the loop at the gate with recommended commands.
  - **Actual:** the stop fires when `config.entries.length === 0`, which also
    covers a config whose entries are all `null` (the silencing form) or all
    malformed. The reason text names all four recommended commands and says the
    loop does not write the config; nothing is written (asserted by test). The
    close-out CI gate's rule is the same `entries.length > 0` test, but its
    else-branch falls back to `detectCiCommand` instead of stopping, so the
    same config state stops the ticket chain while close-out still runs the
    heuristic.
  - **Impact:** the two readers agree on what is runnable but disagree on what
    "no config" means for stopping. A repository that silences every
    conventional name with `null` and declares nothing else is stopped at the
    gate with a message saying it has no config.

- **Planned (spec, "the command config is `taskWorkflow.commands` in the
  repository's committed project settings"):** read through the shared map
  reader.
  - **Actual:** `readCommandConfig` calls `readSettingsMap(cwd, "commands")`,
    which merges the project block and the global-only entries, so a user-level
    `taskWorkflow.commands` entry also runs, and a repository with no project
    config but a global block does not hit the absent-config stop. The
    architecture mandates that reader ("one reader for map-valued keys, used by
    both new keys"), and the spec's per-project sentence is not enforced.
  - **Impact:** ticket 16's settings documentation must say whether the global
    file is honoured for `taskWorkflow.commands`; today it is. If commands are
    meant to be project-only, the guard belongs in `readCommandConfig`, not in
    the shared reader.

- **Divergence not covered by the architecture:** a chain run whose
  `TicketChainDeps.runCommand` is absent stops at the gate with outcome
  `failed` and the reason "the command gate has no command runner seam to run
  the declared commands through". Production sets `run` whenever `pi.exec`
  exists (`src/loop/command.ts`), so a session with no exec seam now fails the
  ticket at the gate where it previously ran the chain to completion.
  - **Impact:** a `DriveDeps` with neither `run` nor `runCommand` no longer
    works one chain and reports; it stops at the gate. Tests that drive one
    chain supply `runCommand` for this reason.

- **Divergence not covered by the architecture:** the gate's escalation. When
  the remaining budget is already spent before the first command runs, the
  chain returns `stop("escalated", "command-gate", question, { question,
  diagnosis })` without running a command and without a `gate` record, reusing
  the chain's existing escalation shape (the ladder is ticket 9's).
  - **Impact:** ticket 9 reads `outcome: "escalated"` from the gate with a
    `question` and `diagnosis` like the toolbelt's escalation; ticket 5 will
    find `chain.gate` undefined on that path.

### Abstraction usage

- Used/was specified: **yes**. `readCommandConfig` goes through
  `readSettingsMap` in `src/core/repo-gate.ts` (no second settings reader, no
  direct `JSON.parse` of settings); the integer-like key diagnostic is the
  shared reader's, reused as the ticket requires; the long-output head and the
  brief lines cut through `cutTo`, `ELLIPSIS` and `oneLine` from
  `src/core/shape.ts` (its docstring gained the command gate and the
  `shape-docstring-truth` test's module list gained `src/loop/command-gate.ts`);
  the gate runs only through `CommandRun`, with no `child_process` anywhere in
  the new module; the gate is a chain step, not a dispatch, so it adds no
  dispatch id; store warnings and diagnostics ride `ChainResult` and are
  rendered by `src/loop/report.ts` (`gate warning:` / `gate diagnostic:` lines
  and a `command config` chain line); the close-out keeps `detectCiCommand` as
  the fallback and gains the `commands` value on `CiSource`.
- The gate runs before verify and returns to tdd on failure, so a red gate
  skips verify, deviation and land with no second code path (one test asserts
  the dispatch order `tdd, tdd, verify, deviation, land`).
- `StepPointers.gate` plus `"gate"` in `tddRequest`'s pointer list carry the
  gate brief into the implementation agent's task block (volatile by default,
  since `gate` is not in `EFFORT_STABLE_POINTERS`); the missing-name warnings
  ride the same pointer on the first dispatch and the failure brief on every
  pass-back.
- The architecture assigns "the brief rendering of the gate record; every later
  step composer calls it" to ticket 5. `gateBrief` and the tdd wiring exist here
  already, because criterion 5 (warnings to the implementation agent) and
  criterion 2 (the failure brief) need them; ticket 5 wires verify, deviation,
  land and the effort reviewers, and nothing in this ticket touches their
  composers.

### Out-of-scope changes

- `src/loop/report.ts`: a `command-config` chain line plus `gate warning:` and
  `gate diagnostic:` lines. Required by criterion 5 ("shown to the operator
  and to the implementation agent") and criterion 7. `recommended_commands` is
  carried on the result but not rendered separately: the four names are inline
  in `chain.reason`, which the report prints.
- `src/loop/command.ts`: `shellRunner` now takes the repository root at
  construction, bounds the exec with `{ timeout: timeoutMs }`, merges
  stderr-then-stdout into one `output` string and reports `durationMs`. Forced
  by the shared runner seam.
- `src/loop/drive.ts`: `DriveDeps.runCommand` (optional, defaults to `run`),
  and `settingsDeps` now passed into `closeOutTicket` so the close-out reads the
  same command config under the same injected paths.
- `src/core/shape.ts`: docstring mention of the command gate's brief and
  long-output head, pinned by `tests/skills.test.ts`.
- Tests: new `tests/command-gate.test.ts` (18 tests in 9 describes); every
  existing chain fixture gained the `commands` map (with the four conventional
  names `null`-silenced) and a passing `runCommand`/`run` stub:
  `tests/lib/loop-fixtures.ts` (`LoopRepoOptions.commands`),
  `tests/loop-chain.test.ts` (two thin wrappers defaulting the runner and
  `settingsDeps`), `tests/loop-drive.test.ts`, `tests/loop-effort-pass.test.ts`,
  `tests/loop-handback.test.ts`, `tests/loop-review-loop.test.ts`,
  `tests/loop-closeout.test.ts`, and `tests/skills.test.ts` (the
  `shape-docstring-truth` module list).
- No shipped skill, docs page, `README.md` or `CHANGELOG.md` changed: this
  ticket ships no user-facing skill behaviour, and the settings documentation
  for `taskWorkflow.commands` is ticket 16's.
- Nothing removed.
- The working tree carries the loop's unstaged `docs/tasks/state.yaml`
  (`task: command-gate`) and the pre-existing untracked `prototypes/`
  directory; this ticket committed neither. This report file is also left
  uncommitted.

### Ticket doc update needed?

yes. `## Implementation notes` should record: the module is
`src/loop/command-gate.ts`, and the one runner seam (`CommandRun`,
`CommandOutcome`) lives there and is re-exported from `src/loop/closeout.ts`,
with the second parameter changing from `cwd` to `timeoutMs` and `stdout`/
`stderr` merged into `output`; the entry object is `{ command, timeout? }` with
the timeout in seconds; the long-output file goes to
`tmpdir()/task-workflow-gate/<effort>/<ticket>/<name>.log` (1200-character
inline limit, 12 kept lines, 800-character head); the absent-config stop fires
on zero runnable entries, so an all-`null` config stops the chain while
close-out falls back to the heuristic; a malformed entry for a conventional
name gets a diagnostic and still warns (only `null` silences); the config is
read through the shared map reader, so global-only entries are merged in; the
remaining budget is spent down around each tdd dispatch and command run and is
shared by tdd and the gate only; a missing `runCommand` seam stops the chain as
`failed`; a budget spent before the gate escalates with no `gate` record; and
`gateBrief`, `StepPointers.gate` and the tdd wiring exist here for ticket 5 to
build on.

### User attention needed?

no. Scope is unchanged and all eight acceptance criteria hold on this checkout:
declared commands run in file key order between tdd and verify with the record
carrying them in that order, and an entry's timeout reaches the runner in
milliseconds (two tests); a failing command skips verify,
re-dispatches the implementation worker with the failure text and a smaller
remaining budget each time, then verifies once the gate passes (three tests);
repeated failures inside the budget never escalate while a spent budget
escalates from the gate and skips verify (two tests); a short output rides the
brief with no file and a long output gives its first line plus the written
file's path with the tail only in the file (three tests, one over
`runCommandGate` directly); missing conventional names each warn, `null`
silences one, and the warning reaches the operator through the report and the
implementation agent on both dispatches (three tests); an integer-like name is
diagnosed by the shared reader and the chain carries it to the report (two
tests); a repository with no config stops with all four recommended commands,
runs no command and writes nothing to `.pi/settings.json` (one test); and the
close-out CI gate runs the declared commands in key order when the config
exists and falls back to the single-command heuristic when it does not (two
tests). `npx vitest run` on the eight affected files is 801 passing and
`npx tsc --noEmit` is clean.

Three forward notes, none blocking. Ticket 5 should render `gateBrief` into the
verify, deviation, land and effort-reviewer briefs from `chain.gate`; the
`gate` pointer, the warnings on the first implementation dispatch and the
`command-config` / escalation branches are already wired, so only the
post-gate composers are left. Ticket 16 must document the seconds unit, the
`null` silencing value and the fact that global `taskWorkflow.commands` entries
are honoured, and should settle whether commands were meant to be project-only.
The two inconsistent readings of an all-`null` config (chain stops, close-out
falls back) are worth a decision before the settings docs pin the wording.
