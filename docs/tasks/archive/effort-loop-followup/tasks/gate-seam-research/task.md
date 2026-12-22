---
type: task
subtype: research
title: Where a mechanical command gate sits in the per-ticket chain and close-out today
status: deprecated
workflow_state: done
blocked_by: []
---

## The question

Where does a repository's declared commands (tests, lint, typecheck, and
whatever else is named) run as a hard mechanical gate in the loop as it exists
today, and what does a failing command short-circuit?

Answer these precisely, from the repository:

- What step order the per-ticket chain runs (`src/loop/chain.ts`,
  `src/loop/steps.ts`): the branch step, the tdd step under the size-derived
  budget, the review/verify steps, and the close-out.
- Which LM-dispatched steps exist and which of them could be skipped when a
  command fails, so a failing candidate goes back to implementation without a
  verifier, reviewer, or advisory pass.
- How the close-out's own CI gate (`src/loop/closeout.ts`) detects and runs
  commands today, and how it differs from a pre-review gate.
- What a step result and the loop report (`src/loop/report.ts`) can carry, so a
  failed command is visible to the operator.
- Where the settings seam would be read (`src/core/repo-gate.ts`,
  `src/core/git-profile.ts`), since the command config will sit beside
  `taskWorkflow`.

## What it unblocks

`repo-command-config`, the grilling that decides the config file's shape and the
failure semantics the operator wants.

## Trusted sources

The repository itself: `src/loop/chain.ts`, `src/loop/steps.ts`,
`src/loop/closeout.ts`, `src/loop/closeout.ts`'s CI gate, `src/loop/report.ts`,
`src/core/git-profile.ts`, `docs/git-workflows.md`, and the archived
`effort-loop` architecture at
`docs/tasks/archive/effort-loop/architecture.md`.

## Evidence required

A finding for each bullet above, each citing the file and the function or line,
plus a short recommended placement for the gate with its confidence and the
open questions the grilling must settle.

## Likely dependent tasks

`repo-command-config`.

## Notes

## Findings

Sources: `src/loop/chain.ts`, `src/loop/steps.ts`, `src/loop/closeout.ts`,
`src/loop/report.ts`, `src/loop/drive.ts`, `src/loop/command.ts`,
`src/core/repo-gate.ts`, `src/core/git-profile.ts`, `docs/git-workflows.md`,
`docs/tasks/archive/effort-loop/architecture.md`.

**Chain step order (high confidence).** `runTicketChain` runs: branch, gate (the
preconditions gate, code only), state, tdd (`loop-tdd-worker` under the
size-derived budget and the uncertainty loop), verify (`loop-slice-verifier`),
deviation (`loop-deviation-reporter`, feature tickets only), land
(`loop-land-worker`). Then close-out runs ci, harvest, changelog, done,
finalizable, note, push, tag. The end-of-effort pass adds advisory-review,
reconcile, coherence, suite-gate; the review loop adds effort-review and
triage.

**What a failing command could skip (high).** A gate placed after tdd returns
and before the verify dispatch skips verify, deviation, land, the close-out,
the level reconcile, the end-of-effort pass and the effort review: every LM
review and every downstream commitment. Today no code path returns a failed
candidate to implementation from a mechanical signal; `recover` does not
distinguish a command failure from a worker failure.

**The close-out CI gate today (high).** `detectCiCommand` infers one command by
heuristic (package.json script, Makefile target, GitHub workflow `run:` line,
`docs/testing.md`), fails closed to "none" which is a human stop, and on a
non-zero exit dispatches `loop-ci-fixer`, commits its change, reruns once, and
stops the drive on a still-red gate. It runs after the ticket landed, on the
effort branch, and detects no named set of commands.

**Report and result (high).** `ChainResult` carries no command fields today;
`LoopReport` renders close-out `ciCommand`/`ciAttempts`. Structured command
outcomes need new fields on `ChainResult`, a branch in `chainLines`, and a new
`ChainStepName` (the name `gate` is taken).

**Settings seam (high).** Settings resolve global then project through
`settingsPaths` in `src/core/repo-gate.ts`; every `taskWorkflow` block is read
there with `pickSetting` (project over global over default, diagnostic on an
unknown value). The chain receives `budgetMs` from `drive.ts` rather than
reading settings itself.

## Recommendation

Place the gate as a new step in `runTicketChain` right after `position("tdd")`
and before the verify dispatch (high confidence on position, medium on
re-entry). Add a command runner seam to `TicketChainDeps` reusing `CommandRun`
from close-out, re-dispatch tdd with the failing command's name, exit code and
output excerpt in `context`, record the outcome on `ChainResult`, and read the
config through a new reader beside `readLoopSettings`. The close-out gate can
read the same config when present and keep the heuristic fallback.

## Unresolved

Config location and shape, metadata beyond command lines, absent-name
semantics, what a failure returns to and how many retries, bug tickets,
first-failure versus collect-all, whether both gates run, report fields, and
whether the chain or `drive.ts` reads the config.
