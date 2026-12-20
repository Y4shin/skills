---
type: ticket
subtype: feature
title: Define the severity values once
status: stable
workflow_state: ready
blocked_by: []
size: s
---

## What to build

The severity values `major`, `minor`, and `nitpick` are declared in one place and imported where they are used.

- Today the set is declared three times: `REVIEW_SEVERITIES` in `src/tools/effort.ts`, another list in `src/loop/review-loop.ts`, and the step schema literals in `src/loop/steps.ts`, plus the `Type.Union` literals in the review tool's schema.
- One module owns the values and the type derived from them; the review writer's validation, the triage mapping, the step schema, and the tool schema all read it.
- Adding or removing a severity becomes one edit, and the writer's refusal message still names the legal values.

## Evidence

Finding 10 of `docs/tasks/effort-loop/review.md`; `src/tools/effort.ts`, `src/loop/review-loop.ts`, `src/loop/steps.ts`.
