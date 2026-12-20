---
type: task
subtype: prototype
title: Can a Pi slash command registered by this package's extension dispatch sub-agents from code, loop on their structured results, then hand back to the main-thread agent with tools enabled?
status: deprecated
workflow_state: done
blocked_by:
- non-negotiables
---

# Prototype: the slash command can drive the loop

## The question

Can this package's extension register a Pi slash command whose handler is
code that:

1. reads state from the artifact tree;
2. dispatches a sub-agent with structured input and receives its structured
   output back in the handler's own code, without a model turn in between;
3. dispatches again from code after reading that output, loop after loop;
4. then returns control to the main-thread agent of the same Pi session with a
   summary, and with named tools enabled for that agent (the close tools:
   changesets, archive, landing)?

The loop needs all four. If any one of them is not possible, the loop's shape
changes before any other decision is taken.

## Alternatives worth comparing

- **Extension command with in-handler dispatch.** A custom command whose
  handler calls the subagent dispatch API directly and awaits results.
- **Command that opens a phase first.** The handler opens the loop's own phase
  through the existing opener machinery and dispatches from there.
- **Workflow script invoked by the command.** The command launches one
  pre-canned workflow script that runs the whole loop as script steps.

The comparison is about which one keeps the orchestrator's tokens at zero
between dispatches, keeps state in the tree, and can hand back to the main
thread with tools enabled.

## The smallest artifact that answers it

A throwaway extension loaded with `pi -e` (never into `~/.pi/agent/**`), run in
a scratch git repository, registering one probe command. It dispatches one
sub-agent that returns a structured value, prints or records what the handler
received, dispatches a second one built from the first result, then sends a
message into the main-thread conversation and enables one named tool. The
handler keeps enough of a note on disk that a second invocation resumes.

## Who reacts

The operator, on whether the observed control flow is the one the loop needs:
no model turn between dispatches, structured results in code, one summary at
the end, the close tools available after it.

## What the answer unblocks

- The loop's sub-agent contract: which steps exist, their structured inputs
  and outputs, how the code composes them (currently in the map's Fog).
- Whether the loop keeps the phase opener toolset or the command's code grants
  tools itself (also in the Fog).

## Out of scope

Production code. This is a throwaway probe; the real loop is a later effort
ticket.

## Notes

## Answer: yes, all four steps work

The answer is evidence-backed: a throwaway extension loaded with `pi -e` ran
a probe command in a scratch repository, and the command's own code looped on
two structured sub-agent results and then handed control to the main-thread
agent, which used the newly enabled tool.

### Where the evidence lives

- Probe extension: `prototypes/effort-loop-probe/loop-probe.ts` in this
  repository (throwaway, uncommitted).
- Scratch run directory: `/tmp/loop-probe-scratch3`, with `probe-log.txt` and
  `probe-state.json` written by the handler itself.
- Driver: `/tmp/rpc-probe.mjs`, a throwaway RPC client that sends the typed
  command as a prompt and records the session events.

### What was observed

- Run as `pi -e loop-probe.ts -p "/loop-probe"` from a scratch directory, the
  command handler ran and both structured delegations came back `completed`
  with schema-validated values (`{"word":"alpha"}`, then `{"word":"ALPHA"}`
  composed from the first by the handler's own code). No model turn ran
  between the two dispatches.
- `pi.setActiveTools` added a tool the probe registered with
  `defaultActive: false` (`probe_close_tool`), and `pi.getActiveTools()`
  listed it afterwards.
- In print mode (`-p`, `--mode json`) the process ended after the command:
  `pi.sendMessage(..., { triggerTurn: true })` did not start a main-thread
  turn. In RPC mode (the same path an operator typing the command in the TUI
  session takes) it did: the session streamed `agent_start` through
  `agent_settled`, and the main-thread agent called `probe_close_tool` and
  received its text. One `agent_start`, two `turn_start`, one tool execution;
  the two child delegations left no entries in the session transcript.
- Structured delegation is served over `pi.events` on
  `prompt-template:subagent:request` / `:response`, declared in
  `pi-subagents/delegation` (installed 0.89.1). It is foreground-only, one
  leaf agent per request, 64 KiB schema cap, 1 MiB value cap, and it needs an
  active extension context (it worked both in print and RPC mode).
- This package's own `tw_*` tools are registered the same way the probe tool
  was (`defaultActive: false`, activated through `pi.setActiveTools` in
  `src/pi.ts`), so a command's code can activate a close tool directly, the
  way `tw_open` does today.

### Chosen direction

Alternative (a): the extension registers the command; the handler's own code
reads the artifact tree, emits structured delegation requests, awaits the
responses, composes the next request, then calls `pi.setActiveTools` with the
close tools and `pi.sendMessage(..., { triggerTurn: true })` with the summary.
Rejected: opening a phase first (the command activates its own tools, no
opener needed), and a workflow script (it runs as one dispatched unit, so the
code would not own the loop's state decisions).

### Consequences for dependent tasks

- The loop's sub-agent contract now has a concrete shape to design against:
  `SubagentDelegationRequest` with `result: { kind: "structured", schema }`.
- Handing back to the main-thread agent works with `triggerTurn: true`, and
  only in a live session; a print-mode run has no main-thread turn to return
  to.
- Activating close tools by code bypasses the opener's conflict checks. The
  loop's contract must say who owns tool activation after the loop returns.

### Observed limits worth a design line

- Delegation is foreground and one leaf per request, so any parallelism inside
  the loop is the loop's own to schedule, one request per node id.
- `duplicate_node` is refused per `(ownerRunId, nodeId)`, so the loop's node
  ids must be unique per dispatch (ticket slug plus step is the obvious key).
- One `agent_start` in the session stream means the loop's dispatches must not
  leak into the main transcript; the probe confirmed they do not.
