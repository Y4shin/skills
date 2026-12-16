---
type: ticket
subtype: feature
title: One phase-state module behind the opener and the view
status: deprecated
workflow_state: done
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

## Implementation notes

extract-phase-state moves the "is this phase through" decision out of the phase opener and into one pure module, `src/core/phase-state.ts`, so the opener and every later reader (the effort view, the status command, the archive tool) share one gate instead of each carrying a copy.

The built surface: `effortFacts(index, dir, archived?)` constructs an effort's facts from one scan index (its graph, architecture document and review artifacts; no file I/O, no in-process input); `PHASES` is the ordered phase list; `phaseThrough(facts, phase)` is the single question the opener asks; `phaseHolds(facts, phase)` returns the same answer as reason codes (`no-map`, `map-not-ready`, `no-spec`, `spec-not-stable`, `no-tickets`, `no-architecture`, `architecture-unstable`, `tickets-unfinished`, `findings-undispositioned`, `not-archived`), so the opener keeps its refusal wording and legal-next hints while only decisions move; `undispositionedReviews(facts)` is finalize-effort's completion question; `phaseState(facts)` is the whole-effort state, with phases in order, `through | current | not-started`, per-phase done and total counts, the artifact in flight, and per-artifact rows. Through-ness follows the ticket's list: intake (directory and map exist), wayfinder (the map's `ready_for_spec`), to-spec (a stable specification), to-tickets (the ticket graph, plus a stable architecture document unless every ticket is a bug), implement-ticket (every ticket done, deprecated counting as done), finalize-effort (findings dispositioned), archive (the effort sits under the archive).

`phaseGate`'s `spec-ready`, `tickets-ready` and `implementation` cases now build the facts once and ask `phaseHolds`/`phaseThrough`; its private `architectureDocIn`, `isBugOnly` and `graphForEffortDir` moved into the module and were deleted from the gate. Refusal texts, legal-next lists and refusal order are unchanged. `tw_archive_effort` in `src/tools/effort.ts` also reads finalize-effort's predicate from the module, which is the one place the edit set went beyond the architecture's "Modified" list; that is the deliberate removal of a second phase rule, and its refusal text and behaviour are unchanged.

Divergences, also in the deviation report: `phaseHolds` is an addition to the contract's two-export surface (`phaseThrough` is `phaseHolds(...).length === 0`); `phaseState` carries rows and counts for every phase, a superset of "current phase only", so a renderer wanting only the current phase's rows filters on `status === "current"`; a bare effort directory (no map) is the one state where the module's intake answer and the opener's `effort`-gate answer part, because that gate is the live-effort resolver and no tool creates the state, so the parity test asserts it explicitly; and a `map.md`/`spec.md` that exists but does not parse now reads as absent, which changes the refusal sentence for that branch while the decision and legal-next hints do not.

Tests: `tests/phase-state.test.ts` (36 tests) covers every phase verdict per blocked state, position (counts, artifact in flight, rows), an archived effort rendering fully through via the module's own answer, a source-level purity guard (no `node:fs`, no tools layer), and the parity guard across 21 fixture states driven for real through `tw_open` (and `tw_archive_effort` for finalize-effort). The full suite (1644 tests) passes unchanged on the merge target.

Residual risks: `spec-ready` and `tickets-ready` opens now run one full artifact scan each where they read a single file before; the archive tool's reconcile record check still reads the scan itself (it is not a phase predicate); and intake agreement rests on the resolver seam above.
