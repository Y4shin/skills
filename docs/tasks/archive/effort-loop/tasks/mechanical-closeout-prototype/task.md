---
type: task
subtype: prototype
title: Can the loop's own code close out a mock ticket end to end with the named writers, local git tags, and no tw_* tools in any child?
status: deprecated
workflow_state: done
blocked_by:
- granular-dispatch-prototype
---

# Prototype: the mechanical close-out on a mock ticket

## The question

The contract says the loop's code, not the dispatched children, performs the
close-out: it calls the named writers, marks the ticket done, commits, and
keeps the local tags. This prototype asks whether that actually works on a
mock ticket before the contract relies on it: does every record that needs
writing get written, with no `tw_*` tool held by any child agent?

Concretely, from a command handler with no model turn in between:

1. Dispatch one child agent with no `tw_*` tools at all; it makes a small
   change in a scratch repository and returns a structured result.
2. From the handler's code, perform the close-out: write the changelog entry
   through the named writer, mark the ticket done, write the ticket note,
   clear the state pointer, commit everything, and create the local-only
   ticket tags.
3. Confirm the tree ends consistent and the remote has none of the tags.

## Alternatives worth comparing

- **Loop code calls the package's named writers directly** (the in-process
  function or core module behind each `tw_*` tool).
- **Loop code writes the artifacts itself** (plain file writes), bypassing the
  named writers.
- **A child holds the `tw_*` tools** (the approach the contract rejected).

## The smallest artifact that answers it

A throwaway extension whose command loads the package's writer code against a
scripted fixture effort in a scratch git repository with one ready ticket,
runs a `worker` child (its allowlist has no `tw_*` tools) to make a one-line
change, then performs every close-out write from the handler. The probe logs
each writer's answer and the resulting git state (commits, tags, remote tags).

## Who reacts

The operator, on whether the close-out is as mechanical as the contract
assumes, and on anything the run shows cannot be written that way.

## What the answer unblocks

`subagent-contract` relies on the writer boundary and the mechanical
close-out; a failure here changes the contract before the spec is written.

## Out of scope

The real ticket chain, the real review, and the loop's full state machine. One
mock ticket, closed out once.

## Notes

## Answer: yes, the loop's code can close out a mock ticket end to end

A throwaway command drove the whole flow in one handler on a scratch git
repository with a bare origin: it built the fixture effort through the
package's own writers, dispatched one `worker` child that holds no `tw_*` tool,
then performed the close-out itself.

### Where the evidence lives

- Probe: `prototypes/effort-loop-probe/closeout-probe.ts` (throwaway,
  uncommitted), driven by `prototypes/effort-loop-probe/evidence/rpc-run.mjs`.
- Run log: `prototypes/effort-loop-probe/evidence/closeout-log.txt`.
- Scratch repository: `/tmp/closeout-scratch` with `/tmp/closeout-origin.git`.

### What was observed

- The handler created the effort, spec, and ticket by calling
  `effortTools()` and `ticketTools()`' `execute` directly. The named writers
  work in-process; no tool disclosure or opener was involved, and the
  `docs/tasks/` write lockdown did not block them (it only guards the built-in
  write and edit tools).
- The `worker` child, whose allowlist carries no `tw_*` tool, created
  `mock.txt` and returned the structured value `{"changed":"mock.txt"}`.
- From code: the changelog was written (entry `## 2026-12-20, Mock ticket
  (mock-ticket)`), the ticket note was written, `tw_mark_done` marked the
  ticket `workflow_state: done`, the state pointer was cleared, the commit
  `docs(ticket): note mock-ticket` landed, and the two local tags were created.
- After the push of the branch, the local tags were
  `["loop/ticket-complete/mock-ticket","loop/ticket-started/mock-ticket"]` and
  `git ls-remote --tags origin` was empty: branch push does not carry tags.
- Read back from the committed tree: `workflow_state: done`, the changelog
  entry present, the ticket note present. The only dirty file afterwards was
  the probe's own log, which had been committed by the first `git add -A` and
  appended to after.

### Finding: local tags must be created with signing off

The first attempt hung on `git tag loop/ticket-started/mock-ticket`. The
operator's git configuration sets `tag.gpgsign = true` with `gpg.program`
pointing at an editor, so plain `git tag` spawns a signing program that never
returns. `git tag --no-sign <name>` (or `git -c tag.gpgsign=false tag <name>`)
creates the local tag immediately. The loop's tag helper must pass `--no-sign`.

### Chosen direction

Alternative (a): the loop's code calls the package's named writers in process;
children never hold `tw_*` tools. Rejected: plain file writes that bypass the
writers, and children holding the writers (context cost and allowlist issues).

### Consequences for dependent tasks

- The contract's writer boundary holds: children return structured output, the
  code writes the records.
- The loop's local-tag helper must pass `--no-sign`.
- A child cannot write under `docs/tasks/`: the `worker` child only touched
  `mock.txt`, which the close-out then committed. Steps that must record
  something in the tree return it in their structured output instead.

### Unresolved questions

- The probe did not exercise the CI gate, the knowledge-harvest agent, or the
  architecture, review, changeset, or archive writers; those are the same
  in-process call shape.
- Only the default (local) git-profile branch shape was exercised; the
  no-branch profile was not.
