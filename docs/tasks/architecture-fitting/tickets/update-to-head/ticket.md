---
type: ticket
subtype: feature
title: "Update: carry an architecture forward to HEAD as a reviewable candidate"
status: stable
workflow_state: done
blocked_by:
- architecture-model-validator
- fact-schema-provider-workspace
- typescript-semantic-facts
- treesitter-facts-adapter
- architecture-diagrams
- fit-over-codebase
size: l
---

## What to build

`/skill:architecture update`: carry an existing architecture forward to current `HEAD` and write the candidate into the working tree as one ordinary description in the fit shape plus the thin review-aid layer.

The run asks where the source architecture is and refuses when the source records no valid base commit. It extracts facts at the base commit and at `HEAD`, compares them, and writes the candidate into the working tree beside the committed source. It preserves the fitted architecture and its assignments (authored by a human or an agent alike), refreshes the tool-derived facts and coverage, adds a unit or sub-unit where new code fits nothing existing, drafts every newly observed edge as undeclared and open with its evidence, and records added and removed units, ownership changes, added and removed edges, retired declarations, new external dependencies, renamed exports and removed units.

Prose is guarded mechanically: `prose_basis` is copied verbatim from the source architecture and never recomputed; a unit whose facts moved, or whose prose names a unit, path or symbol that no longer exists, is flagged with an open prose recheck that clears only by a prose edit or an acknowledged reason recorded against the source basis.

Change tiers come from the strict ladder, the unit taking the highest tier among its changes; the tool sets the fact-implied floor and the agent may raise it with a file or symbol reference. An update whose code changed nothing produces no changes. The candidate never replaces the source architecture as committed.

## Acceptance criteria

- [ ] A source with no valid base commit is refused rather than given a guessed comparison point.
- [ ] The candidate is one ordinary description in the fit shape, validating clean apart from the review-aid layer, with the described commit, the comparison base commit and the refreshed provenance and coverage.
- [ ] Existing assignments survive the run; a new unit or sub-unit appears where new code fits nothing existing; a second update with no code changes reports no changes.
- [ ] Newly observed edges are drafted undeclared and open with evidence; a previously rejected edge stays rejected while its evidence is unchanged.
- [ ] A content-only change still marks its unit, a renamed export, a new external dependency and a removed edge are reported, and a removed unit is absent except for its history.
- [ ] A moved `prose_basis` is impossible: the candidate copies the source value verbatim, and an open prose recheck shows its badge.
- [ ] The review-aid layer carries the tier badges, the line and prose highlights, the new-edge badge, the prose recheck badge, the node and edge pills, the change note under the diagram and the extended legend.
- [ ] The source architecture is never replaced by this run.

## Blocked by

- `architecture-model-validator`
- `fact-schema-provider-workspace`
- `typescript-semantic-facts`
- `treesitter-facts-adapter`
- `architecture-diagrams`
- `fit-over-codebase`

## Implementation notes

Landed `/skill:architecture update` as `updateArchitecture` behind `arch_update` (disclosed by the `architecture` registry entry), writing the candidate over the source path with its report at `dirname(source_dir)/report.md` and the review-aid layer rendered from `src/arch/aids.ts`. The observation code both fit and update read moved to `src/arch/observe.ts` (fit re-exports `deriveUnits`, `FitCoverageSummary`, `FitProviderRecord`), base-commit extraction goes through `withCleanCommit` and the optional `ExtractFactsOptions.commit`, and the strip pass (`stripReviewAids`, `stripReviewAidsInDir`) is already exported for `promote-candidate` to reuse. Decisions to know: `prose_basis` is copied verbatim and validated against the source; a declared relationship whose observed edge vanished is retired (removed with its prose) rather than kept as an unobserved `∅` declaration; the prose recheck opens on a base-to-head fingerprint change or stale prose names, not on a stored-basis mismatch. The deviation report leaves three repairs for the user (the owed `unknown-symbol-reference` widening, the retired-declaration reading, the recheck trigger), and a new architecture tool moves the four tool-surface pins (47 tools today).
