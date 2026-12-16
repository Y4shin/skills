---
type: spec
title: Live phase status and effort state visualization
status: stable
---

# Specification: live phase status and effort state visualization

> Map `workflow-visibility`. Synthesizes the non-negotiables grilling
> (`tasks/settle-non-negotiables/task.md`) and the pi-subagents visibility
> research (`tasks/research-subagent-visibility/task.md`). The map's
> `## Decisions so far` index carries the pointers; this spec is the
> implementation-facing distillation.

## Problem Statement

Two things about a workflow run are invisible from inside the terminal.

The first is where the run is. Which phase is open lives only in the running
process: `tw_open` activates a skill's toolset and `tw_close` takes it away,
and `docs/tasks/state.yaml` records only the effort pointer and the artifact
pointer. Nothing displays that. So while an implementation run works ticket
three of six, the operator who looks up from the keyboard sees a transcript
and a spinner, and has to reconstruct the phase and its position from the
tool calls above, or spend a model turn asking. The same holds inside a
phase: a ticket moves through a test-first loop, an implementation step and a
verification step, and none of those steps appears anywhere.

The second is the state of an effort. The tools that answer it answer in
data: `tw_state` reports two pointers, `tw_frontier` reports a ready set,
`tw_list` reports a filtered list. None of them says which phases an effort
is through, or how many of its tickets are done, in a form a human reads at a
glance. The two ways to get that picture today are to read the artifact tree
by hand or to have the model reconstruct it in prose, and the second costs
the context the operator was trying to save.

There is a third, smaller gap behind both. A session working outside the
workflow, in a repository where the workflow is not set up, has no status
surface at all: no phase exists to derive, so the footer shows nothing.

## Solution

A live footer line, and an on-demand view of one effort.

The line names the running phase and the position inside it, drawn from the
phase the extension already knows and the counts the artifacts already hold:
"implement-ticket, ticket 3 of 6: disclosure-open-close-core". It is a
setting how much of that shows. It clears when no workflow skill is open, so
it never shows a phase that has ended. When pi-subagents is running children,
a second segment names how many and what they work. A short note the model
writes, in memory only, is appended after the derived segments, inside a
workflow or outside one.

The view renders one effort as a timeline: the phases in order, each marked
through, current or not started, decided by the same predicates the phase
openers gate on, so the view cannot claim a phase is done when the opener
would refuse to leave it. Inside the current phase it lists the artifacts
with their state. The operator types `/effort-status <effort>` and the block
appears in the transcript without a model turn and without entering model
context. The model reaches the same block through `tw_effort_state`, which
costs one line of context and draws the block in the answer.

## User Stories

1. As the operator, I want a footer line that names the open phase, so that I
   know at a glance which part of the workflow is running.
2. As the operator, I want that line to name my position inside the phase,
   for example ticket 3 of 6, so that I can judge how much is left without
   reading back through the transcript.
3. As the operator, I want the line to name the artifact in flight, so that I
   know which ticket the run is working on, not only how many.
4. As the operator, I want the counts to be read from the artifacts on every
   refresh, so that the number is never a stale copy of what the run wrote.
5. As the operator, I want the line to refresh when something actually
   changed, so that it follows the run without scanning the tree on a timer.
6. As the operator, I want the line to clear when no workflow skill is open,
   so that I never read a phase that has already ended.
7. As the operator, I want to choose between no line, the phase alone, the
   phase with position, and the phase with full detail, so that a narrow
   terminal or a quiet session can show less.
8. As the operator, I want that choice to live in the Pi settings files I
   already use, with the project file overriding my user file, so that a repo
   can set its own default.
9. As the operator, I want the number of detail levels to be additive, so
   that "full" is a superset of "position" rather than a different line.
10. As the operator, I want the line to name the running subagents while they
    run, so that a phase dispatching children in parallel is not a black box.
11. As the operator, I want the child segment to come from pi-subagents'
    own state, so that a finished child disappears from the line instead of
    lingering until the next wake.
12. As the operator, I want the child segment to vanish rather than guess
    when pi-subagents cannot report, so that the line never asserts a count I
    cannot trust.
13. As the operator, I want a short free-text note on the same surface, so
    that a model can say what it is doing between artifact changes.
14. As the operator, I want the note to sit after the derived segments and
    never replace them, so that nothing a model writes can hide the phase.
15. As the operator, I want the note cleared when the phase changes or
    closes, so that a stale note never describes a different phase.
16. As the operator, I want the note to work in a repository where the
    workflow is not set up, so that sessions outside the workflow have a
    status surface too.
17. As the operator, I want the note tool hidden from ordinary model
    discovery, so that a model does not reach for it while implementing
    something unrelated.
18. As the operator, I want a skill that teaches the note tool, so that the
    model can find it deliberately and I can invoke the guidance directly.
19. As the operator, I want the note tool never to write to disk, so that two
    agents working in one directory cannot collide over it.
20. As the operator, I want to type one short command naming an effort and
    get a rendered timeline, so that I can reorient after a break.
21. As the operator, I want that command to cost no model turn and no
    context, so that I can call it as often as I like.
22. As the operator, I want that block to stay in the transcript so that it
    survives scrolling, so that I can compare two looks at the same effort.
23. As the operator, I want the timeline to show every phase in order, so
    that the shape of the effort is visible, not only the current phase.
24. As the operator, I want each phase marked through, current or not
    started, so that I see progress rather than a single label.
25. As the operator, I want a phase marked through by the same rule the
    opener enforces, so that the view cannot disagree with the gate.
26. As the operator, I want the current phase expanded into its artifacts
    with their states, so that I can see which tickets are done and which are
    next.
27. As the operator, I want the view to work on an archived effort, so that
    a finished effort is still inspectable.
28. As the operator, I want an ambiguous or missing effort name to give a
    clear refusal, so that I am not shown the wrong effort's state.
29. As the operator, I want the model to be able to call the same view inside
    an answer, so that "where are we at" is answered from artifacts instead
    of prose.
30. As the operator, I want the model's call to draw the full block while
    costing one line of its context, so that the picture is mine and the
    model's cost stays small.
31. As a maintainer, I want one renderer behind the command, the tool and
    any future surface, so that the three cannot drift apart.
32. As a maintainer, I want the phase predicates extracted from the openers
    and called by both the openers and the view, so that a gate change moves
    the view with it and no copy can rot.
33. As a maintainer, I want the line's composition to be a pure function of
    its segments and the detail level, so that it is tested without a
    terminal.
34. As a maintainer, I want the pi-subagents seam to be one small client
    that answers nothing when the capability is absent, so that a missing or
    older peer degrades the line instead of breaking it.

## Implementation Decisions

### The phase is in-process state, never a file

The open phase is read from the extension's own activation state, the same
set `tw_open` and `tw_close` change and `getActiveTools` reports, mapped
through the existing skill registry from tool names back to skill names. No
phase field is added to `state.yaml`, and no phase is inferred from which
artifacts happen to exist. The consequence is accepted: a fresh process shows
no phase until the next `tw_open`.

### The line is composed from ordered segments

Four segments exist, drawn in this fixed order: the derived phase and
position, the running children, the manual note. The manual note is the last
segment by construction, so neither the derived segment nor the child segment
can be displaced by it. Segment text is plain, single-line, and truncated to
the terminal width by the renderer.

A new module owns the composition as a pure function of `(phase, position,
children, note, detailLevel)`, returning the string to hand to the status
surface and, separately, the structured form the effort view needs. That
module also owns the detail-level thresholds, so the three levels are
cumulative by construction rather than by three separate branches.

### Settings

The detail level is read from the `taskWorkflow` section of the Pi settings,
key `status.live`, with the values `off`, `phase`, `position` and `detail`,
defaulting to `position`. The project settings file wins over the user file.
An unknown value falls back to the default and reports one diagnostic rather
than throwing, matching how the package already treats a malformed profile.

### Refresh is event-triggered and artifact-read

One refresh runs a bounded read of the effort named by the state pointer,
then redraws. It is triggered by: a `tw_*` workflow tool completing, a phase
opening, a phase closing, and a session starting. It is not triggered on a
timer, and no count is carried between refreshes. Refreshes are coalesced, so
a burst of tool completions produces one read.

### Phase predicates move out of the openers

Each phase's completion predicate currently lives inside the opener gate.
Those predicates move into one shared module, and the openers call it, so the
opener and the effort view answer the same question from the same code. This
is a refactor with a parity test, not a reimplementation: the test asserts,
for each phase, that the view's mark agrees with what the opener decides about
leaving that phase.

Predicates read only the artifact tree and the map's `ready_for_spec` flag.
They never read the in-process phase, which is why an archived effort renders
correctly.

### One renderer, two reach paths

A single renderer turns the structured view into the block. Two callers:

- `/effort-status <effort>` appends a custom entry through the entry API and
  registers an entry renderer for it. Custom entries do not enter model
  context, which is the requirement this path exists to satisfy.
- `tw_effort_state` returns one line of text and defines a result renderer
  that draws the same block. A tool result always enters model context, so
  the text payload is deliberately one line: the model gets the facts, the
  operator gets the picture.

Effort resolution follows the tools' existing resolver: slug first, live tree
before archive, and an exact refusal naming the candidates when a name is
ambiguous, with no fuzzy guessing.

### Children come from pi-subagents, over its own seam

A small client talks to pi-subagents over the in-process event bus: a `ping`
request at session start to learn whether the peer advertises a fleet status
and job events, then a `status` request per coalesced event. Event names and
channel names are literal strings in this repository, because the peer's
public subpath exports types only. The client answers "unknown" and the
segment disappears when the capability is absent, when the reply omits the
fleet, or when the peer does not answer at all.

Foreground children are read differently: their progress arrives as updates
to the `subagent` tool call, so the client reads those result rows rather than
asking for status.

### The manual note tool

One tool, holding its text in memory only, never written to disk. Its text is
bounded in length and stripped to one line. Inside a workflow it sets the note
segment, which is cleared on phase open and phase close. Outside a workflow
the note is the whole line. It is registered so that it is not declared to
the model by default, reachable from a codemode script, and `tw_open`
activates it into the phase toolset so a workflow skill can call it directly.

### One new skill

`status-notes` is a model-invoked skill: reachable by the model and by
`/skill:status-notes`. It explains when the note tool applies, how to phrase
a note, and what the note must not be used for, namely restating derived
facts or narrating routine steps. It ships as a promoted skill, so it carries
the `package.json` entry, the top-level README reference, the bucket README
line, the docs page, and an entry in the overview router.

### Registration and documentation obligations

The new tool joins the package's tool family and its doc surface; the new
skill joins the promoted set. The top-level README and the bucket README gain
the skill, the workflow overview router names it where it fits the flow, and
the skills test that compares `pi.skills` against the docs tree stays green.

## Testing Decisions

A good test here checks observable behaviour: the string a surface produces,
the entry a command appends, the text a tool returns, the refusal a resolver
gives. Tests do not assert on terminal internals or on the shape of a
rendered component, and none of them opens a real terminal.

Modules under test:

- the status composition module, as a pure function over its segments and the
  detail level, including the cumulative-level property and the note-last
  ordering;
- the settings reader, for the four values, an unknown value, and project
  over user precedence;
- the shared phase-predicate module, and its agreement with each opener, which
  is the one test that must fail when someone edits a gate on one side only;
- the effort resolver, for live, archived, missing and ambiguous names;
- the pi-subagents client, against a fake event bus that can answer `ping`
  with and without the fleet capability, answer `status`, stay silent, and
  emit bursts;
- the renderer, over text output, for a through phase, a current phase, a not
  started phase, and per-artifact state;
- the command handler, asserting one appended entry and no model message;
- the tool handler, asserting a one-line text payload and a structured result;
- the note tool, for the bound, the single-line strip, the clearing on phase
  change, and the fixed ordering.

Prior art in this repository: the state and graph tests for pure-data
behaviour, the opener gate and disclosure tests for phase preconditions and
tool activation, the lifecycle hardening tests for hook-level behaviour, and
the integration directory for a run driven end to end through the extension.
The full-run acceptance for this effort is not a unit test: the operator looks
at the line during a real run and at both views of a real effort, which is the
effort's success test.

## Out of Scope

Every item in the map's `## Non-goals` applies here without exception. In
particular: no phase or step is persisted to the state file; no timer or
polling loop exists; no fourth status-data tool is added beside the existing
ones; the effort view gets no skill; no model-written text can hide a derived
fact; no child count is inferred from this extension's own launches; no
dependency is taken on pi-subagents internals; no phase gate changes, and no
predicate is copied; and the eval harness, telemetry backend, repo gating and
migration tool are untouched.

## Further Notes

The success test is deliberately a looked-at-it test rather than an automated
one: the line and the view are display surfaces, and a test can prove the
string is composed correctly but not that it reads well at a glance. The
automated half covers composition, predicates, resolver, client and ordering;
the eye half covers whether the operator can use it.

Two risks are known before implementation starts. The first is the pi-subagents
seam: it is an in-process event bus with literal channel names, so a peer
version that renames a channel degrades the child segment to silence rather
than to a wrong count, which is the intended failure direction. The second is
the predicate extraction: it touches code every phase gate depends on, so its
parity test is the first ticket, not the last.

> The architecture content in this specification is archival: the living architecture document is [architecture.md](architecture.md); update it there, not here.
