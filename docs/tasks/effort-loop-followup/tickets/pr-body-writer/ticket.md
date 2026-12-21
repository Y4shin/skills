---
type: ticket
subtype: feature
title: Pull request body writer agent
status: stable
workflow_state: ready
blocked_by: [settings-map-and-delegation-passthrough, prompt-layers, provider-aware-landing]
size: m
---

## What to build

A new loop agent `loop-pr-writer` the landing tool dispatches with the `pr`
skill attached through the request's `skill` field, given the effort branch's
diff against the trunk and the changeset entries the close wrote. It returns a
title and a body. The landing writes them to `pr-body.md` under the archived
effort's `.work/` directory and passes them to `gh pr create`; a rerun reuses
the written file. When the dispatch fails, the landing falls back to a short
body composed in code from the effort title and the landed ticket list.

## Acceptance criteria

- [ ] The agent preset exists, carries its output schema (title and body), and is dispatched with the `pr` skill attached.
- [ ] Its request carries the effort branch's diff against the trunk and the changeset entries.
- [ ] The landing writes `pr-body.md` under the archived effort's `.work/` and passes the title and the file to `gh pr create`.
- [ ] A rerun reuses the written body file.
- [ ] A failed dispatch falls back to a short body made from the effort title and the landed ticket list.

## Blocked by

- `settings-map-and-delegation-passthrough`
- `prompt-layers`
- `provider-aware-landing`
