---
type: map
title: Live phase status and effort state visualization
status: deprecated
ready_for_spec: true
---
# Live phase status and effort state visualization

## Destination

The operator can see, without leaving the terminal or paying model context, two things.

First, while a workflow skill runs, a footer line names the phase and the position inside it: which planning task, which ticket, how many of the effort's artifacts of that kind are done. Its detail level is a setting. It clears when no workflow skill is open, and it never claims a fact the artifacts do not support.

Second, on demand, one named effort renders as a timeline: the phases in order, each marked through, current, or not started from the same predicates the phase openers gate on, and, inside the current phase, the per-artifact state. The operator reaches it by typing `/effort-status <effort>`, which draws a transcript entry that never enters model context, and the model reaches the same rendering through `tw_effort_state`, which costs one line of context and draws the same block in the answer.

The same footer surface takes a short in-memory note from the model, appended after the derived segment during a workflow and standing alone outside one, so a session with no workflow in the repository still has a place to say what it is doing. One skill teaches that writer so no model finds it by accident.

## Constraints

- Native Pi extension surfaces only: `ctx.ui.setStatus`, `ctx.ui.setWidget`, `pi.registerCommand`, `pi.appendEntry` with `pi.registerEntryRenderer`, `renderResult` on a tool, and tool `exposure`. No external TUI, no separate process, no terminal escape output of our own.
- A tool result always enters model context, and `registerMessageRenderer` messages do too; `excludeFromContext` exists only on direct bash output. The operator-invoked view therefore goes through `appendEntry`, and the model-invoked view keeps its text payload to one line.
- The extension already observes `tool_call` for `subagent` launches and knows the open skills from `getActiveTools`; the phase is not written anywhere on disk.
- Artifact truth: phase completion predicates must come from the artifact tree, which is also what the openers gate on.
- pi-subagents 0.88.1 is the installed peer. Its extension seam is `pi.events` with the request channel `subagents:rpc:v1:request` and the reply channel `subagents:rpc:v1:reply:<requestId>`; the event names are `subagent:jobs-changed` and `subagent:child-status`. Its public `./shared-types` subpath exports types only, so these strings live in this repository.
- Package changes keep skill registration, README references, human-facing docs, and workflow routing in sync, with no em-dashes in prose.

## Non-goals

- No phase or step is written to `docs/tasks/state.yaml`. The live segment is in-process only, so it must never become a second source of truth beside the artifacts.
- No timer, background loop, or polling loop. The line refreshes on events, never on a clock.
- No new status-data tool beside the existing ones. `tw_state`, `tw_show`, `tw_frontier` and `tw_list` stay data-shaped; the effort view is the one presentation surface over them.
- No skill for the effort view. Its discovery is the tool description plus the command; a skill would duplicate both.
- Nothing a model writes can replace or hide a derived fact on the live line.
- No child count inferred from this extension's own `subagent` launches. Child state comes from pi-subagents' own status reply, and the line shows no child count at all when pi-subagents does not advertise the capability.
- No import of pi-subagents internals: the event names and RPC channels are literal strings in this repository, because the package's public `./shared-types` subpath exports types only.
- No change to the workflow's phase gates, and no second copy of a gate predicate: the view calls the same functions the openers call.
- No work on the eval harness, the telemetry backend, repo gating, or the migration tool.
- No em-dashes in any prose this effort writes; no write into pi's installed package trees.

## Non-negotiable facts

**Success test:** On a full workflow run, the footer line names the running phase and the correct position inside it at every phase, and both `/effort-status <effort>` and a model call to `tw_effort_state` render the same timeline from the same artifact state; the operator confirms both by eye, and the command's rendering leaves the model context untouched.

- The live segment's phase comes from the extension's in-process open-skill state; its counts come from one bounded artifact read per refresh event.
- Detail level is read from `taskWorkflow.status.live` (`off`, `phase`, `position`, `detail`), defaulting to `position`, with the project settings file overriding the user one.
- The line clears when no workflow skill is open.
- The child segment reads pi-subagents through its in-process RPC `status` call, guarded by a `ping` capability check, refreshed on `subagent:jobs-changed` with a coalescing window, and shows nothing rather than a guess when the capability is absent or the reply omits it.
- `/effort-status` renders through `appendEntry` plus a registered entry renderer, and adds nothing to model context.
- `tw_effort_state` returns a minimal text result and draws the same block through `renderResult`.
- Both surfaces render from one renderer, and both read phase completion from the same predicates the openers gate on, extracted rather than copied.
- The line draws its segments in one fixed order: derived phase and position, then running children, then the manual note.
- The manual writer is one tool, in memory only, available in every context, appended after the derived segment inside a workflow, cleared on phase change and close, never declared by default, reachable from a codemode script, and activated into the phase toolset by `tw_open`.
- One model-invoked skill teaches the manual writer; it is registered in `package.json` `pi.skills`, referenced in the top-level README, listed in its bucket README, and carries a docs page.

## Decisions so far

- Phase is read from the extension's in-process open-skill state; `state.yaml` keeps only the `map` and `task` pointers. (`settle-non-negotiables`)
- Refresh is event-triggered and artifact-read: listeners on `tool_execution_end`, `tw_open`, `tw_close` and `session_start` fire one bounded scan; no timer, no remembered counts. (`settle-non-negotiables`)
- Position counts against the whole effort, as done plus the running artifact over the effort's total of that kind. (`settle-non-negotiables`)
- Detail level lives at `taskWorkflow.status.live` with values `off`, `phase`, `position`, `detail`, default `position`; project settings override user settings. (`settle-non-negotiables`)
- The effort view is one presentation surface: `/effort-status <effort>` renders a transcript entry through `appendEntry` plus an entry renderer, and `tw_effort_state` returns a minimal text result while drawing the same block through `renderResult`. Both share one renderer. (`settle-non-negotiables`)
- Phase completion in the view mirrors the openers' gate preconditions, through functions extracted from the openers and called by both, never a copy. (`settle-non-negotiables`)
- The manual writer is a single in-memory tool available in every context: appended after the derived segment inside a workflow, cleared on phase change and close, the whole line outside a workflow. It is never declared by default, is reachable from a codemode script, and `tw_open` activates it into the phase toolset. (`settle-non-negotiables`)
- One model-invoked skill, `status-notes`, teaches the manual writer. The effort view gets no skill. (`settle-non-negotiables`)
- Subagent reporting on the live line is settled and available: pi-subagents exposes an in-process event-bus RPC (`ping`, `status`, `cost`), the events `subagent:jobs-changed` and `subagent:child-status` with their payloads, and a `data.fleet` display DTO with agent, goal and tokens; child state is therefore read from pi-subagents, never inferred from this extension's launches. Foreground children come from the `subagent` tool call's `tool_execution_update` rows instead. (`research-subagent-visibility`)

## Fog


