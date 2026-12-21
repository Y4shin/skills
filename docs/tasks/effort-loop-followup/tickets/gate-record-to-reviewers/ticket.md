---
type: ticket
subtype: feature
title: Gate results advertised to the reviewing agents
status: stable
workflow_state: ready
blocked_by: [command-gate]
size: s
---

## What to build

The gate's record (each declared command's name, exit status and output, the
short output inline and a long output as its first lines plus the written file's
path) is carried into the brief of every agent the chain dispatches after the
gate that reviews the ticket: the verifier, the deviation report where it runs,
the landing step, and the effort reviewers. The brief says in one line that the
commands ran and their statuses, so the agent knows not to re-run them, and
offers the output or its path. The record sits in the task layer, never in the
effort or the phase-and-role layer.

## Acceptance criteria

- [ ] Every post-gate reviewing step's brief carries the gate line and the per-command details.
- [ ] The brief advertises that the commands already ran, so an agent has no reason to re-run them.
- [ ] The output is readable from the brief (inline when short, by path when long).
- [ ] No gate value appears in the effort or phase-and-role layer of the prompt.

## Blocked by

- `command-gate`
