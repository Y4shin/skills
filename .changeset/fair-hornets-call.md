---
"@y4shin/pi-task-workflow": minor
---

A repository declares its checks under `taskWorkflow.commands` and the loop runs them as a hard gate before any review, handing the gate record to the reviewers; a repository with no command config stops at the gate and names the recommended commands.
