---
type: ticket
subtype: feature
title: Three-layer prompt layout and the shared block library
status: deprecated
workflow_state: done
blocked_by: []
size: m
---

## What to build

Every sub-agent prompt the loop composes renders in three layers by what
varies: the effort layer (what relates to the effort and nothing about the
phase), the phase-and-role layer (the phase, the role, the instruction for that
role's task type), and the task layer (the concrete task with every per-ticket,
per-retry and per-step value). Inside the task layer `effort:` comes first, then
the pointers that are stable across the effort for that step, then `ticket:`,
then the volatile pointers last (budget, branch, base, ticket doc, failing
tests, review, deviation reports).

One shared block library holds the text of each block so the sub-agent builder
and the later main-thread builder read the same words. The agent presets keep
owning the static role block; nothing in pi-subagents changes. A value that is
run-specific must not appear above the task layer.

## Acceptance criteria

- [ ] A composed prompt shows the effort layer, then the phase-and-role layer, then the task layer, in that order.
- [ ] `effort:` is the first task-layer line, the effort-stable pointers follow, `ticket:` comes after them, and volatile values are last.
- [ ] Two tickets of one effort share the whole prompt up to `ticket:`.
- [ ] No timestamp, request or node id, step key, budget number, retry count, failing output or deviation report appears in the first two layers.
- [ ] Both builders read their block text from one library.

## Blocked by

- None (can start immediately)

## Implementation notes

Landed the three-layer prompt layout: `src/loop/prompt-layers.ts` holds the shared block library (`effortBlock`, `phaseRoleBlock`, `taskBlock`, `composePrompt`, `subagentPrompt`, `PHASE_INSTRUCTIONS`) and all twelve step composers in `src/loop/steps.ts` render through it, with the task layer ordered `effort:`, the effort-stable pointers, `ticket:`, then the volatile pointers. Two tickets of one effort share every byte up to `ticket:`, and no run-specific value sits above the task layer. Decisions a later ticket needs: a new pointer key is volatile by default (`EFFORT_STABLE_POINTERS` in `steps.ts` is the stable set), `StepRequestInput.phase` overrides a composer's phase (`reconcileRequest` uses it from `closeout.ts`), the layer's `role` is a display label rather than the agent preset name, and `PHASE_INSTRUCTIONS` covers only `implement-ticket` and `finalize-effort`, so a wayfinder entry belongs there for tickets 13 and 14. The composer and pointer-key conventions are recorded in docs/testing.md.
