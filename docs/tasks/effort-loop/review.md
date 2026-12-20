---
type: review
title: Review of effort-loop
dispositioned: true
reconcile: "done: reconciled at this run's end-of-effort pass (fc630c9) after the last ticket landed: the per-ticket contract's branch step now records the resumed-ref tolerance (existing ticket branch checked out, existing start tag accepted, through isExistingRef matching git's already exists diagnostic), the Seams git-runner bullet says createBranch and createTag stay non-idempotent and the chain reads that failure as the resumed state, two Risks bullets were corrected (the English-diagnostic detection risk; the stops-leave-the-branch bullet), and the reuse section's severity bullet notes EffortPassFinding.severity is string rather than ReviewSeverity."
---

# Holistic review of effort-loop

Finalize review pass. Fixed point `main` (`2284612`), three-dot diff
`git diff main...HEAD`: 130 files, +23402/-168. Sources read: `map.md`,
`spec.md`, `architecture.md`, the nineteen ticket docs with their implementation
notes, `docs/tasks/CHANGELOG.md`, and the end-of-effort review. The suite is
green at 53 files and 2160 tests, both typechecks are clean, and the
architecture document was reconciled to the as-built tree at this run's
end-of-effort pass.

## The effort's claim

The map's success test is "a typed Pi command carries a live effort from open
tickets to a tree the archive gate accepts, with no human turn between tickets,
and stops only before a follow-up effort, an archive, or a spent ticket budget".
The first three clauses hold in code. Two clauses did not hold as tightly as the
claim reads, and both are now ticketed: an above-nitpick finding could be waived
to informational so the loop accepted an effort it should have ticketed
(finding 1), and the spent-budget stop did not stick (finding 2). The non-goals
hold: one working tree, no follow-up without a yes, no self-archiving, unsigned
local tags, one working tree.

## The delivered code

Nineteen tickets landed across the effort. The last one,
`loop-resume-branch-step`, fixed the resumed branch step. The triage produced
four implementation tickets and accepted five findings as informational.

### Findings

1. **An above-nitpick finding can be waived to informational.** `mapTriage`
   (`src/loop/review-loop.ts:283-296`) accepts an `informational` disposition
   with a reason for any non-nitpick finding that is not a `docs/tasks/`
   finding, and with no tickets created the loop then writes
   `accepted_for_archival: true`. The specification makes the two by-construction
   classes (a `docs/tasks/` fix and a documentary finding already true in code
   and tests) the informational ones and says findings above a nitpick become
   implementation tickets, so the escape hatch lets the loop accept an effort it
   should have ticketed.
2. **The budget stop does not stick.** `budgetReached`
   (`src/loop/review-loop.ts:688-690`) fires only when this round created a
   ticket and only after creating them, so one round can overshoot the budget
   (a budget of 1 with five proposals creates five tickets), and a re-invocation
   with the budget already reached but no new tickets continues to acceptance.
   The specification says reaching the budget stops the loop and hands the
   effort to the operator.
3. **The local loop tags are never read.** `listTags` runs only at acceptance to
   delete the tags (`src/loop/review-loop.ts:782`); resume reads
   `workflow_state` alone. The specification's reasons for the tags include that
   a later run sees from them that work happened since the last close-out.
4. **There is no docs page for `/effort-loop`.** The command is documented in
   `README.md` and `docs/engineering/task-workflow-overview.md`; the
   specification's testing decisions list the docs page present, and
   `docs/engineering/` has no page for the command.
5. **`docs/engineering/finalize-effort.md` carries five H2s.** A fifth section,
   `## Landing the effort branch`, sits at line 95 between `## What it does` and
   `## When to reach for it`, against the repository rule that a finished docs
   page carries four sections. This effort re-synced that page without fixing
   the shape.
6. **The deprecation guard pins a hand-written list.**
   `tests/deprecation-docs.test.ts:45` declares the two deprecated skills as a
   literal instead of deriving them from `package.json` `pi.skills`, so a third
   skill marked deprecated fails no test, against the repository rules on
   manifest-derived pins and bidirectional keep-list tests.
7. **`handback` survives in code.** `src/loop/handback.ts` (module name,
   `handBack`, `HandBackDeps`) keeps the one-word variant the glossary and the
   prose pins removed from prose; the pin covers prose only.
8. **Smells.** The reconcile dispatch, write, and commit block is written three
   times (`src/loop/closeout.ts:632-690`, `src/loop/effort-pass.ts:412-460`,
   `src/loop/review-loop.ts:488-545`); artifact paths are recomposed per function
   instead of one `effortPaths(effort)`; `runEndOfEffortPass` and
   `runReviewLoop` each inline a numbered-stage pipeline with four near-identical
   local `stop` closures; `EffortPassFinding.severity` is `string` while
   `ReviewFinding.severity` is `ReviewSeverity`; `StepPointerValue` in
   `src/loop/steps.ts:250` is unreferenced; `const base: ReviewLoopBase` in
   `runReviewLoop` sits beside `baseRev`; `vitest.config.ts` raises the timeout
   suite-wide rather than per file.
9. **Planning-owned prose is stale.** `spec.md:48` says "eight places" the loop
   stops and omits the story 17 out-of-scope stop the code and the README both
   have. The fix lives under `docs/tasks/`.

### Not findings

The suite, both typechecks, and CI are green. Every named writer is called in
process from the loop's code, children hold no `tw_*` tools, tags carry
`--no-sign` and are never pushed, the resumed branch step accepts existing refs,
and the architecture document matches the shipped tree. The `prototypes/`
directory at the repo root is untracked and predates the effort.

## Dispositions

- An above-nitpick finding can be dispositioned informational and the loop then marks the effort accepted for archival: ticket `loop-triage-informational-waiver`
- The budget stop does not stick: a round can overshoot the budget and a re-invocation already at the budget continues to acceptance: ticket `loop-budget-stop-sticks`
- The local loop tags are never read on resume, only deleted at acceptance: informational (accepted)
- There is no docs page for /effort-loop under docs/engineering: informational (accepted)
- docs/engineering/finalize-effort.md carries a fifth H2 and breaks the four-section docs-page shape: ticket `docs-finalize-effort-page-shape`
- tests/deprecation-docs.test.ts pins the deprecated skills as a hardcoded list instead of deriving them from pi.skills: ticket `deprecation-guard-from-manifest`
- handback survives in code after the glossary settled on hand-back: informational (accepted)
- Standards smells: tripled reconcile block, hand-built artifact paths, duplicated stop closures, string severity type, unused StepPointerValue export, base naming, suite-wide test timeout: informational (accepted)
- Planning-owned prose under docs/tasks/ is stale: spec.md says eight stops and omits the story 17 out-of-scope stop: informational (accepted)
