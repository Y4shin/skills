---
type: deviation report
title: Deviation report for linear-landing-and-branch-refresh
status: stable
---

## Deviation report: linear-landing-and-branch-refresh

### API surface changes
- **Planned:** `LoopGit` gains `rebaseOnto(base): Promise<RebaseOutcome>`,
  `rebaseContinue()`, `rebaseAbort()`, `conflictPaths()`, and `mergeAbort()`,
  with `RebaseOutcome` being `up-to-date`, `rebased`, or `conflict` with
  `paths`. `StepPointers` gains `conflict_paths?: readonly string[]` in the
  volatile task layer with no composer allowlist. `LAND_FIELDS_SCHEMA` gains
  the required `conflict_paths: string[]`. `landRequest`'s phase-and-role
  layer names the role `ticket integrator`. The shared land procedure
  squash-lands for both `land-worker` and `loop-land-worker`, naming
  `conflict_paths` only where the calling schema carries it.
- **Actual:** Built exactly that, with no other export added, removed, or
  renamed. `rebaseOnto` asks `git merge-base --is-ancestor <base> HEAD` and
  answers `up-to-date` on success, otherwise runs
  `git rebase --autostash <base>`; a conflict returns the
  `git diff --name-only --diff-filter=U` paths and leaves the rebase in
  progress; a rebase failure with no conflicted path rethrows the original
  error. `mergeAbort` runs `git merge --abort` and falls back to
  `git reset --merge`. `conflictPaths()` has no caller in the chain yet (the
  chain reads `rebaseOnto`'s returned paths and the land reply's
  `conflict_paths`), which is the ticket-6 surface the architecture specifies.
- **Impact:** None on dependent tickets. Tickets 7 and 8 consume the same
  `LoopGit` methods and `RebaseOutcome`, `conflict_paths` sits volatile and
  allowlist-free so ticket 7's `repairRequest` can add it without reordering
  anything, and `LAND_FIELDS_SCHEMA`'s new required field is reflected in
  every land stub across the existing test suite.

### Specification deviations
- **Planned:** The implement-ticket docs are synced with the squash landing
  ("synced implement-ticket docs and comments"), and `docs/engineering/implement-ticket.md`
  must describe the skill's changed behaviour.
- **Actual:** `docs/engineering/implement-ticket.md` was updated in one
  paragraph (the "no ticket landing branch" sentence), but two other spots in
  the same page still describe a merge landing: the close-out push paragraph
  ("the chain already merged the ticket's branch into it") and the "Where does
  the close-out end?" answer ("With the ticket's branch merged into the effort
  branch"). `tests/skills.test.ts` likewise still names and comments the
  non-loop land test as "land-worker merges the ticket branch into the merge
  target"; its assertions still pass only because the procedure keeps the
  words "merge target".
- **Impact:** None on dependent tickets; both are stale prose. A reader of
  `docs/engineering/implement-ticket.md` is told the old merge behaviour in
  two places, which contradicts the squash landing the code and the shared
  procedure now implement.
- **Note on `conflict_paths`:** `StepPointers.conflict_paths` is declared and
  pinned in the volatile pointer test, but the chain reads the conflicted
  paths from the land reply fields instead of writing them onto a
  `StepPointers` value. Nothing in ticket 6 allowlists the pointer and a
  conflict is terminal on this branch (the climb detail carries the paths), so
  there is no observable gap; ticket 7 or 8 will need to carry the land reply's
  paths into `repairRequest`'s pointers when it wires conflict repair.

### Abstraction usage
- Used/was specified: yes. The refresh reuses the existing `createLoopGit`
  runner seam, `brief.ticketBranch` and `brief.effortBranch`, and the existing
  `climb` path of `runAttempt`; no new git wrapper, journal row, timer, or
  retry counter was added. The landing still belongs to `loop-land-worker` in
  its own child process, with the chain reading the structured reply and
  aborting through `LoopGit`; the shared `src/agents/procedures/land-procedure.md`
  remains the single procedure for both land workers and `npm run agents:sync`
  reproduces the committed agent files with no diff. The conflict path climbs
  through the existing escalation ladder, and the final effort landing is
  untouched.

### Out-of-scope changes
- Documentation was updated with the behaviour outside the architecture's
  module list: `docs/git-workflows.md` (branch levels and the local refresh),
  `docs/testing.md` (the new testing protocol bullet), and
  `docs/engineering/implement-ticket.md` (the paragraph that was synced).
  These follow the repository's docs conventions and change no code.
- Existing tests outside the new coverage only gained
  `conflict_paths: []` on their land stubs
  (`tests/command-gate.test.ts`, `tests/escalation-ladder.test.ts`,
  `tests/loop-closeout.test.ts`, `tests/loop-drive.test.ts`,
  `tests/loop-effort-pass.test.ts`, `tests/loop-handback.test.ts`,
  `tests/loop-journal.test.ts`, `tests/loop-progress.test.ts`,
  `tests/loop-review-loop.test.ts`, `tests/loop-steps.test.ts`,
  `tests/loop-chain.test.ts`, `tests/prompt-layers.test.ts`). The
  `tests/loop-chain.test.ts` happy responder also switched its land step to
  the squash commands. No existing assertion was weakened.
- `docs/tasks/state.yaml` carries an uncommitted working-tree change setting
  `task: linear-landing-and-branch-refresh`. That is the loop's own run state,
  not part of the ticket's diff.

### Ticket doc update needed?
yes. Append to `## Implementation notes` that `LoopGit.rebaseOnto` uses
`merge-base --is-ancestor` as the no-op test and `git rebase --autostash`, that
`mergeAbort` falls back to `reset --merge`, that `runAttempt` checks the ticket
branch out at attempt start (climbing with step `branch` on failure) and
refreshes it before verify and before land via
`refreshTicketBranch`, that a refresh or landing conflict aborts and climbs
with `branch refresh conflict: <paths>` or `landing conflict: <paths>` plus
the abort-failure note, that `LAND_FIELDS_SCHEMA` now requires
`conflict_paths`, and that the land role label is `ticket integrator`. Also
record the two remaining stale merge sentences in
`docs/engineering/implement-ticket.md` and the stale land-worker test name in
`tests/skills.test.ts`. Typecheck, `typecheck:tests`,
`npm run format:check`, `npm run agents:sync` (no diff), and the targeted
suites (`tests/loop-git.test.ts`, `tests/loop-steps.test.ts`,
`tests/prompt-layers.test.ts`, `tests/loop-chain.test.ts`,
`tests/skills.test.ts`, `tests/repo-config-guard.test.ts`) pass.

### User attention needed?
no. No scope change and no API surface difference: the git surface, pointer
name, land schema, role label, and squash landing all match the architecture.
The recorded deviations are stale merge prose in one docs page and one test
name, a one-sentence documentation fix, not a contract or behaviour change.
