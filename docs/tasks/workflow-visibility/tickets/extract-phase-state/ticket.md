---
type: ticket
subtype: feature
title: One phase-state module behind the opener and the view
status: stable
workflow_state: ready
blocked_by: []
size: l
---

## What to build

One place decides what phase an effort is through, and both the phase opener and (later) the effort view ask it.

Today the answer lives inside the phase selection of the opener: a switch over registry rows, each case reading the artifact tree itself. Move those checks into one module that answers two questions from an effort's readable artifacts: "is this phase through", and "what is the whole effort's phase state, with the position inside the current phase and the per-artifact rows". Then make the opener ask the module instead of carrying its own copies.

The refactor changes no behaviour, and it is the prefactor that lets everything else be built without duplicating a gate. The opener keeps its refusal wording and its "legal next" hints where they are: only the decisions move.

Phases and what "through" means, in the effort's own order: intake (the effort directory and its map exist), wayfinder (the map's ready flag is set), to-spec (the specification exists and is stable), to-tickets (the ticket graph exists, and the architecture document exists and is stable unless every ticket is a bug), implement-ticket (every ticket is done, deprecated counting as done), finalize-effort (the review's findings are dispositioned), archive (the effort sits under the archive and not the live tree).

## Acceptance criteria

- [ ] One module answers phase-through and whole-effort phase state, from artifacts only, with no in-process input.
- [ ] The opener's phase selection asks the module and holds no completion check of its own.
- [ ] A parity test asserts, phase by phase, that "the module says this phase is through" and "the opener allows leaving this phase" agree, for a through effort and for each blocked state.
- [ ] The effort's phase state reports done and total counts per phase kind, the artifact in flight, and the per-artifact rows for the current phase.
- [ ] Every existing gate, disclosure and lifecycle test passes unchanged.
- [ ] The effort's own status renders for an archived effort as fully through, without a special case in the module's callers.

## Blocked by

None (can start immediately). This is the first ticket because every later one reads it.
