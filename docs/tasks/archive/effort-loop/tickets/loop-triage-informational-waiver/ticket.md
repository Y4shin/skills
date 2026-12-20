---
type: ticket
subtype: bug
title: Stop the loop accepting an effort with a waived above-nitpick finding
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

## What to build

The triage currently lets an above-nitpick finding be dispositioned informational and the loop then accepts the effort for archival. Fix it so a waived above-nitpick finding stops the run to the operator instead of being accepted silently.

## Defect record

- **Expected:** the specification says above-nitpick findings are dispositioned as tickets, and only nitpicks and the two by-construction classes (a fix that would live under `docs/tasks/`, and a documentary finding whose subject is already true in code and tests) are informational; when nothing above a nitpick remains, the loop sets the accepted-for-archival marker.
- **Actual:** `mapTriage` (`src/loop/review-loop.ts:283-296`) accepts an `informational` disposition with a reason for any non-nitpick finding that is not a `docs/tasks/` finding, and with no tickets created `runReviewLoop` writes `accepted_for_archival: true`, so a major or minor finding can be waived and the effort accepted.
- **Reproduction:** a review whose findings carry a major, triage that dispositions it `informational` with a reason and proposes no ticket; the loop marks the effort accepted for archival.

## Acceptance criteria

- An above-nitpick finding dispositioned informational, outside the `docs/tasks/` class and the documentary class the code can recognise, no longer leads to `accepted_for_archival`: the round stops to the operator naming the waived finding and its reason, with the review artifact written and `accepted_for_archival` not set.
- Nitpicks and `docs/tasks/` findings stay informational by construction and still allow acceptance when nothing else remains.
- New tests cover a major or minor dispositioned informational stopping the run without accepting, and the unchanged nitpick and `docs/tasks/` paths.

## Evidence

Finding 1 of `docs/tasks/effort-loop/review.md`; `docs/tasks/effort-loop/spec.md:331-338`; `src/loop/review-loop.ts`.

## Implementation notes

`MappedDisposition` in `src/loop/review-loop.ts` gains an optional `waived?: boolean`. `mapTriage` marks an above-nitpick finding dispositioned `informational` outside the nitpick and `docs/tasks/` classes with `waived: true` and keeps its reason, and `runReviewLoop` checks for waived dispositions after the review write and after the follow-up and budget stops, before loopback: when any exist it returns `outcome: "stop"` with `ok: false` and a reason naming each waived finding, its severity, and its reason, so the review artifact is written and committed and `accepted_for_archival` is never set. The documentary class of the spec has no code-recognisable form, so an above-nitpick documentary finding dispositioned informational stops to the operator; only nitpicks and `docs/tasks/` findings bypass the stop. The added field is a divergence from the architecture's ticket 7 contract and belongs in the end-of-effort reconcile.
