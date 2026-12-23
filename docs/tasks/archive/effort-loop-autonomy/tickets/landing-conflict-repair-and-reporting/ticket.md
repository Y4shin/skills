---
type: ticket
subtype: feature
title: Landing conflict repair and repair reporting
status: deprecated
workflow_state: done
blocked_by:
- linear-landing-and-branch-refresh
- bounded-repairer-and-repair-journal
size: m
---

## What to build

Use the bounded repairer for refresh and landing conflicts and surface repair activity in the report.

Integrate the repairer with refresh and landing conflicts: on a conflicted rebase or landing squash merge, dispatch the repairer on the conflicted paths, validate and commit accepted paths, continue the rebase when needed, re-run the command gate and verification when source changed, and retry landing within the shared recovery allowance. A landing retry that finds the ticket diff already applied treats it as merged and deletes the ticket branch only on success. Make the closeout CI fix-forward write the same repair journal row with its trigger, outcome, and paths while keeping its one-fix-forward bound and ci-red stop. Add repair rows to the loop report with a count and outcome summary, and add tests for refresh conflict repair, landing conflict repair and retry, closeout repair rows, repair report lines, and an exhausted conflict climb.

## Acceptance criteria

- [ ] Refresh and landing conflicts dispatch the repairer, commit accepted paths, continue or complete the merge, re-run gate and verification after source changes, and retry landing within the shared allowance.
- [ ] Exhausted conflict repair climbs with its failure detail.
- [ ] The landing retry treats an already-applied ticket diff as merged and deletes the ticket branch only on success.
- [ ] Closeout CI fix-forward records a repair row and keeps its one-fix-forward and ci-red behaviour.
- [ ] The report renders repair counts and outcome summary beside its existing fix-forward line.
- [ ] Tests cover all conflict, closeout, report, and exhaustion paths; docs and both typechecks pass.

## Blocked by

- `linear-landing-and-branch-refresh`
- `bounded-repairer-and-repair-journal`

## Implementation notes

Refresh and landing conflicts now route through the per-attempt `repairGateway` with `{ conflictPaths }`: accepted paths are validated against `LoopGit.changedPaths()` and committed, the in-progress rebase continues, gate and verification rerun when source changed, and landing retries inside the shared recovery allowance, with exhausted or unrepairable conflicts aborted cleanly and climbed with the repairer's detail. The landing retry's already-applied rule lives in `agents/loop-land-worker.md` because the land worker runs the squash merge, and `closeOutTicket` writes one `ci` repair row on every fix-forward outcome while keeping its one-fix-forward bound and `ci-red` stop. `LoopReport.repairs` is seeded in `command.ts`, refreshed in `drive.ts` beside the deviations ledger, and rendered by `repairSummaryLines` before the budget line. Docs updated: `docs/testing.md` (the `ci` row's extra unrepairable cases, the landing repair's committed squash result, and that abort paths keep the dirty `docs/tasks/state.yaml` pointer) and `docs/workflow-settings.md` (the repair bullet now covers refresh and landing conflicts, the closeout row, and the report line). Later tickets should know `repairGateway` passes `branch` as the ticket branch during a landing repair even though the checkout is the effort branch, and that the state-pointer abort assertion in the conflict tests was dropped and can be restored.
