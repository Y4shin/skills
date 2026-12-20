---
type: ticket
subtype: feature
title: Stop and point at Wayfinder when implementation discovers planning work
status: stable
workflow_state: ready
blocked_by: []
size: s
---

## What to build

The loop stops and hands the effort back when a chain step reports planning work, naming Wayfinder as the place to settle it, instead of carrying on.

- The step that discovers planning work has a way to say so in its structured result (the tdd worker and the deviation reporter are the candidates; the architecture names which step carries it).
- The chain returns a named outcome for it, distinct from the uncertainty stop, and the command reports the stop with the Wayfinder pointer so the operator knows to open the planning phase.
- Nothing is improvised inside the implementation run: no ticket is created, no plan is written.
- `README.md`'s claim about this stop matches the code once it exists.

## Evidence

Finding 1 of `docs/tasks/effort-loop/review.md`: the spec stop list (`spec.md:48-49`) and story 14 (`spec.md:93-95`) require the stop; nothing in `src/loop` detects planning work or names Wayfinder.
