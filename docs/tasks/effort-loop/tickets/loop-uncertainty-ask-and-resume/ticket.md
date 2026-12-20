---
type: ticket
subtype: feature
title: The uncertainty stop asks, records the resolution, and resumes
status: stable
workflow_state: ready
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
