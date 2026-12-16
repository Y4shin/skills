---
type: review
title: Review of workflow-visibility
dispositioned: true
reconcile: "done: the architecture was reconciled after the coherence pass, in this branch's last docs commit, and this pass verified it against the source: cutTo and ELLIPSIS in src/core/shape.ts, UNKNOWN_VALUE_MARKER shared by repo-gate and live-line, row.inFlight passed through, status-line calling oneLine, errorDetail in changesets, the per-entry fleet drop, and the unwrapped renderResult. No further section changed."
---

## Finalize review: `workflow-visibility`

Read as a whole: the map's destination, constraints, non-goals and success test, the specification, the reconciled architecture, all eleven tickets with their implementation notes, the deviation reports, both review artifacts, the changelog, and the combined diff from `main` (76 files, 8739 insertions, 222 deletions). The suite is green at 1784 tests with both typechecks clean.

The effort delivered what the map asked, and the second wave of tickets closed the gaps the first close found. The footer names the phase, the position, the artifact in flight and the running children, with the detail setting; `/effort-status` and `tw_effort_state` draw one block from one renderer and one resolver; the note tool is memory-only and the `status-notes` skill is fully promoted. The coherence pass made the combined result answer each question once: one `cutTo` and one ellipsis, one diagnostic marker constant, one `oneLine`, one `isObject`, one error-detail helper, and a malformed fleet entry now drops alone.

All eight findings are informational and accepted. None changes what the code does; three are records under `docs/tasks/` that the implementation phase has no writer for, two are naming or module-charter judgements, one is archival wording, one is the host's clipping behaviour on a narrow terminal, one is a test flake that does not reproduce, and one is the manual check that belongs to the operator.

### Findings and dispositions

- **The map's success test is not yet confirmed by eye.** Informational: the last clause is the operator's check, not the suite's, and the code-side conditions hold. The check list is at the end.
- **The cold-run flake is unresolved.** `the session shutdown ends the child client > the entry disposes it on session shutdown, so a late job event draws nothing` failed twice in 26 cold full-suite runs and never in a file-scoped run; twenty or more full runs since are green. Informational: recorded in the architecture's Risks and not reproducible on demand.
- **The changelog holds a run of four blank lines** before this effort's first entry (`docs/tasks/CHANGELOG.md:72`), and the coherence commit has no entry. Informational by construction: the fix lives under `docs/tasks/`.
- **A done ticket's body contradicts the code.** `tickets/status-note-tool-and-skill/ticket.md` says the note clears on "any successful open or close, including a nested `skill-creator` open and close"; the code clears on a real phase change only. An appended implementation note corrects the record. Informational by construction: the fix lives under `docs/tasks/`.
- **`status` names three unrelated things.** `src/status.ts` is the command, `src/tools/status.ts` is the tool family, `src/core/status-line.ts` is the footer line. Informational: renaming would churn three public module paths the docs cite, and the docs disambiguate each.
- **`src/core/shape.ts` is now a grab bag.** It holds two shape guards, `oneLine`, `cutTo` and the `ELLIPSIS` marker. Informational: every occupant is shared, and splitting a four-export pure module would add a module without removing a dependency.
- **The inlined decision still says the segment text is truncated to the terminal width.** Only the `tw_effort_state` block is bounded; the live line and the `/effort-status` entry leave wrapping to the host. Informational: the living sections state which path is bounded, and the inlined text is archival by the document's own statement.
- **The note is the first thing a narrow terminal clips.** Informational: the host wraps, the note is bounded at 120 characters on its own, and the alternative would hide a derived fact behind a model-written one.

### What the effort's claim still says

The map's destination, constraints and non-goals still describe what shipped. `tw_effort_state` is the reach path the map itself names, so the non-goal "no new status-data tool" holds: the view presents existing data and adds no fourth data source. The two surfaces share one renderer, both read phase completion from the extracted predicates, and no phase or step is written to `state.yaml`.

### Manual check for the operator

- Run `/effort-status workflow-visibility` and confirm the block appears in the transcript with phases marked through, current, and not started, and nothing in the model context.
- Ask the model for `tw_effort_state` on the same effort and confirm the same block in the answer, plus one line of text.
- In a fresh session on `main`, open a phase and confirm the footer names the phase and position; set `taskWorkflow.status.live` to `off`, `phase`, `position` and `detail` in turn and confirm each level.
- With no workflow open, follow `/skill:status-notes` and set a note; confirm it is the whole line, and that opening or closing a phase clears it.

## Dispositions

- The map's success test ends with the operator confirming the footer and both renderings by eye; that manual check has not run.: informational (accepted)
- The session-shutdown dispose test failed twice in 26 cold full-suite runs and never in a file-scoped run; twenty or more full runs since are green and it is not reproducible on demand.: informational (accepted)
- docs/tasks/CHANGELOG.md holds a run of four blank lines before this effort's first entry, and the coherence commit has no changelog entry.: informational (accepted)
- tickets/status-note-tool-and-skill/ticket.md still says the note clears on any successful open or close, including a nested skill-creator open and close; the code clears on a real phase change only, and only an appended note corrects it.: informational (accepted)
- status names three unrelated things: src/status.ts is the command, src/tools/status.ts is the tool family, src/core/status-line.ts is the footer line.: informational (accepted)
- src/core/shape.ts now holds two shape guards, oneLine, cutTo and the ELLIPSIS marker, so its name no longer describes its contents.: informational (accepted)
- The inlined decision says the segment text is truncated to the terminal width, while only the tw_effort_state block is bounded and the live line and /effort-status entry leave wrapping to the host.: informational (accepted)
- The note is the first thing a narrow terminal clips, because the derived and child segments are bounded and the note is bounded only at 120 characters on its own.: informational (accepted)
