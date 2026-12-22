---
type: ticket
subtype: feature
title: Documentation sync for the new command, settings and question
status: deprecated
workflow_state: done
blocked_by:
- command-gate
- per-role-model-map
- wayfinder-slash-command
- deprecation-acknowledgement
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

## Implementation notes

Documentation sync landed: a new `docs/workflow-settings.md` page (listed in `package.json` `files` and README's "Where to read next") documents `taskWorkflow.commands` with the conventional names and their one-line warning, `taskWorkflow.models`, and the ladder settings nested under `taskWorkflow.loop.ladder` beside the ticket budget. `docs/engineering/wayfinder.md` now covers `/wayfinder <effort> [argument]`, the reconcile resource and the open-time acknowledgement, and the wayfinder, implement-ticket and finalize-effort skills and docs pages name their command and the yes/no question. `tests/wayfinder-command-docs-sync.test.ts` pins the four criteria over the prose, reading the fifteen role names from `LOOP_AGENTS` rather than a copied literal. A later pass naming the command everywhere must still sweep the remaining `/skill:wayfinder` next-step pointers in the intake, wayfinder and finalize-effort report resources and `src/loop/chain.ts`.
