---
type: ticket
subtype: feature
title: Escalation ladder for stuck tickets
status: deprecated
workflow_state: done
blocked_by:
- prompt-layers
- run-journal-and-spend-rows
size: l
---

## What to build

The ladder replaces the failure toolbelt's retry. A run starts at rung 1 on the
size-derived wall-clock budget (s 15, m 30, l 45, xl 60 minutes); rung 2 is that
budget at 1.5 times; rung 3 dispatches a diagnostic agent whose three outcomes
are redeploy (one more run at 100 to 150 percent of the original budget, clamped
in code, with an automatic escalation if it fails), escalate (a high bar, one
instruction in its prompt), or split, which a separate split agent carries out
in place of the toolbelt's automatic split. A rung raises the wall-clock budget
only.

The ladder governs a failed implementation, deviation or landing step plus an
exhausted budget; a verifier refusal and a scope stop do not climb. A failing
gate command feeds the diagnostic agent's evidence. Light settings sit beside
the ticket budget with the values above as defaults and per-repository override.
Each attempt writes its journal `rung` rows (a start and an end row). The final
hand-back offers redeploy, split, or return to planning as a new planning task,
carries the attempt history, the last failure's output and the diagnostic
agent's proposal, leaves the ticket in progress, and stops the loop.

## Acceptance criteria

- [ ] Rung 1 uses the size budget, rung 2 uses 1.5 times it, and rung 3 dispatches the diagnostic agent.
- [ ] The diagnostic agent's redeploy outcome clamps its budget and escalates automatically on failure; escalate and split are the other two outcomes.
- [ ] The split is carried out by its own agent, and the toolbelt's automatic split is gone.
- [ ] A verifier refusal and a scope stop do not climb the ladder.
- [ ] An exhausted budget climbs it.
- [ ] Gate output reaches the diagnostic agent's evidence.
- [ ] The ladder settings read beside the ticket budget with the settled defaults.
- [ ] Each attempt writes its start and end `rung` rows to the journal.
- [ ] The final hand-back offers redeploy, split and return to planning, leaves the ticket in progress, and stops the loop.

## Blocked by

- `prompt-layers`
- `run-journal-and-spend-rows`

## Implementation notes

Reviewed against the updated architecture after the first scope stop: all reported deviations are blessed and recorded, so no code change is needed on the next run; keep the current implementation and tests, verify, and let the deviation step re-check against the updated architecture. Recorded: the ladder settings live nested at `taskWorkflow.loop.ladder.{rungTwoMultiplier, redeployMinPercent, redeployMaxPercent, sizeMinutes.{s,m,l,xl}}` via `readLadderSettings`/`LoopSettings.ladder` with `LADDER_SETTINGS_DEFAULTS` beside `LOOP_SETTINGS_DEFAULTS` and the non-object, non-positive/non-finite and min-greater-than-max diagnostics; the ladder module is `src/loop/ladder.ts` with its full export list; the redeploy run is rung 4 (`REDEPLOY_RUNG`) and `rungBudgetMs` answers the original budget for rung 1 and every rung past 2 and the multiplier for rung 2; start rows carry `budgetMs` and end rows carry `outcome`, `reason`, `step`, `detail`, `created`, `proposal` and `nextBudgetMs`; `ChainStepName` gains `diagnostic`, `ChainResult` gains `escalation`, `TicketChainInput.rung` is the starting rung, `ticketBudgetMs(size, settings?)` takes the ladder settings, `StepPointers` gains `attempts`, `last_failure` and `proposal`, and `steps.ts` exports the diagnostic and split schemas and composers; `splitSeedsFor`, `acceptanceCriteriaOf` and `RETRY_TIMEOUT_FACTOR` are removed; the loop now dispatches fifteen agents (`loop-diagnostic` and `loop-split` join `LOOP_AGENTS` and resolve through `roleModelFor`); a cancelled diagnostic or split dispatch returns a refused stop while any other failure settles into an escalation stop; and the final hand-back is the exported menu data plus `escalationLines` report text, with `handback.ts` untouched.

Landed the escalation ladder: rungs 1 and 2 run the size budget and 1.5x it, rung 3 dispatches `loop-diagnostic` with redeploy/escalate/split outcomes, and a redeploy runs rung 4 at a code-clamped 100 to 150 percent; verifier refusal and scope stop never climb, an exhausted budget does, and each attempt writes its journal `rung` start and end rows.
The load-bearing decision is the single climb boundary inside `runTicketChain`: verify, deviation and land receive the current rung's budget, `ChainResult.refs` is cleared per rung so attempt history lives only in the journal, and any diagnostic or split dispatch failure other than `cancelled` settles into an escalation stop with the redeploy/split/return-to-planning menu.
Next tickets: `runTicketChain` reads `taskWorkflow.loop.ladder` itself through `deps.settingsDeps`, `ladderAttempts` pairs rows by rung so a resumed rung leaves a `running` attempt (ticket 10 should expect it), and `tests/prompt-layers.test.ts`'s `COMPOSERS` list still omits `diagnosticRequest` and `splitRequest`.
Ticket 16 should document that a rung raises the budget of every dispatch in the attempt, and reconcile `docs/engineering/implement-ticket.md` and its `SKILL.md`, which still describe the removed failure toolbelt and automatic split.
