---
type: review
title: End-of-effort review of effort-loop
pass: end-of-effort
---

# Two-axis review: effort "effort-loop"

Advisory whole-effort review run at the end-of-effort pass after
`loop-resume-branch-step` landed. Fixed point `main` (`2284612`), diff
`git diff main...HEAD`: 130 files, +23402/-168. Suite at HEAD is green (53 files,
2160 tests) and both typechecks are clean. Advisory only: it gates nothing and
dispositions nothing.

## Standards

Verified clean: zero em dashes in added lines, README, bucket README, `pi.skills`
manifest and the three touched `docs/engineering` pages in sync, no write into
the installed package trees, new ticket frontmatter pairs schema-legal.

Documented-standard breaches:

1. `docs/engineering/finalize-effort.md:95` carries a fifth H2 (`## Landing the
   effort branch`) between the required four sections. The page was re-synced in
   this diff without fixing the shape.
2. `tests/deprecation-docs.test.ts:45` pins deprecation with a hand-written
   skill list instead of deriving it from `package.json` `pi.skills`, so a third
   deprecated skill fails no test.
3. `src/loop/handback.ts` keeps the one-word `handback` variant that `CONTEXT.md`
   and the prose pins removed from prose; the pin covers prose only.

Baseline smells: the reconcile dispatch/write/commit block is written three
times (`closeout.ts`, `effort-pass.ts`, `review-loop.ts`); artifact paths are
recomposed per function instead of one `effortPaths(effort)`; `runEndOfEffortPass`
and `runReviewLoop` each inline a numbered-stage pipeline with near-identical
local `stop` closures; `EffortPassFinding.severity` is `string` while
`ReviewFinding.severity` is `ReviewSeverity`; an unused `StepPointerValue` export
in `steps.ts`; `base` in `runReviewLoop` sits beside `baseRev`. `vitest.config.ts`
raises the timeout suite-wide.

## Spec

1. Implemented wrongly: the living architecture document still says the branch
   step is not idempotent and a resumed ticket stops at `branch`, which the
   `loop-resume-branch-step` diff fixed. The reconcile supplies the corrected
   sections.
2. Implemented wrongly: `mapTriage` accepts an `informational` disposition with a
   reason for any non-nitpick finding, so an above-nitpick finding can be waived
   and the effort marked accepted for archival with nothing ticketed, where the
   specification says findings above a nitpick become implementation tickets and
   only the two by-construction classes are informational.
3. Partial: the budget stop does not stick. It fires only when the round created
   a ticket and only after creating it, so one round can overshoot the budget and
   a re-invocation already at the budget continues to acceptance.
4. Partial: the local loop tags are never read on resume; `listTags` runs only to
   delete them at acceptance.
5. Partial: there is no docs page for `/effort-loop`; only the README and the
   overview page mention it, though the specification lists the docs page.
6. Planning-owned prose is stale: `spec.md` says "eight places" the loop stops
   and omits the story 17 out-of-scope stop.
7. Scope creep already dispositioned informational in `review.md`:
   `tests/release-script.test.ts`, the root `vitest.config.ts` timeout, and the
   `docs/testing.md` Vite-SSR-loader note.

Worst standards issue: the finalize-effort docs page breaks the four-section
shape and the deprecation guard pins a hardcoded list. Worst spec issue:
`mapTriage` lets an above-nitpick finding be waived to informational, and the
architecture document contradicted the shipped branch step.
