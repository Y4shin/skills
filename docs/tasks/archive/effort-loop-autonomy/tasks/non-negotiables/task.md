---
type: task
subtype: grilling
title: Settle the non-negotiables for making the effort loop finish unattended
status: deprecated
workflow_state: done
blocked_by: []
---

Decision to settle: the effort's non-goals and non-negotiable facts, including the effort-level success test.

Raw request (verbatim): "I want you to create an effort with the job of fixing these issues."

Referenced issues from the preceding hiccup analysis:
1. Replace the architecture-deviation scope stop with record-and-reconcile, so benign contract drift does not stop the loop and require manual architecture edits, ticket notes, and branch rebases.
2. Feed verification refusals back into the tdd worker and the escalation ladder instead of stopping, and refresh ticket branches from the effort branch before verify and landing so stale branches do not cause false refusals.
3. Handle branch freshness and landing source conflicts without the operator: re-dispatch the ticket or use a bounded repairer rather than manual rebase and conflict resolution.
4. Fix review budget semantics: stop only when creating new tickets would exceed the budget, accept when triage proposes no new tickets, and keep the setting in a location that survives cleanup.
5. Add a bounded repair path for mechanical failures with a guardrail and ledger (`loop-repairer`, repair journal row).
6. Make the landed fixes live (release and install) and settle the repository's command configuration needed for the new command gate.

Destination: Make `/effort-loop` finish a normal effort unattended from start to final hand-back by removing the remaining mid-run stops.

Actor: the operator running `/effort-loop` unattended on a normal effort.

Classification: feature.

Stories:
- As the operator running `/effort-loop`, I want architecture deviations recorded and reconciled per ticket, so that API-contract drift does not stop the loop and force manual architecture edits and branch rebases.
- As the operator, I want verification refusals fed back to the tdd worker and the escalation ladder, with the ticket branch refreshed from the effort branch before verify and landing, so that stale branches and failing checks are repaired without my involvement.
- As the operator, I want a bounded repairer with a guardrail and ledger for mechanical failures and landing conflicts, so that source conflict resolution and mechanical recovery are not left to me.
- As the operator, I want the review ticket budget to stop only when creating new tickets would exceed it and to let the effort reach acceptance when triage proposes none, with settings that survive cleanup, so the normal effort reaches the final hand-back without a budget interruption.
- As the operator, I want the loop's landed fixes released and installed with the repository's command configuration settled, so that the unattended behaviour is active in `/effort-loop`.

Constraints:
- No em-dashes in repository prose.
- Docs under `docs/tasks/` are write-locked; use the `tw_*` writers.
- Approval, archive, changesets, and landing stay operator-only steps at the final hand-back.
- The new command gate deliberately ships no default `taskWorkflow.commands` config for this repository; an absent-config stop is intended unless a repository sets its own.
- The loop runs the installed package; landed fixes are not live until released or installed locally.
- Keep the existing opt-in exceptions and architecture contracts intact; do not reintroduce operator scope stops for benign contract drift.

## Notes

## Grilling round 2 revisions

### Success test, revised

`/effort-loop` works largely without human intervention unless a fundamental issue with the effort arises. The final operator decisions for changesets, archive, and landing stay at the end and are augmented by decisions on deviations found over the course of the implementation loop.

### Deviation policy, inverted and qualified

The policy is easier stated by what is not tolerated: fundamental deviations from the spirit or mission of the task or effort. All other deviations, including architecture, specification, scope, and product decisions, are recorded, carried forward to later tickets and the rest of the chain, and presented to the operator at the end for one reconciliation decision.

Human intervention happens only when an issue is both fundamental and something the model cannot act on with certainty:

- If the issue clearly contradicts the ticket or effort intent and the model can fix it directly, the model sends it back to the implementation agent and continues without calling the operator. Example: an offline backup ticket adds REST calls to an external service; the model can identify that this must not be there and instruct the implementation agent to remove the networking.
- If the issue is fundamental and cannot be resolved without large changes to the project, a move back to the drawing board, or scope creep that requires the operator's approval, the loop escalates to the operator. Example: the framework inevitably makes a network call and a truly offline backup cannot be added without rewriting large parts of the project.

The test is therefore both fundamental divergence from the spirit or mission and lack of a certain, in-scope remedy. Genuine escalations are for issues where the fix would mean rewriting large parts of the project or changing the effort's direction, not for every issue the loop can clearly identify and repair.

### Alternatives considered

- Escalating every fundamental deviation: rejected because a clear violation that the model can fix with certainty should be sent back to the implementation agent, not to the operator.
- Treating every deviation as tolerated: rejected because a truly fundamental divergence with no in-scope remedy needs the operator's decision about rewriting or redirection.

### Consequences for the planning pass

The next planning tasks must settle how the loop decides whether a deviation is fundamental and whether it has a certain, in-scope remedy, and how a fix is sent back to the implementation agent while the deviation is recorded for the final reconciliation view.

## Grilling round 1 answers

### Q1, success test and scope

The operator's success test is simple: `/effort-loop` works largely without human intervention unless a fundamental issue with the effort arises. The final operator decisions for changesets, archive, and landing stay where they are.

### Q2, architecture and scope deviations

Expand the deviation policy beyond architecture contract drift. The loop should tolerate out-of-scope behaviour and product decisions as well, record each one, carry it forward to later tickets and the rest of the chain so they can take it into account, and continue without interrupting the operator per ticket. The operator receives all recorded deviations at the end and makes one informed reconciliation decision: accept the expansion, reconcile it, or instruct corrections.

The only per-ticket interruption is a truly fundamental issue. The operator's test for fundamental is whether the ticket is doing a fundamentally different thing from the spirit of the ticket. Even ten tickets each doing a little out-of-scope work should not cause ten interruptions; they accumulate into one end-of-effort decision.

### Q3, verification and repair boundary

The operator accepted automatic recovery within the existing ladder and time budget: feed verifier findings back to the tdd worker, refresh stale ticket branches from the effort branch before verification and landing, and use a bounded repairer for mechanical failures and landing conflicts with a `repair` journal row.

The repairer must not change another ticket's contract. If a repair or a ticket would require that, record it as a deviation and carry it forward instead, expanding the deviation concept to cover specification and scope deviations as well as architecture deviations. Only a fundamental divergence from the spirit of the ticket is escalated.

### Q4, review ticket budget

Fix the semantics and keep the default budget at 5. A spent budget must not block acceptance when triage proposes no new tickets, and the budget counts only tickets a review round would actually create.

### Q5, repository command configuration

Add a committed `.pi/settings.json` with this repository's `taskWorkflow.commands` configuration, because this repository is worked on by the same loop. Do not add a default command configuration for other repositories in the package.

### Important alternatives considered

- Keeping the architecture scope stop for every API-surface change: rejected because it caused repeated operator interruptions for benign contract drift.
- Allowing the repairer to rewrite other tickets' contracts: rejected; deviations should be recorded and carried forward, not silently rewritten.
- Raising the default review budget now: rejected; fix the stop semantics first and keep 5 as the safety cap.
- Keeping command configuration local and operator-owned: rejected for this repository because the unattended premise requires the repository's own loop to run here.

### Constraints and rationale

- The loop must not interrupt for benign architecture, specification, or scope deviations; it must record them and inform later tickets.
- Genuine fundamental divergence from the spirit of the ticket remains an escalation to the operator.
- Operator-only approval, changesets, archive, and landing remain the final handback.
- Repairs stay within the existing escalation ladder and time budget and leave a journal record.

### Newly discovered work and open design questions for the next planning pass

- How deviations are stored, propagated to later tickets, and presented to the operator in one end-of-effort reconciliation view.
- How the loop distinguishes a fundamental divergence from a tolerable deviation, and which agent makes that call.
- The bounded repairer design, its guardrail, the `repair` journal row, and specification-deviation handling.
- Ticket branch refresh mechanics before verify and landing.
- The exact project command configuration for `.pi/settings.json` and how it interacts with the local settings needed for loop budget.
