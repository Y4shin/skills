---
type: deviation report
title: Deviation report for live-line-children-segment
status: stable
---

## Deviation report: live-line-children-segment

### API surface changes

- **Planned:** a "subagent client (impure, injected bus)" module that performs
  the `ping` at session start, one `status` read per coalesced job event, turns
  the fleet rows into the child segment, reads foreground children from the
  `subagent` tool call's own progress updates, and answers "unknown" for every
  failure mode. Event and channel names are literal strings, because the peer
  exports types only. Contract: "never a count without a source; absence removes
  the segment". Ticket 4 recorded that `refreshLiveLine` accepts no child source,
  so ticket 5 adds "one hook there".
- **Actual:** one new module plus one optional parameter on three existing
  functions.
  - `src/subagent-client.ts` (new, a path the architecture's layout does not
    name): `createSubagentClient({ bus?, onChange? })` returning
    `SubagentClient { ping, segment, observeForeground, clearForeground, dispose }`;
    `registerSubagentChildren(pi, client)` (the `subagent` `tool_execution_update`
    and `tool_execution_end` listeners); `childSegmentText(rows)`;
    `ChildRow { agent, goal }`; `EventBusLike`; and the exported constants
    `SUBAGENT_RPC_REQUEST_EVENT`, `SUBAGENT_RPC_REPLY_PREFIX`,
    `SUBAGENT_JOBS_CHANGED_EVENT`, `SUBAGENT_RPC_VERSION`.
  - `src/live-line.ts`: new `ChildSegmentSource = () => string | null`, and
    `refreshLiveLine`, `createLiveLine`, `registerLiveLine` each gain one
    optional trailing `children?: ChildSegmentSource`. The source is read at draw
    time inside a `try/catch`, so a throwing source loses only the child segment
    and the derived line still draws. Three-argument callers are unchanged, which
    is why `tests/live-line.test.ts` and `tests/gate-factory.test.ts` needed no
    edit.
  - `src/pi.ts`: `createSubagentClient({ bus: pi.events, onChange })` in the
    operator-surface block, `registerSubagentChildren(pi, client)`,
    `registerLiveLine(pi, undefined, () => subagentClient.segment())`, a
    `subagentClient.ping()` added inside the existing `session_start` handler,
    and a `liveContext`/`liveLine` late-bound pair so the client's asynchronous
    reply can schedule a redraw.
  - The composition module is unchanged: the client hands `composeLiveLine` a
    **pre-rendered string** through ticket 4's existing `children?: string | null`
    input, so the segment order, the ` · ` join and the note-last guarantee stay
    owned by `src/core/status-line.ts`.
- **Impact:** ticket 6 (`status-note-tool-and-skill`) adds its note source the
  same way, as ticket 4 predicted, and the end-of-effort pass now has two
  trailing optional parameters to unify into one segment-source map. Nothing in
  ticket 5 breaks a ticket 1 to 4 caller: the new parameter is optional and last,
  and `SubagentClientOptions.bus` is optional so a test stub without `pi.events`
  (the `tests/gate-factory.test.ts` stub) degrades to a null segment instead of
  throwing. `src/subagent-client.ts` is new surface that dependent tickets may
  import; the literal channel constants are now the single place those strings
  live.

### Abstraction usage

- Used/was specified: **yes**, with three behaviour choices the spec left open.
  - The count is asked for, never remembered: one `ping` per client, then one
    `status` request per coalesced job-event burst (`setTimeout(..., 0)` behind a
    `statusQueued` flag, so six events produce one read and separate bursts
    produce separate reads). Nothing is cached across refreshes, and
    `applyStatusReply` replaces `fleetRows` wholesale rather than merging, so a
    finished child leaves on the next read.
  - Nothing is persisted. The store is four closure variables; the test snapshots
    `docs/tasks` byte-identical across a full cycle.
  - The peer is not imported: the client speaks only over the injected
    `EventBusLike`, and matches ticket 4's `Seams` entry ("literal channel names,
    no import of the peer's internals, capability-gated").
  - Foreground children cost no status request: they arrive via
    `tool_execution_update` on `subagent`, are filtered to `status === "running"`
    or `"pending"`, and clear on `tool_execution_end`.
  - Every failure mode returns `null`: absent capability, silent peer (the
    pending reply handler simply never fires), `success !== true`, a missing
    `data.fleet`, non-list `entries`, an entry without a string `agent`, and a
    non-object reply. Five reply shapes are tested.
  - The extension entry extends the existing single `session_start` handler with
    the ping rather than adding a second one, keeping
    `tests/gate-factory.test.ts`'s "exactly one `session_start` handler"
    assertion green.
  - Reused, not rebuilt: ticket 4's composition slot, the existing coalescer
    (`schedule`), and the existing `setStatus` surface.

### Out-of-scope changes

- `src/pi.ts` gains in-process state the ticket does not name: `liveContext`
  (the latest session `ExtensionContext`) plus a nullable `liveLine`, so the
  client's asynchronous status reply can schedule a redraw through the existing
  coalescer. A stale context fails open inside the coalescer's `try/catch`. The
  ticket says the segment "is asked for, never remembered"; this remembers a
  *context*, not a count, but it is a new field on the entry.
- `SubagentClientOptions.bus` is optional purely so a stub without `pi.events`
  does not throw. Defensible, not specified.
- Foreground rows **replace** fleet rows rather than joining them:
  `segment()` uses `foregroundRows` when it is non-empty and `fleetRows`
  otherwise. The spec describes the two sources but never says they are mutually
  exclusive, so a foreground `subagent` call hides background children that the
  fleet is reporting during that window. The result file states this as a
  deliberate de-duplication; it is also an unreported loss of visible rows.
- The capability gate tests presence, not truth: `fleetStatus` counts as
  advertised whenever it is not `undefined` and not `null`, so a peer replying
  `fleetStatus: false` is treated as capable, subscribes to job events and issues
  status reads that can never yield a segment. The line still draws nothing (the
  acceptance criterion holds), but a peer that explicitly declines is asked
  anyway.
- `SUBAGENT_JOBS_CHANGED_EVENT` is exported from `src/` but never read there: the
  client subscribes to whatever channel the ping advertises
  (`events.jobsChanged`). Only the test imports the constant, so the
  implementation result's "keeps the literal fallback constant" describes a
  fallback path that does not exist in `src/`.
- `dispose()` is exported and never called from `src/`. It also does not guard
  the in-flight ping/status reply handlers, so a reply arriving after `dispose()`
  would re-subscribe to `jobsChanged` and set `capable` back to true. Latent
  rather than live, since nothing calls it today.
- Child goals are not length-bounded. `oneLine` collapses whitespace but leaves
  length alone, so a long agent task string goes into the footer verbatim. The
  note tool (ticket 6) is specified with a bound; the child segment is not.
- No foreign test was edited. `docs/tasks/workflow-visibility/.../` gained no
  files from the implementation commit, and `docs/tasks/state.yaml` is dirty in
  the worktree from dispatch's pointer change, not from this ticket.

### Ticket doc update needed?

**Yes.** Append to `## Implementation notes`:

- Where the code lives: `src/subagent-client.ts` (`createSubagentClient`,
  `registerSubagentChildren`, `childSegmentText`, `ChildRow`, `EventBusLike`, the
  four literal channel constants), the optional `ChildSegmentSource` hook on
  `refreshLiveLine`/`createLiveLine`/`registerLiveLine` in `src/live-line.ts`,
  and the wiring plus `ping()` in `src/pi.ts`. The composition module is
  untouched: the client hands it a pre-rendered string.
- Segment format, chosen here because the spec named none:
  `2 children: tdd-worker (implement alpha), reviewer (review beta)`, singular
  `1 child: ...`, `null` for zero rows. Goals are stripped to one line; an entry
  with no goal draws the agent name alone; an entry with no agent is dropped.
- Fleet rows come from `reply.data.fleet.entries`, requiring `success === true`,
  an object `data.fleet`, an array `entries`, and a string `agent` per entry;
  `goal` falls back to `role`, then empty. Anything else clears the segment.
- Coalescing is a `statusQueued` flag plus one `setTimeout(..., 0)`; the timer is
  not reset per event, so a burst of N events in one tick is exactly one read.
- Foreground precedence: while a `subagent` call is in flight its
  running/pending progress rows are the segment and the fleet is not drawn;
  `tool_execution_end` clears them.
- The capability ping runs once per session inside the existing `session_start`
  handler. No capability means no subscription and no status request for the
  session; there is no late re-ping.
- The status reply is asynchronous, so the segment lands on the redraw the
  client's `onChange` schedules, not in the same `refreshLiveLine` call that
  triggered the burst. The entry keeps the latest `ctx` in `liveContext` for
  that, and a stale context fails open.
- `SubagentClientOptions.bus` is optional so a stub without `pi.events`
  (`tests/gate-factory.test.ts`) degrades to a null segment instead of throwing.

### User attention needed?

**Yes**, on three points, none of them blocking.

1. **Foreground rows hide fleet rows.** `segment()` returns foreground rows
   whenever any exist. If an operator runs a foreground `subagent` while
   background children are also running, the footer names only the foreground
   ones, which reads as "one child" while the fleet reports more. The spec
   describes both sources but never their precedence; the implementation chose
   replacement. If instead the two should merge (with de-duplication on
   `agent`/`key`), this is the ticket where that belongs.
2. **The capability gate accepts a declining peer.** Any non-null `fleetStatus`
   counts as advertised, so `fleetStatus: false` still subscribes and issues
   status reads. Tightening the check to require a truthy or object value is a
   one-line change, but it should be verified against the peer's advertised shape
   first: this repo carries no pi-subagents type dependency, which is also why
   `SUBAGENT_JOBS_CHANGED_EVENT` has no reader in `src/` and the "literal
   fallback constant" in the implementation result does not exist.
3. **`dispose()` is unused and unsafe if adopted.** Nothing calls it, and a reply
   arriving after `dispose()` re-subscribes and flips `capable` back on. Either
   call it from a session-shutdown path with a `disposed` guard inside the reply
   handlers, or drop it; as it stands it is exported surface that promises
   teardown it does not deliver.
