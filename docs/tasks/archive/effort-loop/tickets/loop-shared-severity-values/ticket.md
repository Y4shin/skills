---
type: ticket
subtype: feature
title: Define the severity values once
status: deprecated
workflow_state: done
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

## Implementation notes

The single home for the severity vocabulary is `src/core/review-severity.ts` (`REVIEW_SEVERITIES`, `ReviewSeverity`). `src/tools/effort.ts` and `src/loop/review-loop.ts` keep their public exports by re-exporting from it; the tool description, the schema description, and the writer's refusal message interpolate the shared array, so the legal values are named without a second literal.
`src/loop/steps.ts` reads the list for both review finding schemas. The severity enums inside the `outputSchema` of `agents/loop-advisory-reviewer.md` and `agents/loop-effort-reviewer.md`, and the prose in `agents/loop-*.md` and the docs, still name `major, minor, nitpick` by design: the architecture requires each agent's `outputSchema` to mirror its step schema key for key.
The new module is not yet listed in the effort architecture's `Module layout` section; that belongs to the level-close or end-of-effort reconcile.
