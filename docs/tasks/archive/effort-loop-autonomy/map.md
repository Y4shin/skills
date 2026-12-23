---
type: map
title: Make the effort loop finish unattended
status: deprecated
ready_for_spec: true
---
# Make the effort loop finish unattended

## Destination

Make `/effort-loop` complete a normal effort largely without human intervention until the final hand-back. The loop records and carries forward architecture, specification, and scope deviations, presents them to the operator for one end-of-effort reconciliation decision, feeds verifier refusals and branch or landing conflicts through bounded automatic repair, and fixes the review ticket budget semantics so acceptance never needs an operator budget change.

## Constraints

- No em-dashes in repository prose.
- Docs under `docs/tasks/` are write-locked; use the `tw_*` writers.
- Approval, changesets, archive, merge, and push stay operator-only at the final hand-back.
- This repository gets a committed `.pi/settings.json` with its own `taskWorkflow.commands`; the package ships no default command config for other repositories.
- The loop runs the installed package; landed fixes are not live until released or installed locally.
- Keep the existing opt-in exceptions and architecture contracts intact; benign contract drift must not reintroduce an operator scope stop.

## Non-goals

- Level concurrency and worktree isolation.
- A second git provider implemented end to end.
- Automatic changeset approval, archive, merge, or push; the final hand-back stays operator-owned.
- Shipping a default `taskWorkflow.commands` configuration for other repositories in the package.
- A repairer that changes another ticket's contract; that is recorded as a deviation and carried forward instead.

## Non-negotiable facts

**Success test:** `/effort-loop` works largely without human intervention unless a fundamental issue with the effort arises; the final operator decisions for changesets, archive, and landing stay at the end, augmented by one reconciliation decision over the deviations found during the implementation loop.

- Architecture, specification, scope, and product deviations are recorded, carried forward to later tickets and the rest of the chain, and presented to the operator at the end. They do not interrupt the loop per ticket.
- The loop escalates only when an issue is a fundamental divergence from the spirit or mission of the task or effort and the model cannot act on it with certainty. A clear contradiction with a certain in-scope fix is sent back to the implementation agent without operator involvement. A remedy that would require large project changes, a return to the drawing board, or scope creep requiring the operator's approval escalates.
- Verifier refusals feed back to the tdd worker, stale ticket branches are refreshed from the effort branch before verification and landing, and a bounded repairer handles mechanical failures and landing conflicts within the existing ladder and time budget, writes a `repair` journal row, and never changes another ticket's contract.
- The review ticket budget default stays 5. A spent budget never blocks acceptance when triage proposes no new tickets, and the budget counts only tickets a review round would actually create.
- This repository has a committed `.pi/settings.json` with its `taskWorkflow.commands` configuration; the package ships no default command configuration for other repositories.

## Decisions so far

- The non-negotiables task `non-negotiables` settled the success test, the deviation policy, the verification and repair boundary, the review budget semantics, and the repository command configuration. `/effort-loop` works largely without human intervention unless a fundamental issue arises that it cannot resolve with certainty; all other architecture, specification, scope, and product deviations are recorded, carried forward to later tickets and the chain, and presented to the operator for one end-of-effort reconciliation decision.
- The research task deviation-flow mapped the current feature-only deviation report, the hard scope stop in `src/loop/chain.ts:925-935`, the unused `TicketChainInput.extraContext`, the journal row kinds, the level-close reconciler, and the missing end-of-effort view. Its recommendation: keep the per-ticket report as committed evidence, add a structured deviation journal row ledger with a reader, carry prior deviations into later ticket context and reviewers, replace the scope stop with record-and-continue, extend the deviation judgment with feasibility fields so a certain in-scope fix returns to tdd while an infeasible divergence climbs, keep the reconciler as the automatic architecture writer at level close gated on deviations with a spec extension, and render one deviations section in the report, hand-back, and finalize review.
- The research task repair-flow mapped the terminal verifier refusal at `src/loop/chain.ts:843-856`, the branch step that checks out an existing branch without refresh, the refused landing conflict, the existing ladder and budget accounting, the journal row kinds, and the closeout CI fix-forward precedent. Its recommendation: feed verifier findings back to tdd within a bounded retry and then climb with the findings, refresh stale ticket branches before verification and landing, add a bounded `loop-repairer` step with a `repair` journal row that rejects contract changes and records them as deviations, and add explicit conflict evidence to the landing contract before retrying the landing.
- The research task command-config found that this repository runs `npm run typecheck`, `npm run typecheck:tests`, and `npm test`, with no lint or formatting tooling yet, and that project settings override global settings key by key. Its recommendation: commit `.pi/settings.json` with `typecheck`, `typecheck:tests`, `test` with a 600 second timeout, and `lint` and `format` entries; replace the ignored local settings file, remove the `.pi/` exclude line, and drop the personal ticket budget 8 in favor of the default 5.
- The grilling task autonomy-decisions settled the remaining designs. Deviation record and end view: keep the per-ticket deviation report plus a structured `deviation` journal row ledger; render one deviations section in the report, hand-back, and finalize review body; run the deviation step for bug tickets too; extend the reconciler to correct `spec.md` through `tw_write_spec` alongside `architecture.md`; no new artifact writer.
- Feasibility and escalation: the reviewing agent returns a feasibility judgment with justification; a spirit or mission contradiction alone is not an escalation trigger, because a missed implementation point with a bounded fix goes back to the implementation agent with guidance. Bounded reworks of other code without behaviour change, such as adding methods to exported APIs, are acceptable. Heavy rework of already-written code beyond architecture intent, or near-complete rework of an out-of-scope module, is infeasible and climbs the existing escalation ladder with the recorded deviation and feasibility justification as failure evidence; an agent that cannot justify a feasible fix escalates. Automated recovery shares one bounded allowance per rung across verifier feedback, deviation send-back, and repair (cap 2), reset on the next rung and bounded by the rung wall-clock budget.
- Git history and repair: rebase a stale ticket branch onto the current effort branch before verification and landing, with no rebase needed in the normal sequential case. Land the ticket diff as one squash commit with a semantic message on the effort branch, avoiding merge commits and WIP commit noise. Keep the final effort landing governed by the profile's existing merge mode. Keep explicit landing conflict evidence, the bounded `loop-repairer` and its `repair` journal row, re-run the gate and verification after conflict repair, delete the ticket branch only on success, and reuse the repair row writer for closeout CI fix-forward; render repair counts in the report.
- Repository configuration and formatter: commit `.pi/settings.json` with `typecheck`, `typecheck:tests`, `test` with a 600 second timeout, `lint: null`, and a `format` entry that runs a non-mutating format check. Remove the `.pi/` line from `.git/info/exclude` and drop the personal `ticketBudget: 8` in favor of the default 5. Add Prettier with industry-standard configuration, not tuned to existing files, and make adding Prettier, reformatting the repository code and configuration files once, and adding the format check the very first implementation ticket so all later work starts from the formatted baseline. Markdown stays outside the formatting scope unless the operator asks otherwise. No linter.
- Alternatives rejected: never escalating spirit divergences, escalating every spirit divergence, merge commits on ticket landing, plain rebase and fast-forward that would carry WIP commits, tuning Prettier to existing code, and adding a linter now.

## Fog


