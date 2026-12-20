---
"@y4shin/pi-task-workflow": minor
---

`/effort-loop <effort>` is a new typed command registered by the package extension. Its code reads the artifact tree, works ready tickets through dispatched sub-agents one step at a time, closes each ticket mechanically, runs the whole-effort review and triage, and creates the tickets the review finds above a nitpick; it stops only before a follow-up effort, an archive, or a spent ticket budget (`taskWorkflow.loop.ticketBudget`, default 5). When the effort is accepted for archival it hands control back to the main-thread agent with a summary, a timeline entry, and the closing tools enabled.
