---
type: ticket
subtype: feature
title: Extract the wayfinder reconcile step into a shared resource
status: stable
workflow_state: ready
blocked_by: []
size: s
---

## What to build

The wayfinder skill's reconcile step moves out of the skill text into
`skills/engineering/wayfinder/resources/reconcile.md`, so the skill and the
`/wayfinder` command read one copy of the instructions. The skill text keeps its
behaviour, points at the resource for the reconcile step, and gains the sentence
naming `/wayfinder` as the other entry point.

## Acceptance criteria

- [ ] The reconcile instructions live in the resource file, with the same content the skill carried.
- [ ] The wayfinder skill points at the resource for that step and otherwise behaves as before.
- [ ] The skill text names the `/wayfinder` command as the other entry point.
- [ ] The resource directory's docs and references stay consistent (no broken pointer).

## Blocked by

- None (can start immediately)
