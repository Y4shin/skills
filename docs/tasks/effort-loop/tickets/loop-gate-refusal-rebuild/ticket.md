---
type: ticket
subtype: feature
title: Re-resolve the ticket and rebuild the request once on a gate refusal
status: stable
workflow_state: ready
blocked_by: []
size: s
---

## What to build

A preconditions gate refusal re-resolves the ticket and rebuilds the request once before a second refusal goes to the operator.

- `spec.md:249-251` says the gate re-resolves and rebuilds the request once; the chain currently re-runs the identical preflight twice with no re-resolution and no rebuild, and its comment claims a rebuild.
- The first refusal re-reads the ticket and the tree and composes the request again, so a stale read is repaired rather than repeated.
- A second refusal still stops as a gate refusal with the holds, and the failure toolbelt still never applies to it.

## Evidence

Finding 6 of `docs/tasks/effort-loop/review.md`; `src/loop/chain.ts` gate step and `preflightHolds` in `src/core/loop-state.ts`.
