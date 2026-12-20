---
type: task
subtype: prototype
title: Can the loop's code orchestrate one sub-agent step at a time inside a ticket's chain, holding the chain position in memory and branching on each step's structured result?
status: deprecated
workflow_state: done
blocked_by:
- command-feasibility-prototype
---

# Prototype: the code orchestrates the individual sub-agents

## The question

The first prototype showed a command's code can dispatch a sub-agent and read
its structured result. This one asks the finer question: can the same code be
the orchestrator of the individual sub-agents a ticket's chain is made of,
step by step, with the chain position held in memory rather than in the
artifact tree?

Concretely:

1. Dispatch leaf agent A, read its structured result, keep it in memory.
2. Compose leaf agent B's structured input from A's result and dispatch B.
3. Branch or loop from code on B's result (a step that runs only when the
   previous result says it is needed).
4. Know from memory which step the chain is on, and show what happens when the
   command is invoked again: memory is gone, so the loop must re-derive its
   position from the tree.

## Alternatives worth comparing

- **In-memory chain position inside the command handler.** A module-level
  state object the handler steps through; the tree stays the durable record of
  what landed, memory holds only where inside the chain the run is.
- **Position written into a scratch file after every step.** Survives a crash
  but adds writes the tree does not need.
- **One workflow script per chain (the first prototype's shape).** The script
  owns the steps; the command's code only launches it. Rejected by the
  operator for the loop, because it puts the chain inside a dispatched unit
  instead of under the loop's own control.

## The smallest artifact that answers it

A throwaway extension registering a command that walks a three-step chain in
one handler: a writer agent creates a file and returns structured output, a
read-only agent verifies it and returns a structured verdict, and a fix step
runs only when the verdict says it is needed. The handler keeps the step and
the collected results in a module-level object, logs every step, and at the
end hands back to the main-thread agent as before. Invoke it twice in one
session to show the memory state on each invocation.

## Who reacts

The operator, on whether the granularity and the in-memory chain position are
what the loop needs, and what should happen on re-invocation.

## What the answer unblocks

`subagent-contract` (grilling): the step set and each step's structured input
and output, and how much of the chain position may live in memory.

## Out of scope

Production code, the real ticket chain's steps, and per-step tool policies.

## Notes

## Answer: yes, the code can orchestrate the individual sub-agents, with the position in memory

The probe walked a three-step chain inside one command handler, one leaf
sub-agent per step, and branched from code on a structured verdict.

### Where the evidence lives

- Probe extension: `prototypes/effort-loop-probe/chain-probe.ts` (throwaway,
  uncommitted).
- Scratch run directory: `/tmp/chain-probe-scratch`, with `chain-log.txt`.
- Driver: `/tmp/rpc-probe-twice.mjs`, which sends the command twice in one
  session.

### What was observed

- One handler dispatch to `worker` created `./chain.txt` and returned
  `{created: true, path: "chain.txt"}`. The probe then corrupted the file on
  purpose, so the verdict would come back false once.
- A dispatch to `scout` returned `{ok: false, content: "MISTAKE"}`. The
  handler's own code read the boolean, took the fix branch, dispatched
  `worker` to rewrite the file, then dispatched `scout` again for
  `{ok: true, content: "hello world"}`, and stopped. No agent decided the
  branch; the code did.
- The chain position (`run`, `step`, `rounds`, collected results) lived only in
  a module-level object in the extension. It was never written to the tree.
- The command was sent a second time in the same session. At entry the
  handler saw the first run's memory still there (same process), started a
  second run, and the same walk repeated. In a fresh process the memory is
  gone: the first run logged `prior-memory=null`.
- Each run handed back to the main-thread agent (`agent_settled` fired after
  each), and each dispatch's child left no entry in the session transcript.

### Chosen direction

Alternative (a): in-memory chain position inside the loop's code, with the
tree as the durable record of what landed. Rejected: writing the position to a
scratch file after every step (writes the tree does not need), and one
workflow script per chain (the code would not own the steps or the branch).

### Consequences for dependent tasks

- `subagent-contract` can assume the loop dispatches each chain step itself:
  it names the steps, the schema for each step's structured output, and the
  branch rules the code applies.
- Because memory is per process, a re-invocation after an interrupted run
  arrives with no chain position. The contract must say what the loop does
  then: most likely re-derive from the tree and re-run the unfinished step
  rather than trust memory.
- Memory surviving two invocations in one session means the loop needs an
  explicit reset rule per invocation (this probe simply started a new run and
  left the old object to be overwritten).

### Unresolved questions

- What the loop should do when a run is interrupted mid-chain: the probe did
  not simulate an interruption, only a fresh process.
- Whether a dispatched step can be cancelled from code mid-flight. The
  delegation contract exposes a cancel event; this probe did not exercise it.
