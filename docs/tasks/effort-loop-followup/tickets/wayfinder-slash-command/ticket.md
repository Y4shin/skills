---
type: ticket
subtype: feature
title: The /wayfinder command
status: stable
workflow_state: ready
blocked_by: [prompt-layers, wayfinder-reconcile-resource, main-thread-prompt-builder]
size: l
---

## What to build

A `/wayfinder <effort> [argument]` command registered by the extension. On
invocation it derives the open planning tasks from the tree and takes the ready
frontier. Every ready research and prototype task goes to a background child in
parallel; each child returns a structured result with its notes body and its
map write-back sentence and calls no workflow tool, while the command writes the
notes, writes the map statement and marks the task done. Exactly one
human-facing task runs on the main thread (a grilling or a manual task, a
grilling preferred when both are ready), with its context and matching resource
instruction injected through the main-thread prompt builder and the wayfinder
phase opened so the toolset is present.

After the foreground task and every child finish, the command injects the
reconcile resource and the model runs the reconciliation pass: it writes back
the foreground task, re-evaluates the map, resolves fog, promotes fog lines into
tasks, folds and records out of scope, and marks the map ready for the
specification when nothing remains. Every invocation ends there, with state in
memory only and no journal. A map already ready for the specification with
nothing open is a no-op naming the argument form, while any argument feeds the
reconciliation path as the operator's input.

## Acceptance criteria

- [ ] The command registers and takes an effort slug plus an optional argument.
- [ ] Ready research and prototype tasks run as parallel background children; the command is the single writer of notes, map statements and done-markings.
- [ ] At most one human-facing task (grilling or manual, grilling preferred) runs on the main thread per invocation, with its instruction resource injected.
- [ ] The wayfinder phase is opened for the model's write-back and the read-only wayfinder skill text is never injected.
- [ ] The reconciliation pass runs after the foreground task and every child, and every invocation ends there.
- [ ] A ready map with nothing open gives the no-op message; an argument runs reconcile with the text as operator input.
- [ ] Wayfinder keeps no journal and keeps no state between invocations.

## Blocked by

- `prompt-layers`
- `wayfinder-reconcile-resource`
- `main-thread-prompt-builder`
