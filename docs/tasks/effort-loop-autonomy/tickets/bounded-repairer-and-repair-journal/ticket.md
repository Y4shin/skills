---
type: ticket
subtype: feature
title: Bounded repairer and repair journal
status: stable
workflow_state: ready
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
