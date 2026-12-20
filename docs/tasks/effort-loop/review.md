---
type: review
title: Review of effort-loop
dispositioned: true
reconcile: "none: the end-of-effort reconcile (f25498a) already recorded the as-built module layout, per-ticket contracts, seams, and risks for the tickets landed in this run. This pass re-checked the module layout, the chain outcome union, the step schemas, the chain report render lines, and the seams against the tree and found nothing further to correct."
---

# Holistic review of effort-loop

Final review pass of the effort close. Fixed point `main` (`2284612`), three-dot
diff `git diff main...HEAD`: 129 files, +23075/-164. Sources read: `map.md`,
`spec.md`, `architecture.md`, the eighteen ticket docs with their implementation
notes, `docs/tasks/CHANGELOG.md`, and the end-of-effort review.

## The effort's claim

The map's success test is "a typed Pi command carries a live effort from open
tickets to a tree the archive gate accepts, with no human turn between tickets,
and stops only before a follow-up effort, an archive, or a spent ticket budget".
The delivered `/effort-loop` command reaches that: the three states derive from
the artifact tree, the chain and close-out run from code, the end-of-effort pass
and the review loop run without a turn, and the loop stops before the things the
map lists. The non-goals hold: one working tree, no follow-up effort without a
yes, no self-archiving, local tags unsigned and never pushed, one working tree.
One gap remained against the spec's resume story, and it is now ticketed as
`loop-resume-branch-step`.

## The delivered code

The nine tickets of this run landed clean, the end-of-effort pass reconciled the
architecture document to the as-built tree, and the coherence refactor cleared
the out-of-scope agent prose and made every chain report line one shape. The
suite is green at 53 files and 2156 tests, both typechecks are clean.

### Findings

1. **Resuming an interrupted ticket stops at the branch step.** `nextTicket`
   prefers an in-progress ticket, and the chain then re-runs the non-idempotent
   branch step: `git branch <branch> <base>` and `git tag --no-sign
   loop/ticket-started/<slug>` (`src/loop/chain.ts:423-426`) both fail when the
   refs already exist, so the run stops as `failed` at `branch` instead of
   continuing. This contradicts spec story 22 ("invoking the command again to
   resume from the artifact tree ... instead of starting over") and the README's
   "a later invocation reads the tree again and continues from the state it
   finds". The architecture records it as a risk, not as a chosen limitation.
2. **`EffortPassFinding.severity` is `string`** (`src/loop/effort-pass.ts:102`)
   rather than `ReviewSeverity` from `src/core/review-severity.ts`, the module
   created so one type owns the severity vocabulary; this consumer bypasses it.
3. **The step timeout literal `15 * 60 * 1000` is declared three times**, unnamed
   and unlinked: `src/loop/closeout.ts:55`, `src/loop/effort-pass.ts:51`,
   `src/loop/review-loop.ts:59`.
4. **Artifact paths are rebuilt by string interpolation** across the loop
   modules instead of through the tree helpers in `src/tools/support.ts`;
   `src/core/loop-state.ts:126` hardcodes `DOCS_TASKS = "docs/tasks/"`.
5. **Ticket eligibility is written twice** in `src/core/loop-state.ts`:
   `preflightHolds` and `nextTicket` each rebuild the done/known sets and the
   blocked/ready-or-in-progress predicate, so drift could let a ticket pass
   preflight and be unselectable.
6. **Step schemas are mirrored by hand-written interfaces** (`TddFields`,
   `VerifyFields`, `DeviationFields`, `LandFields`, `ReconcileFields`,
   `AdvisoryFields`, `EffortReviewFields`, `TriageFields`), and
   `dispatchStep<T>` casts, so schema and declared type can drift with no pin;
   `tests/loop-agents.test.ts` also repeats the twelve-entry agent-to-schema map
   already exported as `LOOP_AGENTS`.
7. **`mapTriage`'s informational classes are partly judgment.** The
   `docs/tasks/` regex is broader than the settled class (a code finding whose
   evidence cites a `docs/tasks/` path is forced informational, even at major),
   and the "documentary finding already true in code and tests" class has no
   code check.
8. **Triage has no dependency field.** `TRIAGE_FIELDS_SCHEMA` carries no slug and
   no `blocked_by`, so ticket slugs come from titles and "in dependency order"
   is creation order only, with no edges between the created tickets.
9. **Planning-owned prose is stale.** `spec.md`'s stop list says "eight places"
   and omits the story 17 out-of-scope stop that story 17 and the code both
   have; the previous `review.md` reconcile note claimed the architecture
   document matched the tree before this run's reconcile made that true. The fix
   for both lives under `docs/tasks/`.

### Not findings

The suite, both typechecks, and CI are green. Every named writer is called in
process from the loop's code, children hold no `tw_*` tools, tags carry
`--no-sign` and are never pushed, and the effort branch carries no landmine. The
`prototypes/` directory at the repo root is untracked and predates the effort.

## Dispositions

- Resuming an interrupted in-progress ticket stops at the non-idempotent branch step instead of continuing (spec story 22): ticket `loop-resume-branch-step`
- EffortPassFinding.severity is string rather than ReviewSeverity from src/core/review-severity.ts: informational (accepted)
- The 15-minute step timeout literal is declared three times in closeout.ts, effort-pass.ts, and review-loop.ts: informational (accepted)
- Artifact paths are rebuilt by string interpolation across the loop modules instead of through the tree helpers: informational (accepted)
- Ticket eligibility is written twice in src/core/loop-state.ts, in preflightHolds and nextTicket: informational (accepted)
- Step schemas are mirrored by hand-written interfaces and tests/loop-agents.test.ts repeats the LOOP_AGENTS map: informational (accepted)
- mapTriage's docs/tasks regex is broader than the settled class and the documentary informational class is agent judgment: informational (accepted)
- The triage schema has no slug or dependency field, so created tickets carry no blocked_by edges: informational (accepted)
- Planning-owned prose under docs/tasks is stale: the spec stop count and the previous review's reconcile note: informational (accepted)
