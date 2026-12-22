---
type: ticket
subtype: feature
title: Deviation propagation and end-of-effort reconciliation view
status: stable
workflow_state: ready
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
