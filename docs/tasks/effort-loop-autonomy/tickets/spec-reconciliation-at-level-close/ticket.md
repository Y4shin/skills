---
type: ticket
subtype: feature
title: Specification reconciliation at level close
status: stable
workflow_state: ready
blocked_by:
- deviation-propagation-and-end-view
size: m
---

## What to build

Make the level-close reconciler run when a level has recorded deviations and correct the specification alongside the architecture.

Gate the level reconcile on recorded deviations for the tickets in that level, so a clean level skips and a level with a deviation reconciles. Extend the read-only reconciler's structured result with specification sections and have loop code write them through the specification writer beside the architecture writer. Give the specification writer an optional section-scoped write that replaces one section and leaves the rest of the document alone. Record the written specification sections on the level reconcile result and commit architecture and specification changes together. Keep the existing one retry and second-failure stop for reconcile failures. Add tests for skipped levels, bug-ticket deviations, section-scoped specification writes, combined commits, and failure retry, and update the documentation.

## Acceptance criteria

- [ ] A level with no recorded deviations skips reconciliation; a level with a recorded deviation reconciles.
- [ ] The reconciler schema accepts specification sections and loop code writes them through the specification writer without worker ownership of the document.
- [ ] The specification writer supports a section-scoped write and remains the only specification writer.
- [ ] Reconciliation results report written specification sections and commit architecture and specification changes together.
- [ ] Existing retry and second-failure stop behaviour is preserved.
- [ ] Tests cover gating, specification writes, combined commits, and retry; docs and both typechecks pass.

## Blocked by

- `deviation-propagation-and-end-view`
