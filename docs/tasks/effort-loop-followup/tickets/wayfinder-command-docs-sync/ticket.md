---
type: ticket
subtype: feature
title: Documentation sync for the new command, settings and question
status: stable
workflow_state: ready
blocked_by: [command-gate, per-role-model-map, wayfinder-slash-command, deprecation-acknowledgement]
size: s
---

## What to build

The docs pages and skill reference match the shipped behaviour: the wayfinder
docs page describes the reconcile resource and the `/wayfinder` command, the
settings documentation names `taskWorkflow.commands` (with the conventional
names and their warning), `taskWorkflow.models` and the ladder's light settings
beside the ticket budget, and the affected skill prose names the command where
it now exists. Nothing in the pages describes a behaviour the code does not have.

## Acceptance criteria

- [ ] The wayfinder docs page covers the `/wayfinder` command and the reconcile resource.
- [ ] The settings documentation names both new keys, the conventional command names, and the ladder settings.
- [ ] The affected skills' prose and docs pages name the command and the acknowledgement.
- [ ] The docs structure tests pass with the new pages and references.

## Blocked by

- `command-gate`
- `per-role-model-map`
- `wayfinder-slash-command`
- `deprecation-acknowledgement`
