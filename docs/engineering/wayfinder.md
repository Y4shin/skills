# wayfinder

## What it does

`wayfinder` is the single planning-phase skill. It creates the effort's
planning tasks, then works the planning frontier one bounded pass at a
time: each `/skill:wayfinder` invocation snapshots the frontier once, works
the non-grilling ready tasks, runs at most one grilling, and releases. It
never rolls into the next frontier. Planning work is serialized per kind:
never two grillings at once, while research and prototype may run
concurrently. It produces **decisions, not deliverables**: when the pull to
"just do the work" shows up, that is the signal the map is done and it is
time to hand off.

The `/wayfinder <effort> [argument]` command is the automatic entry point:
one invocation drives one planning pass over the map. It derives the open
planning tasks from the artifact tree and takes the ready frontier. Every
ready research or prototype task goes to a background child in parallel;
each child returns its notes body and its map write-back sentence and calls
no workflow tool, so the command stays the single writer of the tree: it
records the notes through `tw_write_task_note`, appends the `Decisions so
far` map line through `tw_write_section`, and marks the task done with
`tw_mark_done`. At most one human-facing task runs on the main thread, a
grilling when one is ready and otherwise a manual task, with its context and
the matching resource instruction injected. After the foreground task and
every child settle, the command injects the reconcile resource for the
reconciliation pass, and the invocation ends there. It opens the wayfinder
phase through `tw_open` so the write-back has the phase toolset, and it
never injects the skill text. State lives in memory for the invocation only:
wayfinder keeps no journal and creates no `.work/` directory. A map with no
open tasks that is already ready for the specification and carries no
argument is a no-op naming the argument form; any argument feeds the
reconciliation path as the operator's input.

The map lives at `docs/tasks/<effort>/map.md` and carries Destination,
Constraints, Decisions so far, Fog, Non-goals, and Non-negotiable facts.
`intake` creates it and registers the effort in the root index; wayfinder
fills it and never creates or registers an effort.

Its planning tasks live at `docs/tasks/<effort>/tasks/<task-slug>/task.md`.
The directory is the registration, there is no list to update, and
`tw_add_task` creates one with its `blocked_by` edges at creation, so the
graph never needs a second wiring pass. Each task carries one planning
subtype: `research` (gather high-trust evidence), `prototype` (throwaway code
answering one design question), `grilling` (resolve a human decision through
conversation), or `manual` (a human or environment prerequisite). Research
and prototype delegate to their standalone skills; grilling delegates to the
`grilling` skill; manual runs here. The per-subtype resources live at
`skills/engineering/wayfinder/resources/`. The `grilling` and `manual`
resources serve both entry points: the skill reads them before creating the
task, and the `/wayfinder` command injects them for the existing task whose
document it hands in as `context`.

Every planning task writes its own results back to the map through
`tw_write_section` as its final step, before it marks itself done with
`tw_mark_done`; the done-marking refuses until the map references the task.
The record the task leaves in its own body (a grilling's settled answers and
rejected options, a research task's findings) goes through
`tw_write_task_note`, the named writer of a planning task's `## Notes`
section.
The reconcile instructions live in `resources/reconcile.md`, the single copy
both entry points read: the skill reads it when the ready frontier is empty,
and the `/wayfinder` command injects it for the reconciliation pass. The
reconcile verifies each done task's recorded results against the map, fixes
what is missing through `tw_write_section`, and sets the ready flag through
`tw_finalize_map`, the flag's only setter. `to-spec` then checks only that
flag.

Opening the skill route through `tw_open` asks a yes/no question before the
phase opens: the skill is deprecated and the normal route is the `/wayfinder`
command, so the question asks whether to continue on the skill route anyway.
Yes opens the phase; no refuses the open and names `/wayfinder` as the legal
next call; a session with no operator able to answer (print mode, no UI, a
sub-agent) opens. The question is asked once per session per skill, and each
outcome is recorded as one workflow feedback row. A `/wayfinder` command
invocation skips the question because the command is the normal route.

## When to reach for it

When the effort already has a map and you want the pass driven for you, run
`/wayfinder <effort> [argument]`: the command dispatches the ready research
and prototype tasks, runs the one human-facing task, and reconciles the map.
An argument adds planning input to the reconciliation path.

Type `/skill:wayfinder` when the way from here to the destination is not
visible yet: a huge, foggy effort where the questions outnumber the answers.
Each invocation is one pass; call it again for the next frontier. It is
user-invoked: the model does not reach for it on its own; `/skill:wayfinder`
is the manual route, where the model works the pass itself.

Skip it for work whose shape you already know (go to `/skill:to-spec`
directly), for single-session fixes (go straight to the implementation
phase), and for implementation work already ticketed.

## Common questions

**Why does every map start with a grilling session?**
The first grilling establishes destination, constraints, scope boundary, and
the first precise questions before any planning task is created beyond the
seeded one. A small idea may
produce one task, but it still gets the alignment pass, and it counts as that
pass's one grilling.

**Where are the feature and bug tasks?**
Wayfinder creates planning subtypes only. Feature and bug creation belongs
to `/skill:to-tickets`, which runs after the decisions are clear. Looping a
map straight into implementation throws the linked detail away.

**What is "fog"?**
Questions that are in scope but not yet sharp enough to become tasks. They
sit in the map's Fog section instead of being invented into speculative
tasks, and graduate as they sharpen. Fog must be empty before the map
finalizes: `tw_finalize_map` refuses while any fog line remains, because a
question left there is a decision the spec phase would have to settle, and
its boundary forbids that. Promote each line into a planning task, fold it
into a canonical section, or record it out of scope.

**What happens when the ready frontier is empty?**
The pass reconciles instead of ending idle: it verifies the map against the
done tasks' recorded results, repairs gaps through `tw_write_section`, and
sets the ready flag through `tw_finalize_map`. A run that skips
reconciliation is refused at `to-spec` with a pointer back here. The full
reconcile instructions live in `resources/reconcile.md`, the single copy
both the skill and the `/wayfinder` command read.

**What does the `/wayfinder` command do differently from the skill?**
The command drives the mechanical pass itself: it derives the frontier from
the tree, sends the ready research and prototype tasks to background
children in parallel, runs at most one grilling or manual task on the main
thread, writes each child's result back, and ends by injecting the
reconciliation pass. It injects the task resources instead of the skill
text, opens the wayfinder phase for the write-back, and keeps no journal or
state between invocations. `/skill:wayfinder` stays the manual route where
the model works the pass through the skill and its resources.

**What happens if implementation exposes a new uncertainty?**
The affected task stops with a clear discovery and wayfinder is called back
to create a **new** planning task (never a re-open of the old one). That is
a designed-for escape hatch, and it is recorded when it fires.

## It's working if

- The map exists at `docs/tasks/<effort>/map.md` with destination,
  constraints, decisions so far, fog, non-goals, and non-negotiable facts
  sections.
- Decision tasks appear as files under `docs/tasks/<effort>/tasks/`, each
  with a planning subtype, `blocked_by` edges, and a `workflow_state`.
- Each pass stays bounded: one frontier snapshot, the non-grilling ready
  tasks, at most one grilling, then release.
- Results land in the map through `tw_write_section` write-backs that
  reference their task, and `tw_mark_done` accepts them.
- An empty frontier ends in `tw_finalize_map` setting the ready flag, with
  Fog empty, and `/skill:to-spec` opens on that flag alone.
- Each grilling's record is in its task's `## Notes` section, written
  through `tw_write_task_note` rather than a shell append.
- The pass ends with the completion report from the skill's
  `resources/report.md`: what the pass changed, what needs you, the next
  command, and one pointer to the map.
- Running `/wayfinder <effort> [argument]` drives one pass: research and
  prototype children run in parallel and the command writes their notes, map
  lines, and done-marks; at most one grilling or manual task runs on the main
  thread; the reconciliation pass always ends the invocation; and no journal
  or `.work/` directory is written.
- Both `/skill:wayfinder` and `/wayfinder` read their reconcile instructions
  from `resources/reconcile.md`.
- Opening the skill route asks the yes/no question naming `/wayfinder` as the
  normal route once per session, and the command route skips it.
