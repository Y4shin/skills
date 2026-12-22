---
type: task
subtype: grilling
title: "Settle the /wayfinder command: its state machine, its state, and what it injects"
status: deprecated
workflow_state: done
blocked_by:
- pi-command-surface-research
---

## The decision to settle

The `/wayfinder` command: how it is driven, what its states are, where its state
lives, what it injects into the context versus points the model at, and how its
work splits from the `/skill:wayfinder` skill.

## Parent decisions

Settled by `non-negotiables`, which is the working rule the state machine must
carry:

- One invocation runs at most one grilling, on the main thread, never in a
  sub-agent, and may run it alongside delegated work that is already unblocked.
- Everything else it does is delegated research and prototype work, in
  dependency order, in parallel where they do not collide.
- It carries the whole wayfinder job: re-evaluate the map, resolve fog, promote
  fog lines into planning tasks, and run the reconcile pass.
- `/skill:wayfinder` keeps its behaviour and gains one sentence naming the
  command as the other entry point.

## What the answer rests on

`pi-command-surface-research` reports what a registered command can do, whether
it can inject file contents itself, and how it can drive a state machine in a
live session.

## Choices to put to the operator

- The states: for example idle, frontier snapshot, delegated work running,
  grilling, write-back, reconcile, released.
- Where the state lives: in memory for the invocation, in the tree, or in the
  local journal, given the tree stays the only source of workflow state.
- The inject-versus-point rule: which resources the command injects and which
  files the model reads on demand.
- What the command tells the model when a grilling is ready, and whether it
  runs the grilling before or alongside the delegated work.
- How a delegated task's findings fold back into the map, and whether the
  command or the model does the write-back.
- The command-versus-skill split: what stays in the skill text that the model
  reads, and what the command injects instead.
- How the command ends an invocation: after the one grilling, or after the
  frontier is empty of delegated work.

## Recommended starting answer

States mirror the loop's: derive the frontier from the tree each invocation,
dispatch the ready non-grilling tasks in parallel, run one ready grilling on the
main thread alongside them, write back, reconcile, release. The state lives in
memory for the invocation, because the tree already says what is ready. The
command injects the skill text and the frontier listing; the model reads the
task bodies and the resources on demand.

## What the answer may create

`deprecation-ack` and the changes to the wayfinder skill text.

## Notes

## Round 2, the open points settled

**Human-facing tasks (Q6).** One rule covers both subtypes: one human-facing
task per invocation, whether it is a grilling or a manual task. When both are
ready the grilling runs and the manual task waits for the next invocation.
Everything research and prototype goes to background children.

**What the child returns (Q7).** The child does not call the `tw_*` writers. It
returns a structured result to the caller carrying its notes body and its map
write-back sentence, and the command writes both and marks the task done. The
operator asked whether notes should also be writable through a tool; the
decision is no: the structured result is the only path, so the child needs no
workflow tools at all, the command is the single writer of the tree while
children run in parallel, and the returned payload is validated by the same
envelope schema the loop already uses.

**The reconciliation instructions (Q8).** A new `reconcile.md` resource beside
the four wayfinder resources. The wayfinder skill is refactored to extract its
reconcile step into that file, so the skill and the command both read one file
and an edit there updates both entry points.

**The ready-for-spec no-op (Q9).** No argument means the no-op message naming
the argument form. Any argument runs the reconciliation path with the text as
the operator's input, and adding a task there clears the ready flag through the
existing task-writer behaviour.

## The whole state machine

1. Derive the open planning tasks from the tree. If none are open and the map
   is already marked ready for the specification: no argument is a no-op
   message; an argument goes to the reconciliation path with the text as input.
2. Take the ready frontier. Dispatch every ready research and prototype task to
   background sub-agents in parallel; each returns a structured result, and the
   command writes the notes, writes the map statement, and marks the task done.
3. If a grilling or manual task is ready, run exactly one on the main thread.
   The extension injects that task's context and the matching resource
   instruction from the wayfinder resources directory; it never injects the
   wayfinder skill text, because task picking and execution are now the
   command's job.
4. Wait for the foreground task and every background task.
5. Run the reconciliation pass: the extension injects `reconcile.md`; the model
   re-evaluates the map, resolves fog, promotes fog lines into new tasks, folds
   what belongs elsewhere, records what is out of scope, and marks the map
   ready for the specification when nothing remains.
6. Every invocation ends after the reconciliation pass.

State is in memory for the invocation only (the frontier picked this pass); the
tree stays durable; wayfinder has no journal. The command opens the wayfinder
phase for the turn so the toolset is present for the model's write-back.

## Round 1, the answers in the operator's terms

**The division of labour (Q1).** The command drives the mechanical pass. The
main-thread model handles the work that needs a human or judgement: grilling
tasks, any generic task because it may need human attention, and the
reconciliation pass over the map (looking at the fog, resolving it, promoting
fog lines into new tasks) which is the part of the wayfinder skill that manages
the tree of tasks.

**The state machine as the operator described it.**

1. On invocation, derive the open planning tasks from the tree and take the
   ready frontier. Those picked tasks are the pass's only in-memory state, and
   they are reflected on disk too.
2. Dispatch every research and prototype task in the frontier to background
   sub-agents in parallel. Those children now write their own part of their
   task files.
3. If a grilling task is ready, run it in the foreground, on the main thread
   with the operator.
4. When the grilling and all background tasks are done (or immediately when
   neither was picked), run one reconciliation pass over the newly amended map:
   whether new tasks should be added, whether fog can be resolved.
5. If there are no open tasks and no new fog, the model deems the planning
   complete and marks the map ready for the specification phase.
6. If there are no open tasks and the map is already marked ready for the
   specification, the command is a no-op with a message saying the effort is
   fully planned, and that an argument to the command adds planning input.

**The argument.** The command accepts a text argument. That text is input to
the reconciliation path: the operator says what they want planned (for example
"prototype this" or "create this grilling").

**State (Q2).** In memory for the invocation only, with the tree durable. No
journal for wayfinder.

**What is injected (Q3).** Not the wayfinder skill text: its instructions on
picking a task and executing it would duplicate what the command now does
automatically. Instead the extension injects, for a grilling task, that task's
context plus the grilling resource instructions, so the model never looks the
resource up. After the tasks finish it injects the reconciliation instructions.
The resources stay the single source of the instruction text, read by the
extension.

**Who writes back (Q4).** Accepted, with the operator's addition that a
research or prototype child owns writing its own part of its task file.

**The end of an invocation (Q5).** Every invocation ends after the
reconciliation pass. There is also the ready-for-spec no-op state above.

## Open points to confirm

- Which writes the child owns and which the command does.
- Whether a manual task counts with the grilling as the one human-facing task
  per invocation.
- Where the reconciliation instructions live.
- What the ready-for-spec no-op does with an argument.
