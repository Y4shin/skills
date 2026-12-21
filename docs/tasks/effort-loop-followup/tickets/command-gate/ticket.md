---
type: ticket
subtype: feature
title: Mechanical command gate from the repository's command config
status: stable
workflow_state: ready
blocked_by: [settings-map-and-delegation-passthrough, prompt-layers]
size: l
---

## What to build

`taskWorkflow.commands` in the project settings (a name to a command line, with
an optional timeout) runs as a gate step in the per-ticket chain after the tdd
step and before the verify dispatch, in the file's key order. The names
`typecheck`, `lint`, `test` and `format` produce a one-line warning when
missing, shown to the operator and the implementation agent, and a `null` value
silences it.

A failing command passes back to implementation inside the rung's remaining
wall-clock budget, repeatedly, with the remaining budget handed to each
implementation dispatch; only a spent budget escalates. A short output rides in
the brief, a long output gives its first lines plus the path of a file the gate
wrote. A repository with no command config stops the loop at the gate with
recommended commands and no write of the config. The close-out CI gate reads the
config when it exists and falls back to today's single-command heuristic when it
does not. The gate runs through one command runner seam the chain gains.

## Acceptance criteria

- [ ] Declared commands run in file key order between the tdd step and the verify dispatch.
- [ ] A failing command skips verify and returns to implementation inside the remaining budget.
- [ ] A spent budget is the only thing that escalates from the gate.
- [ ] Short output rides in the brief; long output gives first lines plus the written file path.
- [ ] A missing conventional name warns and is silenced by `null`.
- [ ] An integer-like command name is diagnosed.
- [ ] No config stops the loop with recommended commands and writes nothing.
- [ ] The close-out gate reads the config when present and falls back to the heuristic when not.

## Blocked by

- `settings-map-and-delegation-passthrough`
- `prompt-layers`
