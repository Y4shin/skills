---
type: task
subtype: grilling
title: Settle non-negotiables for live phase status and effort state visualization
status: deprecated
workflow_state: done
blocked_by: []
---

Settle the effort's non-goals and non-negotiable facts, including the effort-level success test, before any spec is written.

## Raw request (verbatim)

> I want to add some sort of functionality to this workflow that basically does two things. The first one is that while I'm running, for example, like the skills, right? Let's say I'm running the intake skill that I have like a little status bar at the bottom that basically tells me where I'm in or at what stage of the workflow I am at right now. For example, when I'm and it should also include some sort of context information like let's say I'm in the Wayfinder and it then tells me which Wayfinder task it's on right now or which tasks maybe even plural it's working on in the background and all that and how many are still you know cued in the background not cute in the background but you know open you I hope you know what I mean and while I'm in the implement skill that it tells me which task it's working on, how many of them it is so let's say I have an effort that has six tickets, it then tells me it's on ticket three out of six, for example, and it tells me which one it is and so on and so forth, basically. And the second part is I would like to have some sort of command that I can type in that doesn't really fire off a message but instead renders like a little I don't know render some sort of visualization inside of this terminal, whether it is through a widget or some sort of ephemeral message that the model doesn't see or whatever. The only two requirements for that are that it's A through some native Py agent functionality and B that it's not like visible to the to the model to the context right so it doesn't like pollute the context when I'm just quickly pulling it up and basically what it's supposed to do is I give it a name of a ticket not a ticket sorry an effort and it basically gives me like a visualization of what the current state of that effort is. For example it has like a little thing of like a timeline of like okay first you gotta do the intake then you gotta do the wayfinder stage then the two spec, the two ticket, the implement and then the finalize and it then tells me which parts I'm already through and for let's say if I'm in the implement stage it tells me which of the tickets are implemented yet, which ones aren't, and all that kind of stuff. So that's roughly what I want from this effort to have these two things implemented to help me A understand where I'm at right now while things are running and B to look at an effort and understand the state of that effort. Also this you know state visualization the second part could also be in addition to the slash command be a tool call that the model can call on its own to insert some sort of visualization into its answer to me, for example

## Operator answers during intake

- Effort slug `workflow-visibility`, title "Live phase status and effort state visualization".
- Live status detail level is configurable through `./.pi/settings.json` or `~/.pi/agent/settings.json`, offering all three levels (phase only, phase plus position, phase plus full detail), defaulting to phase plus position.
- The status clears when no workflow skill is running: no last-known phase, no idle summary.
- The effort state view is reachable both as a slash command and as a model-invoked tool in the first version.
- Additional scope from the operator: a tool that lets non-workflow situations write to the same live status surface manually. It is unavailable while any workflow skill is open (a `tw_open` of any workflow skill disables it), it must not be discoverable by default, and it is taught to the model by a skill that is both model-discoverable and user-invocable, so the model does not reach for it by accident.

## Destination

Two surfaces in the operator's terminal: a live line that says which workflow phase is running and how far into it the run is, read while the run happens; and an on-demand view of one named effort, showing the phase timeline and the per-ticket state inside the current phase, readable without a model turn consuming it.

## Actor

The operator running the workflow in Pi: the human who types the workflow skill commands and needs to know where the run is, plus the model, which may embed the effort view in an answer when useful.

## Classification

Feature.

## Stories

- As the operator, I want a footer status that names the running phase and my position inside it, so that I know at a glance whether the run is on planning task 2 of 4 or ticket 3 of 6 without reading back through the transcript.
- As the operator, I want the amount of detail in that status configurable in Pi settings, so that a narrow terminal or a distraction-free session can show less without losing the information entirely.
- As the operator, I want to type a command naming an effort and get a rendered timeline of its phases and per-ticket state, so that I can reorient after a break without paying model context for it.
- As the operator, I want that same effort view renderable inside a model answer when the model calls a tool, so that a status question is answered with the real artifact state rather than prose the model reconstructs.
- As the operator working outside the workflow, I want a way to write my own text into the same live surface, available only when no workflow skill is open and taught through a skill the model does not pick up by accident, so that the surface serves both contexts without the model hijacking the status line mid-run.

## Constraints

- Native Pi agent functionality only: the extension UI surfaces (`setStatus`, `setWidget`, command registration, and whatever renders the in-answer view). No external TUI, no separate process drawing to the terminal.
- The operator-invoked effort view must not enter the model context. Only the model-invoked variant may reach the model when the model itself asks for it.
- The live status must reflect real artifact state, not a counter the skills increment by hand in prose.
- The manual writer tool is unavailable while any workflow skill is open, and hidden from default model discovery.
- Configurability lands in Pi settings files, not in an environment variable or a flag.
- Package changes keep skill registration, README references, human-facing docs, and workflow routing in sync, with no em-dashes in prose.

## Effort-level success test (to be settled by grilling)

A full workflow run shows a correct, updating footer line for every phase, and the effort view renders the same state the artifacts record, both from the slash command and from the tool. The operator confirms both by eye.

## Notes

## Settled decisions

**Live line.** A footer status line drawn from the phase the extension already knows: `tw_open` activates a phase's tools, so the active tool set names the open skill. Refreshed by listeners (`tool_execution_end`, `tw_open`, `tw_close`, `session_start`) and answered by one bounded read of the artifact tree per refresh. No timer, and no counts carried in memory between refreshes. Detail comes from `taskWorkflow.status.live` with values `off`, `phase`, `position`, `detail`, default `position`; `.pi/settings.json` overrides the user settings file. Position counts against the whole effort ("ticket 3 of 6", "planning task 2 of 4"), counting done plus the running one. The line clears when no workflow skill is open, so no stale phase survives a restart.

**Effort view.** `/effort-status <effort>` renders a timeline block through `pi.appendEntry` and a registered entry renderer, so it never enters model context. `tw_effort_state` is the model-facing form of the same view: it returns one line of text and defines `renderResult` to draw the same block, so the model pays a line and the operator sees the picture. Both draw through one renderer. "Through a phase" mirrors each opener's gate precondition (map ready flag, spec exists, every ticket done, review plus archive move), and those predicates are extracted into shared functions the openers also call, so a gate change moves the view with it. The view no longer competes with `tw_state`, `tw_show` and `tw_frontier`: those stay data-shaped, and this is the single presentation layer over them.

**Manual writer.** One writer tool in every context, in memory only, never persisted: it must work in repositories with no workflow, and two agents in one directory must not collide over a shared file. Inside a workflow the derived segment is always drawn first and the manual text is appended after it, cleared when the phase changes or closes; outside a workflow the manual text is the whole line. This reconciles the earlier "disabled during a workflow" instruction with the later "append during a workflow" one, and keeps the reason for the first: nothing a model writes can hide a derived fact. Reach: the tool is never declared by default, so it is reachable from a codemode script, and `tw_open` activates it into the phase toolset for workflow skills. One model-invoked skill (`status-notes`) teaches it for the non-workflow case, so no model finds it by accident.

**Step labels.** Appended after the derived segment through the same writer, and in memory only. A purely model-written label cannot be the whole mechanism, because the subagent chain does not wake the agent to write it; the derived segment must stand on its own.

**Children.** Deferred to a planning research task: whether pi-subagents exposes lifecycle events (or run detail) to a sibling extension is not yet verified, and counting children from this extension's own `subagent` launches would be a guess as soon as a child finishes asynchronously.

## Alternatives rejected

- **Persisting the phase in `state.yaml`.** Rejected: schema change, migration step, and a value that can go stale against the artifacts.
- **Inferring the phase from artifacts only.** Rejected: cannot tell a finished phase from a running one, and lags mid-phase.
- **A timer or full poll on every tool result.** Rejected: scans while nothing changed.
- **The extension remembering the counts it wrote.** Rejected: drifts after a migration, an archive, or a hand edit.
- **A second, display-only tool beside a data tool.** Rejected: two names to teach; one tool with `renderResult` does both jobs.
- **Extending `tw_show` with a view flag.** Rejected: inherits a planning-phase tool's disclosure, so it would be unavailable in most phases and outside the workflow.
- **A skill for the effort view.** Rejected by the operator: the command is a command, and the tool description carries discovery.
- **Tool search or an always-declared writer.** Rejected: no `tool_search` tool exists in this harness, and an always-declared writer adds a declaration to every turn.

## Consequences for later phases

- The phase predicate extraction touches the opener code in `src/tools/gates.ts` (phase precondition functions) and must not fork them.
- Two capabilities depend on Pi APIs the spec must read in full before designing: `renderResult` custom rendering, `appendEntry` with a registered entry renderer, and reading `taskWorkflow.status.live` from the settings files.
- One planning task follows: the pi-subagents visibility research.
- `tw_effort_state` needs a name in the package's tool family, a doc page, and README routing; `status-notes` is a new promoted skill and needs the README entry, the `package.json` `pi.skills` entry, the bucket README line, and a docs page.

## Remaining fog

None. Every branch of the design tree was visited; the open item is the research task, not a decision.
