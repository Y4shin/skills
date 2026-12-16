---
type: ticket
subtype: feature
title: Bound child goals in the child segment
status: stable
workflow_state: ready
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
