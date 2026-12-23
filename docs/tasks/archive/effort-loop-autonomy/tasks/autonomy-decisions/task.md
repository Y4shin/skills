---
type: task
subtype: grilling
title: Settle the deviation and repair designs with the operator
status: deprecated
workflow_state: done
blocked_by:
- deviation-flow
- repair-flow
- command-config
---

Decision to settle: the remaining operator-facing choices from the deviation flow, repair flow, and command configuration research: the deviation record and end-of-effort reconciliation view, the fundamental-without-certain-remedy escalation boundary, the repairer guardrail and journal row, branch refresh mechanics, and the committed command configuration.

Known choices: the non-negotiables task `non-negotiables` fixed the success test and policies; the three research tasks provide evidence and recommended designs.

Recommended answer: adopt the researched designs unless the operator chooses otherwise. Downstream work: the specification and implementation tickets after the map is ready.

## Notes

## Grilling round 2 answers and final design decisions

### Deviation record and end view (Q1)

Accepted as recommended: keep the per-ticket deviation report as committed evidence and add a structured `deviation` journal row ledger; render one deviations section in the report, hand-back, and finalize review body; run the deviation step for bug tickets as well as features; extend the reconciler to correct `spec.md` through `tw_write_spec` as well as `architecture.md`. No new artifact writer.

### Fundamental escalation and feasibility (Q2)

The reviewing agent returns the feasibility judgment with a justification. A current implementation that contradicts the spirit or mission is not alone an escalation trigger. The test is whether fulfilling the spirit requires touching a considerable amount of already-written code beyond what the architecture intended, or nearly completely reworking a module that was initially out of scope. Bounded reworks of other parts without behaviour change, such as adding methods to exported APIs, are acceptable without operator escalation. A wrong or missed implementation point that can be fixed with guidance inside roughly the architecture scope returns to the implementation agent.

When the reviewing agent cannot justify a feasible fix, or when the fix requires heavy rework of existing or out-of-scope modules, the loop climbs the existing escalation ladder with the recorded deviation and the agent's feasibility justification as failure evidence, so diagnostic and split remain available and the operator sees the deviation at escalation. A clear divergence with a certain in-scope fix goes back to the implementation agent rather than the operator.

Automated recovery on a rung shares one bounded allowance across verifier feedback, deviation send-back, and repair (recommended cap 2 per rung, reset on the next rung), with the rung's remaining wall-clock budget as the hard bound.

### Branch refresh, landing, and repairer (Q3)

No merge commits in shared history. Ticket branches are refreshed by rebasing onto the current effort branch when stale, before verification and landing. In the normal sequential case no rebase is needed. Landing applies the ticket diff as one squash commit with a semantic message on the effort branch, so no merge commit and no WIP commit noise reaches the effort branch. The private refresh merge option was rejected after discussion. The final effort landing into main keeps the profile's existing merge mode (one merge commit per effort) unless later decided otherwise.

The rest of Q3 stands: explicit landing conflict evidence, bounded repairer with the `repair` journal row, conflict resolution followed by re-running the gate and verification, ticket branch deleted only on success, closeout CI fix-forward reusing the repair row writer, and repair counts rendered in the report.

### Command configuration and formatter (Q4)

Commit `.pi/settings.json` with `typecheck`, `typecheck:tests`, `test` with a 600 second timeout, `lint: null`, and a `format` entry that runs a non-mutating format check. Remove the `.pi/` line from `.git/info/exclude` and drop the personal `ticketBudget: 8` in favor of the default 5.

Add Prettier with standard configuration, not tuned to the existing files. Make adding Prettier, reformatting the repository code and configuration files once, and adding the format check the very first implementation ticket so all later work starts from the formatted baseline. Markdown stays out of the formatting scope unless the operator asks otherwise. No linter.

### Alternatives and trade-offs

- Never escalating spirit divergences was rejected because heavy rework of out-of-scope modules must reach the operator.
- Escalating every spirit divergence was rejected because a missed implementation point with a feasible bounded fix should just return to implementation.
- Merge commits on ticket landing were rejected for history clutter; plain rebase and fast-forward would carry WIP commits, so squash landing was chosen.
- Tuning Prettier to the current code was rejected in favor of industry-standard style and one upfront formatting commit.
- Adding a linter now was rejected because it would change too much at once.

### Open questions and downstream consequences

- The specification must order the Prettier configuration and repo-wide format as the first implementation ticket.
- The specification must settle the exact Prettier version and ignore file for Markdown and generated artifacts.
- The specification must define the structured feasibility fields on the deviation/review envelope and the shared per-rung recovery allowance.
- The repairer, branch refresh, and deviation ledger changes touch the chain, steps, journal, landing contract, closeout, report, hand-back, agents, and their pinned tests as recorded in the research task notes.

## Grilling round 1 answers

### Q1, deviation record and view

Accepted as recommended: keep the per-ticket deviation report as committed evidence and add a structured `deviation` journal row ledger; render one deviations section in the report, hand-back, and finalize review body; run the deviation step for bug tickets as well as features; extend the reconciler to correct `spec.md` through `tw_write_spec` as well as `architecture.md`. No new artifact writer.

### Q2, fundamental escalation and feasibility

Refined by the operator. A current implementation that contradicts the spirit or mission of the ticket or effort is not by itself a reason to escalate. The agent must distinguish the current implementation from where it could go without too much effort.

The reviewing agent (the deviation reporter, or the verifier when a refusal raises the issue) must judge whether a reasonable fix exists and justify its feasibility. If it cannot justify a feasible fix, it escalates.

The test is whether fulfilling the spirit of the ticket or effort requires touching a considerable amount of already-written code, more than the architecture intended, or nearly completely reworking a module that was initially out of scope. Bounded reworks of other parts of the code are acceptable without operator escalation when their behaviour does not really change, for example adding methods to exported APIs. Large architectural reworks or near-complete reworks of an out-of-scope module are not acceptable silently and the operator should know, because they are harder to reconcile at the end.

A wrong or missed implementation point that can be fixed with further guidance inside roughly the architecture scope goes back to the implementation agent, not to the operator.

### Q3, branch refresh and repairer mechanics

The operator accepted the repairer, landing-conflict handling, closeout repair-row reuse, and report visibility, but rejected merge-commit clutter in shared Git history. The operator dislikes merge commits and prefers a squash merge or applying the diff with a semantically relevant commit message when the incoming source branch has limited changes.

Open follow-up: the exact ticket branch refresh and landing strategy, and whether the final effort landing into main also changes from the profile's merge flag.

### Q4, command configuration

Accepted the researched commands and removing the `.pi/` exclude line, with one addition: add a formatter, and leave `lint` as `null`. Adding a linter now is rejected because it would change too much at once.

Open follow-up: which formatter, how it is configured and rolled out, and whether the gate's `format` entry runs a non-mutating check command.
