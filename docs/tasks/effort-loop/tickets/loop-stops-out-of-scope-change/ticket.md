---
type: ticket
subtype: feature
title: Stop and ask when a worker changes scope or an API surface
status: stable
workflow_state: ready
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
