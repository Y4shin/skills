---
"@y4shin/pi-task-workflow": minor
---

Refresh and landing conflicts route through the bounded repairer: accepted paths are committed, multi-commit rebase conflicts are repaired round by round with a non-interactive `git rebase --continue`, a repaired landing conflict is committed as the ticket's landing and does not re-enter implementation, and an exhausted or unrepairable conflict aborts cleanly and climbs.
