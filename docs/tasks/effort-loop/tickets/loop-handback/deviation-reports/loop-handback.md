---
type: deviation report
title: Deviation report for loop-handback
status: stable
---

## Deviation report: loop-handback

### API surface changes

- **Planned (arch §8, first bullet):** `pi.setActiveTools` adds the close tools
  (the changeset writer, the archive tool, and the release helpers the landing
  needs) to the active set and keeps the existing ones. Arch "Module layout"
  says whatever the command needs is named once in `src/disclosure.ts`.
  - **Actual:** `src/disclosure.ts` exports `HAND_BACK_CLOSE_TOOLS =
    ["tw_write_changesets", "tw_archive_effort", "tw_release_plan",
    "tw_release_apply"]`; `activateCloseTools` reads
    `deps.getActiveTools?.() ?? []`, unions the list with `Set`, and calls
    `deps.setActiveTools(after)`. Two of the four (`tw_release_plan`,
    `tw_release_apply`) are already in `ALWAYS_DECLARED` and registered with
    `activeByDefault: true` (`src/tools/release.ts:243,264`), so they are
    already active in a default session; the effective activation is
    `tw_write_changesets` and `tw_archive_effort`. Idempotent and harmless, but
    the "release helpers" clause is a no-op in practice.
  - **Impact:** later tickets and docs that describe the hand-back should say
    it activates the changeset writer and the archive tool; the release pair is
    named only defensively. `registerLoopCommand` wires the active-tool seams
    only when *both* `pi.getActiveTools` and `pi.setActiveTools` are functions
    (`activeSeams`), so an API carrying only the setter gets no activation at
    all, while `createLoopCommandHandler` with a bare `setActiveTools` seam
    still calls it with the close list.

- **Planned (arch §8, bullets 2 and 3; ticket doc first two bullets):**
  `pi.appendEntry` records the run's timeline (state reached, tickets worked,
  tickets created, the stop or acceptance); `pi.sendMessage(..., {
  triggerTurn: true })` sends the compact summary (state, what ran, what was
  created, what needs the operator).
  - **Actual:** `EFFORT_LOOP_ENTRY = "task-workflow.effort-loop"` with data
    `{ effort, state, ran, worked, created, needsOperator, accepted }`, and
    `EFFORT_LOOP_SUMMARY_MESSAGE = "task-workflow.effort-loop-summary"` with
    `{ customType, content, display: true }` and `{ triggerTurn: true }`
    (matching `ExtensionAPI.sendMessage`'s
    `Pick<CustomMessage, "customType" | "content" | "display" | "details">`
    plus `{ triggerTurn?: boolean }`). Both exports, plus
    `EffortLoopEntryData`, `HandBackMessage`, `HandBackMessageOptions`, and
    `OPERATOR_STOP_REASON = "operator stop: the run was cancelled"`, are new
    public surface. The entry and message are written **only** on the accepted
    live hand-back: a stop, or a print-mode run reaching acceptance, appends no
    entry and sends no message.
  - **Impact:** the architecture's "the stop or acceptance" is met for
    acceptance only; a live-session operator stop leaves nothing on the
    timeline (only `report.text` through `notify`). `EffortLoopEntryData.accepted`
    is therefore always `true` at the one call site that builds it, a dead
    branch that will mislead the next reader. The ticket doc's own bullet list
    and acceptance criteria only ask for the entry on the accepted hand-back,
    so the two documents disagree; the implementer followed the ticket doc.

- **Planned (arch §8, fourth bullet):** in a non-live session (`ctx.hasUI`
  false, print mode) the same summary is returned as the command's output and
  no turn is triggered.
  - **Actual:** `handBack(deps, report, live)` returns the summary text in both
    modes; the handler stores it in the new `LoopReport.summary` field and
    appends it to `report.text` via `describe()`. In print mode nothing is
    activated, no entry is appended, and no message is sent.
  - **Impact:** `LoopReport` gains `summary: string` and `stopped: boolean`
    (both defaulted in every early-return report). Note the host discards the
    command handler's return value (`agent-session.js:1709`, `await
    command.handler(args, ctx)`), so "returned as the command's output" reaches
    an operator only through `ctx.ui.notify(report.text)`, and print mode wires
    no `ui.notify`. That channel is inherited from ticket 1's report shape, not
    introduced here, but it means criterion 3 holds at the deps level, not
    necessarily in a real print run.

- **Planned (arch §3 delegation contract):** `cancelDelegation(deps, nodeId)`
  "emits the delegation cancel event; the command calls it on operator stop".
  Arch §8's cancel acceptance (ticket doc, fourth bullet) requires an operator
  stop to cancel the in-flight delegation at the next step boundary, report,
  and leave the tree re-derivable. No seam was named for how a stop reaches
  the command handler.
  - **Actual:** rather than the command tracking an in-flight node id and
    calling `cancelDelegation`, `delegate` grew `DelegateDeps.signal?:
    AbortSignal`; an abort listener emits `prompt-template:subagent:cancel`
    with `{ requestId, ownerRunId, nodeId }` and settles the awaited delegation
    as `cancelled`. `LoopCommandDeps.stop?: AbortSignal` (with `ctx.signal`
    fallback) is threaded as an optional `signal` on the deps interfaces of
    `chain.ts`, `closeout.ts` (both `CloseoutDeps` and `LevelReconcileDeps`),
    `effort-pass.ts`, and `review-loop.ts`; `registerLoopCommand` wires `stop:
    ctx.signal`. `cancelDelegation` keeps working and keeps its tests
    (`tests/loop-delegation.test.ts:528,548,574`) but now has **no production
    caller**.
  - **Impact:** the production stop path is inert. `ExtensionContext.signal` is
    `agent.signal`, which is `this.activeRun?.abortController.signal`
    (`pi-agent-core` `agent.js:217`) and is documented "undefined when the
    agent is not streaming"; a slash command runs while the session is idle, so
    `ctx.signal` is normally `undefined` and `deps.stop` is never set. Only the
    injected-seam test exercises the stop. A dependent ticket that needs a real
    operator cancel must find or add a command-scoped signal (or an explicit
    cancel entry point that calls `cancelDelegation(deps, nodeId)`), and should
    not assume `ctx.signal` is wired. The cancel payload and `cancelled` settle
    now exist in two places (`delegate`'s `onAbort` and `cancelDelegation`).

- **Planned:** the command would stop at the state reached, report, and leave
  the tree re-derivable.
  - **Actual:** `markStopped(report)` sets `stopped = true`, `ok = false`,
    `refusal = OPERATOR_STOP_REASON`, and re-renders `text`; it is called at
    every step boundary in `driveEffort` and `workTickets` (before each scan,
    after the end-of-effort pass, after the review loop, after a chain, after a
    close-out, after a level reconcile) and once in the handler if the signal
    fired but the drive never saw it. A cancelled chain's ticket is not pushed
    to `report.worked`. `delegate` returns a `cancelled` failure without
    emitting a request when the signal is already aborted.
  - **Impact:** a stop after the accepted review write (the loop accepted, then
    the signal fired) is reported as a stop (`ok: false`) and the hand-back is
    skipped, so no close tools are activated for an effort that is in fact
    accepted; the next invocation recovers.

- **Planned:** nothing said about re-invoking the command on an effort that is
  already accepted.
  - **Actual:** `driveEffort` returns immediately when the derived state is
    `accepted-for-archival`, so every invocation on an accepted effort (live
    session) activates the close tools, appends a fresh timeline entry, and
    sends another triggered summary turn. The registered-command wiring test
    drives exactly this path.
  - **Impact:** repeated `/effort-loop` runs on an accepted effort produce
    repeated timeline entries and repeated triggered turns. Not contradicted by
    the spec, but not stated either; an idempotency guard (or an
    `accepted`-entry dedupe) may be wanted.

### Abstraction usage

- Used/was specified: **no, one departure**. `cancelDelegation(deps, nodeId)`
  was specified as the command's operator-stop call (arch §3); it is now
  production-dead, because cancellation moved inside `delegate` behind an
  `AbortSignal`. The cancel emission and `cancelled` settle are duplicated.
- Everything else is reused as required: `HAND_BACK_CLOSE_TOOLS` is named once
  in `src/disclosure.ts` (with the redundant release pair noted above);
  `getActiveTools`/`setActiveTools`, `ctx.hasUI`, `ctx.signal`, `sendMessage`,
  and `appendEntry` are the extension seams from the arch "Seams" section, with
  the message and entry shapes checked against
  `@earendil-works/pi-coding-agent`'s `ExtensionAPI` types; the delegation
  event-name constants from `src/loop/delegation.ts` are reused rather than
  re-spelled; no second writer, no second graph traversal, no direct
  `docs/tasks/state.yaml` write, no edit to `src/loop/steps.ts`, and no
  existing test file changed.
- Minor: the live-session flag is available both as `ctx.hasUI` (as the arch
  seam list names it) and as a new `LoopCommandDeps.hasUI`; both are wired, with
  the deps field winning.

### Out-of-scope changes

- `src/pi.ts`: the stale "the loop command is read-only in this slice" comment
  (ticket 4's note) is corrected to describe the working loop and hand-back.
  Comment only, no behaviour change.
- `src/disclosure.ts`: adds `HAND_BACK_CLOSE_TOOLS` (the module layout asks for
  the list to live here, so this is expected rather than out of scope, but it
  is a shared module outside `src/loop/`).
- `src/loop/chain.ts`, `src/loop/closeout.ts`, `src/loop/effort-pass.ts`,
  `src/loop/review-loop.ts`: each gains an optional `signal?: AbortSignal` on
  its deps interface solely to plumb the command's stop to `delegate`. Not
  named in the ticket doc; no behavioural change when the signal is absent.
- `src/loop/command.ts`: `LoopCommandDeps` grew `getActiveTools`,
  `setActiveTools`, `appendEntry`, `sendMessage`, `hasUI`, `stop`;
  `LoopReport` grew `stopped`, `summary`; `LoopCommandApi`'s pick widened to the
  session seams; new exports listed above.
- Correctly absent: no docs pages, no README, no `skills/` changes, no new
  agents, no changes to `src/loop/steps.ts`, no archive or changeset execution
  at hand-back.
- Nothing removed, no ticket split. The working tree still carries the
  pre-existing unstaged `docs/tasks/state.yaml` modification and the untracked
  `prototypes/` directory; this ticket staged and committed neither, and this
  report file is likewise left unstaged.

### Ticket doc update needed?

yes. Append to `## Implementation notes` (the section does not exist yet;
create it after `## Blocked by`):

- The live hand-back runs after `driveEffort` returns on
  `accepted-for-archival`: `activateCloseTools` unions `HAND_BACK_CLOSE_TOOLS`
  (`tw_write_changesets`, `tw_archive_effort`, `tw_release_plan`,
  `tw_release_apply`; the release pair is already `activeByDefault`) onto
  `getActiveTools()`; `appendEntry("task-workflow.effort-loop", { effort,
  state, ran, worked, created, needsOperator, accepted })`;
  `sendMessage({ customType: "task-workflow.effort-loop-summary", content,
  display: true }, { triggerTurn: true })`.
- `LoopCommandDeps` carries `getActiveTools`, `setActiveTools`, `appendEntry`,
  `sendMessage`, `hasUI`, `stop`; `LoopReport` carries `stopped` and `summary`
  (the summary is also appended to `report.text`).
- Print mode returns the summary through `report.summary` and activates
  nothing, appends nothing, sends nothing; the host discards the handler's
  return value, so the visible channel is `ctx.ui.notify(report.text)`.
- The entry and the triggered message are written on acceptance only: a stop
  reports through `report.stopped` / `report.refusal` /
  `OPERATOR_STOP_REASON` and `notify`, with no timeline entry, so
  `EffortLoopEntryData.accepted` is always true in practice.
- The operator stop is `LoopCommandDeps.stop?: AbortSignal` (also read from
  `ctx.signal`, wired in `registerLoopCommand`), threaded into `chain`,
  `closeout`, `effort-pass`, `review-loop`, and `delegate` deps; `delegate`
  emits `prompt-template:subagent:cancel` itself and settles `cancelled`, so
  `cancelDelegation` has no production caller. Production wiring is inert
  because `ctx.signal` is undefined when the session is not streaming.
- Runbook: a run started on an effort already `accepted-for-archival` still
  hands back, so repeat invocations append repeat entries and send repeat
  triggered turns.

### User attention needed?

yes. Scope is unchanged and all five acceptance criteria are covered by
passing tests (6 new tests in `tests/loop-handback.test.ts`; verified here:
6/6 pass, full suite 2075/2075 across 50 files, `npm run typecheck` and
`npm run typecheck:tests` both clean, nothing staged), but two contract issues
deserve a decision before archival and landing rely on this hand-back.

First, the operator stop is test-only in production: `registerLoopCommand`
wires `stop: ctx.signal`, and pi's `ctx.signal` is the agent's streaming-run
signal, undefined when the session is idle, which is when a slash command runs.
Nothing else can abort the loop from the outside. The architecture's own
mechanism, `cancelDelegation(deps, nodeId)` called by the command, is now
production-dead, and the cancel emission is duplicated inside `delegate`.
Second, the timeline entry is written only on the accepted live hand-back, so
arch §8's "the stop or acceptance" is unmet for stops, and
`EffortLoopEntryData.accepted` is always `true`. The ticket doc and the
architecture disagree on this point and the implementer took the ticket doc's
side.

Two smaller notes: the hand-back's close-tool list includes
`tw_release_plan`/`tw_release_apply`, which are already always active, so the
real activation is `tw_write_changesets` and `tw_archive_effort`; and
re-invoking `/effort-loop` on an accepted effort re-runs the hand-back every
time (repeat entries, repeat triggered turns).
