---
type: task
subtype: prototype
title: Can a diff be a plain architecture reviewed as a crit file diff?
status: stable
workflow_state: ready
blocked_by: []
---

## Single design question

Can the diff operation write one ordinary architecture description, with no diff markup, change records, change tiers, or separate update step, and leave the architectural change legible purely through crit's file-diff review of the new description against the source description?

## Context

Operator feedback on the draft specification during a crit review (session 6143ef2577db, comment c_a7414f): the settled diff format makes changes visible inside plain markdown, which was needed before crit carried the review. With crit in the loop, the diff could instead be a normal updated architecture, reviewed as a crit file diff against the source architecture. If that works, the architecture skill produces one output shape everywhere and the review layer, the diff-only proposals key, the change-tier ladder, the tier-coloured diagrams, the update mode, and the strip-on-update rules all leave the specification.

The review of the draft specification is parked at that session and resumes with `crit --session 6143ef2577db`.

## Alternatives worth comparing

1. **Plain diff reviewed as a crit file diff.** `diff` writes the new architecture in the fit shape only; the reviewer reads a crit diff of the source architecture tree against the new one. Classification (fix, feature, structural, new, removed) is gone from the artifacts and survives only as prose in the agent's report and in crit comments, if anywhere.
2. **Plain diff plus a separate change report reviewed together.** The same plain architecture, plus a report beside it listing units changed with a class each, reviewed in one crit session over both the architecture diff and the report.
3. **Settled inline-markup diff (control).** The existing format, exercised on the real repository in `prototype/real-repo-fit`.

## Smallest artifact

A scratch git repository outside the package holding: an initial commit with the reviewed fit at `v5.4.0` (`prototype/real-repo-fit`, `artifacts/02-fit-reviewed/`), then a second commit replacing it with the clean HEAD architecture (`artifacts/05-clean-architecture/`). Run `crit --range <base>..<head>` there and have the operator read the change in the crit diff view. Check that the new description contains no review layer at all, that the diff view shows added, changed, removed units and changed edges and prose legibly, and what information the reviewer loses compared with the control (tier classification, [U] and [ND] markers, diagram change styling, explicit change notes).

## Evidence and decision output

- The crit diff review run over the two architecture trees, with the operator's reaction: can the change be read at architectural level from the file diff alone.
- What the inline-markup control shows that the file diff does not, and whether a short report beside the artifacts covers the gap.
- The consequence for the specification: whether diff markup, the change-tier ladder, the proposals key, the review-note marker, the strip rules, and the separate `update` mode stay or go, and what replaces them (for example: accept-and-commit of the reviewed diff copy as the new architecture, with the crit approval as the handoff).

## Who reacts

The operator, reading the crit diff review of the real architecture change.

## Likely dependents

The specification `docs/tasks/architecture-fitting/spec.md` (draft, parked review) and every implementation ticket sliced from it.

## Notes

In progress, round 4 of the crit review (operator still reacting).

Scratch repo: `~/.cache/skills-prototypes/crit-diff-review/tree` with two commits: base `83583d5e` (the reviewed fit at v5.4.0 from `prototype/real-repo-fit` artifacts `02-fit-reviewed`) and head `adb90f2b` (the HEAD architecture with review-aid markers). Helper scripts in `../build/`: `markers.py` builds plain and marked trees, `strip.py` removes the markers and reproduces the plain tree byte for byte (checked on all nine files).

Findings so far:

- Crit renders markdown files in three views: `Document` (raw), `Rendered` (rendered markdown, mermaid diagrams rendered, `Expand` per diagram), `Diff` (raw line diff). In `Rendered` the old and new documents render side by side (Split) or stacked (Unified); diagram changes are only legible there, not in `Diff`.
- Crit sanitizes inline HTML from documents: `style` attributes and `data-*` attributes are stripped, classes are prefixed with `user-content-` and carry no CSS. Inline `<svg>` with `fill` attributes survives and renders, `<mark>` gives the browser yellow highlight, `<b>`, `<del>`, `<ins>`, `<kbd>` survive. This machine has no emoji font, so emoji-based markers render as boxes.
- Crit's `--range` review reads the head side from the committed SHA, not the working tree, so a marker revision needs a new commit and a new review session.
- Round 1 session `99509339a3a7` (plain diff, no markers): operator accepted proposals as crit threads (`index.md:12`) and approval-as-promotion instead of a separate update mode (`index.md:6`). Open: change tiers, diagram marking, prose recheck gate.
- Rounds 2 and 3: operator asked for markers on everything changed in text and diagram, stripped at promotion; then asked to see a concrete draft.
- Current session `91d1817630bd` at http://localhost:46525 (crit data root `../crit-data`): plain architecture plus a thin marker layer (inline SVG tier badges, `<mark>` on changed text, `±` on changed lines, `+ NEW EDGE` on new relationship headings, mermaid node colours and label symbols, `+ ` on new edges, change note under the diagram). Three open decisions posted as file comments: `index.md:63` (tier ladder), `index.md:18` (diagram marking, removed-edge rendering), `disclosure.md:10` (prose recheck gate).

Not yet settled: which of the spec's diff-layer machinery survives (change-record fields, tier floor and raise, proposals key, review-note marker, update mode), and whether the marker convention becomes part of the settled schema.
