---
type: review
title: Review of workflow-visibility
dispositioned: true
reconcile: "done: the end-of-effort reconcile is already recorded in architecture.md, and this pass verified it against the coherence commit and the source (in-flight derivation now reads PhaseRow.inFlight, LiveLineStructured removed, note cleared on a real phase change, one LiveSegmentSources seam, dispose wired to session_shutdown, and the New/Modified lists corrected)."
---

## Finalize review: `workflow-visibility`

Read as a whole: the map's destination, constraints, non-goals and success test, the specification, the reconciled architecture, all six delivered tickets with their implementation notes, the deviation reports, the changelog, and the combined diff from `main`.

The effort delivered what the map asked. The footer names the phase, the position and the artifact in flight from the phase-state module, with the detail setting; `/effort-status` and `tw_effort_state` draw one block from one renderer and one resolver; the note tool is memory-only and the `status-notes` skill is fully promoted. The end-of-effort coherence pass fixed the five findings the deviation reports had queued.

The close found twelve small items. Five change behaviour or remove duplication and are now implementation tickets in this effort; the effort stays live and returns to the frontier. Seven are informational and accepted: the subject is already true in code, or the fix lives under `docs/tasks/` where the implementation phase has no writer.

### Findings and dispositions

- **Terminal-width truncation is described but absent.** The inlined decision says segment text is truncated to the terminal width; `composeLiveLine` takes no width and `renderEffortBlock` ignores the `render(width)` argument. Ticket `live-line-width-truncation`.
- **The capability gate accepts a peer that declines.** Any non-null `fleetStatus` counts as advertised, so a peer answering `fleetStatus: false` is still asked for status. Ticket `child-capability-gate`.
- **Child goals are not length-bounded.** The note is bounded at 120 characters; a child agent's goal goes into the footer verbatim. Ticket `child-goal-bound`.
- **An unknown detail setting notifies on every refresh.** A wrong `taskWorkflow.status.live` emits one diagnostic per `tw_*` completion for the whole session. Ticket `status-setting-diagnostic-dedupe`.
- **The in-flight shape is declared three times and the whitespace-collapse one-liner has five copies.** Ticket `shared-status-helpers`.
- **Foreground child rows replace fleet rows.** While a foreground `subagent` call runs, background children are hidden. Accepted: the map describes both sources but not their precedence, and the replacement avoids double-counting the same child.
- **The note store is process-global.** Two sessions in one pi process share one note. Accepted: the map promises that two agents in one directory, which are separate processes, cannot collide, and they cannot.
- **A comment in `src/pi.ts` overstates registration.** It says the status surfaces register in both gate states; `tw_effort_state` does not register in a gated repository. Accepted: the code is correct, only the comment lags.
- **`status-notes` carries a deep cross-link.** `skills/engineering/status-notes/SKILL.md` links `../operator-communication/SKILL.md`, which `AGENTS.md` forbids. Accepted: the operative instruction is already present at the top of the file, so the prose is true.
- **Prose says "codemod" where the repository says "codemode".** Accepted: a naming drift that changes no behaviour.
- **The changelog has a run of blank lines before its first new entry.** Accepted by construction: its fix lives under `docs/tasks/`, where the implementation phase has no writer.
- **One full-suite run reported a single failing test that was not captured.** Four later runs are green. Accepted as unverified, not fixed.

### The effort's claim

The map's destination, constraints and non-goals still describe what shipped. `tw_effort_state` is the reach path the map itself names, so the non-goal "no new status-data tool" is honoured: the view presents existing data and adds no fourth data source.

## Dispositions

- The architecture says segment text is truncated to the terminal width, but composeLiveLine takes no width and renderEffortBlock ignores the render width; the host wraps instead.: ticket `live-line-width-truncation`
- The capability gate treats any non-null fleetStatus as advertised, so a peer answering fleetStatus: false is still asked for status.: ticket `child-capability-gate`
- Child agent goals in the child segment are not length-bounded, unlike the note tool's 120-character bound.: ticket `child-goal-bound`
- An unknown taskWorkflow.status.live notifies once per refresh rather than once per session.: ticket `status-setting-diagnostic-dedupe`
- The in-flight artifact shape is declared three times and the whitespace-collapse one-liner has five copies.: ticket `shared-status-helpers`
- Foreground subagent rows replace fleet rows, hiding background children for the duration of a foreground call.: informational (accepted)
- The status note store is process-global, so two sessions in one pi process share one note.: informational (accepted)
- A comment in src/pi.ts says tw_effort_state registers in both gate states, but it does not register in a gated repository.: informational (accepted)
- skills/engineering/status-notes/SKILL.md carries a deep link to ../operator-communication/SKILL.md, which AGENTS.md forbids; the operative instruction is already present.: informational (accepted)
- New prose says codemod where the repository's term is codemode.: informational (accepted)
- docs/tasks/CHANGELOG.md holds a run of blank lines before its first new entry; the fix lives under docs/tasks/.: informational (accepted)
- One full-suite run reported a single failing test that was not captured; four later runs are green.: informational (accepted)
