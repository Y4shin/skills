---
type: ticket
subtype: feature
title: "Live footer line: running subagents from pi-subagents"
status: deprecated
workflow_state: done
blocked_by:
- live-line-derived-segment
size: m
---

## What to build

When pi-subagents is running children, the live line names them: how many, and what they work. When it finishes, they leave the line. When the peer cannot report, the segment disappears rather than guessing.

The child state is asked for, never remembered. At session start the extension asks the peer what it can do; when the peer advertises a fleet status and job events, the extension reads the fleet on each coalesced job event and turns the visible rows into the segment. Foreground children are read from the progress rows the peer already attaches to its own tool call, not by asking for status.

Every failure mode degrades to no segment: an absent capability, a silent peer, a reply that omits the fleet, or a malformed reply. A count is never inferred from the extensions's own launches.

## Acceptance criteria

- [ ] With a peer that advertises the capability and reports two running children, the line names both and their goals.
- [ ] When a child finishes, the next coalesced refresh removes it.
- [ ] With a peer that does not advertise the capability, the line shows no child segment and no error.
- [ ] With a peer that does not answer at all, the line shows no child segment and the derived segment keeps working.
- [ ] A burst of job events produces one status read, not one per event.
- [ ] Foreground children appear without a status request.
- [ ] The client is tested against a fake event bus covering: capability present, capability absent, silent peer, malformed reply, and a burst.
- [ ] Nothing about the child segment is persisted, and no count survives a refresh.

## Blocked by

- `live-line-derived-segment`: the child segment is a slot in the composition that ticket defines.

## Implementation notes

The child segment is a new module plus one optional hook. `src/subagent-client.ts` carries the pi-subagents client over an injected event bus: literal channel constants (`subagents:rpc:v1:request`, `subagents:rpc:v1:reply:<id>`, `subagent:jobs-changed`), one capability `ping` at session start, one `status` read per coalesced burst of job events, and `childSegmentText(rows)` rendering `N children: agent (goal), ...` (singular `1 child:`, `null` for zero rows). The fleet comes from `reply.data.fleet.entries`, requiring `success === true`, an object `data.fleet`, an array `entries`, and a string `agent` per entry; `goal` falls back to `role`, then empty. Every failure mode (absent capability, silent peer, failed reply, missing fleet, malformed entries) degrades to `null`, never to a guessed count.

Foreground children arrive from the `subagent` tool's own `tool_execution_update` progress rows, filtered to running or pending, and cost no status request; they clear on `tool_execution_end`. `src/live-line.ts` gained one optional trailing `ChildSegmentSource` on `refreshLiveLine`/`createLiveLine`/`registerLiveLine`, read at draw time inside a `try/catch`, so a throwing source loses only the child segment and the derived line still draws. `src/pi.ts` wires the client to `pi.events`, pings inside the existing single `session_start` handler, and schedules the redraw from the client's `onChange`. The composition module is unchanged: the client hands `composeLiveLine` a pre-rendered string through the `children` slot ticket 4 defined, so segment order, the ` · ` join and note-last stay owned by the composition.

Coalescing is a `statusQueued` flag plus one `setTimeout(..., 0)`; the timer is not reset per event, so a burst of N events in one tick is exactly one read. The status reply is asynchronous, so the segment lands on the redraw the client's `onChange` schedules, not in the same `refreshLiveLine` call that triggered the burst; the entry keeps the latest `ctx` in `liveContext` for that, and a stale context fails open. `SubagentClientOptions.bus` is optional so a stub without `pi.events` (the gate-factory stub) degrades to a null segment instead of throwing. Nothing is persisted; a count never survives a refresh.

Known deviations, also in the deviation report: foreground rows replace rather than merge with fleet rows, so a foreground `subagent` call hides background children during that window; the capability gate treats any non-null `fleetStatus` as advertised even when it is `false`; `SUBAGENT_JOBS_CHANGED_EVENT` has no reader in `src/`; `dispose()` is exported, never called, and does not guard in-flight reply handlers; child goals are not length-bounded. None breaks a stated acceptance criterion.

Tests: `tests/live-line-children.test.ts` (22 tests) covers capability present with two children and their goals, a finished child leaving on the next read, capability absent (zero status requests), a silent peer with the derived segment still drawing, a burst of six events producing one status read, foreground children without a status request, and the malformed reply shapes. The full suite (1719 tests) passes on the merge target.

Residual risks: a session-start ping that finds no peer is not retried, so a peer appearing mid-session stays invisible until the next session; the asynchronous status reply means the segment lands on the next redraw, so a dropped `onChange` delays it by one refresh.
