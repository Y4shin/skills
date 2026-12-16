---
type: deviation report
title: Deviation report for child-capability-gate
status: stable
---

## Deviation report: child-capability-gate

### API surface changes
- **Planned:** No API surface change. The architecture's follow-on ticket
  (`child-capability-gate`) scopes the work to the ping handler in
  `src/subagent-client.ts`: `fleetStatus` counts as advertised only when it is
  truthy or an object; `false`, `0`, `""`, `null` and absence mean unsupported;
  `events.jobsChanged` handling unchanged; no pi-subagents type import, the
  accepted shapes pinned in tests.
- **Actual:** As planned. The gate at `src/subagent-client.ts:216` is now
  `if (!capabilities.fleetStatus) return;`, replacing the old
  `=== undefined || === null` presence test, with a comment naming the declining
  shapes. `createSubagentClient`'s signature, the `SubagentClient` /
  `SubagentClientOptions` / `EventBusLike` / `ChildRow` interfaces, the three
  channel-constant exports, `childSegmentText`, `registerSubagentChildren` and
  the segment text format are byte-identical to the base branch. Diff is 11
  lines in `src/subagent-client.ts` (3 removed, 8 added) and 86 added test
  lines.
- **Impact:** None on dependent tickets. `child-goal-bound` and
  `shared-status-helpers` both touch `src/subagent-client.ts`, but neither
  depends on the gate's shape: `child-goal-bound` edits `childSegmentText`, and
  the gate is upstream of every path that produces rows. A peer that declines
  now produces zero `status` requests, which can only reduce traffic for
  downstream work; no consumer observes the difference.

One nuance worth recording: the spec's phrase "truthy or an object" is
implemented as truthiness alone. Every object is truthy, so the two are
equivalent for the documented shapes (`true`, a descriptor object) and the
implementation is correct, but the looser test also accepts shapes neither the
spec nor the tests enumerate: a non-empty string (`"false"`), a number other
than `0`, an array, a function. Those are all outside what the peer documents,
so this is a theoretical breadth, not a defect; no test pins them either way.

### Abstraction usage
- Used/was specified: yes. The change stays behind the injected bus: no
  import of pi-subagents, no new literal channel name in `src/`, and the
  existing `isRecord` guard and `jobsChanged` channel learned from the ping
  reply are untouched. The capability shapes are asserted in tests rather than
  imported, exactly as the ticket requires.

### Out-of-scope changes
- None in code or tests. No files outside `src/subagent-client.ts` and
  `tests/live-line-children.test.ts` were modified.
- Documentation debt left behind, deliberately and in line with the ticket's
  scope: `docs/tasks/workflow-visibility/architecture.md` still asserts the old
  behaviour in two places, both now false.
  - lines 466-467 (ticket 5's risk list): "The capability gate tests presence,
    so a peer replying `fleetStatus: false` still subscribes and still yields
    nothing."
  - lines 547-548 (limitations): "The capability gate accepts a peer that
    answers `fleetStatus: false`."
  The effort's coherence/documentation pass owns that text; this report is the
  record that it needs changing.
- Pre-existing and unrelated: `docs/tasks/state.yaml` was already modified in
  the working tree before this ticket started, left untouched and unstaged.
  Nothing is staged.

### Ticket doc update needed?
Yes. The ticket has no `## Implementation notes` section yet; append:

> ## Implementation notes
>
> Gate is `if (!capabilities.fleetStatus) return;` in the ping handler
> (`src/subagent-client.ts:216`), preceded by the existing `isRecord` guards on
> `reply`, `reply.data` and `capabilities`. Truthiness alone covers both
> accepted shapes; the spec's "truthy or an object" needs no separate object
> branch because every object is truthy, and adding one would be dead code.
>
> Tests in `tests/live-line-children.test.ts`, `the capability gate` describe,
> driven by the existing fake bus and `pingReply` seam: five declining answers
> (`false`, `0`, `""`, `null`, absent) each assert `segment() === null` and
> `statusRequests() === 0`; two accepting answers (`true`, descriptor object)
> each assert one status request and the exact segment text; one pin that a
> fleet-advertising peer with no `events.jobsChanged` still yields no segment
> and no status request. RED discriminated for three of the five declining
> shapes (`false`, `0`, `""`, expected 0 received 1 status request); `null`
> and absence already passed and are pins, not reproductions.
>
> Verification: `npx vitest run tests/live-line-children.test.ts` (32 passed),
> `npx vitest run` (36 files, 1758 tests, passing), `npm run typecheck` and
> `npm run typecheck:tests` clean.
>
> Architecture follow-up: `architecture.md` lines 466-467 and 547-548 still
> describe the presence-only gate and are now false; owned by the coherence
> pass.

### User attention needed?
No. Scope held, no public API surface differs, and every acceptance criterion
is met by the diff. The only open item is documentation text in the effort's
architecture document, which the coherence pass already owns.
