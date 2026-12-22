---
"@y4shin/pi-task-workflow": minor
---

A ticket that outruns the size-based budget now climbs a four-rung escalation ladder: retry, diagnostic, split, and a clamped redeploy, ending at the operator with a three-item menu; the rung budgets and bounds are configured under `taskWorkflow.loop.ladder` and each attempt's history is kept in the run journal.
