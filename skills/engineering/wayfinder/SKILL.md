---
name: wayfinder
description: "The single planning-phase skill. Each invocation is one bounded pass over a shared map of planning tasks (research, prototype, grilling, manual): work the ready frontier, write results back to the map, and reconcile when the frontier empties. Produces decisions, not deliverables; hands off to to-spec and to-tickets for implementation."
disable-model-invocation: true
---

# Wayfinder

Every message to the operator follows the `operator-communication`
skill: load it before your first message.

If a `tw_*` tool or the workflow misbehaves, refuses you, or otherwise surprises you, invoke the `workflow-failure` skill before improvising.

Wayfinder is the single planning-phase skill. It creates the map and the
planning tasks, works the planning frontier (delegating `research` and
`prototype`, running `grilling` and `manual` itself), writes results back, and
runs the reconcile pass. There is no `plan-task`: the planning half of
`implement-task` is folded in here.

Wayfinder stays user-invoked: the human types `/skill:wayfinder` for each
pass. One invocation is one bounded pass, never a background loop. The
`/wayfinder` command is the other entry point: the command drives the pass
automatically, sending each ready research or prototype task to a background
child and running the one human-facing task and the reconcile in the live
session, while `/skill:wayfinder` stays the manual route where the model works
the pass itself through this skill and its resources.

Opening the skill route through `tw_open` asks a yes/no question before the
phase opens: the skill is deprecated and the normal route is the `/wayfinder`
command, so the question asks whether to continue on the skill route anyway.
Yes opens the phase; no refuses the open and names `/wayfinder` as the legal
next call; a session with no operator able to answer (print mode, no UI, a
sub-agent) opens. The question is asked once per session per skill, and each
outcome is recorded as one workflow feedback row. A `/wayfinder` command
invocation skips the question because the command is the normal route.

## Open first

Every pass starts by opening the skill: call `tw_open` with
`{ skill: "wayfinder", effort: "<effort-slug>" }` (the effort slug is the
directory name under `docs/tasks/`). The opener is the gate: it checks the
phase preconditions against the artifact tree, refuses with the legal next
calls when they fail, and activates the planning toolset only when they pass.
Work only through the tools the opener discloses. When a step genuinely needs
a tool this phase does not disclose, call `tw_request_tool` and let the
operator decide: never close the phase early to reopen another one for its
tools. Close the pass with `tw_close wayfinder` when it releases.

## Plan, don't do

Wayfinder is **planning by default**: each task resolves a decision, and the
map is done when the way is clear, with nothing left to decide before someone
goes and does the thing. The pull to just do the work is usually the signal
you've reached the edge of the map and it's time to hand off. An effort can
override this in its **Notes**, carrying execution into the map itself, but
absent that, produce **decisions, not deliverables**.

## Boundary

Wayfinder owns:

- the destination and scope;
- the map and its decision-task graph;
- task creation (planning subtypes only: research, prototype, grilling,
  manual), dependencies, and the frontier;
- resolving ambiguity into concrete task bodies;
- adding newly discovered work and recording out-of-scope work.

`to-spec` and `to-tickets` own collapsing the decisions into a buildable plan
(spec + implementation tickets). Feature and bug creation belongs to
`to-tickets`, aligned with its Boundary; the implementation phase owns
completing tickets. There is no separate specification or ticket-generation
step inside Wayfinder.

## The map

Every map starts with one mandatory grilling task. `intake` creates the
effort: it writes the map at `docs/tasks/<effort>/map.md` with `## Non-goals`
and `## Non-negotiable facts` seeded empty, registers the effort in the root
index, and adds that one grilling task. Wayfinder never creates an effort or
registers one. Start from the seed task, inspect the repository, existing
`CONTEXT.md`, ADRs, active efforts, and project profile, then run that
grilling. It is the first pass's one grilling.

The map body takes this shape (the effort slug is the directory name):

```yaml
---
type: map
title: <title>
status: stable
blocked_by: []   # optional; effort-to-effort edges
---
```

The body is the canonical low-resolution map:

```markdown
## Destination

<what done looks like>

## Constraints

- ...

## Decisions so far

- ...

## Fog

<!-- questions that are in scope but not yet sharp enough to become tasks
     go here, one bullet each. -->

## Non-goals

- ...

## Non-negotiable facts

**Success test:** <the one line that decides whether the effort succeeded>

- ...
```

Seed `## Non-goals` and `## Non-negotiable facts` as placeholders when the map
is created, so a reconcile refusal names missing content, not a missing
section. `## Non-negotiable facts` opens with the bolded success-test line;
`tw_finalize_map` refuses without it.

Chart the initial graph:

1. Explore the codebase and existing project documents.
2. Run the effort's non-negotiables grilling task. Add another grilling task
   only when the destination needs a decision it cannot answer, and remember
   that a pass runs at most one grilling.
3. Set the state pointers: `tw_state_set map <effort-slug>`, and clear a stale
   task pointer with `tw_state_set task null`.
4. Create only the tasks whose question or outcome is precise enough to state
   now, with `tw_add_task` and its planning subtype.
5. Put the rest in `## Fog` rather than inventing speculative tasks.
6. Wire dependencies at creation: `tw_add_task` takes `blocked_by`, and edges
   are kind-scoped to planning tasks of the same effort, so create tasks in
   dependency order instead of a second wiring pass.
7. Show the user the destination, task graph, dependencies, and fog. Ask for
   confirmation before beginning execution.

## The planning tasks

Decision tasks live at `docs/tasks/<effort>/tasks/<task-slug>/task.md`. The
directory is the registration: writing the file is all there is, there is no
array to update. Each task has one planning subtype. Choose the subtype using
this table, then follow the matching resource under
`skills/engineering/wayfinder/resources/` before writing the task:

- `research`: gather high-trust evidence;
- `prototype`: build a cheap artifact to answer a design question;
- `grilling`: resolve a human decision through conversation;
- `manual`: complete a human or environment prerequisite.

```yaml
---
type: task
subtype: research   # or prototype | grilling | manual
title: <title>
status: stable
workflow_state: ready
blocked_by: [<task-slug>, ...]
mode: human   # optional; omit unless the human must implement it
---
```

Feature and bug work is **not** created by Wayfinder. It is created by
`/skill:to-tickets` after the decisions are clear. Feature and bug creation
belongs to `to-tickets` by its Boundary. Wayfinder produces decisions, not
deliverables.

The resource defines the task body, acceptance/evidence criteria, and the
task's write-back and done-marking steps. Use `blocked_by` for ordering. Edges
are kind-scoped and effort-scoped: a task's `blocked_by` names other tasks of
the same effort.

A task is ready when every task in its `blocked_by` list is done. The frontier
is the ready, unfinished task set. Read it with `tw_frontier <effort-slug>`;
layer the whole effort with `tw_dependency_levels <effort-slug>`.

## The bounded pass

A pass is bounded to one frontier snapshot and at most one grilling:

1. Snapshot the frontier once with `tw_frontier <effort-slug>`. The snapshot
   is the pass's work list: a task that becomes ready after the snapshot
   waits for the next pass.
2. Work the snapshot's non-grilling ready tasks. Planning work is serialized
   per kind: never two grillings at once, while research and prototype
   may run concurrently when they do not collide (a shared file, a shared
   question, or a shared human). Delegate a research task to the
   `research` skill and a prototype task to the `prototype` skill; run
   `manual` and `grilling` here, through their resources.
3. Run exactly one grilling, after the non-grilling ready tasks. A second
   ready grilling waits for the next pass.
4. Release: close the pass with `tw_close wayfinder` and return control. The
   pass never rolls into the next frontier.

When the snapshot's ready frontier is empty, the pass runs the reconcile step
(below) and releases. After the last planning task is done, every pass is
exactly that: open, reconcile, release.

## Write back, then mark done

Every planning task writes its own results back to the map through
`tw_write_section` as its final step, before it marks itself done with
`tw_mark_done`. The record the task leaves in its own body goes through
`tw_write_task_note`, the named writer of a planning task's `## Notes` section
(the built-in write and edit are refused under `docs/tasks/`). Wayfinder never re-synthesizes decisions from task bodies:
the map's record comes from the task's own write-back, and the reconcile pass
verifies it rather than reconstructing it.

`tw_write_section` is the only writer of the map body, and it is general over
`##` section names. Use it for the short settled-result statement in
`## Decisions so far` and for the two canonical sections. The write-back must
leave the map body referencing the task's slug as a stand-alone token (a short
statement that names the slug does this); `tw_mark_done` refuses the
done-marking while the map does not reference the task. A done-marking clears
a set ready flag, so any plan change after a reconcile forces one more pass.

A task that cannot complete yet is marked blocked with `tw_mark_blocked`,
naming what would unblock it. Work discovered to be out of scope during
planning is recorded with `tw_record_out_of_scope` or folded into the map's
`## Non-goals`.

## The reconcile pass

When the ready frontier is empty, the pass reconciles before it releases.
The reconcile instructions live in
[resources/reconcile.md](resources/reconcile.md): read that resource for the
step, including every precondition `tw_finalize_map` enforces and how to
clear a refusal. In short, the reconcile verifies each done planning task's
recorded results against the map, repairs what is missing through
`tw_write_section`, and sets the ready flag to true through `tw_finalize_map`,
the only setter of the flag, and it sets it last. `tw_finalize_map` runs
every precondition itself and refuses, naming every missing item, until the
map is ready. Never set the flag any other way: `to-spec` checks only the
ready flag, and a run that finished every planning task but skipped
reconciliation is refused there with a pointer back to Wayfinder.

## Hand off, don't build

When `tw_finalize_map` has set the ready flag, hand off to:

```text
/skill:to-spec <effort-slug>
```

The map's decisions collapse into a spec (`to-spec`), which breaks into
tracer-bullet implementation tickets (`to-tickets`), which the implementation
phase executes. Looping the map straight into implementation skips that
collapse and throws the linked detail away, so go to the implementation phase
directly only when the effort turned out genuinely small.

If implementation exposes uncertainty, stop that task with a clear discovery and
return to Wayfinder for a **new planning task** (not a re-open of the old one).
This is a designed-for escape hatch: record that it fired by calling
`tw_feedback({ kind: "expected", data })` with `data` e.g. `"wayfinder: task
<slug> returned with unresolved uncertainty"`.

Do not improvise a hidden plan. Do not silently expand a task's acceptance
criteria. Add a task instead.

## Resuming

On a later Wayfinder session, or when called back after implementation, run a
normal bounded pass:

1. Open the skill, then load only the map first.
2. Set the state pointers: `tw_state_set map <effort-slug>`, then
   `tw_state_set task <task-slug>` for the task you are focusing on.
3. Inspect the current frontier with `tw_frontier <effort-slug>`: the snapshot
   bounds the pass.
4. Read task details only as needed.
5. Claim or select one planning question at a time when human input is needed.
6. Update the map and dependencies through `tw_write_section`, then release.

Never mark an implementation ticket complete from Wayfinder. Never resolve an
unclear question by pretending it is a feature ticket.

## Report

End the pass with the completion report in
[resources/report.md](resources/report.md): the fixed five-part shape,
tuned for this skill. A refusal, failure, or escalation is the same shape.

Keep the report in the operator's terms. Three checks it must pass:

- Every term you coined or read during this run is defined in the sentence
  that first uses it, or it is left out.
- The first sentence gives the state of the work now.
- Nothing is labelled before it is explained: no heading, bold lead-in, or
  bullet label names something the operator has not already seen.

> **Feedback:** if planning hits a snag (a grilling loop that circled, a
> dependency that wouldn't wire, a task type that didn't fit, a frontier that
> stalled, or something that worked notably well), call `tw_feedback({ kind,
> data })` autonomously to record it. `kind` is one of `good`, `bad`,
> `friction`, `architecture`; `data` is one or two specific, actionable
> sentences about the *workflow*, not the project work. Requires the
> `pi-telemetry` extension.
