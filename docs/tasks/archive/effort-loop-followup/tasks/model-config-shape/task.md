---
type: task
subtype: grilling
title: Settle the global settings keys that set the workflow's per-role models
status: deprecated
workflow_state: done
blocked_by: []
---

## The decision to settle

How the models the workflow's roles use collapse into one or two keys of the
global `~/.pi/agent/settings.json`, which roles are named, and what happens to
the per-agent overrides that exist today.

## Parent decisions

Settled by `non-negotiables`: every piece is opt-in, so a settings file with no
new key behaves as today.

## What exists today

`subagents.agentOverrides.<agent>.model` carries one entry per role in
`~/.pi/agent/settings.json`, 14 roles in all, each set to the same model today.
The workflow reads the settings seam at `taskWorkflow` (`src/core/repo-gate.ts`,
`src/core/git-profile.ts`).

## Choices to put to the operator

- One key holding a role-to-model map, or one default plus a tier map (for
  example a cheap tier and an expensive tier) with roles assigned to tiers.
- Whether the workflow ships its own default models, and whether an operator
  key overrides them wholesale or per role.
- Whether the existing `subagents.agentOverrides` entries are read as a fallback
  and whether they win or lose against the new key.
- Which roles are named at all: the loop's sub-agent roles, the delegates the
  skills dispatch (research, prototype), or every role in the installed set.
- Where the key lives: the `taskWorkflow` block or the `subagents` block.

## Recommended starting answer

One `taskWorkflow.models` key as a role-to-model map, read by the workflow's
dispatch seam and applied as the child's model, with the workflow's own shipped
defaults for any role the operator leaves out, and the existing per-agent
overrides still respected for roles the map does not name.

## What the answer may create

The warm-cache prompt layout shares the same dispatch seam, and the spend record
keys its per-role totals by these role names.

## Notes

## Round 1, the answers in the operator's terms

**Shape (Q1).** One `taskWorkflow.models` key: a map from a role name to a
model id. It is the same shape as `taskWorkflow.commands`, so the two settings
seams share one shape (this settles the open fog line that asked).

**Which roles (Q2).** The workflow's roles: the twelve agents the loop
dispatches itself (`loop-tdd-worker`, `loop-slice-verifier`,
`loop-deviation-reporter`, `loop-land-worker`, `loop-ci-fixer`,
`loop-harvest-worker`, `loop-architecture-reconciler`, `loop-advisory-reviewer`,
`loop-coherence-refactorer`, `loop-test-runner`, `loop-effort-reviewer`,
`loop-triage`), and the skill-facing agents (research, prototype, scout,
reviewer, tdd-worker and the rest).

**Defaults and precedence (Q3).** No shipped default models. A role the map
does not name falls back to what resolves it today: the `agentOverrides` entry
if set, otherwise the model currently in use. An entry in the map wins for the
role it names.

**Project settings (Q4).** Read through the same settings seam the commands
seam uses, so a project settings entry would also set the model (project beats
global). The operator's view is that per-user model choice belongs in the global
settings file and a committed project entry would be a mistake, but the blast
radius does not warrant a guard or a warning; no special handling.

## Round 2, how skill-dispatched roles get their model

The workflow can pass a model only on dispatches it makes itself: the loop's
twelve roles go out as a sub-agent request that already accepts a `model` field.
Skill-facing agents are dispatched by the main-thread model through the
sub-agent tool, so the workflow is not in that path, and pi-subagents exposes no
runtime way to set a role's model.

**The answer (Q5).** The map names the workflow's roles and the workflow
applies it to every dispatch it makes itself (the loop's twelve). For the
skill-dispatched roles the model keeps coming from
`subagents.agentOverrides.<name>.model`, which the operator already uses for all
fourteen entries and which sits in the same global settings file. One file, two
keys, and no mechanism that cannot work; the alternative (telling skills'
dispatch instructions to pass the map value on the sub-agent call) depends on
the model remembering to do it.

**The value (Q4).** An entry is the model id string alone, no thinking level.

## The settled decision

- `taskWorkflow.models` in the settings read through the existing seam: a map
  from role name to model id string, same shape as `taskWorkflow.commands`.
- The workflow applies it on request-level `model` for the twelve roles the loop
  dispatches; skill-dispatched agents keep `subagents.agentOverrides.<name>.model`.
- No shipped defaults; a missing entry means today's resolution (overrides, else
  the current model); a map entry wins for the role it names.
- Read the same way as commands, project settings included and winning over
  global, with no guard. Per-user model choice belongs in the global file.
- No thinking level in the value.
- Downstream: the spend record keys its per-role totals by these role names and
  shares this dispatch seam with the warm-cache prompt layout.
