---
type: ticket
subtype: feature
title: Treat a declining pi-subagents peer as unsupported
status: deprecated
workflow_state: done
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

## Implementation notes

The capability gate now reads the value of `fleetStatus`, not its presence: `src/subagent-client.ts:216` replaces the old `=== undefined || === null` test with `if (!capabilities.fleetStatus) return;`, after the `isRecord` guards and before the unchanged `events.jobsChanged` guard. A peer answering `false`, `0`, `""`, `null` or nothing gets no subscription, no `status` request and no segment; `true` or the descriptor object subscribes as before.

Truthiness alone covers both accepted shapes, because every object is truthy; a separate object branch would be dead code. No pi-subagents type import was added, and the accepted shapes are pinned in `tests/live-line-children.test.ts` (five declining answers, two accepting, one fleet-without-events pin). The pre-existing failure-mode tests are byte-identical.

The landing step also hit one non-code snag: the untracked deviation report carried an em-dash, and the corpus test scans untracked files, so the suite was red until the punctuation was corrected before the report was committed.
