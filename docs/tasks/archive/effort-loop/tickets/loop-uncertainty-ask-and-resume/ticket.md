---
type: ticket
subtype: feature
title: The uncertainty stop asks, records the resolution, and resumes
status: deprecated
workflow_state: done
blocked_by: []
size: m
---

## What to build

An uncertainty stop asks the operator with the uncertainty file's contents, records the resolution through `tw_resolve_uncertainty`, and resumes the chain with that resolution as context.

- The loop reads the uncertainty file the worker left and puts its contents to the operator (the confirmation seam the follow-up question already uses, or the report channel when the session is not live).
- On a resolution, the loop calls `tw_resolve_uncertainty` to record it, then re-dispatches the chain with the recorded resolution path in `extra` context, so the worker reads what was decided rather than guessing.
- A declined or absent answer leaves the tree re-derivable and the stop reported, with no partial state written.
- The reports and `README.md` describe the ask-and-resume rather than a bare file path.

## Evidence

Finding 2 of `docs/tasks/effort-loop/review.md`: `spec.md:95-99` (story 15) and the writer boundary at `spec.md:277-280`; the chain currently returns the uncertainty path only and `tw_resolve_uncertainty` is never called from `src/loop`.

## Implementation notes

The uncertainty stop now asks before it stops. `src/loop/chain.ts` reads `.work/uncertainty.md` and passes `{ effort, ticket, path, contents }` (`UncertaintyQuestion`) to the new `TicketChainDeps.operatorResolution` seam; `registerLoopCommand` wires it only when `ctx.hasUI === true` and `ctx.ui.input` exists, using `ctx.ui.confirm` then `ctx.ui.input`. Without a live session the chain stops with `ChainResult.uncertainty_contents` and `report.ts` renders an `uncertainty contents (<path>):` block.
A non-blank answer goes through `tw_resolve_uncertainty`, and the TDD step is re-dispatched inside `runTicketChain` with the returned resolution path appended to its `context` pointer (fresh node id `tdd-2.<slug>`), then the chain continues to verification, deviation, and landing. The resume is a re-dispatch rather than a second `runTicketChain` call because the branch step is deliberately non-idempotent. `ChainResult.resolution_path` carries the path out.
A declined, blank, or absent answer, a worker reporting `uncertainty_stop` with no file, or a throwing seam leaves `.work/` untouched and reports the stop with `report.ok = false`. Residual risk: the resume loop has no iteration cap, though each round waits on the operator.
Still stale in the architecture: the `TicketChainDeps` shape, `ChainResult`'s outcome fields, step 4's uncertainty wording, and the `## Seams` section's list of UI seams (no text-input seam). Deferred to the end-of-effort reconcile.
