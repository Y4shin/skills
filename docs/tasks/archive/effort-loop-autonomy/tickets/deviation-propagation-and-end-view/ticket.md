---
type: ticket
subtype: feature
title: Deviation propagation and end-of-effort reconciliation view
status: deprecated
workflow_state: done
blocked_by:
- deviation-ledger-and-policy
size: l
---

## What to build

Carry recorded deviations forward to later tickets and the review chain, and present them to the operator in one end-of-effort reconciliation view.

Add the deviations pointer to the task-layer step pointers and the relevant request composers so later implementation and verification steps, the deviation step, the reconciler, the advisory and effort reviewers, and triage receive one summary line and report path per prior deviation. Compute the brief at dispatch time so later steps in the same chain and later tickets see the recorded ledger. Add the deviations section to the loop report, the hand-back text and timeline entry and operator list beside changesets, archive, and landing, and the finalize review body. Keep the pointer volatile in the task layer. Add tests for task-layer placement, propagation into the chain and reviewing briefs, and all three rendering surfaces, and update the documentation.

## Acceptance criteria

- [ ] The deviations pointer is populated from the ledger at dispatch time and allowlisted for the later step and reviewer composers.
- [ ] The pointer stays in the volatile task layer and the prompt-layer tests pin its position.
- [ ] The loop report renders a deviations section.
- [ ] The hand-back renders the deviations section and includes the deviations decision in the operator list.
- [ ] The finalize review body includes the same deviations section without a new artifact writer.
- [ ] Tests cover propagation and all rendering surfaces; docs and both typechecks pass.

## Blocked by

- `deviation-ledger-and-policy`

## Implementation notes

Landed deviation propagation and the end-of-effort reconciliation view: `StepPointers.deviations` carries `deviationBrief(effort, root)` and is allowlisted on tdd, verify, deviation, reconcile, advisory-review, effort-review, and triage (volatile, below `ticket:`); chain `basePointers` became a function rebuilt at every dispatch so a deviation recorded mid-chain or by an earlier ticket reaches later dispatches, and effort-pass/review-loop compute the same brief for their review and triage requests. `LoopReport.deviations` is set by the read-only derivation in `command.ts` and refreshed by `drive.ts` before every render; `renderReport`, the hand-back summary/timeline entry (with the deviations decision added to `needsOperator`), and `reviewBody` (reused for the triage `.work` input, no new artifact writer) all render one deviations section from `deviationSummaryLines`. A later ticket adding a report field must update the `emptyReport` caller literal in `tests/loop-report.test.ts` and the `summaryText`/`NEEDS_YES` mirrors in `tests/loop-handback-module.test.ts`; the ticket already documented its testing and workflow-settings facts, and the harvest added the triage-input and test-helper notes to docs/testing.md.
