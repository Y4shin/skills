---
type: deviation report
title: Deviation report for loop-shared-severity-values
status: stable
---

## Deviation report: loop-shared-severity-values

### API surface changes
- **Planned:** the architecture's ticket 2 contract put `REVIEW_SEVERITIES` on
  `src/tools/effort.ts` beside `REVIEW_DISPOSITIONS`; `src/loop/review-loop.ts`
  derived `ReviewSeverity` locally from it
  (`export type ReviewSeverity = (typeof REVIEW_SEVERITIES)[number]`); and
  `src/loop/steps.ts` imported the list from the tool module.
- **Actual:** the values and the derived type now live in one new module,
  `src/core/review-severity.ts` (`REVIEW_SEVERITIES`, `ReviewSeverity`).
  `src/tools/effort.ts` imports and re-exports both, so `REVIEW_SEVERITIES`
  stays exported from the tool module and `ReviewSeverity` becomes an exported
  type there for the first time. `src/loop/review-loop.ts` imports the type and
  re-exports it from the core module instead of deriving it, and
  `src/loop/steps.ts` imports the list from the core module. The tool
  description, the severity schema description, and the refusal message
  (`use ${REVIEW_SEVERITIES.join(", ")}, or omit it`) all derive their
  legal-value list from the shared array.
- **Impact:** no dependent ticket breaks. Ticket 2's `REVIEW_SEVERITIES` export
  on `src/tools/effort.ts` and `ReviewSeverity` export on
  `src/loop/review-loop.ts` both still resolve, so ticket 7's triage code and
  any existing importer are unchanged. The new module is an addition to the
  architecture's Module layout, which named new modules under `src/loop/` plus
  `src/core/loop-state.ts` only; a reader of the architecture will not find
  `src/core/review-severity.ts` listed there.

### Abstraction usage
- Used/was specified: yes. One module owns the list and the type; the review
  writer's validation and tool schema, the triage mapping, and both step
  finding schemas read it.

### Out-of-scope changes
- Added `src/core/review-severity.ts`, a module not enumerated in the
  architecture's Module layout (inferred by the ticket's "one module owns the
  values", not named by the architecture).
- Added pins in `tests/skills.test.ts` (one owning module, three importer files,
  no hardcoded severity list in `src/`), `tests/loop-steps.test.ts` (both review
  finding schemas carry the shared enum), and `tests/plugin.test.ts` (the tool
  schema's `anyOf` consts match the shared list; the refusal-message assertion
  tightened to the full sentence). No production removals.
- Left unchanged, on purpose: the severity enum literals inside the
  `outputSchema` of `agents/loop-advisory-reviewer.md` and
  `agents/loop-effort-reviewer.md`, and the severity prose in those agents, in
  `agents/loop-triage.md`, `README.md`, and
  `skills/engineering/task-workflow-overview/SKILL.md`. The architecture
  requires each agent's `outputSchema` to equal the `steps.ts` schema key for
  key, so those literals are mirrored rather than imported. Adding or removing a
  severity is therefore one edit in `src/` plus a mirroring pass over the two
  agent schemas and the prose.
- The ticket's premise was partly stale: `src/loop/steps.ts` and
  `src/loop/review-loop.ts` already imported `REVIEW_SEVERITIES` from
  `src/tools/effort.ts` after the earlier coherence refactor. What this ticket
  added was the ownership move out of the tool module, the removal of the
  re-derived `ReviewSeverity` in the loop, and the derived prose in the tool
  description and schema.

### Ticket doc update needed?
yes: append to `## Implementation notes` that the single home is
`src/core/review-severity.ts` (`REVIEW_SEVERITIES`, `ReviewSeverity`), that
`src/tools/effort.ts` and `src/loop/review-loop.ts` keep their public exports
by re-export, that the tool description and refusal message interpolate the
shared list, and that the two loop review agents' `outputSchema` enums and the
prose in `agents/loop-*.md` and the docs still name `major, minor, nitpick` by
design (architecture requires key-for-key mirroring).

### User attention needed?
no: scope is unchanged and no API surface is removed or renamed; the only
difference is that the shared vocabulary lives in a new `src/core/` module
rather than in `src/tools/effort.ts`. Worth folding into the architecture's
Module layout at the level-close reconcile, not a decision for the operator.
