---
type: deviation report
title: Deviation report for child-goal-bound
status: stable
---

## Deviation report: child-goal-bound

### API surface changes

- **Planned:** the architecture's `child-goal-bound` block names one surface,
  `childSegmentText` in `src/subagent-client.ts`, and requires only that it
  bound each goal after whitespace collapse and trim, with one bound and one
  marker shared by the singular and plural forms, the agent name untouched, and
  no-goal entries drawn as the agent alone.
- **Actual:** `childSegmentText` behaves as planned. Two new exported
  constants were added beside it: `CHILD_GOAL_BOUND = 60` and
  `CHILD_GOAL_ELLIPSIS = "\u2026"`, plus a module-private `boundGoal(goal)`
  that applies them. Nothing else in `src/` exports or imports them; the only
  consumers are `childSegmentText` and (by literal expected strings) the tests.
  The bound semantics are `goal.slice(0, 60) + "…"`, so a cut goal renders 61
  characters; a goal at exactly 60 is drawn whole.
- **Impact:** none on dependent tickets. The additions are additive exports on
  a module no other ticket rewrites; `shared-status-helpers` moves collapse
  helpers, not this bound, and `child-capability-gate` touches the ping/reply
  gate, not the renderer. The one thing a later ticket could trip over is the
  61-character rendered width, which differs from the note precedent: a bounded
  note (`normalizeStatusNote`) is at most `STATUS_NOTE_BOUND` rendered
  characters and carries no marker, while a bounded goal is at most 61 and
  carries one. Both match their own tickets, but the two bounds are not the
  same arithmetic.

### Abstraction usage

- Used/was specified: yes. `childSegmentText` remains the seam and the single
  renderer; the tests drive it directly and also go through
  `client.segment()` for the peer-to-footer path, so the bound is proven to
  reach the footer rather than only the helper. The `oneLine` collapse is
  reused rather than re-implemented, and the collapse-then-cut order is pinned
  by two tests that the implementer verified fail when inverted.

### Out-of-scope changes

- No behavioural additions or removals beyond the bound. No changeset was
  added, matching the other follow-on correction tickets.
- The effort's architecture document was **not** updated and now contradicts
  the built behaviour in two places: `### 5. live-line-children-segment` says
  "Goals are stripped to one line but not length-bounded" (line 457) and
  `## Risks` says "goals are not length-bounded" (line 546). Both statements
  are false as of this ticket. The `child-goal-bound` contract block itself is
  accurate. The implementer deliberately left these to the effort's coherence
  pass; whoever runs it must catch both lines.
- `docs/tasks/state.yaml` shows `task: child-goal-bound` as an uncommitted
  change. It is phase tracking written by the workflow harness, not part of
  this ticket's implementation, and it is not staged.
- A pre-existing, unrelated flake was observed in the full suite:
  `the session shutdown ends the child client > the entry disposes it on
  session shutdown, so a late job event draws nothing` failed 2 times in 26
  cold runs and never in a file-scoped or loaded run. It is not caused by this
  diff (the diff changes only the text of a segment, not any redraw count) and
  was not chased. It is a real, unresolved flake in
  `live-line-children-segment` territory.

### Ticket doc update needed?

Yes. Append to `## Implementation notes`:

> Bound `CHILD_GOAL_BOUND = 60` with `CHILD_GOAL_ELLIPSIS = "…"` in
> `src/subagent-client.ts`, applied by a module-private `boundGoal` after
> `oneLine`. A goal strictly longer than 60 is cut at 60 and marked, so it
> renders 61 characters; a goal at 60 or under is drawn whole. The agent name
> is collapsed but never bounded. Both constants are exported beside
> `STATUS_NOTE_BOUND`; no test imports them, so the expected strings stay
> literal. Nine tests in `tests/live-line-children.test.ts`
> (`the child segment bounds each goal`) cover the long goal, the exact fit,
> the trimmed-to-exact fit, the under-bound goal, the collapse-before-cut
> order, the long agent name, the plural form, the entry with no goal, and the
> peer-to-footer path.

### User attention needed?

Yes, in one narrow sense: the effort's architecture document still asserts
twice that goals are not length-bounded. The behaviour is correct and tested;
the spec text is stale and will read as wrong to anyone who trusts it. No scope
changed and no planned API differs.
