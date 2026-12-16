---
type: ticket
subtype: feature
title: Bound child goals in the child segment
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

The note tool is bounded at 120 characters and stripped to one line. The child segment is not: `childSegmentText` in `src/subagent-client.ts` collapses whitespace in each agent goal but leaves its length alone, so a long task string goes into the footer verbatim and can push the line past any readable width.

## What to build

Bound each child goal the same way the note is bounded.

- Choose one bound for a single goal (60 characters is a reasonable default) and one ellipsis marker, and apply it after whitespace collapse and trim.
- Keep the agent name intact; truncate only the goal.
- An entry with no goal still draws the agent alone, as today.
- Use the same bound and marker for the plural and singular forms, so `1 child:` and `N children:` read alike.

## Acceptance criteria

- [ ] A goal longer than the bound is cut at the bound and ends with the ellipsis.
- [ ] A goal at or under the bound is unchanged.
- [ ] Whitespace collapse and trim still run before the cut.
- [ ] Agent names are never truncated.
- [ ] Tests cover a long goal, an exact-fit goal, and an entry with no goal.

## Context

- `src/subagent-client.ts` holds `childSegmentText` and `ChildRow`.
- `src/status-note.ts` holds `STATUS_NOTE_BOUND` and `normalizeStatusNote`, the existing bound-and-collapse precedent.
- `tests/live-line-children.test.ts` holds the segment-format tests.

## Implementation notes

Bound `CHILD_GOAL_BOUND = 60` with `CHILD_GOAL_ELLIPSIS = "…"` in `src/subagent-client.ts`, applied by a module-private `boundGoal` after `oneLine`. A goal strictly longer than 60 is cut at 60 and marked, so it renders 61 characters; a goal at 60 or under is drawn whole. The agent name is collapsed but never bounded. Both constants are exported beside `STATUS_NOTE_BOUND`; no test imports them, so the expected strings stay literal.

Nine tests in `tests/live-line-children.test.ts` (`the child segment bounds each goal`) cover the long goal, the exact fit, the trimmed-to-exact fit, the under-bound goal, the collapse-before-cut order, the long agent name, the plural form, the entry with no goal, and the peer-to-footer path. Note that the goal bound renders one marker beyond its cut, unlike `STATUS_NOTE_BOUND`, which counts rendered characters and carries no marker.
