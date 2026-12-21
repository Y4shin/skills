---
type: ticket
subtype: feature
title: Escalation ladder for stuck tickets
status: stable
workflow_state: ready
blocked_by: [prompt-layers, run-journal-and-spend-rows]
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
