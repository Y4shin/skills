---
type: ticket
subtype: feature
title: "Live footer line: running subagents from pi-subagents"
status: stable
workflow_state: ready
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
