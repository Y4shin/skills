---
type: task
subtype: prototype
title: Can a diff be a plain architecture reviewed as a crit file diff?
status: stable
workflow_state: done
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

## Prototype result, 2026-12-30 (approved in crit session 0172a642bbe1)

### Verdict

Yes. The diff operation can write one ordinary architecture description, with no change records, no change tiers in the format, no diff-only proposals key, no review-note markers and no separate update step. The architectural change is legible through crit's file diff of the working tree against the committed source architecture, and a thin review-aid layer (pictogram badges in the text and inside mermaid labels, a legend swap, change marks) is stripped or reduced at promotion without altering the model. The operator approved the review with all comments resolved.

Prototype preserved on branch `prototype/crit-file-diff`: `plain/` (the promoted shape), `marked/` (the reviewed copy with aids), `build/markers.py` and `build/strip.py` (strip reproduces `plain/` byte for byte), and a README.

### Observations from the review rounds

- Crit's working-tree mode (`crit` with no args, new side = working tree) re-reads edited files at each round boundary, so a review round can change the candidate; range mode (`crit --range base..head`) pins both sides to commits and never refreshes its new side (`RefreshFileList`, `RefreshDiffs`, `RefreshFileContent` are no-ops under range focus). The per-file rendered before/after view also appears in working-tree mode once the Diff scope is `Unstaged` (the scoped snapshot carries the base content).
- Crit sanitizes inline HTML in rendered markdown: `style` and data attributes are stripped, classes are prefixed `user-content-`; inline `<svg>` with `fill` attributes survives and renders, `<mark>` gives the browser highlight. Inside mermaid labels (security level strict) inline `<span style=...>` survives if colours are written `rgb(...)` or named (`#` is mangled by mermaid's entity parser). Emoji are unusable on this machine (no emoji font).
- Pictogram badges: inline SVG pills in text, style-span pills in mermaid node and edge labels. The operator picked the filled coloured pill (option A) for nodes and asked for the same on edge labels.
- Change tiers stay the full ladder. A fixed legend block goes above the diagram in the root index, in two constants: the regular legend (always present, including the promoted architecture: solid declared arrow, red `?` for undeclared observed, amber `∅` for declared-unobserved, grey-blue `≠` for a recorded exception) and the extended legend (regular plus the diff badges `+`, `▲`, `◆`, `~`, `★`, `✕` and the review-aid marks). Review swaps the regular block for the extended one; promotion swaps it back rather than deleting the legend.
- The literal `[ND]` marker is replaced by the red `?` pictogram pill; all badges are pictograms.
- Undeclared edges: the draft candidate carries the edges that appeared since the base commit as undeclared and `open` (red dashed, `?` badge) with their evidence; acceptance writes them into `declared_relationships`; promotion refuses while one is open. The earlier prototype's clean copy had them pre-accepted; the plain-diff draft keeps them open for this review.
- Prose recheck stays as a mechanical gate: every unit carries `prose_basis`, copied verbatim by the diff from the source architecture and never rewritten by the model; validation and the review tool refuse a candidate whose `prose_basis` differs from the source, the facts are recomputed by the extractor, and promotion (the only writer of a new basis) recomputes it from the approved facts after approval. When facts change, `prose_recheck` is set `open`, the review shows a `! PROSE RECHECK` badge, and the model clears it by a prose edit or an acknowledgement with a reason, both recorded against `source_basis`.
- `update` as a separate mode disappears: the diff writes the candidate into the working tree, the review of that diff is the handoff, and approval promotes the reviewed copy (strip review aids, swap the extended legend to the regular one, write the new prose basis, commit). The source architecture is replaced only on approval.
- Change tiers, the `±` line mark, `<mark>` on changed prose, `+ NEW EDGE` badges and the prose recheck badge were all accepted as the review aids. The legacy diff machinery (per-unit change records, root proposals key, `> Review note:` markers, tier-coloured diagrams, strip-on-update) is superseded: proposals and assumptions live as crit comment threads; the draft state of edges and prose lives in the model fields.

### Consequences for the specification

`docs/tasks/architecture-fitting/spec.md` (draft) must be re-synthesized: the diff section becomes one architecture shape plus the review-aid layer and the legend swap; the update section becomes promotion; the proposals key, change records and review-note markers leave; the prose recheck mechanism and the undeclared-edge draft state enter the schema; the review runs in crit working-tree mode.

### Rejected

Range-mode review (`crit --range`, cannot refresh the new side), edge colouring for change markers (masks the model's own undeclared/unused edge colours), emoji pictograms (no font), a separate pre-produced clean copy (review edits would stale it), node fill recolouring (masks node state), and letting the model write `prose_basis`.

## Round 4 answers (0172a642bbe1)

- Rendered view in working-tree mode: available once the Diff scope button is switched from All to Unstaged (scoped snapshot carries the base content). Verified in the browser: modified markdown files bind Document/Rendered/Diff; new files stay Document/Diff.
- Tiers: keep the full ladder. Added a fixed legend block in the root index between `<!-- arch-legend:start/end -->` comments; strip pass verified byte-identical again.
- Diagram markers: restyled to saturated tier fills with white labels, symbol prefixed to the name, new edges green 2px via linkStyle. Open: whether a removed edge is drawn (marked `-`) or only noted under the diagram.
- Prose recheck: mechanical check proposed and shown in the copy. `prose_basis` fingerprint per unit over its observed facts; diff recomputes and sets `prose_recheck: {"status":"open",...}` on mismatch; promotion refuses while open; clearing records either a prose edit or an acknowledgement with reason plus the new basis; stale-name validation for `does not own`/`provides`. Four changed units shown cleared.
- Operator's remaining open points: removed-edge drawing; whether acknowledgement without an edit is allowed; whether the tier-ladder floor/raise rule stays as is.

## Correction on crit refresh behaviour (verified in crit 0.25.1 source and by running it)

Range mode (`crit --range base..head`) pins the new side to the head commit: `RefreshFileList`, `RefreshDiffs` and `RefreshFileContent` are explicit no-ops under `FocusRange`, with the comment that content is pinned to the head SHA blob, not the working tree. That is why the first prototype needed a new commit and a new session per marker revision.

The operator was right that crit can update the new side. It can when the new side is read from the working tree:
- default git mode (`crit` with no args): the diff is working tree against the base, and `handleRoundCompleteGit` re-reads file contents (`rereadFileContents`) and recomputes diffs and the file list when a round completes (Finish Review, then the next `crit` round). Verified in a scratch repo: a line appended to a working-tree file was absent mid-round and present after the round boundary.
- files mode (`crit <file...>`): same round-boundary re-read, plus an mtime watcher that notices external edits during a round and reports pending edits; content itself still appears at the next round.
- `--base-branch <branch>` overrides the auto-detected diff base in working-tree mode.

Consequence for the prototype and for the specification: review the diff as a working-tree change (the source architecture committed, the candidate written uncommitted into the working tree, plain `crit` in the repo), not as a commit range. Promotion on approval is then the commit of the reviewed working tree, which fits the "approval is the handoff" answer.

Sessions: `91d1817630bd` (range mode, superseded), `0172a642bbe1` at http://localhost:46549 (working-tree mode, same content and markers, three decisions re-posted).
