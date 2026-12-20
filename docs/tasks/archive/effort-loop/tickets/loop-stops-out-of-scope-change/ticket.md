---
type: ticket
subtype: feature
title: Stop and ask when a worker changes scope or an API surface
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

## What to build

The loop stops and asks the operator when a chain step reports a change outside the architecture, or an API surface the architecture did not name.

- The deviation step's `out_of_scope` and `api_surface_changed` flags, already carried into the chain result, drive a named stop with the finding's detail, instead of the chain going straight to the land step.
- The stop hands the effort back with what changed and where, so the operator decides whether the scope grows.
- A coherence refactor that would cross the same boundary keeps its existing scope stop; the two stops read alike in the report.
- `README.md`'s stop list stays true.

## Evidence

Finding 3 of `docs/tasks/effort-loop/review.md`: `spec.md:103-105` (story 17); `src/loop/chain.ts` reads the two flags into `ChainResult` and never acts on them before the land step.

## Implementation notes

`ChainOutcomeKind` gained `"scope-stop"`. After the feature-only deviation step records `refs.deviation` and the chain position, `runTicketChain` stops as `scope-stop` at step `deviation` when `out_of_scope` or `api_surface_changed` is true, before the land dispatch; the module-private `scopeStopReason` names the boundary flags, the divergences, the ticket and (when the profile names one) the branch, and the deviation report path.
`src/loop/report.ts` renders it as `chain: scope stop <ticket> (<step>): <reason>`. The coherence scope stop in `effort-pass.ts` is untouched, so the two read alike in shape only. Bug tickets have no deviation step and never take this stop.
`README.md`'s stop list names the new stop. Still stale in `docs/tasks/effort-loop/architecture.md`: ticket 4's outcome union still lists seven members and step 5 does not mention the stop. Deferred to the end-of-effort reconcile, together with the other architecture drift this effort has accumulated.
