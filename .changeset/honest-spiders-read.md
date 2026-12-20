---
"@y4shin/pi-task-workflow": minor
---

The review writer accepts an `accepted_for_archival` marker on the finalize pass only and writes it to the review artifact's frontmatter, where it persists across a rewrite that omits it and is cleared by `false`; supplying it on the advisory end-of-effort pass is refused.
