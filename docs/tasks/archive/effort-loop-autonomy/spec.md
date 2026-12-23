---
type: spec
title: "Make the effort loop finish unattended: deviations, bounded recovery, and linear landing"
status: stable
---

## Problem Statement

The `/effort-loop` command can carry an effort from open implementation tickets to an accepted-for-archival stop, but a normal multi-ticket effort still interrupts the operator for avoidable reasons. A benign architecture or specification drift stops the chain as a scope stop. A verifier refusal ends the run instead of returning the findings to the implementation worker. A stale ticket branch can make the landing merge conflict and leave the operator to rebase and resolve it by hand. A spent review ticket budget can block the review from accepting the effort even when triage proposes no new tickets. Each interruption pulls the operator back in before the final hand-back, and ten small deviations become ten separate decisions instead of one informed end-of-effort reconciliation.

The operator also wants the loop's own history to stay readable. Ticket landings should not add merge commits or expose the implementation worker's WIP commits on the effort branch, and this repository should carry a real command configuration and a formatter so the loop runs here with the same checks a developer runs.

## Solution

Make the effort loop largely unattended until the final hand-back. Architecture, specification, scope, and product deviations are recorded, carried forward to later tickets and the review chain, and presented to the operator for one reconciliation decision at the end. The loop escalates only when a divergence is fundamental and the reviewing agent cannot justify a feasible in-scope remedy or the remedy would require heavy rework beyond the settled architecture scope.

Verifier refusals return findings to the implementation worker within a bounded per-rung recovery allowance and then climb the existing escalation ladder with the findings. Stale ticket branches are rebased from the effort branch before verification and landing. Landing applies the ticket diff as one semantic squash commit, with no merge commit or WIP noise. A bounded repairer handles mechanical failures and landing conflicts, records each repair in the journal, and reports contract-change requests as deviations instead of applying them.

The review ticket budget keeps its default of 5, counts only tickets a review round would create, and stops only when creating another ticket would exceed the remaining allowance, so acceptance never requires an operator budget change when triage proposes none. This repository commits its command configuration with the checks it actually runs, adds Prettier as the first implementation ticket so all later work starts from a formatted baseline, and removes the personal ignored budget override.

## User Stories

1. As the operator running `/effort-loop`, I want the loop to finish a normal effort largely without my intervention until the final hand-back, so that I can review outcomes instead of managing each ticket.
2. As the operator, I want a benign architecture, specification, scope, or product deviation recorded and carried forward instead of stopping the ticket chain, so that small expansions do not cost me an interruption each.
3. As the operator, I want all recorded deviations presented in one place at the end of the effort, so that I can accept, reconcile, or revert the expansion in one informed decision.
4. As the operator, I want the final hand-back to include that deviations decision beside changesets, archive, and landing, so that every operator-only decision stays at the end.
5. As the operator, I want the deviation step to run for bug tickets as well as feature tickets, so that bug fixes cannot drift silently from the architecture or specification.
6. As the operator, I want later tickets and the review chain to receive prior deviations, so that they build on what earlier tickets changed instead of repeating or contradicting it.
7. As the operator, I want the architecture and specification reconciled automatically at the level boundary when deviations exist, so that the next level reads corrected documents without a per-ticket reconcile dispatch.
8. As the operator, I want the reconciler to correct both architecture and specification through their named writers, so that the implementation worker never owns those documents.
9. As the operator, I want a clear contradiction with a certain in-scope fix sent back to the implementation worker with guidance, so that a missed point is repaired instead of escalated.
10. As the operator, I want bounded reworks that do not change behaviour, such as adding methods to exported APIs, treated as feasible, so that the loop does not stop for ordinary integration work.
11. As the operator, I want a spirit or mission divergence that needs considerable rework of existing code beyond the architecture scope to climb the escalation ladder with the deviation recorded, so that the diagnostic and split paths remain available and I see the issue at escalation.
12. As the operator, I want a near-complete rework of a module that was initially out of scope treated as infeasible rather than absorbed silently, so that hard-to-reconcile expansions reach me.
13. As the operator, I want the reviewing agent to justify the feasibility of a fix, and to escalate when it cannot justify one, so that feasibility is an explicit judgment instead of an assumption.
14. As the operator, I want the deviation record to keep the committed per-ticket report as evidence, so that the detail survives archival with the effort tree.
15. As the operator, I want a structured deviation ledger in the local journal, so that the loop can carry prior deviations and render them reliably.
16. As the operator, I want deviation rows to exclude spend accounting and resume selection, so that the ledger does not disturb existing budget or resume rules.
17. As the operator, I want the end-of-effort report to list deviations, so that print mode carries the same information as a live session.
18. As the operator, I want the finalize review body to record the deviations and the reconciliation context, so that the committed record survives archival without a new artifact writer.
19. As the operator, I want a verifier refusal to return its findings to the implementation worker within the rung's remaining budget, so that a failing check can be fixed before the rung is spent.
20. As the operator, I want a verifier dispatch that is blocked or cancelled to remain a refused stop, so that an interrupted or unavailable verification is not treated as a fixable finding.
21. As the operator, I want verifier feedback, deviation send-back, and repair to share one bounded recovery allowance per rung, so that automated recovery cannot loop indefinitely.
22. As the operator, I want the recovery allowance reset on the next rung and bounded by the rung wall-clock budget, so that the ladder remains the outer bound.
23. As the operator, I want repeated verifier refusals to climb with the findings in the failure detail, so that the diagnostic rung sees what failed.
24. As the operator, I want a stale ticket branch rebased onto the current effort branch before verification and landing, so that verification runs against current code and landing does not conflict on old context.
25. As the operator, I want no rebase in the normal sequential case, so that the common path stays a simple fast-forward setup.
26. As the operator, I want each attempt to check out the ticket branch again if a failed landing left the effort branch checked out, so that repair and verification always run on the right branch.
27. As the operator, I want the loop to rebase only local branches and never fetch from origin, so that the loop stays local and predictable.
28. As the operator, I want the ticket diff landed as one squash commit with a semantic message, so that the effort branch history stays linear and readable.
29. As the operator, I want no merge commits and no WIP commit noise on the effort branch from ticket landing, so that the shared history is not cluttered.
30. As the operator, I want the final effort landing into main to keep the profile's existing merge mode, so that this change does not alter the operator's trunk landing policy.
31. As the operator, I want the landing contract to carry explicit conflict evidence, so that a conflict is handled as a conflict instead of a vague blocked stop.
32. As the operator, I want a conflicted landing merge left in progress for the bounded repairer, so that conflict markers can be resolved mechanically.
33. As the operator, I want the loop to re-run the gate and verification after a conflict repair, so that repaired source is checked before landing is retried.
34. As the operator, I want the ticket branch deleted only after a successful landing, so that a failed or repaired landing can still recover.
35. As the operator, I want a bounded repairer for mechanical failures, limited to code and conflict repairs and never product or design decisions.
36. As the operator, I want each repair recorded in the journal with its trigger, outcome, paths, and reason, so that the loop's automated recovery is inspectable.
37. As the operator, I want the repairer to report a contract-change need instead of editing another ticket's contract, so that contract changes are recorded as deviations and carried forward.
38. As the operator, I want a contract-change result that is fundamental and infeasible to climb or escalate, and a tolerable one recorded and continued.
39. As the operator, I want the repairer to write nothing under the task tree and never commit, so that the loop code remains the only writer of commits and artifacts.
40. As the operator, I want the closeout CI fix-forward to reuse the repair journal row, so that every bounded repair appears in one ledger.
41. As the operator, I want repair counts in the end-of-effort report, so that I can see how much automated repair happened.
42. As the operator, I want the review ticket budget default to stay 5, so that the safety cap remains predictable.
43. As the operator, I want the budget to count only tickets a review round would actually create, so that a spent budget does not block work that creates none.
44. As the operator, I want a spent budget to allow acceptance when triage proposes no new tickets, so that a normal effort can reach accepted-for-archival without a budget intervention.
45. As the operator, I want a budget stop only when creating a new ticket would exceed the remaining allowance, so that the loop stops for a real cap violation rather than for a spent counter alone.
46. As the operator, I want this repository to commit its command configuration with `typecheck`, `typecheck:tests`, `test` with a 600 second timeout, `lint: null`, and a non-mutating `format` check, so that the loop runs the same checks developers run.
47. As the operator, I want the local ignored `.pi/settings.json` replaced and the `.pi/` exclude line removed, so that the committed project configuration is the single project settings file.
48. As the operator, I want the personal `ticketBudget: 8` dropped in favour of the default 5, so that repository behaviour matches the settled default.
49. As the operator, I want Prettier added with industry-standard configuration as the very first implementation ticket, so that all later work starts from a formatted baseline.
50. As the operator, I want the repository code and configuration files formatted once in that first ticket, with Markdown left outside the formatting scope, so that the formatting change is bounded and does not rewrite the prose tree.
51. As the operator, I want the gate's format entry to run a non-mutating check, so that the command gate never rewrites files while checking them.
52. As the operator, I want no linter added now, so that the change does not combine formatting with a new lint policy.
53. As the operator, I want the package to ship no default command configuration for other repositories, so that each repository keeps its own deployment choice.
54. As the operator, I want the settings documentation to explain that committed project commands coexist with global personal loop settings, so that I know where a personal budget override belongs.
55. As the operator, I want a repository configuration guard test, so that the committed commands stay aligned with the repository scripts, CI, and formatter.
56. As the operator, I want the loop's existing opt-in exceptions and contracts respected, so that the unattended changes do not reopen old scope stops for benign drift.
57. As the operator, I want the loop to keep its existing operator-only steps for changesets, archive, merge, and push, so that approval stays at the final hand-back.

## Implementation Decisions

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

Before verification and before landing, when the profile names both the ticket branch and the effort branch, the loop ensures the ticket branch is checked out and rebases a stale ticket branch onto the current local effort branch. In the normal sequential case the branch is already current and no rebase happens. The loop never fetches from origin for this refresh. Any prior repair is committed before the refresh. A rebase conflict is routed to the bounded repairer; if it cannot be repaired within the allowance, the chain climbs.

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

## Testing Decisions

Good tests assert external behaviour through the chain, journal, report, hand-back, settings, and git seams rather than private helpers. They use the existing scratch repository fixture, stub responders for loop agents, seeded journal rows, and the real settings and command-config readers.

Modules and behaviours to test:

- Deviation judgment and ledger: feature and bug tickets, record-and-continue, feasible send-back, infeasible climb with deviation detail, tolerance of bounded reworks and rejection of heavy or out-of-scope rework, journal row read and exclusion from spend and resume, propagation into later ticket context, reconciler gating and specification writes, and the report, hand-back, and review rendering.
- Verifier feedback and recovery: refusal feedback to tdd, blocked and cancelled stops, missing verdict retry, shared per-rung allowance, budget exhaustion, climbing with findings in the failure detail, and the changed refusal resume semantics.
- Branch refresh and landing: no rebase in the sequential case, rebase of a stale ticket branch, attempt start checkout recovery, conflict handling through the repairer, squash landing with semantic message, no merge or WIP commits on the effort branch, deletion only on success, gate and verification rerun after repair, and preservation of the profile's final effort landing mode.
- Bounded repairer: mechanical-only prompt and schema, changed-path validation, task-tree rejection, contract-change to deviation conversion, repair journal row, closeout CI fix-forward reuse, repair row spend exclusion, and report counts.
- Review ticket budget: acceptance with a spent budget and no new tickets, stop only when a new ticket would exceed allowance, allowance truncation, and default 5 behavior.
- Repository configuration and formatter: committed command entries, null lint, format check mapping, settings override precedence, absence of project settings from package files, workflow-settings prose, and the Prettier check as the first ticket's baseline.
- Pinned surface tests: loop agent count and generated schemas, step pointer allowlists, prompt-layer ordering, journal kinds, git operation surface, report and hand-back lines, and settings/config guard tests.

Prior art is the existing loop chain, escalation ladder, journal, closeout, git, steps, prompt-layer, command-gate, settings-map, loop-settings, report, and hand-back suites, including their scratch repository fixtures and stub responder patterns.

## Out of Scope

- Level concurrency and worktree isolation.
- A second git provider implemented end to end.
- Automatic changeset approval, archive, merge, or push; the final hand-back stays operator-owned.
- Shipping a default `taskWorkflow.commands` configuration for other repositories in the package.
- A repairer that changes another ticket's contract; that is recorded as a deviation and carried forward instead.
- Adding a linter to this repository now.
- Formatting Markdown prose with Prettier unless the operator later asks for it.
- Changing the final effort landing from the profile's existing merge mode into main.

## Further Notes

The Prettier configuration and repository-wide formatting must be the first implementation ticket so every later ticket is built and tested on the formatted baseline. The loop runtime continues to use the installed package until the changes are released or installed locally; this repository's committed command configuration takes effect for the new command gate once the updated package is active. The architecture document produced by `to-tickets` will record the concrete modules, exports, interfaces, and per-ticket contracts for these decisions.

> The architecture content in this specification is archival: the living architecture document is [architecture.md](architecture.md); update it there, not here.
