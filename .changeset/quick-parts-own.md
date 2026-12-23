---
"@y4shin/pi-task-workflow": minor
---

Ticket landing is one semantic squash commit on the effort branch (`ticket(<slug>): <title>`), a stale ticket branch is rebased from the local effort branch without fetching and re-gated after a clean rebase, and the ticket branch is deleted only after the squash commit succeeds.
