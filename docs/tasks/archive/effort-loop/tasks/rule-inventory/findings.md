---
type: findings
title: Rule inventory the loop inherits from implement-ticket and finalize-effort
status: stable
---

# Rule inventory: implement-ticket and finalize-effort

## Question investigated

Which rules that the deprecated `implement-ticket` and `finalize-effort` skills
carry today must the loop keep, which must it change (and how), and which can it
drop? The inventory names every rule either skill states, cites its source path
and heading (and the code symbol where the rule is enforced in code), and gives
a one-line keep / change / drop verdict with the reason.

## Sources

Primary sources read:

- `skills/engineering/implement-ticket/SKILL.md`
- `skills/engineering/implement-ticket/resources/feature.md`
- `skills/engineering/implement-ticket/resources/feature/autonomous.md`
- `skills/engineering/implement-ticket/resources/feature/human.md`
- `skills/engineering/implement-ticket/resources/bug.md`
- `skills/engineering/implement-ticket/resources/bug/autonomous.md`
- `skills/engineering/implement-ticket/resources/bug/human.md`
- `skills/engineering/implement-ticket/resources/report.md`
- `skills/engineering/implement-ticket/scripts/ticket-chain.js`
- `skills/engineering/implement-ticket/scripts/end-of-effort.js`
- `skills/engineering/finalize-effort/SKILL.md`
- `skills/engineering/finalize-effort/resources/report.md`
- `skills/engineering/to-spec/SKILL.md` (only the definition of what implementation receives)
- `skills/engineering/to-tickets/SKILL.md` (the architecture document and ticket graph contract)
- `src/tools/gates.ts` (`phaseGate`, `branchGate`, `closeBranchGate`, `requireTicketTarget`, `pushStepLine`, `tw_open`, `tw_close`, `tw_phase_brief`, `tw_request_tool`)
- `src/tools/tickets.ts` (`markTicketDone`, `referencesSlug`, `tw_add_ticket`, `tw_split_ticket`, `tw_mark_done`, `tw_resolve_uncertainty`, `tw_write_changelog`, `tw_write_ticket_note`, `tw_state_set`)
- `src/tools/effort.ts` (`tw_write_architecture`, `tw_write_review`, `tw_create_effort`, `tw_archive_effort`)
- `src/tools/artifacts.ts` (`tw_finalizable`, `tw_frontier`, `tw_dependency_levels`)
- `src/tools/release.ts` (`tw_write_changesets`, `changesetLegalNext`)
- `src/core/git-profile.ts` (`phaseBrief`, `ticketBrief`, `decideFromBrief`, `closeBrief`, `decideFromClose`, `branchStep`)
- `src/core/phase-state.ts` (`phaseThrough`, `phaseHolds`, `undispositionedReviews`, `bugOnly`, `PHASE_RULES`)
- `src/core/spawn-guard.ts` (`spawnVerdict`, `spawnIdentity`, `blockReason`)
- `src/pi.ts` (`guardTaskTreeWrites`, `guardSpawn`, `isTaskTreePath`)
- `src/profiles/default.json`, `src/profiles/flat.json`

The loop's own map and the non-negotiables task were not read as authority.

## Findings

Verdicts: **keep** means the loop preserves the rule and its check or record;
**change** means the invariant survives but the mechanism or wording must fit
the loop's own step set and structured contracts; **drop** means the rule is
skill ceremony, a human-only workflow, a schema-migration shim, or a non-rule
that the loop need not carry.

### A. Frontier, level loop, routing, and entry preconditions

| Rule | Source | Verdict | Reason |
| --- | --- | --- | --- |
| Read the ready edge with `tw_frontier` and layer the ticket graph with `tw_dependency_levels` (BFS levels); a ticket is ready when every blocker is done. | `skills/engineering/implement-ticket/SKILL.md` "The ticket frontier and the level loop"; `skills/engineering/to-tickets/SKILL.md` "Verify the graph"; code `tw_frontier`, `tw_dependency_levels` in `src/tools/artifacts.ts` | keep | The loop needs the same computed frontier and dependency levels as its work order. |
| A level is a wave of tickets whose blockers are done, and levels are strict barriers: level N+1 starts only after every ticket in level N has landed. | `skills/engineering/implement-ticket/SKILL.md` "The ticket frontier and the level loop"; `resources/feature/autonomous.md` "Step 2 -- Per-ticket chain dispatch" | keep | The barrier is the loop's ordering invariant; code computes levels but does not enforce the barrier. |
| Tickets run serially, one at a time, in level order; no two chains run at once because every chain shares the one working directory and `tw_state_set task` is last-writer-wins. | `skills/engineering/implement-ticket/SKILL.md` "The ticket frontier and the level loop"; `resources/feature/autonomous.md` "Step 2 -- Per-ticket chain dispatch" | keep | The shared checkout and state pointer still make concurrent chains unsafe. |
| Worktree isolation is the follow-up effort's seed, not behaviour this skill claims. | `skills/engineering/implement-ticket/SKILL.md` "The ticket frontier and the level loop"; `resources/feature/autonomous.md` "Step 2 -- Per-ticket chain dispatch" | drop | A scope disclaimer, not a rule the loop needs to carry. |
| Implementation work is always a ticket (`type: ticket`, subtype `feature` or `bug`); the planning subtypes belong to Wayfinder, so discovered planning work ends the run and tells the human to run `/skill:wayfinder`, with no hidden plan and no reopening of a settled planning task. | `skills/engineering/implement-ticket/SKILL.md` "Routing", "Resuming and uncertainty" | keep | A hard stop that keeps planning out of the implementation loop. |
| Ticket documents resolve through the resolver (slug or path, both tree shapes, `docs/tasks/<effort>/tickets/<ticket-slug>/ticket.md`), and routing reads `subtype` and optional `mode` from frontmatter. | `skills/engineering/implement-ticket/SKILL.md` "Routing" | change | Keep resolution and the routing fields as structured step input; drop skill-invocation routing wording. |
| Human-owned tickets (`mode: human`) are hard-refused before resource selection; the router never dispatches a chain for them and hands back a re-invocation for the human. | `skills/engineering/implement-ticket/SKILL.md` "Step 1 -- Per-ticket chain dispatch"; `resources/feature.md` "Implement Task (feature router)"; `resources/bug.md` "Implement Task (bug router)" | keep | The loop must refuse human-owned tickets rather than implement them. |
| Feature and bug tickets route through separate mode-selecting routers, with the human-mode protocol as the other branch. | `skills/engineering/implement-ticket/SKILL.md` "Step 1 -- Per-ticket chain dispatch"; `resources/feature.md`; `resources/bug.md` | change | Replace the router documents with a subtype field that selects the loop's chain variant. |
| Human-mode feature and bug protocols (architecture consent, per-ticket handoff, read-only verifier-first checks, findings approval, separate landing, collaborative whole-effort refactoring, reproduction consent) govern human-owned tickets. | `resources/feature/human.md` "1." to "5."; `resources/bug/human.md` "1." to "4." | drop | Human-owned tickets are refused by the loop, so the human-mode protocols are out of scope. |
| The architecture document is read per ticket (exports, existing abstractions, do-not-reimplement notes, seams, interface contracts); a missing or unstable architecture document is a refusal, never a draft step, and bug-only efforts are exempt. | `skills/engineering/implement-ticket/SKILL.md` "Open first"; `resources/feature/autonomous.md` "Step 1 -- The architecture read (never drafted)"; `resources/bug/autonomous.md` "Step 0 -- Prerequisites"; code `phaseGate` (`no-architecture`, `architecture-unstable`) in `src/tools/gates.ts`, `bugOnly` in `src/core/phase-state.ts` | keep | The loop's entry precondition and per-ticket input pointer with the bug-only exemption. |
| A legacy `arch-spec.md` is tolerated input until the schema-5 migration renames it, and the refusal names the rename. | `skills/engineering/implement-ticket/SKILL.md` "Open first"; code `effortFacts` architecture preference in `src/core/phase-state.ts` | drop | A schema-migration shim, not a loop invariant; the loop should require `architecture.md` or the bug-only exemption. |
| If implementation shows the architecture is wrong, do not edit it in place: record the divergence in the deviation report and let the spec-reconciler fold it in at the level close; the parent never edits the architecture. | `resources/feature/autonomous.md` "Step 1 -- The architecture read (never drafted)", "Step 2 -- Per-ticket chain dispatch" | keep | Keeps the architecture owned by reconcile rather than by workers; the per-level reconcile is the record that keeps it current. |
| An in-progress ticket is a legal opener target, and a resumed run picks it back up. | `skills/engineering/implement-ticket/SKILL.md` "Resuming and uncertainty"; code `requireTicketTarget` in `src/tools/gates.ts` | keep | Loop restart must resume an in-flight ticket without losing the target. |

### B. Branch step and git profile

| Rule | Source | Verdict | Reason |
| --- | --- | --- | --- |
| The required branch, the step that creates it, the merge flag, the push policy, the trunk, and the trunk-merge mode are profile data resolved by `tw_phase_brief`, never branch names written into the skill. | `skills/engineering/implement-ticket/SKILL.md` "Open first", "Step 1 -- Per-ticket chain dispatch"; `skills/engineering/finalize-effort/SKILL.md` "Open first", "Land the effort branch"; code `phaseBrief` in `src/core/git-profile.ts`, `tw_phase_brief` in `src/tools/gates.ts` | keep | Repo-agnostic branch and landing policy is a loop input, not prose. |
| Every run opens with `tw_open` (gate plus toolset disclosure), works only through disclosed tools, calls `tw_request_tool` when a tool is missing, and closes with `tw_close`. | `skills/engineering/implement-ticket/SKILL.md` "Open first"; `skills/engineering/finalize-effort/SKILL.md` "Open first"; code `tw_open`, `tw_request_tool`, `tw_close` in `src/tools/gates.ts` | drop | Phase-skill disclosure ceremony; the loop's own step contracts replace open and close, while the underlying checks survive as preconditions. |
| The opener refuses a checkout off the required branch, and the closer refuses a checkout off the close-gate branch; brief and refusals share one resolver, and the bundled default gives finalize no close gate because local landing moved the checkout to the trunk and deleted the effort branch. | `skills/engineering/implement-ticket/SKILL.md` "Open first"; `skills/engineering/finalize-effort/SKILL.md` "Open first"; code `branchGate`, `closeBranchGate` in `src/tools/gates.ts`, `decideFromBrief`, `decideFromClose` in `src/core/git-profile.ts`; `src/profiles/default.json` | change | Keep branch assertion at loop step boundaries and preserve landing-before-close ordering; drop the open/close gate wrapper. |
| The spawn guard blocks an implementation spawn made from anywhere but the required ticket branch, naming the branch to create. | `skills/engineering/implement-ticket/SKILL.md` "Step 1 -- Per-ticket chain dispatch"; code `spawnVerdict`, `blockReason` in `src/core/spawn-guard.ts`, `guardSpawn` in `src/pi.ts` | keep | Code enforcement the loop's dispatch step must continue to satisfy. |
| For each ticket the brief is asked for the worker (`tdd-worker`), and the phase, not a worker, creates and checks out the ticket branch off the effort branch before dispatching the chain. | `skills/engineering/implement-ticket/SKILL.md` "Step 1 -- Per-ticket chain dispatch"; `resources/feature/autonomous.md` "Step 2 -- Per-ticket chain dispatch"; code `ticketBrief`, `branchStep` in `src/core/git-profile.ts` | keep | The per-ticket branch is a prerequisite of dispatch; the guard only refuses, it does not create the branch. |
| There is no landing branch: the chain merges the finished ticket's branch into the effort branch and deletes the ticket branch, so the next ticket's branch is created off the effort branch and sees its blockers' code. | `skills/engineering/implement-ticket/SKILL.md` "Step 1 -- Per-ticket chain dispatch"; `scripts/ticket-chain.js` `landTask` and `landBranchGate` | keep | The merge-and-delete model is the landing invariant the loop inherits. |
| A profile that requires no branch says so and the phase dispatches directly; the phase resolves the profile templates and passes the branch names and merge flag into the chain args, because a workflow script has no filesystem or tools. | `skills/engineering/implement-ticket/SKILL.md` "Step 1 -- Per-ticket chain dispatch"; `scripts/ticket-chain.js` header and `landTask`; `src/profiles/flat.json` | keep | Keeps the flat-profile path and makes the resolved names explicit step inputs. |

### C. Per-ticket chain and gates

| Rule | Source | Verdict | Reason |
| --- | --- | --- | --- |
| The feature chain runs `tdd-worker`, then `slice-verifier` and `deviation-reporter` in parallel, then `land-worker`, with an ok-gate blocking landing on verify plus deviation. | `resources/feature/autonomous.md` "Step 2 -- Per-ticket chain dispatch"; `scripts/ticket-chain.js` header and Step 2 | keep | The feature step order and its landing gate are core loop behavior. |
| The bug chain runs `tdd-worker` (with the `diagnosing-bugs` skill), then `slice-verifier`, then `land-worker`, with an ok-gate on verify and no architecture conversation or deviation reporting. | `resources/bug/autonomous.md` "Step 0 -- Prerequisites", "Step 1 -- Single chain dispatch"; `scripts/ticket-chain.js` header and Step 2 | keep | The lean bug variant of the chain. |
| The chain starts with the read-only `implement-preconditions` gate, which refuses a missing ticket doc, a human-owned ticket, or a subtype mismatch, and returns `{ ok, failed?, step?, refs }`. | `skills/engineering/implement-ticket/SKILL.md` "Step 1 -- Per-ticket chain dispatch"; `scripts/ticket-chain.js` Step 0 | keep | The loop's precondition step and its structured refusal result. |
| A gate refusal is not a worker failure: on `failed == "gate"`, re-resolve the ticket, rebuild the args, and relaunch once; a second refusal goes to the user; the failure toolbelt never applies. | `resources/feature/autonomous.md` "Step 2 -- Per-ticket chain dispatch"; `resources/bug/autonomous.md` "Step 1 -- Single chain dispatch" | keep | A distinct refusal path the loop must preserve so a bad dispatch is not misdiagnosed as worker failure. |
| The per-ticket chain and the end-of-effort pass ship as pre-canned workflow scripts (`ticket-chain.js`, `end-of-effort.js`) that own step order, ok-gates, and output bindings. | `skills/engineering/implement-ticket/SKILL.md` "Step 1 -- Per-ticket chain dispatch", "Step 3 -- End-of-effort pass"; `scripts/ticket-chain.js`; `scripts/end-of-effort.js` | change | Keep the step order, gates, and bindings as loop contracts; the script packaging is skill-specific. |
| Each child task is composed from identity and pointers only; the caller never authors worker prompts, and communication with subagents goes through context pointers rather than duplicated content. | `skills/engineering/implement-ticket/SKILL.md` "Step 1 -- Per-ticket chain dispatch"; `resources/feature/autonomous.md` "Step 2 -- Per-ticket chain dispatch"; `scripts/ticket-chain.js` task composition | keep | Keeps worker inputs deterministic, inspectable, and free of parent-authored instructions. |
| Verdict-gated children must state an exact marker in their output (`VERDICT: PASS` / `VERDICT: REFUSE`, `RECONCILED`, `REFACTORED`, `SUITE: GREEN` / `SUITE: RED`); the check is fail-closed, a stated refusal is never retried, and a missing verdict line gets one retry. | `scripts/ticket-chain.js` Step 0 and `verdict`; `scripts/end-of-effort.js` Steps 1 to 4 and `verdict` | keep | Machine-checkable ok-gates the loop's structured contracts should preserve. |
| Async dispatch is a hard rule: every subagent call launches with `async: true`, never foreground, returns control, and is woken on completion; `control.notifyOn` keeps only `active_long_running`. | `skills/engineering/implement-ticket/SKILL.md` "Step 1 -- Per-ticket chain dispatch"; `resources/feature/autonomous.md` "Step 2 -- Per-ticket chain dispatch"; `resources/bug/autonomous.md` "Step 1 -- Single chain dispatch" | change | The loop's dispatch step owns completion as a step boundary; keep the non-blocking, one-chain-at-a-time contract. |
| Budgets come from the ticket's size (`s` 15, `m` 30, `l` 45, `xl` 60 minutes; absent means `m`, never an error), and the chain timeout derives from it. | `skills/engineering/implement-ticket/SKILL.md` "Step 1 -- Per-ticket chain dispatch"; `resources/feature/autonomous.md` "Step 2 -- Per-ticket chain dispatch"; `resources/bug/autonomous.md` "Step 1 -- Single chain dispatch" | keep | Size-derived budget is a structured input the loop still needs. |
| Point the state file at the ticket before the chain runs with `tw_state_set task <ticket-slug>`. | `skills/engineering/implement-ticket/SKILL.md` "Step 1 -- Per-ticket chain dispatch"; `resources/feature/autonomous.md` "Step 2 -- Per-ticket chain dispatch"; code `tw_state_set` in `src/tools/tickets.ts` | keep | The tracked task pointer tells the loop and operator which ticket is in flight. |
| When the tdd step stops on uncertainty it leaves `.work/uncertainty.md` behind, and the host gate requires the uncertainty file absent and the ticket branch present after tdd, aborting the chain before verify. | `scripts/ticket-chain.js` Step 1 (`tddBranchGate` and tdd gate) | keep | A code-enforced uncertainty stop the loop must preserve. |
| On uncertainty the human is asked with the file's contents, the resolution is recorded through `tw_resolve_uncertainty` (writes `.work/resolution.md`, deletes the uncertainty file), and the chain is relaunched with `args.extra` pointing at the resolution; the parent never does the work. | `skills/engineering/implement-ticket/SKILL.md` "Resuming and uncertainty"; `resources/feature/autonomous.md` "Step 2 -- Per-ticket chain dispatch"; code `tw_resolve_uncertainty` in `src/tools/tickets.ts` | keep | The human stop and the recorded resolution pointer are loop behavior, not prose convenience. |
| A bug ticket's evidence lives in its own body; `bugPath` and `reproPath` are optional pointers passed only when the ticket body names separate evidence. | `resources/bug/autonomous.md` "Step 0 -- Prerequisites", "Step 1 -- Single chain dispatch"; `scripts/ticket-chain.js` args | keep | Preserves schema-5 bug tickets and the optional archive pointers. |
| Ticket writes go through named tools only (`tw_add_ticket` validates edges at creation, `tw_split_ticket` supersedes an oversized ticket, `tw_write_changelog` writes the changelog); hand edits under `docs/tasks/` are refused by the write guard, and the implementation phase has no writer for the map, spec, or planning tasks. | `skills/engineering/implement-ticket/SKILL.md` "Step 1 -- Per-ticket chain dispatch"; `skills/engineering/finalize-effort/SKILL.md` "Triage every finding"; code `guardTaskTreeWrites`, `isTaskTreePath` in `src/pi.ts`, `tw_add_ticket`, `tw_split_ticket` in `src/tools/tickets.ts` | keep | The named-writer boundary is code-enforced and keeps the artifact tree consistent. |

### D. Inlined per-ticket close-out

| Rule | Source | Verdict | Reason |
| --- | --- | --- | --- |
| The close-out runs inline in the same autonomous run that lands the ticket; the human never waits to type a second skill. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" | keep | The single-run close-out sequence is the loop's per-ticket finish step. |
| Close-out interleaves Pi tool calls with shell commands: `tw_*` tools are invoked as tools, not shell binaries, and shell steps run in a separate bash block. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" | change | Keep the tool-versus-shell separation as loop step action types; drop the `set -e` interleaving hazard from prose. |
| CI gate: run the project's CI command detected from repo tooling (package.json scripts, Makefile, CI config, `docs/testing.md`), ask the user when ambiguous; if red, STOP and fix forward on the effort branch before the next chain, and a red effort branch never carries into the next ticket. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" item 1 | keep | The per-ticket correctness gate and fix-forward hard stop. |
| Knowledge harvest reads the ticket doc, all deviation reports, and the combined diff; folds durable knowledge into `docs/testing.md` and other docs, appends architecture lessons to the ticket's `## Implementation notes` through `tw_write_ticket_note`, and commits. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" item 2; code `tw_write_ticket_note` in `src/tools/tickets.ts` | keep | Durable knowledge capture is a close-out record the loop must preserve. |
| The changelog entry is written through `tw_write_changelog`, the only writer: slug, ticket title, and a 3 to 5 line body naming key changes, decisions, and outcome; one entry per ticket. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" item 3; code `tw_write_changelog` in `src/tools/tickets.ts` | keep | The changelog is a required record and the done-marking depends on it. |
| The changelog entry lands before the done-marking: `tw_mark_done` refuses a ticket whose slug the changelog does not reference yet. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" item 5; code `markTicketDone`, `referencesSlug` in `src/tools/tickets.ts` | keep | Code-enforced ordering invariant. |
| Commit messages are fixed shell commands (`docs(ticket): harvest knowledge for {ticketSlug}`, `docs: changelog {ticketSlug}`, `docs(ticket): note {ticketSlug}`, `chore: archive <effort>`). | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" items 2, 3, 8; `skills/engineering/finalize-effort/SKILL.md` "Step order" item 6 | change | Keep the commit contents and sequencing; the exact message strings belong in the loop's commit contract or configuration, not hardcoded prose. |
| There is no bug-closure step: `docs/bugs/` is a static archive in schema 5 and nothing in the phase writes under it. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" item 4; `resources/feature/autonomous.md` "Step 2b"; `resources/bug/autonomous.md` "Step 2" | drop | A schema-5 baseline with no action to take; the absence of a bug writer already covers it. |
| Mark the ticket done through `tw_mark_done`, the one owner (this close-out, never the chain); the only other markings are the planning-task half and `tw_split_ticket` superseding an oversized ticket. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" item 5, "Failure toolbelt"; code `tw_mark_done`, `tw_split_ticket` in `src/tools/tickets.ts` | keep | Single-owner done-marking is a loop invariant. |
| Verify the ticket with `tw_finalizable` and surface any effort graph anomalies it reports. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" item 6; code `tw_finalizable` in `src/tools/artifacts.ts` | keep | The finalizability check and anomaly record are loop outputs. |
| Clear the current item with `tw_state_set task null`, and commit that pointer with the landing note so `docs/tasks/state.yaml` is never left dirty across the next chain's checkout. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" items 7 and 8; code `tw_state_set` in `src/tools/tickets.ts` | keep | Prevents a dirty tracked pointer from crossing into the next ticket checkout. |
| There is no per-ticket move: the ticket stays in the live effort, because moving one ticket out would split the effort's graph scope and trip the spec-plus-zero-tickets rule; the effort archives as a unit. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out"; `resources/feature/autonomous.md` "Step 2b"; `resources/bug/autonomous.md` "Step 2" | keep | The effort's graph is archived as one unit; `tw_archive_effort` moves the whole directory. |
| Record the landing note on the effort branch with `tw_write_ticket_note` (selector: the ticket doc, note: its `## Implementation notes`), commit it together with the cleared state pointer, and perform no second merge because the chain already merged the ticket branch. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" item 8; code `tw_write_ticket_note` in `src/tools/tickets.ts` | keep | One commit carries the note and pointer on the effort branch; the chain already merged. |
| Push exactly as the phase brief's push step renders: `always` names `git push origin <branch>`, `never` or an absent policy names none, and a repository with no remote has nothing to push. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" item 8; `skills/engineering/finalize-effort/SKILL.md` "Land the effort branch"; code `pushStepLine` in `src/tools/gates.ts`, `phaseBrief` push policy in `src/core/git-profile.ts` | keep | Push policy is profile data rendered by the brief, never a command fixed in the loop. |

### E. End-of-effort pass

| Rule | Source | Verdict | Reason |
| --- | --- | --- | --- |
| After every ticket lands and closes out, the end-of-effort pass runs in order: advisory whole-effort review (code-reviewer, two-axis), final architecture reconcile (spec-reconciler), coherence refactor (coherence-refactorer), and suite gate (test-runner reading `docs/testing.md`). | `skills/engineering/implement-ticket/SKILL.md` "Step 3 -- End-of-effort pass"; `resources/feature/autonomous.md` "Step 3 -- End-of-effort workflow"; `scripts/end-of-effort.js` header and Steps 1 to 4 | keep | The ordered wrap-up step set the loop inherits. |
| This stage owns refactoring; the tdd-worker loop is RED, GREEN only; the parent composes inputs and handles the result, never refactors, never edits the architecture document, and never runs the suite itself. | `skills/engineering/implement-ticket/SKILL.md` "Step 3 -- End-of-effort pass" | keep | Ownership boundary that keeps refactoring out of workers and the parent. |
| Determine scale first from the deviation reports: ask the user before launching if TDD workers refactored out-of-scope code or altered API surfaces not in the architecture, or if coherence would need large-scale out-of-scope refactors; otherwise compose the inconsistency list and launch. | `skills/engineering/implement-ticket/SKILL.md` "Step 3 -- End-of-effort pass"; `resources/feature/autonomous.md` "Step 3 -- End-of-effort workflow" | keep | A scope hard stop the loop must keep before refactoring. |
| The coherence input is a concrete inconsistency list from the deviation reports (API drift, duplicated helpers, mismatched error handling or test setup, naming), and `optionalTests` names `docs/testing.md` run-if-asked commands. | `skills/engineering/implement-ticket/SKILL.md` "Step 3 -- End-of-effort pass"; `scripts/end-of-effort.js` args | keep | Structured inputs the loop's end-of-effort step needs. |
| The review is advisory: read `refs.review`, surface its findings to the user, and record them through `tw_write_review` with `pass: "end-of-effort"` into `docs/tasks/<effort>/end-of-effort-review.md`; that file feeds finalize triage and does not gate landing or close-out. | `skills/engineering/implement-ticket/SKILL.md` "Step 3 -- End-of-effort pass"; code `tw_write_review` pass branch in `src/tools/effort.ts`, `undispositionedReviews` excludes it in `src/core/phase-state.ts` | keep | The advisory record and its non-gating status both matter to the close. |
| The reconcile output `refs.spec` is recorded through `tw_write_architecture` before the close-out report, using `section: "<heading>"` per corrected section and the whole body only when the design changed throughout. | `skills/engineering/implement-ticket/SKILL.md` "Step 3 -- End-of-effort pass"; code `tw_write_architecture` section writer in `src/tools/effort.ts` | keep | A reconcile that is never recorded leaves the living architecture stale. |
| On `result.failed == "suite"`: emergent cross-ticket breakage; add the failures to the inconsistencies list and relaunch with `review: false`; large, ambiguous, or API-surface failures go to the user instead of a relaunch. | `skills/engineering/implement-ticket/SKILL.md` "Step 3 -- End-of-effort pass"; `scripts/end-of-effort.js` args `review` | keep | The suite failure recovery path is loop behavior. |
| On `result.failed == "coherence"`: the refactorer stopped on a scope or API-surface boundary; take its reason to the user and do not relaunch the same list. | `skills/engineering/implement-ticket/SKILL.md` "Step 3 -- End-of-effort pass" | keep | A scope hard stop the loop must not retry blindly. |
| On `result.failed == "spec"`: relaunch once; a second failure goes to the user. | `skills/engineering/implement-ticket/SKILL.md` "Step 3 -- End-of-effort pass" | keep | Bounded retry on the reconcile step. |
| The bug pipeline runs an advisory two-axis code review over the bug-fix diff after the ticket lands and before finalizing, via `code-reviewer` with `skill: "code-review"` and output `review/result.md`, then reads and surfaces the findings. | `resources/bug/autonomous.md` "Code review (advisory)" | change | Fold the bug review into the loop's review step rather than keeping a bug-only per-ticket review path. |

### F. Effort close (finalize-effort)

| Rule | Source | Verdict | Reason |
| --- | --- | --- | --- |
| Before the review, reconcile the living architecture against what landed: read deviation reports, ticket notes, and the diff, and record the corrected document through `tw_write_architecture`; correcting a section uses `section: "<heading>"`, whole body only for creation or a full rewrite; this never fixes code. | `skills/engineering/finalize-effort/SKILL.md` "Reconcile the living architecture first"; code `tw_write_architecture` in `src/tools/effort.ts` | keep | The close reconciles the design record before judging the delivered code, and the writer owns the document. |
| Record the reconcile outcome when writing the review: `tw_write_review` takes `reconcile`, and `tw_archive_effort` refuses a finalize review without one; the three shapes are `done: <what changed>`, `none: <why nothing needed reconciling>`, and `unavailable: <reason>`; the record survives a triage rewrite. | `skills/engineering/finalize-effort/SKILL.md` "Reconcile the living architecture first"; code `unreconciled` gate in `tw_archive_effort`, `tw_write_review` reconcile handling in `src/tools/effort.ts` | keep | Code-enforced proof that the close reconciled. |
| On a schema-4 tree the v5 architecture writer refuses the legacy `arch-spec.md`; record the reconcile as `unavailable: <migration is the prerequisite>` and treat the stale legacy document as a recorded gap rather than rewriting it by hand. | `skills/engineering/finalize-effort/SKILL.md` "Reconcile the living architecture first"; code `tw_write_architecture` legacy `arch spec` refusal in `src/tools/effort.ts` | drop | A schema-migration shim; the loop should target the current schema-5 tree. |
| Read the effort as a whole (map, specification, architecture, tickets and implementation notes, changelog, and the combined diff) and review two levels: the effort's claim (map success test and non-goals still describe what landed) and the delivered code (correctness, architecture fit, duplicated or drifted helpers, missing tests, later-reader hazards). | `skills/engineering/finalize-effort/SKILL.md` "One holistic review pass" | keep | Defines the content and two axes of the close review. |
| Write findings through `tw_write_review`, the only writer of `docs/tasks/<effort>/review.md`; it writes `type: review` and the dispositioned flag the archive reads, the first pass carries findings without dispositions leaving the flag closed, and triage rewrites the artifact as dispositions are recorded. | `skills/engineering/finalize-effort/SKILL.md` "One holistic review pass", "Triage every finding"; code `tw_write_review` in `src/tools/effort.ts` | keep | The review artifact and its flag are the close's gate record. |
| The review never fixes what it finds; an in-scope finding becomes an implementation ticket, and the close phase does not implement it. | `skills/engineering/finalize-effort/SKILL.md` "One holistic review pass", description | keep | Read-only review is a hard boundary of the close. |
| Triage gives every finding exactly one disposition: in scope becomes an implementation ticket in the current effort and the effort stays live for another frontier pass; out of scope or too large becomes a proposed follow-up after an explicit human yes, created with `tw_create_effort` and `origin_effort` as a field (never a graph edge); purely informational stays in the review artifact as accepted by the human. | `skills/engineering/finalize-effort/SKILL.md` "Triage every finding"; code `tw_write_review` target validation, `tw_create_effort` in `src/tools/effort.ts` | keep | The three dispositions and the live-effort loopback are the close's core contract. |
| Two finding classes are informational by construction and never become tickets: a fix that lives under `docs/tasks/` (planning-owned, no implementation writer; record file and line for a later effort) and a documentary finding whose subject is already true in code and tests (stale wording, unticked box, lagging glossary, overstating testing sentence; record and archive to stop an endless review loop). | `skills/engineering/finalize-effort/SKILL.md` "Triage every finding"; write lockdown symbols in `src/pi.ts` | keep | The convergence rule and the no-writer boundary prevent unworkable or endless tickets. |
| Everything else is judged on merits: a finding that changes what the code does, or that would mislead the next person acting on the record, gets a ticket or a follow-up. | `skills/engineering/finalize-effort/SKILL.md` "Triage every finding" | keep | The judgment rule for the remaining findings. |
| The writer sets the archive flag only when every finding in the `findings` list carries a disposition; until then the effort stays live and a review finding is never stranded in an archive nobody reads. | `skills/engineering/finalize-effort/SKILL.md` "Triage every finding"; code `dispositioned` in `tw_write_review`, `undispositionedReviews` in `src/core/phase-state.ts`, archive gate in `tw_archive_effort` | keep | The review gate that keeps the effort live until triage completes. |
| The accepted follow-up: `tw_write_review` with `follow_up` moves the findings into the child's `review.md` (one copy), the origin keeps the disposition record naming the follow-up slug, and the write marks this review triaged, releasing the archive; a follow-up is never created on the model's own initiative and never before the human says yes. | `skills/engineering/finalize-effort/SKILL.md` "The accepted follow-up"; code `tw_write_review` follow-up move, `requireLinkedFollowUp` in `src/tools/effort.ts` | keep | Human consent plus the single-copy move are part of the close contract. |
| Changesets: one entry per observable change naming the workspace package, bump level (patch, minor, or major), and summary body; refactors, tests, and internal docs are not changesets; an effort with nothing observable gets the generic performance and stability patch; an identical entry already staged is not repeated. | `skills/engineering/finalize-effort/SKILL.md` "Author the changesets"; code `tw_write_changesets`, `proposeEntries`, `writeEntries` (`src/tools/release.ts`, `src/core/changesets.ts`) | keep | Defines the changeset content and dedupe rules the close must preserve. |
| The changeset proposal comes first and the write second: call `tw_write_changesets` with `dry_run: true`, show the proposed entries verbatim in the report for human confirmation, then call it again without `dry_run` only after the human confirms. | `skills/engineering/finalize-effort/SKILL.md` "Author the changesets"; code `tw_write_changesets` `dry_run` in `src/tools/release.ts` | keep | Human confirmation before staging changesets is a hard stop. |
| Changeset refusals name their reason and write nothing: missing `.changeset/config.json`, a package not in the workspace, a level not patch/minor/major, or an unparseable staged changeset file; the unparseable refusal exists so the dedupe is never blind. | `skills/engineering/finalize-effort/SKILL.md` "Author the changesets"; code `changesetLegalNext` in `src/tools/release.ts` | keep | The refusal contract and the dedupe safety rule are code-enforced. |
| Once the archive commit lands, the effort branch finishes by the profile's rules: every name and decision comes from the brief (effort branch, trunk, merge flag, push policy, trunk-merge mode), and none is a fixed rule in the skill. | `skills/engineering/finalize-effort/SKILL.md` "Land the effort branch"; code `tw_phase_brief` detail fields in `src/tools/gates.ts`, `phaseBrief` in `src/core/git-profile.ts` | keep | Landing policy remains profile data. |
| Local mode: merge the effort branch into the trunk with the brief's merge flag, delete the effort branch, and push the trunk when the brief's push step names a command; complete the tree first because the archive commit lives on the effort branch. | `skills/engineering/finalize-effort/SKILL.md` "Land the effort branch" | keep | The default landing procedure the loop must preserve. |
| Handoff mode: do not merge and do not delete the effort branch; push the effort branch when the brief's push step names a command, and print the pull-request instruction with the branch and trunk names filled in. | `skills/engineering/finalize-effort/SKILL.md` "Land the effort branch" | keep | The alternative trunk-merge mode for repositories that forbid a local merge. |
| A profile with no merge flag carries no landing step: report that the close leaves the branches alone, and stop there. | `skills/engineering/finalize-effort/SKILL.md` "Land the effort branch"; `src/core/git-profile.ts` optional `merge` | keep | Landing is conditional on profile data. |
| Archive only through `tw_archive_effort`, never `git mv` or a shell command; it refuses while any finding lacks a disposition naming the artifact, deprecates finished items, moves `docs/tasks/<effort>/` to `docs/tasks/archive/<effort>/` as a unit, updates the root index, and clears the state file's map pointer when it named the archived effort. | `skills/engineering/finalize-effort/SKILL.md` "Archive"; code `tw_archive_effort` in `src/tools/effort.ts` | keep | The named archive move with its gate and index/pointer side effects is code-enforced. |
| Commit the archive move (`git add docs/tasks/ && git commit -m "chore: archive <effort>"`) because the tool writes the tree and git makes history; an uncommitted archive hands the next phase a dirty tree. | `skills/engineering/finalize-effort/SKILL.md` "Step order" item 6 | keep | The commit requirement closes the close; the exact message string is covered by the commit-message change row above. |
| Finalize step order: open, holistic review write, triage, accepted follow-ups, changeset proposal and confirmed write, archive and commit, land the effort branch, close and report. | `skills/engineering/finalize-effort/SKILL.md` "Step order" | change | Keep the ordering invariants; replace phase open and close with the loop's own start and end steps. |
| Finalize report: fixed five-part shape (what is now true, what needs the human, what to run next, what is broken or blocked, one pointer), operator-terms checks, and no inlined machine receipts. | `skills/engineering/finalize-effort/SKILL.md` "Report"; `skills/engineering/finalize-effort/resources/report.md` "1." to "5." | change | The loop's report contract owns the shape; keep the operator-terms clarity rules. |

### G. Reporting, failure toolbelt, feedback, and skill-level conventions

| Rule | Source | Verdict | Reason |
| --- | --- | --- | --- |
| Implement-ticket completion report: fixed five-part shape (what is now true including the frontier line, what needs the human, what to run next, what is broken or blocked, one pointer), operator-terms checks, and no inlined machine receipts or chain JSON. | `skills/engineering/implement-ticket/SKILL.md` "Step 4 -- Report"; `skills/engineering/implement-ticket/resources/report.md` "1." to "5." | change | The loop's report contract owns the shape; keep the operator-terms clarity rules. |
| Failure toolbelt: the parent never implements; diagnose first from worker outputs and partial diff; first failure splits (unless the ticket is atomic); second attempt retries with timeout increased by 50 percent and `args.extra` pointing at the failed step's output reference; after two consecutive retries still failing, escalate to the user with the fixed question; never author worker prompts. | `skills/engineering/implement-ticket/SKILL.md` "Failure toolbelt (parent never implements)"; `resources/feature/autonomous.md` "Failure toolbelt"; `resources/bug/autonomous.md` "Failure toolbelt" | keep | The loop's recovery policy and its parent-never-implements boundary. |
| Split rules via `tw_split_ticket`: creates sub-tickets inheriting subtype and `blocked_by`, chains sub edges, takes sizes from the diagnosis, supersedes the original as deprecated plus done with a body note, leaves no ad-hoc artifact docs or numbering, refuses hand edits, and re-runs the chain per sub-ticket with the frontier picking them up. | `skills/engineering/implement-ticket/SKILL.md` "Failure toolbelt (parent never implements)"; `resources/bug/autonomous.md` "Failure toolbelt"; code `tw_split_ticket` in `src/tools/tickets.ts` | keep | The split mechanism and its graph invariants are code-enforced. |
| Record designed-for adjustments: CI fix-forward and each toolbelt action call `tw_feedback` with `kind: "expected"`; workflow snags call `tw_feedback` with `kind` `good`, `bad`, `friction`, or `architecture` about the workflow rather than the code; telemetry requires the `pi-telemetry` extension. | `skills/engineering/implement-ticket/SKILL.md` "Step 2 -- The inlined per-ticket close-out" item 1, "Failure toolbelt", "Workflow feedback"; `skills/engineering/finalize-effort/SKILL.md` "Report" feedback note | change | The loop should carry feedback as a structured record in each step output; the optional telemetry extension requirement does not need to be a hard loop rule. |
| Every message follows the `operator-communication` skill, and a misbehaving or surprising `tw_*` tool triggers the `workflow-failure` skill before improvising. | `skills/engineering/implement-ticket/SKILL.md` header; `skills/engineering/finalize-effort/SKILL.md` header | drop | Skill-level invocation conventions outside the loop's step contracts. |

## Rules with no code behind them

These rules exist only in prose or agent procedure; no core tool enforces them:

- The level barrier and serial one-ticket-at-a-time rule (`SKILL.md` "The ticket frontier and the level loop"); `tw_dependency_levels` computes levels but does not schedule or block concurrency.
- The planning-work hard stop (discovering planning work ends the run and sends the human to `/skill:wayfinder`); this is judgment, not a tool check.
- Human-owned ticket refusal (`mode: human`) before dispatch; the router rule and `implement-preconditions` procedure carry it, while `requireTicketTarget` in `gates.ts` does not inspect `mode`.
- Architecture divergence handling (record in the deviation report, reconcile at level close) and the scale-determination ask-user conditions before the end-of-effort pass; both are procedure.
- CI gate command detection, the ask-when-ambiguous rule, and fix-forward on a red effort branch; no tool detects or runs the project CI command.
- Knowledge harvest contents and documentation updates; only the `tw_write_ticket_note` writer is enforced.
- Inline close-out sequencing (CI gate, harvest, changelog, done, finalizable, clear pointer, note commit, push); the tools enforce individual steps and ordering between changelog and done-marking, not the whole sequence.
- The no-per-ticket-move rule and the effort-archives-as-a-unit rule; the archive tool moves the whole effort directory, but the prohibition on moving one ticket is prose.
- Push execution itself (the brief renders the command; the loop runs it).
- End-of-effort failure handling for suite, coherence, and spec failures, including the `review: false` relaunch; `end-of-effort.js` returns the failure codes and verdict markers, while the caller's retry decisions are prose.
- Review read-only discipline, the judgment of in-scope versus out-of-scope versus informational, the two informational-by-construction classes, and the merits test; `tw_write_review` validates disposition values and targets but not the classification.
- The human-yes rule for follow-ups and the human confirmation for changesets; the tools support the follow-up move and the `dry_run` proposal, while the consent gate is prose.
- Local, handoff, and no-landing-mode behavior; the profile supplies merge flag, push policy, and trunk-merge mode, while the merge/delete/PR instruction is procedure.
- Archiving commit requirement and commit message conventions; the archive tool writes the tree but does not commit.
- Failure toolbelt ordering, diagnosis, split-versus-retry decisions, retry timeout increase, escalation question, and feedback calls; `tw_split_ticket` and `tw_feedback` are the only code pieces.
- Report shape and operator-terms checks.

Script-level enforcement also exists for some rules: `ticket-chain.js` and `end-of-effort.js` host gates, step order, verdict markers, and the `test -f` preconditions check. Those are enforced by the skill scripts, not by the `tw_*` tool layer.

## Recommendation or decision input for the loop's step set

The loop should keep the substance of the rules above and replace only the
deprecated packaging: the phase open/close disclosure ceremony, the mode
routers, the human-mode protocols, the pre-canned script split, the legacy
schema shims, and the bug-only review path. The step set implied by the keep
and change rows is:

1. **Effort entry and preflight**: live effort, ticket generation ran and work
   remains, architecture present and stable unless bug-only, target ticket
   exists, not done or blocked, ready (or in-progress for resume), and required
   branch from the profile; human-owned target refused.
2. **Frontier and level selection**: compute the ready frontier and BFS levels;
   pick the next ticket serially in level order; enforce the strict level
   barrier.
3. **Per-ticket branch step**: resolve the ticket branch and merge flag from the
   profile, create and check out the ticket branch off the effort branch (or
   dispatch directly when the profile requires no branch); the spawn guard
   remains the dispatch precondition.
4. **Per-ticket chain**: preconditions gate (with its own refusal path), tdd
   step with the uncertainty stop and size-derived budget, verification and
   deviation report (feature) or verify alone (bug), and land step (merge the
   ticket branch into the effort branch and delete it). Step boundaries carry
   the verdict-marker contract.
5. **In-pipeline close-out**: CI gate with fix-forward, knowledge harvest,
   changelog write, done-marking (one owner, after changelog), finalizable
   check with anomalies, task-pointer clear, landing-note write committed with
   the pointer, and the profile-rendered push step.
6. **Level close**: read the level's deviation reports and reconcile diverged
   API surfaces through the architecture writer (feature only), with any
   planning problem surfaced to the user.
7. **End-of-effort pass**: advisory review recorded through the review writer
   (`pass: "end-of-effort"`), architecture reconcile recorded before the
   report, coherence refactor with its scope stop, and suite gate, with the
   suite, coherence, and spec failure paths as explicit structured outcomes.
8. **Effort close**: pre-review architecture reconcile with its recorded
   outcome (`done`, `none`, or `unavailable`), holistic two-level review,
   triage dispositions with human consent for follow-ups, changeset dry-run
   proposal and confirmed write, named archive move plus commit, landing per
   profile mode (local, handoff, or none), and the final report.
9. **Cross-cutting contracts**: failure toolbelt (diagnose, split, retry +50%,
   escalate), uncertainty resolution via the named tool, context-pointer-only
   child tasks, named-writer boundaries, and structured feedback records.

The structured input and output of each step should carry the records that are
code-enforced or relied on by later steps: branch names, merge flag, push
policy, and trunk-merge mode; ticket size and budget; the chain result
`{ ok, failed, step, refs }`; the review `dispositioned` flag and `reconcile`
record; the reconcile `done`/`none`/`unavailable` shape; and the changeset
proposal entries before confirmation.

## Impact on dependents

`subagent-contract` can now define the loop's step set and each step's
structured input and output from the keep and change rows. It must preserve:

- the per-ticket ordering inside close-out, especially changelog before
  `tw_mark_done`, and the pointer commit with the landing note;
- the level barrier and serial execution over the shared working directory;
- the chain step order, verdict markers, gate-refusal path, and uncertainty
  stop;
- the end-of-effort order and the failure codes `suite`, `coherence`, and
  `spec`;
- the close gates: review dispositions, reconcile record, archive gate, and
  changeset confirmation;
- the human stops: human-owned tickets, planning work, uncertainty, red CI,
  out-of-scope or large refactors, follow-up creation, and changeset writes.

It can drop from the contract surface the human-mode protocols, the open and
close disclosure ceremony, the router resources, the legacy schema shims, the
bug-only review path, and the prose-only report templates (keeping their
operator-terms clarity rules in whatever report contract the loop defines).

## Unresolved questions

- Does the loop keep `tw_open`/`tw_close` at all, or does its preflight step
  replace the opener and closer entirely? The inventory recommends dropping the
  ceremony and keeping the branch, effort, work-state, architecture, and target
  checks as loop preconditions, but the contract task must decide the
  mechanism.
- Should the bug pipeline's per-ticket advisory review be unified into the
  end-of-effort or close review, or does the loop want a per-ticket advisory
  step for bugs? This inventory recommends unifying it.
- Does the loop require a schema-5 tree with `architecture.md`, or must it keep
  tolerating legacy `arch-spec.md` and schema-4 trees? The inventory drops the
  legacy shims as migration residue.
- Should feedback (`tw_feedback`) remain a required step output, or does the
  loop record the same adjustments in its own structured step outputs and treat
  telemetry as optional?
- What report shape does the loop end with? The inventory keeps the
  operator-terms clarity checks and drops the skill-specific five-part
  templates.
- How does the loop keep the tracked `docs/tasks/state.yaml` pointer clean
  across steps if it does not keep the `tw_state_set task` step unchanged?
