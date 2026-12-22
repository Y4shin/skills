---
type: ticket
subtype: feature
title: The /wayfinder command
status: deprecated
workflow_state: done
blocked_by:
- prompt-layers
- wayfinder-reconcile-resource
- main-thread-prompt-builder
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

## Implementation notes

Reviewed against the updated architecture after the first scope stop. Settled and blessed: `src/loop/wayfinder-command.ts` exports `registerWayfinderCommand`, `createWayfinderCommandHandler`, `parseWayfinderArgs`, `wayfinderResourcePath`, `wayfinderChildRequest`, the settled constants and types, and `src/pi.ts` registers it beside `/effort-loop`; `PHASE_INSTRUCTIONS` gains the `wayfinder` entry used by the background children's `subagentPrompt` fallback; background children run as pi-subagents' `worker` agent with `skill: research|prototype`, a 30-minute default timeout and no `effort` field (no journal row), so `taskWorkflow.models.worker` sets their model; the handler runs the whole pass in one invocation, including the live-session cross-turn `agent_end` wait until a grilling task is done or blocked; the no-op is "no task not done, `ready_for_spec: true`, empty argument"; child results write notes, the map `Decisions so far` line and `tw_mark_done` in that order; state stays in memory with no journal.

Two fixes on the next chain run. First, the six warning-level refusal notifications (missing effort, unresolved effort, archived effort, no map, missing message seam, failed phase open) must route through `warn` from `src/warning.ts` using `WayfinderCommandDeps`' `live`, `notify` and `sendMessage` seams, so a live session notifies at warning level and sends a triggered-turn message through `pi.sendMessage`, while no-op and the pass summary stay info notifications; update the tests in `tests/wayfinder-command.test.ts` that currently assert the direct warning-level notify. Second, the pass path must notify its one-line `result.text` summary at info level (`deps.notify?.(result.text, "info")`) before returning, matching `/effort-loop`'s accepted report, and a test must assert it. The ticket 15 forward note is settled in architecture contract 15: the in-process `tw_open` from `/wayfinder` is a command-route open and writes no deprecation feedback row.

`/wayfinder` landed as `src/loop/wayfinder-command.ts` and registers in `src/pi.ts` beside `/effort-loop`: one invocation parses `<effort> [argument]`, refuses six paths through `warn`, opens the wayfinder phase through in-process `tw_open`, dispatches every ready research/prototype task as a parallel `worker` child with `skill: research|prototype` and no `effort` field, runs at most one grilling (else manual) foreground task on the main thread, applies each child result in order notes (`tw_write_task_note`), `Decisions so far` line (`tw_write_section`), `tw_mark_done`, then always injects the reconcile resource and notifies its one-line summary at info level.
The no-op check runs before the missing-message-seam refusal and the phase open, so a fully planned map with no argument answers `no-op` with an info notification and needs no session seams; any argument feeds the reconcile path as the operator's input, and the command itself never sets or clears `ready_for_spec`.
An already-open wayfinder phase (a duplicate refusal equal to `duplicateReason("wayfinder")`) counts as success and the phase stays open after the pass; the in-process `tw_open` ctx carries no `ui`, `hasUI` or `executeTool`, which keeps the deprecation question, the feedback row and the telemetry skill-context row off a command-originated open.
State is in memory only: `wayfinderChildRequest` omits `effort`, so `dispatchStep` writes no journal row and no `.work/` directory appears; child write-backs run sequentially and re-read the map section per child, and the handler calls `resetDelegationNodeIds()` at invocation start, sharing the module-global attempt counter with `/effort-loop`.
`PHASE_INSTRUCTIONS` gained the `wayfinder` entry the children's `subagentPrompt` fallback renders, and `docs/testing.md` records the handler-over-stub-session test pattern, the corrected phase-instruction and main-thread role lists, and the no-journal consequence of omitting `effort` from a dispatch request.
