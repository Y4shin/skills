---
type: ticket
subtype: feature
title: The end-of-effort pass with its failure paths
status: stable
workflow_state: ready
blocked_by:
- loop-mechanical-closeout
size: m
---

## What to build

When no implementation ticket remains, the command runs the end-of-effort pass
in order and records what each step leaves, instead of stopping there.

- The advisory whole-effort review runs over the effort's diff and its findings,
  each carrying a severity, are recorded through the review writer's advisory
  pass. It is advisory: it never gates and never dispositions.
- The architecture reconcile runs and its corrected sections are recorded
  through the architecture writer before the pass returns.
- The coherence refactor runs over the inconsistency list built from the
  deviation reports and review findings; a scope stop goes to the operator with
  no relaunch.
- The suite gate runs the testing guide's protocol.
- The failure paths: a red suite adds the failures to the inconsistency list
  and re-runs the coherence refactor and the suite gate with the review steps
  off; a large, ambiguous, or API-surface suite failure goes to the operator;
  a reconcile failure retries once and then goes to the operator.
- The three end-of-effort agents get their definitions here, with structured
  outputs and no workflow tool in their allowlists.

The pass ends with the loop in the ready-for-review state and the effort's
records written; the effort review and triage arrive in the next ticket.

## Acceptance criteria

- [ ] On an effort whose tickets are all done, the command runs the pass in order and records the advisory review and the reconciled sections.
- [ ] The advisory review never gates and never dispositions; its artifact is the advisory review artifact.
- [ ] A red suite relaunches coherence and the suite gate with the review steps off; a second failure goes to the operator.
- [ ] A coherence scope stop goes to the operator with no relaunch.
- [ ] A reconcile failure retries once and then goes to the operator.
- [ ] Tests cover the step order, the recorded artifacts, and each failure path against a fixture tree and a stubbed delegation bus.

## Blocked by

- `loop-mechanical-closeout`
