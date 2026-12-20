---
type: review
title: End-of-effort review of effort-loop
pass: end-of-effort
---

# Two-axis review: effort "effort-loop"

Advisory whole-effort review run at the end-of-effort pass, fixed point `main`
(`2284612`), diff `git diff main...HEAD`: 129 files, +23075/-164. Spec source:
`spec.md`, `architecture.md`, `map.md`, `review.md`, the ticket docs and the
planning task docs. Advisory only: it gates nothing and dispositions nothing.

## Standards

No documented-standard breach found. AGENTS.md sync rules hold (both
deprecated skills keep their four required H2s, the overview router points at
`/effort-loop`, no new skill so `pi.skills` is unchanged), the em-dash ban
holds across added lines (0 hits), `CONTEXT.md` carries the loop glossary, and
`docs/testing.md` documents the generated-agent pattern (`npm run agents:sync`).

Baseline smells, judgement calls rather than violations:

- The step timeout `15 * 60 * 1000` is declared three times, unnamed and
  unlinked: `src/loop/closeout.ts:55`, `src/loop/effort-pass.ts:51`,
  `src/loop/review-loop.ts:59`.
- Artifact paths are rebuilt by string interpolation in every loop module
  instead of through the tree helpers in `src/tools/support.ts`: ticket doc at
  `src/loop/chain.ts:385` and `src/loop/closeout.ts:351`, architecture at
  `chain.ts:387`, `closeout.ts:350`, `closeout.ts:630`, `effort-pass.ts:310`,
  spec at `closeout.ts:631`, `effort-pass.ts:313`. `src/core/loop-state.ts:126`
  hardcodes `DOCS_TASKS = "docs/tasks/"`.
- Ticket eligibility is written twice in `src/core/loop-state.ts`:
  `preflightHolds` and `nextTicket` each rebuild the done/known sets and the
  blocked/ready-or-in-progress predicate, so drift could let a ticket pass
  preflight and be unselectable.
- Each step schema in `src/loop/steps.ts` is mirrored by a hand-written
  interface (`TddFields`, `VerifyFields`, `DeviationFields`, `LandFields` in
  `src/loop/chain.ts:196-220`, `ReconcileFields` in `src/loop/closeout.ts:288`,
  `AdvisoryFields` in `src/loop/effort-pass.ts:150`, `EffortReviewFields` and
  `TriageFields` in `src/loop/review-loop.ts:79-102`); `dispatchStep<T>` casts,
  so schema and declared type can drift with no test pin.
- `EffortPassFinding.severity` is `string` at `src/loop/effort-pass.ts:102`
  instead of `ReviewSeverity` from `src/core/review-severity.ts`.
- `tests/loop-agents.test.ts:37-50` repeats the twelve-entry agent-to-schema map
  already exported as `LOOP_AGENTS` in `src/agents/loop-agent-sources.ts:39-51`.

## Spec

- Satisfied: `planning-work` stop, uncertainty ask/record/resume through
  `tw_resolve_uncertainty`, `scope-stop`, the rebuild-once gate request, the
  `review_created` budget count, the hand-back, and the unsigned unpushed
  locally tagged lifecycle.
- Implemented wrongly (resume): story 22 says invoking the command again
  resumes from the tree, but after any mid-chain interruption the resumed
  in-progress ticket re-runs the non-idempotent branch step and stops as
  `failed` at `branch` when the refs already exist.
- Partial: the "documentary finding whose subject is already true in code and
  tests" class stays agent judgment; `mapTriage` enforces only the nitpick and
  `docs/tasks/` rules.
- Missing, living contract: `architecture.md` was stale for the tickets landed
  after it was written (module layout, contract outcome unions, budget semantics,
  `package.json`'s `agents:sync` script). The end-of-effort reconcile supplies
  the corrected sections, recorded through `tw_write_architecture`.
- Scope creep already dispositioned informational in `review.md`: the
  `tests/release-script.test.ts` portability fix and the `vitest.config.ts`
  timeout.

Worst standards issue: the duplicated step timeout and hand-rolled `docs/tasks`
path strings across the loop modules. Worst spec issue: a resumed in-progress
ticket stops at the non-idempotent branch step, and the architecture document
had drifted from the shipped tree.
