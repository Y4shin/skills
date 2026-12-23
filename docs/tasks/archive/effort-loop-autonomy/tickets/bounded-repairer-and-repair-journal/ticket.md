---
type: ticket
subtype: feature
title: Bounded repairer and repair journal
status: deprecated
workflow_state: done
blocked_by:
- deviation-ledger-and-policy
size: l
---

## What to build

Add a bounded mechanical repairer and record every repair in the journal.

Add the repair journal row kind, its writer and reader, excluded from spend and resume selection. Add the sixteenth loop agent and its repair step schema and composer with a mechanical-only contract: the repairer stays on the named branch, never commits, writes nothing under the task tree, makes no product or design decision, and returns repaired, unrepairable, or contract-change with changed paths, reason, and the proposed contract change. Give loop code a repair gateway that consumes the shared recovery allowance, uses the remaining rung budget as the timeout, validates reported changed paths against the working tree, rejects task-tree paths and changes that amount to another ticket's contract, commits accepted paths with a repair message, re-runs the gate and verification after source changes, writes a repair row, climbs on unrepairable, and records a contract-change result as a deviation before climbing without applying it. Update the role count, generated agent schemas, and tests for repaired paths, path rejection, unrepairable climb, contract-change deviation, and journal exclusion.

## Acceptance criteria

- [ ] Repair journal rows are written, read, and excluded from spend totals and resume selection.
- [ ] The new repairer agent and repair step schema and composer are registered, generated, and counted as the sixteenth role.
- [ ] The repair gateway consumes the shared recovery allowance within the remaining budget and validates changed paths before committing.
- [ ] Task-tree changes and contract changes are rejected; a contract-change result records a deviation row and climbs without changing another ticket's contract.
- [ ] A repaired result re-runs the gate and verification, and an unrepairable result climbs with its reason.
- [ ] Tests cover schema sync, repaired path commit, rejections, contract-change deviation, unrepairable climb, and journal exclusion; docs and both typechecks pass.

## Blocked by

- `deviation-ledger-and-policy`

## Implementation notes

Deviation reconciliation before rerun: the architecture now records `LoopGit.changedPaths()` (tracked plus untracked paths, deduplicated and sorted), the role label `repairer`, `RepairRowInput`/`RepairRecordInput` and the one-line `repairSummaryLines` shape, and that `RepairResult` is the documented result shape while `chain.ts` may mirror it privately as `RepairFields`. It also records the accepted bounded gate repair: a failing command gate dispatches `loop-repairer` through the repair gateway with the gate brief and gate record, `gateFailureBrief` is removed, and repeated gate failures climb after two repairs per rung instead of looping on the wall-clock budget. Path validation hardening is blessed (repo-relative normalization, no absolute or escaping paths, no task-tree or unchanged paths, the dirty state pointer filtered out, read failure climbs), as are the blocked/cancelled `unrepairable` row plus refused stop, unknown-outcome rejection, the `<trigger> repair ...` climb details, the `fix(repair): repair the <trigger> failure for <ticket>` commit message, and the verifier-findings suffix on every repair-gateway climb. Keep the ticket branch implementation as is; no further code change is needed on rerun.

Landed the bounded repairer and repair journal: the `repair` journal row (written/read through the one journal appender, ignored by spend and resume selection), `src/loop/repair.ts` with its vocabulary and one-line summary, `REPAIR_FIELDS_SCHEMA` and `repairRequest`, `loop-repairer` as the sixteenth role, `LoopGit.changedPaths()`, and the chain repair gateway shared by the per-rung recovery allowance. A failing command gate now dispatches the mechanical repairer instead of re-dispatching tdd, commits validated paths as `fix(repair): repair the <trigger> failure for <ticket>`, re-runs gate and verification, and climbs after two repairs per rung; task-tree paths, unchanged or escaping paths, and unknown outcomes are rejected, and a contract-change result records a `spec` deviation and climbs without applying it. The gateway is a closure inside `runAttempt` (not exported) with the `{ conflictPaths }` option and `{ kind: "repaired", changed }` return, so ticket 8's refresh and landing triggers call it there; it also leaves the loop's dirty `docs/tasks/state.yaml` pointer uncommitted.
