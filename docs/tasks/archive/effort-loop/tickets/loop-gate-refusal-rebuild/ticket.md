---
type: ticket
subtype: feature
title: Re-resolve the ticket and rebuild the request once on a gate refusal
status: deprecated
workflow_state: done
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

## Implementation notes

Operator decision was option A of `.work/uncertainty.md`: make the rebuild explicit and behaviour-preserving. `src/loop/chain.ts` now composes a module-private `PreflightRequest` (`{ effort, ticket, root: LoopRoot }`) through `buildPreflightRequest` (fresh `loadState`, fresh `scanMemo(root)()`, `loopRoot`) and resolves it through `resolvePreflight`; `runTicketChain` builds one request and rebuilds it once on the first refusal. No export and no `ChainResult` field changed.
Behaviour is unchanged: the replaced `preflightAt` already read the tree and state anew on each attempt, so this ticket turned that into an explicit request value and corrected the overclaiming comment. `tests/loop-chain.test.ts` gained one test (a tree repaired before the gate lets the chain continue) beside the existing persistent-refusal test.
The architecture's `Per-ticket contracts` ticket 4 step 2 now names the rebuilt preflight request instead of saying there is no request to rebuild.
