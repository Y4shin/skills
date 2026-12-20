---
type: review
title: Review of effort-loop
dispositioned: true
reconcile: "none: the architecture document already matches the tree. It was reconciled to the as-built code at the end-of-effort pass and updated again by the coherence commit (dispatchStep, messageOf in src/core/err.ts, levelsOf/itemDone, and the removal of LoopGit.merge, LoopGit.deleteBranch, and cancelDelegation). This pass verified the module layout, exports, and git surface against the code and found nothing to correct."
---

Fixed point: `main` (`228461273f841a84cafa2e3640b44bb175f259e7`). Three-dot diff `git diff main...HEAD`: 86 files, +18918/-73. The effort delivers the `/effort-loop` command, the per-ticket chain, the mechanical close-out, the end-of-effort pass, the effort review and triage loop, the hand-back, and the deprecation of the two old skills.

Sources read: `map.md`, `spec.md`, `architecture.md`, the nine ticket docs and their implementation notes, `CHANGELOG.md`, the nine deviation reports, and the diff.

## The effort's claim

The map's success test is "a typed Pi command carries a live effort from open tickets to a tree the archive gate accepts, with no human turn between tickets, and stops only before a follow-up effort, an archive, or a spent ticket budget". The delivered loop reaches the archive gate's tree, and stops where the map says it should, except for three stops the spec lists and the code does not implement (findings 1 to 3). The non-goals hold: no worktree isolation, no follow-up effort without a yes, no self-archiving, local tags unsigned, one working tree.

## The delivered code

Coherence removed the duplicated dispatch wrapper, `messageOf`, the mirrored loop-state helpers, the second level traversal, the dead `LoopGit.merge`/`deleteBranch`, and `cancelDelegation`. What remains is below.

### Findings

1. Planning work discovered mid-implementation has no stop: nothing in `src/loop` detects planning work or names Wayfinder, though the spec stop list and story 14 require it and `README.md` claims it.
2. Uncertainty stops do not ask, record, or resume: the chain returns the uncertainty path but never asks the operator, never calls `tw_resolve_uncertainty`, and never resumes with the recorded resolution (spec story 15).
3. Out-of-scope or API-surface changes have no stop: `out_of_scope` and `api_surface_changed` from the deviation step land in the chain result and are never acted on (spec story 17).
4. The ticket budget counts the wrong tickets: `ticketsCreatedAfterFirstReview` counts every ticket whose slug is not a target in the first review's dispositions, which includes the effort's pre-review tickets, and returns zero on the first round, so the first review's created tickets never count (spec line 210).
5. The documentary informational class is agent judgment only: `mapTriage` enforces the `docs/tasks/` regex and the nitpick rule, and nothing in code recognises a documentary finding whose subject is already true in code and tests (spec line 333).
6. A gate refusal re-runs the identical preflight twice without re-resolving the ticket or rebuilding the request, where the spec says re-resolve and rebuild the request once (spec line 249).
7. `CONTEXT.md` does not carry the loop's vocabulary (effort loop, loop state, ticket budget, hand-back, accepted for archival) while `README.md`, `docs/engineering`, and `agents/loop-*.md` use it.
8. `implement-ticket` and `finalize-effort` are labelled Deprecated while staying in the promoted `engineering/` bucket and in `package.json`'s `pi.skills`, where `AGENTS.md` defines `deprecated/` as no longer used: two meanings for one bucket term.
9. Each `agents/loop-*.md` inlines an `outputSchema` literal that duplicates the generated `envelopeSchema()`, and six loop agents shadow existing agent roles with near-identical prose.
10. The severity values `major`, `minor`, and `nitpick` are re-declared in `src/tools/effort.ts`, `src/loop/review-loop.ts`, and `src/loop/steps.ts`.
11. `src/loop/command.ts` (950 lines) mixes report derivation, five renderers, the handler, ticket driving, close-out and review driving, tool activation, and the hand-back, and repeats the same `LoopReport` literal three times on the refusal path.
12. The effort branch carries two unplanned test-infrastructure fixes no ticket asked for: the portable release-script path and git identity in `tests/release-script.test.ts`, and the root `vitest.config.ts` test timeout.

## Not findings

The suite is green at 50 files and 2072 tests, both typechecks are clean, and CI passes on the Linux and Windows runners. `src/loop/steps.ts` was not edited after its ticket; all twelve loop agents carry schemas pinned to the step schemas; the architecture document matches the tree.

## Dispositions

- Planning work discovered mid-implementation has no stop: nothing in src/loop detects planning work or names Wayfinder, though the spec stop list and story 14 require it and README.md claims it.: ticket `loop-stops-planning-work`
- Uncertainty stops do not ask, record, or resume: the chain returns the uncertainty path but never asks the operator, never calls tw_resolve_uncertainty, and never resumes with the recorded resolution (spec story 15).: ticket `loop-uncertainty-ask-and-resume`
- Out-of-scope or API-surface changes have no stop: out_of_scope and api_surface_changed from the deviation step land in the chain result and are never acted on (spec story 17).: ticket `loop-stops-out-of-scope-change`
- The ticket budget counts the wrong tickets: ticketsCreatedAfterFirstReview counts every ticket whose slug is not a target in the first review's dispositions, which includes the effort's pre-review tickets, and returns zero on the first round, so the first review's created tickets never count (spec line 210).: ticket `loop-ticket-budget-count`
- The documentary informational class is agent judgment only: mapTriage enforces the docs/tasks/ regex and the nitpick rule, and nothing in code recognises a documentary finding whose subject is already true in code and tests (spec line 333).: informational (accepted)
- A gate refusal re-runs the identical preflight twice without re-resolving the ticket or rebuilding the request, where the spec says re-resolve and rebuild the request once (spec line 249).: ticket `loop-gate-refusal-rebuild`
- CONTEXT.md does not carry the loop's vocabulary (effort loop, loop state, ticket budget, hand-back, accepted for archival) while README.md, docs/engineering, and agents/loop-*.md use it.: ticket `loop-vocabulary-in-context`
- implement-ticket and finalize-effort are labelled Deprecated while staying in the promoted engineering/ bucket and in package.json's pi.skills, where AGENTS.md defines deprecated/ as no longer used: two meanings for one bucket term.: informational (accepted)
- Each agents/loop-*.md inlines an outputSchema literal that duplicates the generated envelopeSchema(), and six loop agents shadow existing agent roles with near-identical prose.: ticket `loop-agent-schema-dedupe`
- The severity values major, minor, and nitpick are re-declared in src/tools/effort.ts, src/loop/review-loop.ts, and src/loop/steps.ts.: ticket `loop-shared-severity-values`
- src/loop/command.ts (950 lines) mixes report derivation, five renderers, the handler, ticket driving, close-out and review driving, tool activation, and the hand-back, and repeats the same LoopReport literal three times on the refusal path.: ticket `loop-command-module-split`
- The effort branch carries two unplanned test-infrastructure fixes no ticket asked for: the portable release-script path and git identity in tests/release-script.test.ts, and the root vitest.config.ts test timeout.: informational (accepted)
