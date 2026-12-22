---
"@y4shin/pi-task-workflow": minor
---

`tw_land_effort` performs the effort close's landing per the git profile: in `handoff` mode it pushes the effort branch and, on a `github.com` origin with an authenticated `gh`, prepares the pull request with the new `loop-pr-writer` agent (`pr-body.md`, `pr-title.txt` and `pr-diff.patch` under `.work/`) and opens it with `gh pr create`, falling back to a short body when the writer cannot run; approval and merge stay with the operator.
