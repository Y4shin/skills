---
type: ticket
subtype: feature
title: The end-of-effort pass with its failure paths
status: deprecated
workflow_state: done
blocked_by:
- loop-mechanical-closeout
size: m
---

## What to build

When no implementation ticket remains, the command runs the end-of-effort pass
in order and records what each step leaves, instead of stopping there.

- The advisory whole-effort review runs over the effort's diff and its findings,
  each carrying a severity, are recorded through the review writer's advisory
  pass. It is advisory: it never gates and never dispositions.
- The architecture reconcile runs and its corrected sections are recorded
  through the architecture writer before the pass returns.
- The coherence refactor runs over the inconsistency list built from the
  deviation reports and review findings; a scope stop goes to the operator with
  no relaunch.
- The suite gate runs the testing guide's protocol.
- The failure paths: a red suite adds the failures to the inconsistency list
  and re-runs the coherence refactor and the suite gate with the review steps
  off; a large, ambiguous, or API-surface suite failure goes to the operator;
  a reconcile failure retries once and then goes to the operator.
- The three end-of-effort agents get their definitions here, with structured
  outputs and no workflow tool in their allowlists.

The pass ends with the loop in the ready-for-review state and the effort's
records written; the effort review and triage arrive in the next ticket.

## Acceptance criteria

- [ ] On an effort whose tickets are all done, the command runs the pass in order and records the advisory review and the reconciled sections.
- [ ] The advisory review never gates and never dispositions; its artifact is the advisory review artifact.
- [ ] A red suite relaunches coherence and the suite gate with the review steps off; a second failure goes to the operator.
- [ ] A coherence scope stop goes to the operator with no relaunch.
- [ ] A reconcile failure retries once and then goes to the operator.
- [ ] Tests cover the step order, the recorded artifacts, and each failure path against a fixture tree and a stubbed delegation bus.

## Blocked by

- `loop-mechanical-closeout`

## Implementation notes

Landed `src/loop/effort-pass.ts` (`runEndOfEffortPass` with the advisory review, architecture reconcile, coherence refactor, and suite gate in order), the `LoopReport.effortPass` wiring and pass trigger in `src/loop/command.ts`, four exported helpers in `src/loop/closeout.ts`, and three agent definitions (`agents/loop-advisory-reviewer.md`, `agents/loop-coherence-refactorer.md`, `agents/loop-test-runner.md`), with 20 new tests in `tests/loop-effort-pass.test.ts` plus additions in `tests/loop-agents.test.ts`, `tests/loop-closeout.test.ts`, and `tests/skills.test.ts`.

Contracts later tickets must honour:

- `runEndOfEffortPass(deps, input)` needs no third seam: `EffortPassDeps` is `{ cwd, events, git, ownerRunId?, timeoutMs? }` and `EffortPassInput` is `{ effort, brief: { effortBranch, startingBranch? }, context? }`; the command supplies `phaseBrief(root, { name: "implement-ticket", effort })`'s `branch` and `trunk`.
- The advisory review records through `tw_write_review` with `pass: "end-of-effort"` into `docs/tasks/<effort>/end-of-effort-review.md`; it never gates and never dispositions, and a failure sets `reviewOk: false` while the pass continues.
- Commits the pass makes: `docs(review): record the advisory end-of-effort review for <effort>` (stages `end-of-effort-review.md`) and `docs(architecture): reconcile <effort> at the end of the effort` (stages `architecture.md` and `spec.md`, because `tw_write_architecture` adds its archival note to the spec). The pass never pushes.
- `LoopReport` gains `effortPass: EffortPassResult | null` and `effort-pass: ...` report lines; a failed pass sets `report.ok = false` with the reason in `report.refusal`.
- The command handler's guard no longer requires `state === "open-tickets"`; `runEndOfEffortPassWhenReady` re-derives state from a fresh scan and runs the pass whenever the state is `ready-for-review`.
- Suite-failure classification is deterministic: more than `SUITE_RELAUNCH_MAX_FAILURES` (5) failing tests is large, an empty or prose-only entry is ambiguous, an entry matching `error TS<n>` or containing `typecheck` is API-surface; all three stop to the operator with no relaunch. A red suite otherwise adds its failing tests to the inconsistency list and re-runs coherence plus the suite with the review steps off; a second red stops to the operator.
- A coherence `scope-stop` goes to the operator with no relaunch. The coherence step is skipped with no dispatch when the inconsistency list is empty; that list comes from the divergence bullets under `### API surface changes`, `### Abstraction usage`, `### Out-of-scope changes` in each deviation report plus the advisory findings, so those headings are coupled to the deviation-reporter template.
- A reconcile failure retries once as `reconcile-2` with the identical request; a `blocked` envelope, a cancelled delegation, and a `tw_write_architecture` refusal are not retried. A bug-only effort skips the reconcile and omits the architecture pointer from the review and coherence requests.
- `EFFORT_PASS_STEP_TIMEOUT_MS` is 15 minutes; `effort-pass.ts` also exports `deviationLines`, `suiteFailureVerdict`, `SUITE_RELAUNCH_MAX_FAILURES`, and the input/deps/result types.
- The pass runs on every handler invocation that leaves the effort at `ready-for-review`, because nothing marks it done; ticket 7 supersedes this and reads `EffortPassResult.findings` and `reviewPath` for triage input.
- `src/loop/closeout.ts` now exports `commitPaths`, `deviationReportsOf`, `writeReconciled`, and `ReconcileFields`; `src/core/shape.ts`'s `oneLine` consumer list and the shape-docstring pin gained `src/loop/effort-pass.ts`.
