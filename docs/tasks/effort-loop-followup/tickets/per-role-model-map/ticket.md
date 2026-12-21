---
type: ticket
subtype: feature
title: Apply the per-role model map to the loop's dispatches
status: stable
workflow_state: ready
blocked_by: [settings-map-and-delegation-passthrough]
size: m
---

## What to build

`taskWorkflow.models` (a role name to a model id string) is applied as the
`model` on the sub-agent request for the twelve roles the loop dispatches, keyed
by the agent names the dispatch already uses. A role with no entry resolves as
it does today (the operator's per-agent override if set, otherwise the model in
use); an entry wins for the role it names. No default models ship. The key is
read through the shared settings reader, so a project entry also works and wins
over global. Skill-facing agents keep using the operator's per-agent overrides.

## Acceptance criteria

- [ ] A configured role's dispatch carries its model on the request.
- [ ] A role with no entry dispatches exactly as today.
- [ ] A map entry wins over the operator's per-agent override for that role.
- [ ] A project settings entry wins over a global one.
- [ ] The key is read through the shared settings map reader with no new reader.
- [ ] No default model ids ship with the package.

## Blocked by

- `settings-map-and-delegation-passthrough`
