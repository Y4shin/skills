---
type: ticket
subtype: feature
title: Apply the per-role model map to the loop's dispatches
status: deprecated
workflow_state: done
blocked_by:
- settings-map-and-delegation-passthrough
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

## Implementation notes

`taskWorkflow.models` lands as the per-role model map: `roleModelFor(cwd, role, deps)` in `src/loop/delegation.ts` reads it through `readSettingsMap`, and `dispatchStep` applies it as `composed.model ?? roleModelFor(deps.cwd, composed.agent, deps.settingsDeps ?? {})`, keyed by the agent preset name the dispatch already uses, so all twelve loop roles get the map with no per-caller wiring and an unconfigured role leaves `model` off the wire. An explicit `model` on the composed request would win over the map entry (no composer sets one today). `settingsDeps?: ReadGateConfigDeps` is now on `DelegateDeps`, `EffortPassDeps` and `LevelReconcileDeps` and threaded from the drive, closing the last two dispatch sites that read the machine's real settings. `roleModelFor` drops the reader's diagnostics for the `models` key, so a malformed entry dispatches as today with nothing shown to the operator: ticket 16's settings documentation must not promise a warning unless a surface is added. No default model ids ship, and a test walks every `agents/*.md` preset for a `model:` frontmatter line, so a new preset must not carry one.
