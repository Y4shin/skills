---
type: task
subtype: research
title: What pi-subagents exposes about running children to a sibling extension
status: deprecated
workflow_state: done
blocked_by: []
---

Decide how the live status line reports dispatched subagents, from evidence rather than from a guess.

## Question to settle

What does pi-subagents expose to a sibling extension about its running children: lifecycle events, tool-result detail fields, run ids, or nothing? From that, decide whether the line can report "3 children running: ticket-a, ticket-b" accurately, or whether the effort must settle for a narrower claim.

## What is already known

- This extension sees `subagent` tool calls in its `tool_call` handler, through `isSpawnCall` in `src/core/spawn-guard.ts`, and blocks spawns the phase's agent list does not allow.
- pi-subagents also makes a nested `subagent_launch` tool call per workflow child, which a permission extension can observe.
- An async child returns a receipt immediately and completes later, waking the parent session. Counting from launches alone overcounts until the wake arrives, and the operator rejected a guess.
- The live line is event-triggered and artifact-read. Child state is not an artifact, so its source is whatever pi-subagents exposes.

## What to research

1. The installed pi-subagents version's extension-visible surface: registered events, hook names, exported helpers, and the detail fields its tool results carry.
2. Whether a child's start and finish are observable by a sibling extension without polling, and whether a run id is available at both ends.
3. How the current disclosure mechanism (`tw_open` and `setActiveTools`) and the subagents toolset interact, since the line must not claim a child it cannot confirm.
4. If nothing is exposed: whether a bounded, honest alternative exists, such as reporting the children this extension launched itself with a clear "last known" wording, or dropping the child segment.

## Evidence standard

Cite the installed package's own source or docs with file paths and line numbers. Do not reason from the changelog alone. If the answer is "nothing observable", say so plainly with what was checked, because that is an acceptable finding and it settles the branch.

## Recommended starting answer

Likely "no lifecycle events for siblings", in which case the line reports only what this extension launches and drops the count when the async wake arrives, labelled as last known. Confirm or refute before the spec is written.

## Downstream work this may create

Either a settled child-reporting design for the spec, or a recorded non-goal plus a narrower live line.

## Notes

## Findings

**Question.** What does pi-subagents expose to a sibling extension about its running children: lifecycle events, tool-result detail, run ids, or nothing?

**Answer: it exposes both events and a status request, and the live line can report children accurately.** The finding is positive, so the narrowed fallback is not needed.

Sources are the installed package at `/home/pplattner/.pi/agent/npm/node_modules/pi-subagents`, version `0.88.1` (`package.json`).

### 1. There is a documented extension seam, built for exactly this

`docs/extension-api.md` opens "In-process event-bus RPC": another extension listens on `subagents:rpc:v1:ready`, sends on `subagents:rpc:v1:request`, and reads `subagents:rpc:v1:reply:<requestId>`. The request methods are `ping`, `status`, `manage`, `spawn`, `steer`, `interrupt`, `stop`, `resume`, `cost`.

The doc's own section "Refresh a host view without polling" (about lines 145 to 155) is written for "a host that shows background subagent activity (an editor panel, a footer, a status bar)": subscribe to the event names, read `status` once at start, then read `status` again on each event, coalescing bursts to about one read per 250 ms. Our live line is that host.

### 2. The event names, confirmed in source

`src/shared/types.d.ts:2441` to `2462`:

- `SUBAGENT_ASYNC_STARTED_EVENT = "subagent:async-started"`
- `SUBAGENT_ASYNC_COMPLETE_EVENT = "subagent:async-complete"`
- `SUBAGENT_PROCESS_TERMINAL_EVENT = "subagent:process-terminal"`
- `SUBAGENT_CHILD_STATUS_EVENT = "subagent:child-status"`
- `SUBAGENT_JOBS_CHANGED_EVENT = "subagent:jobs-changed"`, documented there as "Payload is only `{ version: 1 }`: a hint for hosts to read `status` again, not a description of the change."
- Also present and not needed here: `SUBAGENT_FOREGROUND_COMPLETE_EVENT`, `SUBAGENT_CONTROL_EVENT`, `SUBAGENT_STEERING_NOTICE_EVENT`.

`subagent:child-status` carries a real payload (`SubagentChildStatusEvent`, `src/shared/types.d.ts:2466`): `runId`, `childId`, `status: "started" | "stopping" | "stopped"`, `ts`, and optional `stepIndex`, `agent`, `childRunId`, `workflowKey`, `phase`, `label`.

### 3. What the status read gives a footer

`docs/extension-api.md` "Fleet status DTO": a successful `status` reply with capability `fleetStatus: { version: 1 }` includes `data.fleet` as `{ version, entries, totalActive, omitted }`, where each entry has an opaque `key`, `agent`, optional `role`, `model`, `effort`, a caller-facing `goal`, `startedAt`, and token counts. The DTO "intentionally never exposes run, async, or tool IDs", so it is a display surface, which is what the line needs. `data.asyncSnapshot.runs[].id` carries async run ids when a run id is genuinely needed.

Foreground children are separate: "Their progress arrives as updates to the parent's `subagent` tool call (Pi's `tool_execution_update` events), with the `details.results[]` rows", and those rows carry a numeric `index` stable across snapshots.

### 4. The constants are not importable

`package.json` `exports` has a `./shared-types` subpath, but `src/api/shared-types.d.ts` re-exports only types, no `SUBAGENT_*` constants (checked: zero `SUBAGENT_` matches in that file). The extension must either hardcode the literal strings `subagent:jobs-changed`, `subagent:child-status` and the RPC channels, or accept a version bump risk. Hardcoding is the only option that does not reach into the package's private tree.

### 5. Caveats that belong in the spec

- The event fires only in sessions with a UI; print mode and SDK embeddings get nothing. Our surface exists only with a UI, so this does not bite, but the reader must not treat silence as "no children".
- Events are not replayed after a restart, so the line must read status once at session start before trusting events.
- The doc states `pi.events` is in-process only and does not reach separate Pi processes.

## Recommendation

Adopt child reporting on the live line, sourced from the RPC `status` call under a `ping` capability check, refreshed on `subagent:jobs-changed` and `subagent:child-status` with coalescing, and falling back to nothing (never to a guessed count) when `ping` reports no `fleetStatus` capability. For foreground children, read the `subagent` tool call's `tool_execution_update` details instead. Confidence: high. Every claim above is from the installed version's own docs or TypeScript source, with paths given.

## Impact on dependents

- The map's non-goal "No counting of subagents from this extension's own launches before the research task has reported" is satisfied: the count comes from pi-subagents, not from our launches.
- The spec must define the coalescing window and the capability fallback, and must decide what the line shows when `omitted > 0` (the DTO's bounded window overflow).
- The child segment is a third writer to the line beside the derived phase segment and the manual note; its precedence must be fixed in the spec (derived, then children, then manual note reads best).
- No new dependency is needed: `pi.events` is part of the extension API, and the package is already an installed peer.

## Unresolved questions

One: whether `status` replies stay cheap enough to call on every `jobs-changed` burst while a child streams output. The doc warns the event "can be about once per second per run" during streaming, which is why the documented coalescing exists; the spec should adopt that window and measure nothing further.
