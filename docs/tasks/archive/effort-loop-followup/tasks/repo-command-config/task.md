---
type: task
subtype: grilling
title: Settle the repository command config and the failure semantics of the gate
status: deprecated
workflow_state: done
blocked_by:
- gate-seam-research
---

## The decision to settle

What a repository commits to declare its commands, and what happens when one
fails.

## Parent decisions

Settled by `non-negotiables`: every piece is opt-in, so a repository with no
config behaves as today, and no migration of a repository that already keeps a
config of its own.

## What the answer rests on

`gate-seam-research` reports where the gate sits in the chain and close-out and
which LM steps a failure can skip.

## Choices to put to the operator

- The file location and name: the project settings file `taskWorkflow.commands`
  or a file the repository commits at a fixed path (for example
  `task-workflow.json`).
- The schema: a map from a name to a command line, or an ordered list, and
  whether a small fixed set of names is reserved (test, lint, typecheck, format).
- Whether the config carries metadata beyond command lines: a setup command,
  per-command timeouts, a working directory, an environment.
- What happens when a named command is absent from the config, and when no
  config exists at all.
- Which commands gate the implementation step and which gate the close-out, and
  whether the close-out's existing CI gate reads the same config.
- What a failing command returns to: the implementation step within the same
  attempt, the next ladder rung, or the operator.
- What the report and the live line show when a command fails.

## Recommended starting answer

One key in the repository's committed project settings, `taskWorkflow.commands`
as a map from a name to a command line, with the names `test`, `lint`,
`typecheck`, and `format` given meaning and any other name run in insertion
order. A failing command returns the ticket to implementation within the same
attempt with the command's output as the brief, before any verifier or reviewer
is dispatched, and the close-out's CI gate reads the same key.

## What the answer may create

The fog line about whether a broken gate command feeds the escalation ladder's
diagnosis, and whether this repository ships a config as the first user.

## Notes

## Round 1 and 2, the answers in the operator's terms

**Where the config lives (Q1).** In the repository's committed project
settings, `taskWorkflow.commands`. The operator added a boundary: per-project
things live there, per-user things do not. Model choice is per-user and belongs
in the global settings, never in this project config.

**The schema (Q2).** A map from a name to a command line, run in the JSON key
order of the file. No reserved names that change the ordering. The four names
`typecheck`, `lint`, `test` and `format` keep a warning meaning only: when one
of them is not configured, the gate result carries a warning that the checks
may be incomplete, and assigning `null` to that key silences it explicitly.

Ordering check, run directly in the repository with Node: `JSON.parse`
preserves the file's key order for ordinary names, and pulls integer-like keys
to the front in numeric order. The repository reads its settings through
`JSON.parse` in `src/core/repo-gate.ts`, so file order is a reliable run order
as long as a name is not integer-like; such a name must be diagnosed.

**Metadata (Q3).** Command lines plus an optional per-command timeout. No setup
command and no environment block; environment plumbing is the repository's own
tooling's job, for example a command that calls a task file target.

**Absent config (Q4).** A completely absent config is an error. The model tells
the operator that the commands need setting up and recommends commands.

**What a failing command returns to (Q5).** Any gate failure simply passes back
to implementation, every time. There is no per-rung counter and no other
mechanic; the ladder climbs only when the wall-clock budget is exhausted by the
time spent going back and forth between implementation and the gate. Output
handling: a short output rides in the brief text; a longer output gives the
first few lines plus a pointer to a file the gate wrote to a temporary
directory, which the model can read.

**The close-out gate (Q6).** It reads the new config when it exists and falls
back to today's heuristic when it does not.

## Consequences and tensions

- Q4 conflicts with the map's non-negotiable fact that a repository which
  configures nothing behaves as today. The operator's answer makes an absent
  config a stop that asks for setup, so that fact needs amending.
- Q5 means the chain tracks remaining wall-clock budget across the
  implementation and gate loop, giving each implementation dispatch the
  remaining budget.
- Q2 needs a diagnostic for integer-like command names.
- Q2's four special names are reserved for a warning only, not for ordering.
