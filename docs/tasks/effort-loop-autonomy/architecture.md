---
type: architecture
title: Make the effort loop finish unattended
status: stable
---

# Architecture: Make the effort loop finish unattended

Produced by `to-tickets` from the specification at `../spec.md`, whose `## Implementation Decisions` section is inlined below in full and is archival from this point. Everything after the inlined content is the implementation-facing material: the module layout, the existing abstractions to stand on, the seams, and the per-ticket contracts. Where the inlined text and the material below disagree, the material below is what is built.

## Inlined from the specification

### Unattended success boundary

The effort loop treats architecture, specification, scope, and product deviations as normal work to record and carry forward, not as per-ticket interruptions. The operator reviews all recorded deviations in one end-of-effort reconciliation decision that joins the existing final decisions for changesets, archive, and landing. Only a fundamental divergence from the spirit or mission of the ticket or effort reaches the operator before that point, and only when the reviewing agent cannot justify a feasible in-scope remedy or the remedy would require heavy rework.

### Deviation reporting, ledger, and propagation

The per-ticket deviation report remains the committed evidence in the ticket's deviation-report directory and is written by the deviation reporter. The deviation step now runs for bug tickets and feature tickets.

A structured deviation ledger is added to the loop journal as a new row kind beside the existing dispatch, rung, and note rows. Each deviation row carries the effort, ticket, dependency level, rung, report path, category, divergences, out-of-scope and API-surface flags, disposition (recorded, sent back, or escalated), and optional decision or reason. A reader returns deviation rows by effort or ticket. The journal reader accepts the new row kind, while spend totals and unfinished-ticket or rung resume selection continue to consider only dispatch and rung rows.

The branching deviation decision moves into the agent's structured judgment and the chain's code. The reviewing agent (the deviation reporter, and the verifier when a refusal raises the issue) returns whether the implementation diverges from the spirit or mission, whether a feasible in-scope remedy exists, the justification, and optional send-back guidance. A spirit contradiction alone does not escalate. A clear contradiction with a certain in-scope fix records the deviation and sends the work back to the implementation worker with guidance. Bounded reworks of other code without behaviour change, such as adding methods to exported APIs, are feasible. Heavy rework of already-written code beyond the architecture intent, or near-complete rework of an initially out-of-scope module, is infeasible: the deviation is recorded and the chain climbs the existing escalation ladder with the deviation and feasibility justification as failure evidence, so the diagnostic and split rungs remain available and the operator sees the deviation at escalation. An agent that cannot justify a feasible fix escalates. The hard scope stop is removed from the ticket chain.

Prior recorded deviations are carried into later tickets and the rest of the chain through the dispatch context and the reviewing briefs: later tdd and verification steps, the level reconciler, the advisory and effort reviewers, and triage can see one summary line and the report path for each prior deviation. The context stays in the volatile task layer of the prompt layout, below the stable architecture and effort pointers.

The level-close reconciler remains the only automatic writer of architecture and specification changes. It is gated to run when the level has a recorded deviation, receives the deviation ledger, and extends its structured result with specification sections written through the specification writer beside the architecture sections written through the architecture writer. No new artifact writer is introduced.

At the end of the effort, one deviations section is rendered from the ledger in the loop report, the hand-back text and timeline entry, and the finalize review body. The hand-back's operator list includes the deviations decision beside changesets, archive, and landing.

### Recovery, branch refresh, and landing

Verification feedback and repair share one bounded recovery allowance per rung. The allowance is capped at 2 automated recovery actions across verifier feedback, deviation send-back, and repair, resets on the next rung, and is also bounded by the rung's remaining wall-clock budget.

A stated verifier refusal becomes a feedback trigger rather than a terminal stop. The verifier's findings reach the implementation worker through the step pointers (or context) and the loop repeats the implementation, command gate, and verification sequence while the allowance and budget remain. When the allowance or budget is exhausted, the chain climbs with the findings included in the failure detail. A verifier dispatch that is blocked or cancelled remains a refused stop, and the existing missing-verdict retry rule stays.

Before verification and before landing, when the profile names both the ticket branch and the effort branch, the loop ensures the ticket branch is checked out and rebases a stale ticket branch onto the current effort branch. In the normal sequential case the branch is already current and no rebase happens. The loop never fetches from origin for this refresh. Any prior repair is committed before the refresh. A rebase conflict is routed to the bounded repairer; if it cannot be repaired within the allowance, the chain climbs.

Ticket landing no longer creates a merge commit on the effort branch. The loop applies the ticket's diff as one squash commit with a semantic message on the effort branch, then deletes the ticket branch only on success. WIP commits from the implementation worker therefore never enter the effort branch history. The final landing of the effort branch into the trunk keeps the profile's existing merge mode and merge flag.

The landing contract gains explicit conflict evidence, such as a conflict flag and conflicted paths, instead of only a blocked status. On conflict, the loop leaves the merge in progress for the repairer. After the repairer resolves the conflict and the loop commits the accepted paths, the loop re-runs the command gate and verification if source changed, then retries landing. A landing failure that is not repairable climbs the ladder.

### Bounded repairer and repair journal

A new loop repairer agent and its repair step are added. The repairer is mechanical only: it handles gate failures, refresh or landing conflicts, and comparable mechanical failures, and never makes product or design decisions. It stays on the named branch, never commits, writes nothing under the task tree, and returns a structured outcome of repaired, unrepairable, or contract-change with changed paths and a reason or detail.

Loop code enforces the per-rung allowance, uses the attempt's remaining budget as the repair timeout, validates reported changed paths against the working tree, rejects changes under the task tree and changes that amount to another ticket's contract, commits accepted paths with a repair message, re-runs the command gate and verification after source changes, and writes a `repair` journal row carrying trigger, rung, outcome, paths, reason, and any deviation detail. Repair rows are excluded from spend totals and resume selection. A contract-change result is recorded as a deviation through the deviation ledger and never applied. Closeout CI fix-forward reuses the same repair row writer, and the report renders repair counts beside its existing fix-forward line.

### Review ticket budget

The review ticket budget default stays 5. The budget counts only the implementation tickets a review round would actually create. A spent budget never blocks acceptance when triage proposes no new tickets: the loop proceeds through the existing follow-up, waived-disposition, loopback, and acceptance outcomes. The loop stops for budget only when creating another ticket would exceed the remaining allowance, and a round creates only as many triaged tickets as the remaining allowance permits. Malformed budget settings keep the existing diagnostic and fallback to 5.

### Repository command configuration and formatter

This repository commits a project settings file with its command configuration: `typecheck` runs the repository typecheck, a custom `typecheck:tests` entry runs the test typecheck, `test` runs the test suite with a 600 second timeout, `lint` is explicitly null, and `format` runs a non-mutating format check. The commands run in the file's key order and match the repository scripts and CI. The package continues to ship no project settings directory and no default command configuration for other repositories.

The local ignored settings file is replaced by the committed project file, the local exclude entry for the project settings directory is removed, and the personal ticket budget of 8 is dropped in favour of the default 5. The workflow settings documentation explains that per-project commands live in the committed project file while a personal loop setting such as a different ticket budget belongs in the global settings file, because there is no third local project settings path. A repository configuration guard test checks the committed commands against the repository scripts, CI, and formatter.

Prettier is added as a developer dependency with industry-standard configuration, not tuned to the existing code, plus a write script and a non-mutating check script. The very first implementation ticket adds Prettier, reformats the repository's code and configuration files once, and adds the format check to the gate. Markdown is outside the formatting scope. No linter is added. All later tickets start from this formatted baseline.

### Roles, pointers, and tests

The loop now dispatches a sixteenth role for the bounded repairer. The deviation and recovery state travels through the existing task-layer pointer allowlists and request composers, with new pointer entries where a structured list is needed. Existing architecture contracts for settings, journal, live line, prompt builder, gate record, stop feedback, warning, loop progress, and command registration remain in place, with the deviations, recovery, repair, and landing changes recorded as incremental contracts.

## Module layout

### Repository configuration and formatting (ticket 1)

- The package manifest gains Prettier (`prettier` 3.10.3) as a developer dependency and the `format` (`prettier --write .`) and `format:check` (`prettier --check .`) scripts. The `files` array stays unchanged, so the package still ships no project settings directory.
- `.prettierrc` writes out Prettier's default style values explicitly (`printWidth` 80, `tabWidth` 2, `useTabs` false, `semi` true, `singleQuote` false, `trailingComma` `all`, `bracketSpacing` true, `arrowParens` `always`, `endOfLine` `lf`). `.prettierignore` excludes `*.md` and, beside Markdown, the generated, vendored, and local trees: `node_modules/`, `dist/`, `coverage/`, `package-lock.json`, `devenv.lock`, `.playwright-mcp/`, `.devenv/`, `.pi-subagents/`, `prototypes/`, `evals/out/`, `evals/fixtures/`, `docs/tasks/`, `skills/**/vendor/`, and `**/.work/`. The first ticket runs the formatter once over the repository's code and configuration files and commits the result.
- The repository's committed project settings file `.pi/settings.json` carries only the `taskWorkflow.commands` block: `typecheck`, `typecheck:tests`, `test` with a 600 second timeout, `lint: null`, and `format` mapped to the non-mutating check script. CI runs the four runnable commands in the same key order, ending with the format check step. The local ignored settings file, its local exclude entry, and the personal `ticketBudget: 8` are removed or replaced, so the default ticket budget of 5 applies.
- `docs/workflow-settings.md` describes the coexistence of committed project commands and global personal loop settings in its `Repository commands and personal loop settings` section. `tests/repo-config-guard.test.ts` is the repository configuration guard test: it pins the committed commands against the `package.json` scripts, CI, the formatter, the settings page, and the published `files` array.

### Loop modules

- `src/loop/recovery.ts` is new in ticket 2. It exports `RECOVERY_CAP` (2), `RecoveryAction` (`"verifier-feedback" | "deviation-send-back" | "repair"`), `RecoveryAllowance`, and `createRecoveryAllowance(cap = RECOVERY_CAP)`. An allowance exposes `cap`, `used`, `remaining`, and `take(action): boolean`; the chain creates one per rung attempt and drops it when the rung climbs or ends.
- `src/loop/journal.ts` is extended by tickets 3 and 7. `JOURNAL_KINDS` gains `"deviation"` (ticket 3) and `"repair"` (ticket 7). New `DeviationRow` and `RepairRow` interfaces join `JournalRow`. The journal reader accepts both kinds. Spend totals and the unfinished-ticket or starting-rung selectors keep considering only dispatch and rung rows.
- `src/loop/deviations.ts` is new in ticket 3 and extended in ticket 4. It owns `DeviationCategory` (`"architecture" | "spec" | "scope" | "product"`), `DeviationDisposition` (`"recorded" | "sent-back" | "escalated"`), `DeviationAction` (`"continue" | "send-back" | "climb"`), `DeviationJudgment` (`spirit_divergence`, `fix_feasible`, `feasibility_reason`, `send_back`), `deviationAction(judgment)`, `DeviationRecordInput`, `appendDeviationRow`, `deviationRows(effort, root)`, `deviationBrief(effort, root)`, and `deviationSummaryLines(rows)`. `deviationAction` implements the feasibility rule: a spirit divergence with a feasible fix returns `"send-back"`, a spirit divergence without a feasible or justified fix returns `"climb"`, and everything else returns `"continue"`.
- `src/loop/repair.ts` is new in ticket 7 and extended in ticket 8. It owns `RepairTrigger` (`"gate" | "refresh" | "landing" | "mechanical" | "ci"`), `RepairOutcome` (`"repaired" | "unrepairable" | "contract-change"`), `RepairResult`, `repairRow(input)`, `appendRepairRow`, `repairRows(effort, root)`, and `repairSummaryLines(rows)`.
- `src/loop/steps.ts` is extended by tickets 2, 3, 4, 5, 6, and 7.
  - `StepPointers` gains `findings?: readonly string[]` (ticket 2), `deviations?: string` (ticket 4), and `conflict_paths?: readonly string[]` (tickets 6 and 7).
  - `TDD_FIELDS_SCHEMA` is unchanged. `VERIFY_FIELDS_SCHEMA` gains optional feasibility fields (`spirit_divergence`, `fix_feasible`, `feasibility_reason`, `send_back`); a response without them means no spirit divergence. `DEVIATION_FIELDS_SCHEMA` gains required feasibility fields (`spirit_divergence`, `fix_feasible`, `feasibility_reason`, `send_back`) and `categories` using the deviation category names.
  - `LAND_FIELDS_SCHEMA` gains `conflict_paths: string[]` (ticket 6).
  - `RECONCILE_FIELDS_SCHEMA` gains optional `spec_sections` with the same section/body shape as architecture `sections` (ticket 5).
  - `REPAIR_FIELDS_SCHEMA` is new in ticket 7 with `outcome`, `changed_paths`, `reason`, and `contract_change`; `repairRequest` is a new composer using the `loop-repairer` agent and the pointer allowlist `branch`, `effort_branch`, `gate`, `context`, `ticket_doc`, `last_failure`, `conflict_paths`.
  - `tddRequest` allowlists `findings` (ticket 2) and `deviations` (ticket 4). `verifyRequest`, `deviationRequest`, `reconcileRequest`, `advisoryReviewRequest`, `effortReviewRequest`, and `triageRequest` allowlist `deviations` (ticket 4). `deviations` stays volatile in the task layer and never joins `EFFORT_STABLE_POINTERS`.
- `src/core/deviation-report.ts` and the shared deviation procedure gain a `Specification deviations` heading in ticket 3. `agents/loop-deviation-reporter.md` and `src/agents/procedures/deviation-procedure.md` carry the judgment fields and category guidance. `agents/loop-slice-verifier.md` documents the optional feasibility fields. `agents/loop-repairer.md` is new in ticket 7. `agents/loop-land-worker.md` documents squash landing and conflict evidence in ticket 6 and the repairer conflict handoff in ticket 8. `src/agents/loop-agent-sources.ts` lists the sixteenth role `loop-repairer` in ticket 7; `npm run agents:sync` regenerates agent files.
- `src/loop/chain.ts` is extended across tickets 2, 3, 6, 7, and 8.
  - `runAttempt` creates one `RecoveryAllowance` per rung attempt. Ticket 2 consumes it for verifier feedback, ticket 3 for deviation send-back, and ticket 7 for repair. `ChainStepName` gains `"repair"` in ticket 7; `ChainRefs` gains `repair?` in ticket 7.
  - `ChainOutcomeKind` drops `"scope-stop"` in ticket 3. `ChainResult.deviation` widens to the judgment fields plus optional `disposition`. The hard scope-stop branch is replaced by the deviation policy: record and continue, send back through the allowance, or climb with the deviation and justification as failure detail. The deviation step runs for feature and bug tickets.
  - `basePointers` includes `deviations: deviationBrief(effort, root)` at dispatch time (ticket 4), so later steps in the same chain and later tickets both see the ledger.
  - Ticket 6 adds the stale-branch refresh before verification and landing, attempt-start checkout recovery, squash landing support, and conflict evidence handling. Ticket 7 adds the repair gateway for mechanical failures. Ticket 8 integrates repair for refresh and landing conflicts, the post-repair gate and verification rerun, and landing retry.
- `src/loop/git.ts` is extended in ticket 6. `LoopGit` gains `rebaseOnto(base): Promise<RebaseOutcome>`, `rebaseContinue()`, `rebaseAbort()`, and `conflictPaths()`. `RebaseOutcome` is `{ status: "up-to-date" } | { status: "rebased" } | { status: "conflict"; paths: string[] }`. `rebaseOnto` leaves the rebase in progress on conflict so the repair flow can resolve it. The module's header and its pinned surface test move with the surface.
- `src/loop/closeout.ts` is extended in tickets 5 and 8. Ticket 5 gates `reconcileLevel` on recorded deviations for the level's tickets, adds `spec_sections` handling to `writeReconciled` through the specification writer, and returns the written spec sections in `LevelReconcileResult`. Ticket 8 makes the CI fix-forward write a `repair` row through `appendRepairRow`.
- `src/tools/effort.ts` is extended in ticket 5: `tw_write_spec` gains the optional `section` argument, mirroring the architecture writer's section-scoped write, and remains the only specification writer.
- `src/loop/effort-pass.ts` and `src/loop/review-loop.ts` are extended in tickets 4, 5, and 9. Ticket 4 computes the deviations brief for the reviewing composers and adds the deviations section to the finalize review body. Ticket 5 updates the review-loop reconcile pointer and spec writing. Ticket 9 changes the budget check: the review stops for budget only when triage proposes more tickets than the remaining allowance; a once-spent budget with no new proposals proceeds to the existing outcomes; a round creates only up to the remaining allowance.
- `src/loop/drive.ts` populates `LoopReport.deviations` and `LoopReport.repairs` from the ledger readers at report time (tickets 4 and 8) and passes the same ledger to the effort-level reconcile and review pointers where required.
- `src/loop/report.ts` gains deviation and repair summary rendering in tickets 4 and 8 and drops the old scope-stop rendering in ticket 3. `LoopReport` gains `deviations: DeviationRow[]` (ticket 4) and `repairs: RepairRow[]` (ticket 8), both defaulting to empty in `emptyReport`.
- `src/loop/handback.ts` is extended in ticket 4. `EffortLoopEntryData` gains the deviation lines, `needsOperator` includes the deviations decision beside changesets, archive, and landing, and the hand-back text renders the one deviations section.

## Existing abstractions to stand on

- The existing loop journal (`src/loop/journal.ts`): one module owns row kinds, `readJournal`, `appendJournalRow`, spend totals, and the unfinished-ticket and starting-rung selectors. Extend it rather than adding another record.
- The existing recovery and ladder structure in `src/loop/chain.ts` and `src/loop/ladder.ts`: `runAttempt` already owns the mutable remaining wall-clock budget and writes rung start and end rows. The new recovery allowance is an in-memory per-attempt object, not another journal row kind or timer.
- The existing dispatch seam in `src/loop/delegation.ts` and the request composer pattern in `src/loop/steps.ts`: every step is a schema, a composer with a pointer allowlist, `dispatchStep`, and an agent generated from the schema through `loop-agent-sources`.
- The existing prompt-layer ordering in `src/loop/prompt-layers.ts`: `EFFORT_STABLE_POINTERS` holds architecture, effort branch, map, merge flag, spec, and testing guide. Every new pointer (`findings`, `deviations`, `conflict_paths`) is volatile and belongs in the task layer.
- The existing deviation report parser and template in `src/core/deviation-report.ts` and the shared deviation procedure: add the specification heading there so the parser and the reporter template cannot drift.
- The existing level, end-of-effort, and pre-review reconciler: `reconcileLevel`, `runEndOfEffortPass`, and `runReviewLoop` already call the read-only reconciler and write results through the architecture writer. Extend this one path with specification sections rather than adding a second reconciler.
- The existing close-out CI fix-forward (`src/loop/closeout.ts`): one dispatch, commit reported paths, rerun the gate. Reuse it as the pattern for the bounded repairer and share its repair row writer.
- The existing effort branch helpers (`effortBranchFor`, `chainBriefFor`, `ensureEffortBranch`) and `createLoopGit` runner seam: use them for branch refresh and squash landing.
- The existing settings seam (`readSettingsMap`, `readCommandConfig`, `readLoopSettings`) and the command gate: ticket 1 only adds the project settings file and scripts; no second settings reader.
- The existing report and hand-back surfaces: extend `LoopReport`, `renderReport`, `EffortLoopEntryData`, and `needsOperator`; do not add a separate report channel.

## Do not reimplement

- Do not create a second journal or a separate deviation artifact writer. The per-ticket deviation report stays committed evidence; the ledger is a journal row kind; the end view renders the ledger into the existing report, hand-back, and finalize review body.
- Do not add a second retry counter, recovery budget, or timer. Verifier feedback, deviation send-back, and repair all consume the one `RecoveryAllowance` per rung attempt and the existing remaining wall-clock budget.
- Do not add a second reconciler or a separate specification reconciler agent. Extend the existing reconciler schema and `writeReconciled` so one read-only call returns architecture and specification sections.
- Do not have the repairer commit, write under the task tree, or edit another ticket's contract. Loop code commits accepted paths through `LoopGit`, validates changed paths, and converts a contract-change result into a deviation row.
- Do not use merge commits or WIP history for ticket landing. Use the private rebase refresh and squash landing; leave the final effort landing under the profile's merge mode.
- Do not add a linter, tune Prettier to existing files, format Markdown, or ship a project settings directory or default command configuration in the package.
- Do not duplicate deviation report heading names or pointer ordering elsewhere. The deviation-report constants, the pointer allowlists, and the prompt-layer ordering remain the single sources.

## Seams and their contracts

### Repository settings and formatter seam

The committed project settings file carries only the repository's `taskWorkflow.commands` block. `typecheck`, `typecheck:tests`, and `test` are runnable; `test` carries a 600 second timeout; `lint` is null; `format` runs the non-mutating Prettier check. `package.json` remains free of project settings in its published files. Prettier's configuration is standard and independent of existing formatting; Markdown is ignored. The first ticket formats code and configuration once and leaves the working tree clean, so every later ticket's format check starts from a clean baseline.

### Recovery seam

`src/loop/recovery.ts` exports `RECOVERY_CAP = 2`, `RecoveryAction`, `RecoveryAllowance`, and `createRecoveryAllowance`. The allowance is created per rung attempt inside `runAttempt`, so a climb resets it. `take(action)` returns true and consumes one unit while `used < cap`; it returns false when exhausted, and the action label is documentation only, because the pool is shared and no per-action count is kept. The chain checks the attempt's remaining wall-clock budget before it takes a unit and takes one only when the budget still holds, so a verifier refusal, deviation send-back, or repair request that arrives with no budget left climbs without consuming a unit; the existing `remainingMs` check and deduction still apply to the dispatch timeout and elapsed time. A refusal that climbs on exhaustion carries the detail `verification refused: <findings> (<why>)`, or `verification refused: the verifier named no findings (<why>)` when the verifier named none, and once a refusal has been fed back the command-gate and verify climbs that follow in the same attempt append `; verifier findings: <findings>` so the diagnostic rung still sees them. No journal row is written for the allowance itself.

### Journal and deviation ledger seam

`JOURNAL_KINDS` includes `deviation` and `repair`; `JournalRow` is the sum of dispatch, rung, note, deviation, and repair rows. `readJournal` keeps rows of all five kinds in file order. `spendTotals` counts only dispatch rows, `unfinishedTicket` and `startingRung` read only rung rows, and no selector keys on a deviation or repair row.

A deviation row carries: the kind, timestamp, effort, ticket, dependency level, rung, report path (or null for a repair-originated deviation), categories, divergences, out-of-scope and API-surface flags, disposition (`recorded`, `sent-back`, `escalated`), and optional decision or reason. `appendDeviationRow` writes it through the journal appender and swallows write failures like the rung writers so a local record never breaks the chain. `deviationRows(effort, root)` returns the row list in file order. `deviationBrief` renders one line per row with its ticket, disposition, category summary, and report path, and is the value of the `deviations` pointer. `deviationSummaryLines` renders the operator-facing lines used by the report, hand-back, and finalize review body.

A repair row carries: the kind, timestamp, effort, ticket, rung, trigger, outcome, changed paths, reason, detail (optional), and any deviation detail. `appendRepairRow` uses the same appender and failure swallowing. `repairRows` returns the rows in file order; `repairSummaryLines` renders the count and outcome breakdown.

### Deviation judgment and policy seam

`DeviationJudgment` has `spirit_divergence`, `fix_feasible`, `feasibility_reason`, and `send_back`. The deviation reporter returns these fields on every report; the verifier returns them optionally on a refusal, and absent fields mean `spirit_divergence: false`. `deviationAction(judgment)` returns `"send-back"` when `spirit_divergence` is true, `fix_feasible` is true, and `send_back` or `feasibility_reason` is non-empty; returns `"climb"` when `spirit_divergence` is true and the fix is not feasible or not justified; and returns `"continue"` otherwise. The chain writes one deviation row before acting in every case: `recorded` for continue, `sent-back` for send-back, and `escalated` for climb. A send-back consumes one recovery unit, appends the guidance to the implementation worker's context, clears the current implementation result, and re-enters the implementation, gate, and verification sequence. When the allowance is unavailable or spent, the chain climbs with the deviation and justification as the failure detail. A climb for deviation follows the existing ladder; the deviation row remains in the ledger and reaches the operator through the escalation and end view.

The deviation step runs for both ticket subtypes. The hard scope-stop branch and the `scope-stop` chain outcome are removed; existing tests and report prose that assert the scope stop are rewritten to assert the record-and-continue, send-back, and climb outcomes.

### Reconciler seam

`RECONCILE_FIELDS_SCHEMA` carries optional `spec_sections` beside `sections` and `whole_body`. The reconciler agent returns architecture sections or a whole body as before, plus specification sections in the same section/body shape. `writeReconciled` applies architecture changes through `tw_write_architecture` and specification changes through `tw_write_spec` with its new `section` argument; a section-scoped write replaces one heading and leaves the rest of the document unchanged. It returns the written architecture sections, whole-body flag, and written specification sections. `reconcileLevel` skips only when the level's tickets have no recorded deviation rows; when it runs, it passes the deviations brief and existing report pointers. A level reconcile failure keeps its one retry and second-failure stop. The end-of-effort pass and pre-review reconcile keep running and receive the deviations brief too.

### Branch refresh and landing seam

`LoopGit` gains `rebaseOnto`, `rebaseContinue`, `rebaseAbort`, and `conflictPaths`. Before verification and before landing, the chain checks out the ticket branch (recovering from a failed landing that left the effort branch checked out) and calls `rebaseOnto(effortBranch)`. `up-to-date` and `rebased` continue; `conflict` returns the conflicted paths and leaves the rebase in progress. Until ticket 8 integrates the repairer, a refresh conflict aborts the rebase and climbs; ticket 8 dispatches the repairer on the conflict paths, validates the changed paths, stages them, calls `rebaseContinue`, and then resumes the gate and verification before landing. No refresh fetches from origin.

`LAND_FIELDS_SCHEMA` carries `merged`, `branch_deleted`, and `conflict_paths`. The land worker performs the landing on the effort branch with a squash merge of the ticket branch, commits the result with a semantic `ticket(<slug>): <title>` message, and deletes the ticket branch only after success. `conflict_paths` is empty on success or an ordinary block and lists the conflicted paths when the worker leaves a conflicted squash merge in progress. Until ticket 8 integrates the repairer, a conflict is aborted and climbed; ticket 8 dispatches the repairer, commits the accepted paths, reruns the command gate and verification when source changed, and retries landing. A retry that finds the ticket diff already applied treats the landing as merged and deletes the branch. The final effort landing into the trunk remains the profile's merge-mode operation and is not changed.

### Repair seam

`REPAIR_FIELDS_SCHEMA` carries `outcome` (`repaired`, `unrepairable`, `contract-change`), `changed_paths`, `reason`, and `contract_change`. The repairer receives only pointers `branch`, `effort_branch`, `gate`, `context`, `ticket_doc`, `last_failure`, and `conflict_paths`, stays on the named branch, never commits, writes nothing under the task tree, and reports no product or design decision. The chain consumes one recovery unit per repair dispatch, uses the attempt's remaining budget as the timeout, compares reported `changed_paths` with the working tree, rejects any path under the task tree or any change that amounts to another ticket's contract, commits accepted paths with a repair message, and writes a repair row. A `repaired` result re-runs the command gate and verification when source changed. An `unrepairable` result climbs with its reason. A `contract-change` result records a deviation row with category `spec`, the proposed change as divergence, disposition `recorded`, and climbs with the failure detail; it never applies the contract change.

Closeout CI fix-forward writes a repair row with trigger `ci`, outcome `repaired` when the fix-forward committed paths and `unrepairable` when the second gate is still red, while keeping the one-fix-forward bound and the `ci-red` result. Report repair lines come from `repairSummaryLines` over the ledger.

### Review budget seam

The budget count comes from `ticketsCreatedAfterFirstReview`: the tickets the review loop created, counted from the tree before the round creates any ticket and again from a fresh scan before the review write. A ticket counts from the round that created it (`review_created: true`), and a ticket a review's disposition targets name counts too. After triage maps its proposals, the round computes the remaining allowance as the ticket budget less that count, floored at zero, and creates at most that many tickets. The budget stop happens only when the triage proposals exceed the remaining allowance (including when the allowance is zero and proposals are non-empty); in that case the round stops with the existing budget reason before the review write, so a budget-stopped round leaves no review behind. When proposals fit within the allowance, including when the allowance is spent and proposals are empty, the round proceeds through the existing follow-up, waived-disposition, loopback, and acceptance outcomes without a budget stop. The default stays 5 and malformed settings keep their diagnostic and fallback.

### Report and hand-back seam

`LoopReport` carries the deviation rows and repair rows read from the ledger. `renderReport` renders the deviations section and repair summary lines before the budget line. `handBack` renders the deviations lines in the operator summary, includes them in `needsOperator`, and the timeline entry carries them; `needsOperator` still names changesets, archive, and landing alongside the deviations decision. The finalize review body includes the same deviations section. `ChainResult.findings` and the report's `verifier findings` block stay as the existing stop-feedback contract, but the verify path no longer populates them: a refusal feeds back and then climbs with its findings in the rung end detail, so the block is unreachable prose on current runs.

## Per-ticket contracts

### 1. Prettier baseline and committed repository command configuration

Delivers the formatted repository baseline and the committed project command configuration. No loop export is added. Later tickets may assume `.prettierrc` and `.prettierignore` exist, `npm run format:check` is runnable and non-mutating, Markdown is ignored, the project settings file carries the five command entries, the local settings override is gone, and the repository configuration guard test passes. The package manifest still ships no project settings.

### 2. Shared recovery allowance and verifier refusal feedback

Delivers `src/loop/recovery.ts` with `RECOVERY_CAP`, `RecoveryAction`, `RecoveryAllowance`, and `createRecoveryAllowance`. Adds `findings` to `StepPointers` and `tddRequest`. The chain creates one allowance per rung attempt and uses it for verifier feedback; a stated verifier refusal sends findings to tdd, repeats implementation, gate, and verification, and climbs with findings in the failure detail when the allowance or remaining budget is exhausted. Blocked and cancelled verifiers remain refused stops; the missing-verdict retry stays. Tests cover allowance reset, refusal feedback, exhausted climb, and unchanged blocked/cancelled behaviour. Later tickets 3 and 7 consume the same allowance and action names.

### 3. Deviation ledger, feasibility policy, and record-and-continue

Delivers the `deviation` journal row and `DeviationRow`, `src/loop/deviations.ts` with the ledger reader, writer, brief, summary renderer, judgment type, and `deviationAction`, plus the extended deviation and verifier schemas. Removes the hard scope stop and the `scope-stop` chain outcome, runs the deviation step for both subtypes, and implements continue, send-back through the recovery allowance, and climb with deviation evidence. Adds the specification-deviation heading to the report vocabulary and the shared procedure. Beside the optional feasibility fields it documents, the `agents/loop-slice-verifier.md` edit also corrects the prose that still calls a stated refusal final, which ticket 2's feedback loop made false. Tests cover record and continue, bounded rework feasibility, infeasible climb, missing justification climb, bug-ticket deviation, spend and resume exclusion, and the removed scope stop. Later tickets 4, 5, 7, and 8 read or write deviation rows through this module.

### 4. Deviation propagation and end-of-effort reconciliation view

Delivers `deviations` in `StepPointers` and its allowlists in tdd, verify, deviation, reconcile, advisory, effort review, and triage requests; `basePointers` computes the brief at dispatch time; the review-chain callers pass the same brief. Adds `LoopReport.deviations`, the report deviations section, the hand-back deviations lines and operator entry, and the finalize review body deviations section. Tests cover task-layer placement, propagation to later tickets and reviewers, and all three rendering surfaces. Depends on ticket 3's ledger and summary renderer.

### 5. Specification reconciliation at level close

Delivers the optional `section` argument on `tw_write_spec`, `spec_sections` in `RECONCILE_FIELDS_SCHEMA`, the extended reconciler result, `writeReconciled` writing architecture and specification changes together, `LevelReconcileResult.specSections`, and the level-close gate on recorded deviations for the level's tickets. Tests cover skipped levels without deviations, a level with a bug-ticket deviation, section-scoped specification writes, combined commits, and failure retry. Depends on ticket 4's deviations brief for the reconciler request.

### 6. Linear ticket landing and stale branch refresh

Delivers the new `LoopGit` operations (`rebaseOnto`, `rebaseContinue`, `rebaseAbort`, `conflictPaths`), attempt-start checkout recovery, the pre-verify and pre-land rebase of a stale ticket branch from the local effort branch, squash ticket landing with the semantic ticket commit message, no merge or WIP commits on the effort branch, `conflict_paths` in the land schema and land worker contract, branch deletion only on success, and unchanged final effort landing mode. Until ticket 8, a refresh or landing conflict aborts cleanly and climbs. Tests cover sequential no-op, stale branch rebase, checkout recovery, squash landing history, branch deletion, conflict evidence, and unchanged profile landing. Ticket 8 extends its conflict path to repair.

### 7. Bounded repairer and repair journal

Delivers `src/loop/repair.ts`, the `repair` journal row and `RepairRow`, `REPAIR_FIELDS_SCHEMA`, `repairRequest`, the new `loop-repairer` agent preset and sixteenth role registration, `ChainStepName` and `ChainRefs` repair additions, the chain repair gateway for mechanical failures sharing the recovery allowance, changed-path validation, task-tree rejection, contract-change-to-deviation conversion, and repair row writing excluded from spend and resume. Tests cover schema and agent sync, repaired path commit, path rejection, unrepairable climb, contract-change deviation and climb, and repair row exclusion. Ticket 8 reuses its row writer and report renderer for conflict repair and closeout.

### 8. Landing conflict repair and repair reporting

Delivers repairer integration for refresh and landing conflicts with a conflicted merge left in progress for the repairer, loop-side commit of accepted paths, rebase continuation where needed, gate and verification rerun after source changes, landing retry, closeout CI fix-forward repair rows, `LoopReport.repairs`, and the report repair summary lines. Tests cover refresh conflict repair, landing conflict repair and retry, closeout repair rows, repair count rendering, and exhausted-conflict climb. Depends on tickets 6 and 7.

### 9. Review ticket budget semantics

Delivers the corrected review budget outcome: triage proposals over the remaining allowance stop with the budget reason before the review write and create only up to the allowance; a spent budget with no new proposals or proposals within the allowance proceeds to follow-up, waived-disposition, loopback, or acceptance; default 5 and malformed-setting diagnostics stay. Tests cover spent budget with zero proposals, proposals exactly filling the allowance, proposals exceeding the allowance at zero and nonzero allowance, and accepted-for-archival without a budget increase. Depends on ticket 1's formatted baseline.
