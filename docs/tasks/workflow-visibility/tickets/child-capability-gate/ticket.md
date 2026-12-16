---
type: ticket
subtype: feature
title: Treat a declining pi-subagents peer as unsupported
status: stable
workflow_state: ready
blocked_by: []
size: s
---

The child segment's capability gate tests presence, not truth. In `src/subagent-client.ts`, any non-null `fleetStatus` in the `ping` reply counts as advertised, so a peer that answers `fleetStatus: false` is subscribed to job events and asked for `status` on every burst, and can never yield a segment. No count is shown, so no acceptance criterion breaks, but the exchange is wasted and the code says the opposite of what it means.

## What to build

Require the capability to be truthy or an object, not merely present.

- `fleetStatus: false`, `0`, `""`, `null` or absent means unsupported: no job-event subscription, no `status` request, no segment.
- `fleetStatus: true` and an object (the shape the peer documents) mean supported.
- Keep the existing `events.jobsChanged` handling; a peer that advertises the fleet but not the event channel still yields no segment.
- This repo carries no pi-subagents type dependency, so the accepted shapes are asserted in tests, not in a type import.

## Acceptance criteria

- [ ] A peer replying `fleetStatus: false`, `0`, `""`, `null` or with the field absent produces no segment and zero `status` requests.
- [ ] A peer replying `fleetStatus: true` or an object, with `events.jobsChanged`, produces the segment from the fleet rows.
- [ ] The existing failure-mode tests (silent peer, failed reply, missing fleet, malformed entries) still pass unchanged.

## Context

- `src/subagent-client.ts` holds `createSubagentClient` and the ping handling.
- `tests/live-line-children.test.ts` holds the fake bus and the capability cases.
- The effort's architecture, ticket 5, describes the shipped presence-only gate.
