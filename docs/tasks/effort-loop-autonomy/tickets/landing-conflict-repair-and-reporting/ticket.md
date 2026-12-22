---
type: ticket
subtype: feature
title: Landing conflict repair and repair reporting
status: stable
workflow_state: ready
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
