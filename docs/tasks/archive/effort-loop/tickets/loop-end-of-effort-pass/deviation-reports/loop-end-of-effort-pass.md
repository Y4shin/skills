---
type: deviation report
title: Deviation report for loop-end-of-effort-pass
status: stable
---

## Deviation report: loop-end-of-effort-pass

### API surface changes

- **Planned:** `src/loop/effort-pass.ts` exports `runEndOfEffortPass(deps, input)` returning a structured outcome, running in order: `loop-advisory-reviewer` recorded through `tw_write_review` with `pass: "end-of-effort"`, `loop-architecture-reconciler` recorded through `tw_write_architecture` (failure relaunches once, then stops), `loop-coherence-refactorer` over the inconsistency list (scope stop to the operator, no relaunch), `loop-test-runner` on the testing guide (red suite adds its failures to the list and re-runs coherence and the suite with the review steps off; large, ambiguous, or API-surface failure to the operator). New agents: `agents/loop-advisory-reviewer.md`, `agents/loop-coherence-refactorer.md`, `agents/loop-test-runner.md`.
- **Actual:** all of that is built and runs in the planned order, and the schemas and request composers (`ADVISORY_REVIEW_FIELDS_SCHEMA`, `COHERENCE_FIELDS_SCHEMA`, `SUITE_GATE_FIELDS_SCHEMA`, `RECONCILE_FIELDS_SCHEMA`, `advisoryReviewRequest`, `coherenceRequest`, `suiteGateRequest`, `reconcileRequest`) were reused from `src/loop/steps.ts` with no edit to that module. Beyond the contract:
  - `src/loop/effort-pass.ts` exports, beside `runEndOfEffortPass`: `EFFORT_PASS_STEP_TIMEOUT_MS` (15 min, matching `CLOSEOUT_STEP_TIMEOUT_MS`), `SUITE_RELAUNCH_MAX_FAILURES` (5), `suiteFailureVerdict(failingTests)`, `deviationLines(markdown)`, and the types `EffortPassBrief`, `EffortPassDeps`, `EffortPassInput`, `EffortPassStepName`, `EffortPassOutcomeKind`, `EffortPassFinding`, `EffortPassReconcile`, `EffortPassCoherence`, `EffortPassSuite`, `EffortPassResult`, `SuiteFailureVerdict`.
  - `EffortPassDeps` is `{ cwd, events, git, ownerRunId?, timeoutMs? }`. The pass needs no third seam (`run`): the coherence refactorer and the test runner are agents that own their own commands. The pass commits through `LoopGit`, so `git` is required beside `events`.
  - `EffortPassInput` is `{ effort, brief: { effortBranch, startingBranch? }, context? }`. `startingBranch` is the fixed point of the whole-effort diff; the command supplies `phaseBrief(root, { name: "implement-ticket", effort })`'s `branch` and `trunk`. `effortBranch` is carried but unused by the pass's request composers (no step needs it).
  - `LoopReport` gains `effortPass: EffortPassResult | null`, and the command's report text gains `effort-pass: ...` lines. A failed pass sets `report.ok = false` and `report.refusal = pass.reason`.
  - `src/loop/closeout.ts` (ticket 5's module) widens four previously private helpers to exports so the pass reuses them instead of duplicating: `commitPaths`, `deviationReportsOf`, `writeReconciled`, and the `ReconcileFields` type.
  - `src/loop/command.ts` restructures the handler's guard: the block now runs whenever `report.ok`, an effort resolved, and `events` and `git` are injected. Inside it, `workTickets` runs only in the `open-tickets` state with an eligible ticket, and a new private `runEndOfEffortPassWhenReady` re-derives the state from a fresh `scanMemo`, overwrites `report.state` and `report.stateHolds`, and runs the pass when the state is `ready-for-review`.
- **Impact:** ticket 7 (`loop-review-triage-loopback`) reads `EffortPassResult.findings` and `reviewPath` for the triage input and must replace the pass's "run on every invocation" behaviour, because nothing marks the pass as done: an effort left at `ready-for-review` re-runs all four steps (including a coherence refactorer that edits and commits code) on the next handler invocation until `accepted_for_archival` is written. Ticket 8 (`loop-handback`) inherits `LoopReport.effortPass` as the record of what the pass left, and inherits that the pass writes nothing outside the repository: its two commits stay local, unpushed, after the last close-out push. Any later caller of the exported `closeout.ts` helpers now has them as public surface. Any test invoking `createLoopCommandHandler` with `events` and `git` on a fully closed effort now runs the pass, which is why `tests/loop-closeout.test.ts` changed.

### Abstraction usage

- Used/was specified: yes, with three departures below. Reused as required: `scanMemo` plus `loopFacts` (ticket count, architecture presence, deviation report discovery), `effortTools().tw_write_review` and `effortTools().tw_write_architecture` in process, the step schemas and composers from `src/loop/steps.ts` with no second schema, `delegate` / `checkEnvelope` / `delegationNodeId` (effort-level ids `advisory-review`, `reconcile`, `reconcile-2`, `coherence`, `suite-gate`), `createLoopGit` for every commit (`add` then `commit`), and the `closeout.ts` helpers for the reconcile write and the commit so there is no second implementation of either. No second settings reader, no second graph traversal, no direct write to `docs/tasks/state.yaml`.
- Departures:
  - `deviationDivergences` reads each deviation report with `readFileSync` rather than from the scan index, continuing the `deviationReportsOf` precedent from ticket 5. The scan does not project report bodies, so there is no existing route, but it is a second path to artifact knowledge.
  - `deviationLines` hardcodes the deviation report's prose headings (`api surface changes`, `abstraction usage`, `out-of-scope changes`) and its `**Planned:**` marker in the loop's code. Those headings live in the deviation-reporter agent definition and no shared constant binds the two: a rewrite of that template silently yields fewer inconsistency entries, and the pass would fall through to the empty-list skip.
  - The `testing_guide` pointer is hardcoded as `"docs/testing.md"` in the pass, matching the path `detectCiCommand` in `closeout.ts` already reads. It is not resolved from settings or the brief, so a project whose guide lives elsewhere is not covered.

### Out-of-scope changes

- `src/loop/closeout.ts`: four helpers exported (above). No behaviour change to `closeOutTicket` or `reconcileLevel`.
- `src/loop/command.ts`: the handler guard restructure and the new `runEndOfEffortPassWhenReady`, neither named in the ticket doc.
- `src/core/shape.ts`: the `oneLine` docstring consumer list gains the end-of-effort pass's inconsistency list.
- `tests/skills.test.ts`: the `shape-docstring-truth` pin's importer list gains `src/loop/effort-pass.ts` (precedent set by `loop-structured-dispatch`).
- `tests/loop-closeout.test.ts`: `happyResponder` now answers the three pass agents (the command runs the pass once the last ticket closes out), and one assertion changes from "the remote head equals HEAD" to "the remote head is an ancestor of HEAD", because the pass commits locally after the last close-out push.
- Not changed, noted: `src/pi.ts` needed no edit, since the registered command already injects `events`, `git`, and `run`. Left untouched, also noted: the `/effort-loop` command description still says it reports the loop state "or work[s] the next ready ticket through its chain and close-out" and does not mention the end-of-effort pass; the README and docs page wording is ticket 9's.
- No ticket was split or dropped and no file was removed.

### Behaviour choices the spec did not settle

- The coherence refactor is skipped with no dispatch when the inconsistency list is empty (`outcome: "skipped"`), rather than dispatched over an empty list. Combined with the heading coupling above, an effort whose deviation reports carry no divergence bullets and whose advisory review is clean never runs the coherence refactorer. No test covers this branch: every fixture writes a deviation report that yields at least one bullet, so the skip path is unexercised.
- The suite failure classifier is deterministic, where the settled record left "large, ambiguous, or API-surface" to judgment: more than `SUITE_RELAUNCH_MAX_FAILURES` (5) failing tests is large; an empty list, or an entry that reads as prose (whitespace with no path, dot, or `::`) is ambiguous; an entry matching `error TS<n>` or containing `typecheck` is an API-surface or typecheck failure. All three stop to the operator with no relaunch, and an API-surface fix that does reach the coherence refactorer still surfaces as its scope stop.
- The pass makes two commits of its own, which neither the architecture nor the ticket doc names: `docs(review): record the advisory end-of-effort review for <effort>` (staging `end-of-effort-review.md` only) and `docs(architecture): reconcile <effort> at the end of the effort` (staging `architecture.md` and `spec.md`, because `tw_write_architecture` adds its archival note to the spec even on a section-only reconcile). Without them the uncommitted records would ride the coherence refactorer's commit or a later ticket's note commit. The level reconcile in `closeout.ts` still leaves the spec note uncommitted.
- The pass does not push. Pushing belongs to the close-out and to landing, so the pass's commits are local until the operator or the hand-back lands them.
- `LoopGit.commit` commits whatever is staged, so work pre-staged in the tree before the pass runs would ride the pass's commit. The pass stages only the paths it names, and this repo's working tree leaves `docs/tasks/state.yaml` unstaged, so nothing rides today.
- A reconcile `blocked` envelope or a cancelled delegation is not retried and goes straight to the operator, and a refusal from `tw_write_architecture` stops immediately without the second attempt. This matches ticket 5's `reconcileLevel`.
- The reconcile retry re-sends the identical request: no timeout increase and no pointer at the failed attempt's output. That is the failure toolbelt's retry recipe, and the settled record's toolbelt paragraph does not clearly scope to the pass; the code matches the ticket 5 precedent rather than the toolbelt. A reader who expects the toolbelt rule here will see a deviation.
- A coherence or suite delegation failure is reported under the same outcome kind as a scope stop or a red suite (`coherence-stopped`, `suite-stopped`); `result.step` and `result.reason` carry the distinction. A reconcile answer with no sections and no whole body is recorded as reconciled with no write and no commit (ticket 5's level reconcile precedent).
- A bug-only effort has no architecture, so the pass skips the reconcile (`outcome: "skipped"`, `attempts: 0`) and omits the architecture pointer from the review and coherence requests. The ticket doc does not name this case.
- `EffortPassSuite.outcome` includes a `"skipped"` variant that no code path assigns.

### Ticket doc update needed?

yes. Append to `## Implementation notes`:

- `runEndOfEffortPass` needs no third seam: `EffortPassDeps` is `{ cwd, events, git, ownerRunId?, timeoutMs? }`, and `EffortPassInput` is `{ effort, brief: { effortBranch, startingBranch? }, context? }`, the command supplying `phaseBrief`'s `branch` and `trunk`.
- Commits the code makes: `docs(review): record the advisory end-of-effort review for <effort>` (stages `end-of-effort-review.md`), and `docs(architecture): reconcile <effort> at the end of the effort` (stages `architecture.md` and `spec.md`, because `tw_write_architecture` notes the spec). The pass does not push.
- `src/loop/closeout.ts` exports `commitPaths`, `deviationReportsOf`, `writeReconciled`, and `ReconcileFields` so the pass reuses them; `LoopReport` gains `effortPass`; the command handler's guard no longer requires `state === "open-tickets"`.
- Deterministic suite classification: more than 5 failing tests is large, an empty or prose-only entry is ambiguous, `error TS<n>` or `typecheck` is API-surface; all stop to the operator.
- The coherence step is skipped with no dispatch when the inconsistency list is empty; a bug-only effort skips the reconcile; a reconcile `blocked` answer, a cancelled delegation, and an architecture writer refusal are not retried.
- The handler runs the pass on every invocation that leaves the effort at `ready-for-review`, because nothing yet marks the pass as done; ticket 7 supersedes this.

### User attention needed?

yes, a mild scope change. The interface contract grew in four places a later ticket or a reviewer leans on: the widened exports of `src/loop/closeout.ts`, `LoopReport.effortPass`, the deterministic suite-failure thresholds, and the pass owning two commits while never pushing. Three choices deserve a look before ticket 7: the pass re-runs in full on any invocation that finds the effort at `ready-for-review`, the coherence refactor is skipped when the inconsistency list is empty (and that branch has no test), and the reconcile retry does not carry the failure toolbelt's timeout increase or extra context. The narrowing of `src/loop/effort-pass.ts`'s coupling to the deviation report's prose headings is the main maintenance risk.
