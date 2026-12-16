---
name: status-notes
description: How to write the one-line note on the live status line. Use when you want to say what you are doing or waiting on between artifact changes, when a long stretch of a phase is otherwise invisible to the operator, or when the operator asks what the last segment of the line is for.
---

# /status-notes, the note on the live line

Every message to the operator follows the `operator-communication`
skill: load it before your first message.

If a `tw_*` tool or the workflow misbehaves, refuses you, or otherwise surprises you, invoke the `workflow-failure` skill before improvising.

The line under the operator's prompt carries segments in a fixed order: the
phase and position the extension derives from the artifact tree, the children
it is running, and one short note a model writes. This skill is about that last
segment only. The derived segments are never yours to write; the note is.

## What the note is

`tw_status_note` sets the line's last segment.

- One call writes it: `tw_status_note` with a `note`. An empty `note` clears
  the segment and leaves the derived line alone.
- It is bounded and flattened: whitespace collapses to single spaces and the
  text is cut at 120 characters, so a note that runs long loses its tail
  rather than wrapping the footer.
- It is last, always. Inside a workflow the note is appended after the derived
  segments and after the running children, so nothing you write can displace a
  fact the extension derived.
- It is cleared on a phase change: opening a phase clears it, and so does the
  close that ends one. A nested discipline (skill-creator) rides a phase that
  stays open, so it neither opens nor closes a phase and leaves the note alone.
  A note never survives into the phase after the one it described.
- Outside a workflow skill the note is the whole line. That is the point: a
  session in a repository that never ran `/skill:setup-workflow` still has
  somewhere to say what it is doing.
- It lives in memory for this process and is never written to disk. Two agents
  in one directory cannot collide over it, and no repository needs setup to
  have it.

## When to write one

Write a note when the operator would otherwise be looking at a line that says
nothing about the work in flight:

- a long stretch with no artifact change: reading a large tree, waiting on a
  build or a test run, holding for a child agent to report;
- work that is legitimately off the artifact path: a review read, a
  reproduction being narrowed, a decision being taken with the operator;
- a handoff moment: what you are about to do next, when the phase alone does
  not say it.

Setting it once per stretch is enough. A note rewritten after every tool call
is noise; the line redraws itself.

## How to phrase one

Write it for the operator, in their terms: the `operator-communication` skill
applies here too, and asks a message to be written the same way.

- **The work in flight, not the mechanism**: "narrowing the flaky test" beats
  "running vitest with a filter".
- **Short**: aim for a handful of words. The bound is 120 characters, not a
  target.
- **One thing**: the note is one line. Two things are two notes at different
  times.
- **Present tense, no ending**: "reading the ticket doc", not "read the ticket
  doc and then landed it".
- **Define a term the first time**: a coined name in the note is a name the
  operator has not seen, and the line has no room to explain it.

## What it must not be used for

- **Restating a derived fact.** The line already names the phase, the artifact
  in flight, the ordinal and the count. "implementing ticket 2 of 5" is a
  duplicate, and it can go stale against the truth the line derived.
- **Narrating routine steps.** "running a test", "writing the file", "reading
  the doc" describes the tool call the operator can already see. Say what the
  work is for, or say nothing.
- **A progress bar.** No percentages, no step counters, no checklists: the
  derived segments own progress, and a hand-written number is a second source
  of truth that will disagree.
- **A record or a log.** The note is not persisted anywhere. Anything worth
  keeping belongs in the ticket doc, the task record, the map section, the
  changelog, or a `tw_feedback` row, whichever the workflow names for it.
- **A question.** The note is not a channel for asking the operator anything.
  A question goes in your next message, where it can be answered.
- **A place to say the workflow is stuck.** That is the `workflow-failure`
  skill's job, and it ends in a report rather than a footer segment.

## How the tool is reached

- **Inside a workflow**: `tw_open` grants the note tool to every phase, so an
  open phase calls `tw_status_note` directly. The open's result lists it among
  the tools the phase now has. `tw_close` takes it back.
- **Outside a workflow**: the tool is registered but never declared, so it does
  not appear in the model's tool list and a model doing unrelated work does not
  reach for it. A code-execution (codemode) script can still call it by name,
  which is how a harness drives the line without a workflow.
