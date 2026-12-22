---
type: deviation report
title: Deviation report for landing-conflict-repair-and-reporting
status: stable
---

## Deviation report: landing-conflict-repair-and-reporting

### API surface changes
- **Planned:** The architecture's ticket-8 contract adds `LoopReport.repairs`
  (defaulting to empty in `emptyReport`), seeds it from `repairRows` in
  `src/loop/command.ts`, refreshes it in `src/loop/drive.ts`, and renders
  `repairSummaryLines` in `renderReport` before the budget line. No new module
  or export is named: the ticket reuses ticket 7's `repairGateway` with its
  `{ conflictPaths }` option, `LoopGit.changedPaths()`, `appendRepairRow`,
  `repairRows`, and `repairSummaryLines`.
- **Actual:** Built exactly that. `LoopReport.repairs: RepairRow[]` is added
  and `emptyReport` defaults it to `[]`; the report literal test pins the new
  field. `command.ts` seeds `report.repairs = repairRows(...)` beside the
  deviation seeding, and `drive.ts`'s one refresh helper now refreshes both
  `report.deviations` and `report.repairs` before every render (after each
  ticket, closeout, reconcile, end-of-effort pass, and review round).
  `renderReport` emits `repairSummaryLines(report.repairs)` after the
  deviations block and before the `budget:` line; the line reads
  `repairs: <n> (repaired: <n>, unrepairable: <n>, contract-change: <n>)` and
  an empty ledger emits no line. `closeout.ts` imports and calls
  `appendRepairRow`. No export was added, removed, or renamed, and
  `src/loop/repair.ts`, `src/loop/steps.ts`, `src/loop/git.ts`, and
  `src/loop/journal.ts` are untouched by this ticket.
- **Impact:** None on dependent tickets. Ticket 9 only touches the review
  budget; `LoopReport.repairs` is available to any report consumer and the
  deviation ledger fields are unchanged.

### Specification deviations
- **Planned:** Refresh and landing conflicts dispatch `loop-repairer` through
  `repairGateway` with the conflicted paths, validate and commit accepted
  paths, continue the rebase where needed, re-run the command gate and
  verification when source changed, and retry landing within the shared
  recovery allowance; exhausted or unrepairable conflict repair aborts cleanly
  and climbs with its failure detail. A landing retry that finds the ticket
  diff already applied treats it as merged and deletes the ticket branch only
  on success. Closeout CI fix-forward writes one `ci` repair row while keeping
  its one-fix-forward bound and `ci-red` stop, and the report renders repair
  counts beside the existing fix-forward line.
- **Actual:** Every behaviour is implemented as specified. The refresh path
  checks the ticket branch out, calls `rebaseOnto(effortBranch)`, and on a
  conflict dispatches `repairGateway("refresh", "branch refresh conflict:
  <paths>", { conflictPaths: paths })`; a failed repair aborts the rebase (the
  abort-failure note is appended to the climb detail through
  `withFailureNote`), a repaired result calls `git.rebaseContinue()`, and the
  caller re-runs only the gate and verification when the repair committed
  source. The landing path dispatches `repairGateway("landing", "landing
  conflict: <paths>", { conflictPaths })`, aborts the merge with `mergeAbort`
  when the repair fails and the branch is required, reruns gate and
  verification when source changed, and loops to re-dispatch the land worker.
  The already-applied retry rule lives in `agents/loop-land-worker.md`, since
  the land agent executes the squash merge; `npm run agents:sync` reproduces
  the committed agent files with no diff. Closeout writes one `ci` row on the
  repaired second-green-gate path and an `unrepairable` row for the second red
  gate and for the fix-forward dispatch failure, commit failure, and
  gate-could-not-run failure, while keeping the one-fix-forward bound, the
  `ci-red` result, and the existing stop details. Exhaustion climbs with
  `refresh/landing repair unavailable: the rung's recovery allowance was spent`
  or the budget variant after the rebase or merge is cleaned up; an
  unrepairable result climbs with `refresh/landing repair unrepairable: <reason>`.
  After a landing conflict repair the squash merge's staged content is
  committed under the loop's `fix(repair): repair the landing failure for
  <ticket>` commit and the retry finds no staged changes and deletes the
  branch, which is the flow the architecture's "loop commits the accepted
  paths, then retries landing; a retry that finds the ticket diff already
  applied treats it as merged" describes.
- **Note on the repairer prompt:** `agents/loop-repairer.md` still describes
  `branch` as "the ticket branch the checkout must stay on". That holds for
  gate and refresh repairs, but during a landing-conflict repair the checkout
  is the effort branch with the squash merge in progress, and `repairGateway`
  still passes `branch: <ticket branch>` beside `effort_branch`. The repairer's
  "never switch a branch" rule keeps it in place and the architecture's
  ticket-8 contract did not ask for a repairer-prompt change, so no behaviour
  is broken; the wording is misleading for the landing trigger and would be
  clearer with a one-line prompt note or with the effort branch in `branch`
  for landing repairs.
- **Note on test coverage:** the reworked unrepairable-landing-conflict test in
  `tests/loop-chain.test.ts` dropped the previous assertion that the loop's
  dirty state pointer (`M docs/tasks/state.yaml`) survives the merge abort.
  Restoring that assertion still passes on this branch, so the drop was not
  forced by the change and removes pinned coverage of a guarantee the previous
  ticket established.
- **Note on documentation:** `docs/workflow-settings.md` was updated by
  tickets 4 and 7 but not here; its repair bullet still says only a failing
  command gate goes to the repairer and does not mention refresh or landing
  conflicts, the closeout `ci` repair row, or the report's repairs line.
  `README.md`, `docs/git-workflows.md`, `agents/loop-land-worker.md`, and
  `docs/testing.md` were updated.
- **Impact:** None on dependent tickets; all three notes are prose, one test
  assertion, and one documentation bullet, with no contract or behaviour
  change.

### Abstraction usage
- Used/was specified: yes. The work reuses the existing `repairGateway`
  closure and its `{ conflictPaths }` option, `LoopGit.rebaseContinue`,
  `rebaseAbort`, `mergeAbort`, and `changedPaths`, `appendRepairRow`,
  `repairRows`, and `repairSummaryLines`, the one journal appender, the
  existing per-attempt `RecoveryAllowance` and `remainingMs` budget, the
  existing `climb` path and `withVerifierFindings` suffix, closeout's existing
  fix-forward dispatch and `commitPaths`, and `LoopReport`/`renderReport`. The
  chain refactor that extracted `runGateCycle` and `runVerifyPhase` adds no new
  seam: every dispatch still goes through its existing composer, schema, and
  `dispatchStep`. No second journal row kind, module, timer, retry counter, or
  artifact writer was introduced, and the final effort landing keeps the
  profile's merge mode.

### Out-of-scope changes
- Documentation was updated with the behaviour: `README.md` (the repair
  paragraph now names refresh and landing conflicts, closeout rows, and report
  lines), `docs/git-workflows.md` (landing conflict repair and retry), and
  `docs/testing.md` (the refreshed testing-protocol bullets).
  `agents/loop-land-worker.md` gained the landing-retry already-applied rule
  the architecture asks for. No production code outside the ticket's scope was
  touched.
- Tests: `tests/loop-chain.test.ts` rewrote the two conflict tests and added
  landing repair and retry, exhausted landing repair, refresh repair, and
  exhausted refresh repair cases; `tests/loop-closeout.test.ts` added repair
  row assertions for the repaired and `ci-red` closeouts; `tests/loop-report.test.ts`
  and `tests/loop-drive.test.ts` added the `repairs` rendering, ordering,
  default-empty, seeding, and refresh tests. No other existing test changed.
- `docs/tasks/state.yaml` carries an uncommitted working-tree change setting
  `task: landing-conflict-repair-and-reporting`. That is the loop's own run
  state, not part of the ticket's diff.

### Ticket doc update needed?
yes. The ticket doc has no `## Implementation notes` section yet. Append that
refresh and landing conflicts route through `repairGateway` with
`{ conflictPaths }`; that the refresh path aborts or continues the rebase and
the landing path aborts the merge on failure and retries the land worker on
success; that the already-applied landing retry rule lives in
`agents/loop-land-worker.md`; that exhaustion climbs with
`refresh/landing repair unavailable: ...` or the repairer's unrepairable reason
plus any abort-failure note; that `closeOutTicket` writes one `ci` repair row
on every fix-forward outcome; and that `LoopReport.repairs` is seeded in
`command.ts`, refreshed in `drive.ts`, and rendered by `repairSummaryLines`
before the budget line. Also record the repairer `branch` wording note, the
dropped state-pointer assertion, and the `docs/workflow-settings.md` gap.
Verified on this branch: `npm run typecheck`, `npm run typecheck:tests`,
`npm run format:check`, `npm run agents:sync` (no diff), and the targeted
suites `tests/loop-chain.test.ts`, `tests/loop-closeout.test.ts`,
`tests/loop-report.test.ts`, and `tests/loop-drive.test.ts` (125 tests) pass.

### User attention needed?
no. No scope change, no API surface difference, and no spirit divergence: the
repairer stays mechanical and never commits, the loop validates and commits the
accepted paths, conflicts are cleaned up before every climb, closeout keeps its
one-fix-forward and `ci-red` bound, and the report renders the repair ledger
before the budget line. The recorded notes are prompt prose, one test
assertion, and one documentation bullet, none of which alters the
architecture's contract.
