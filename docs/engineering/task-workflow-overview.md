# task-workflow-overview

## What it does

`task-workflow-overview` is the router: it maps your situation to the right
skill or flow. Ask it "which skill fits here?" and it answers with the
specific next move; ask "what do I run next?" and its fast track answers with
the live tool, `tw_next`, instead of the story.

It describes the task tree as an OKF bundle: one directory per effort under
`docs/tasks/<effort>/` holding `map.md`, an optional `spec.md`, a `tasks/`
subdirectory of planning tasks, and a `tickets/` subdirectory of
implementation tickets. The `tw_*` tools make that graph queryable. Every
request, bugs included, enters as an effort through `/skill:intake`; there
is no parallel bug substrate (the retired bug directory survives only as
an archive). No external issue tracker, everything in git.

The main flow runs: `/skill:intake` (the front door, which creates the effort
and its non-negotiables grilling task), then `/wayfinder` (or
`/skill:wayfinder` on the manual route) for the planning frontier and the
reconcile, `/skill:to-spec` (the specification), `/skill:to-tickets` (the
architecture document and the ticket graph). Then
`/effort-loop` is the preferred implementation and close path: it works the
ready ticket frontier (each ticket through its own chain and inlined
close-out: CI gate, changelog, done-marking, merge to the effort branch),
runs the end-of-effort pass, the holistic review, and the triage, marks the
review artifact accepted for archival, and hands the effort back for the
operator's yes. `/skill:implement-ticket` and `/skill:finalize-effort` stay
reachable as the deprecated fallback: the one runs the per-ticket chains and
close-out, the other runs the review, triage, changesets, archive, and
landing.
`/skill:setup-workflow` initializes or migrates a repo once. The standalone
architecture capability sits beside that flow: `/skill:architecture` fits or
updates a recorded architecture description with its review loop, and
`/skill:architecture-core` carries the schema rules and vocabulary it reuses. `/skill:release`
is off that flow: it prepares a release, the version bump and the root
`CHANGELOG.md`, then follows the repository's own release document. On-ramps
merge onto it: `/skill:diagnosing-bugs` for something broken,
`/skill:improve-codebase-architecture` for a survey, `/skill:eval-review` for
an eval suite or a failed run, and `/skill:skill-review` for an Agent Skill.
Reference tables map
read-only questions to the phase that declares the tool (`tw_next` answers
directly; `tw_finalizable`, `tw_list`, `tw_show`, `tw_state`, and
`tw_dependency_levels` / `tw_frontier` are called inside the phase the row
names) and actions to skills.

A phase works through the tools its opener discloses. When a step genuinely
needs a tool the phase does not declare, it calls `tw_request_tool`, which puts
a confirmation to you: approval adds the tool until the next `tw_close`,
denial leaves the tool set unchanged, and either outcome is recorded as
workflow feedback. That is the sanctioned path, so a phase never has to close
early and reopen another one to borrow a tool.

Status is drawn from the same phase state the flow walks, in three places. The
line above the prompt is the operator's: the open phase and the position inside
it, the children a run is working, and one short note a model may write with
`tw_status_note` (memory only, cleared on a real phase change; the
[`status-notes`](./status-notes.md) page carries its discipline).
`/effort-status <effort>` draws one effort's whole timeline as a block in the
transcript, never into model context, and `tw_effort_state` gives the model the
same facts inside an answer. The command and the tool read one phase state
through one renderer, so they cannot disagree with each other or with a gate.

The explainer is layered so a reader can stop at any depth: the `tw_next`
fast track, then a short narrative of the arc, then the main flow, then the skill's `PHASE-BOUNDARIES.md` reference for the
context-management decisions at each phase boundary.

## When to reach for it

The model reaches for it automatically when you ask which skill or flow
fits your situation, or what to run next; you can also type
`/skill:task-workflow-overview` directly. Start here whenever you know what
you want but not which skill does it. For a bare "where does this effort
stand?", `/effort-status <effort>` answers without spending a turn, and the
footer line answers the same question for the phase the session has open.

## Common questions

**I have a bug report piling up with others. Where do I start?**
`/skill:intake`. It is the single front door: every request, bugs included,
becomes an effort (a map plus exactly one non-negotiables grilling task,
and for a bug the `subtype: bug` implementation ticket inside that effort).
There is no triage queue and no rejection path.

**What is the difference between a planning task and an implementation
ticket?**
A planning task (under `docs/tasks/<effort>/tasks/`) holds a question whose
resolution is a decision; wayfinder creates it. An implementation ticket
(under `docs/tasks/<effort>/tickets/`) holds buildable work with acceptance
criteria; `to-tickets` creates it. The vocabulary is separate on purpose.

**Where do completed efforts go?**
The effort directory moves to `docs/tasks/archive/<effort>/` at
finalization, and `docs/tasks/index.md` moves it from `## Live` to
`## Archived`, both lists sorted.

**Do I keep one context window through the whole flow?**
Keep planning in one unbroken window (intake, wayfinder, spec, tickets), then
clear context per ticket: each `/effort-loop` ticket starts fresh from the
ticket document. The phase-boundaries reference carries the full
decision tree.

**Where does an effort stand, without reading the tree myself?**
`/effort-status <effort>` draws its timeline in the transcript: every phase
marked through, current or not started, with the current phase expanded into
its artifacts. An ambiguous or unknown name is refused with the candidates
named. Inside a turn the model calls `tw_effort_state` for the same facts, and
`/skill:status-notes` covers the one part of the footer a model writes.

## It's working if

- The answer to "what do I run next?" is either the live `tw_next` answer or
  a specific skill invocation, never a shrug, and it names the right on-ramp
  for your starting situation.
- The flow it describes matches the tree on disk: efforts grouped under
  `docs/tasks/<effort>/`, planning tasks under `tasks/`, tickets under
  `tickets/`, and every request entering through `/skill:intake`. There is
  no parallel bug substrate: the retired bug directory survives only as an
  archive.
- Its query table routes "is this ready?" to `tw_finalizable` inside
  the deprecated `/skill:implement-ticket` phase (or `/skill:finalize-effort`)
  and "what's left?" to `tw_frontier <effort>` / `tw_dependency_levels
  <effort>` inside `/skill:wayfinder` or the deprecated `/skill:implement-ticket`
  phase, and "show artifact X" to `tw_show` inside `/skill:wayfinder`.
- Context hygiene is respected: planning stays in one window, execution
  gets a fresh one per ticket.
- The status surfaces are reachable without a turn: `/effort-status <effort>`
  draws the same timeline block the effort state tool reports, the footer line
  shows the open phase and its position, and the note it carries is the only
  segment a model wrote.
- The routing turn ends with the completion report from the skill's
  `resources/report.md`: the route found, the invocation to run, and one
  pointer.
