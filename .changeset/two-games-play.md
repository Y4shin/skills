---
"@y4shin/pi-task-workflow": minor
---

Opening a deprecated skill (`implement-ticket`, `finalize-effort`, or `wayfinder`) through `tw_open` asks a once-per-session yes/no question and records the answer as a workflow-feedback row; an in-process command open skips the question.
