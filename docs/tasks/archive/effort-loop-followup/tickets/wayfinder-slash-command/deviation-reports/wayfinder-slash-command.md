---
type: deviation report
title: Deviation report for wayfinder-slash-command
status: stable
---

## Deviation report: wayfinder-slash-command

Reviewed at `ticket/wayfinder-slash-command` against `effort/effort-loop-followup`
(10 commits, 6 files, +1792 / -1; 4 source files, +699 / -1) against the
architecture document's per-ticket contract 14 ("The `/wayfinder` command"),
the "Command registration" and "Warning seam" entries of "Seams and their
contracts", the module layout's wayfinder entry, and the ticket's seven
acceptance criteria. `npx vitest run` is 2437 tests passing across 67 files (28
of them in the new `tests/wayfinder-command.test.ts`), and `npx tsc --noEmit`
is clean.

### API surface changes

- **Planned (contract 14):** "Exports `registerWayfinderCommand(pi)`,
  `createWayfinderCommandHandler(deps)`, `parseWayfinderArgs`,
  `wayfinderResourcePath`, `wayfinderChildRequest`, the constants
  `WAYFINDER_COMMAND` (`"wayfinder"`), `WAYFINDER_MESSAGE`
  (`"task-workflow.wayfinder"`), `WAYFINDER_PHASE` (`"wayfinder"`),
  `WAYFINDER_USAGE` (`"/wayfinder <effort> [argument]"`),
  `WAYFINDER_DECISIONS_SECTION` (`"Decisions so far"`),
  `WAYFINDER_CHILD_TIMEOUT_MS` (30 minutes), `WAYFINDER_CHILD_AGENT`
  (`"worker"`), `WAYFINDER_CHILD_FIELDS_SCHEMA` (`{ notes, map_statement }`)
  and the types `WayfinderCommandDeps`, `WayfinderHandler`, `WayfinderResult`,
  `WayfinderMessage`, `WayfinderMessageOptions`, `WayfinderNotifyLevel`,
  `WayfinderOutcome`, `WayfinderFailure`, `WayfinderChildFields`,
  `WayfinderChildInput`, `WayfinderChildSubtype`, `WayfinderResourceName` and
  `WayfinderCommandApi`."
  - **Actual:** every one of those exports, with the two literal values the
    contract pins (`WAYFINDER_USAGE` as given, `WAYFINDER_DECISIONS_SECTION`
    `"Decisions so far"`, `WAYFINDER_CHILD_TIMEOUT_MS` `30 * 60 * 1000`). No
    contract-14 export is missing and none was renamed.
  - **Impact:** none. A dependent (ticket 15, ticket 16) imports the same names.

- **Planned (contract 14, deps bag):** `WayfinderCommandDeps` "builds its
  session seams (active tools, events, exec-to-git adapter, sendMessage,
  waitForIdle, agent_end, ui.notify, hasUI)".
  - **Actual:** those seams plus four additive option fields: `resourcesDir`
    (redirects the resource lookup, tests only), `builder` (a session's
    `MainThreadPromptBuilder` handed in, so a test can observe the sent-block
    set), `settingsDeps` (the settings seam for the child dispatch's per-role
    model map) and `childTimeoutMs` (overrides the 30-minute default).
    `WayfinderCommandApi` also picks `exec` and `on` beside the contract's
    list, because the git adapter and the `agent_end` wait are built from them.
  - **Impact:** none. `registerWayfinderCommand` passes none of `resourcesDir`,
    `builder` or `settingsDeps`, so in production `dispatchStep` resolves the
    children's model through `roleModelFor(cwd, "worker", {})` over the default
    settings paths, which is exactly the `taskWorkflow.models.worker` lookup
    contract 6 names.

- **Planned (contract 14, refusals and the no-op):** "refuses on a missing
  effort, an unresolved effort, an archived effort, an effort with no map, a
  missing message seam and a failed phase open; computes the ready frontier; ...
  A map with no open tasks, `ready_for_spec: true` and no argument is a no-op
  naming the usage".
  - **Actual:** all six refusals (each through `warn`, using `WayfinderCommandDeps`'
    `live`, `notify` and `sendMessage`) and the no-op exist with the same
    wording roles, but the no-op check runs **before** the missing-message-seam
    refusal and before the phase open. A fully planned map with no argument
    therefore returns `outcome: "no-op"` with an info notification even in a
    session with no message seam (and never opens the wayfinder phase).
  - **Impact:** none harmful; it makes the no-op reachable in print mode and in
    a harness with no `sendMessage`. A future ticket that expects a no-op to
    open the phase would find it does not.

- **Planned (contract 14, phase open):** "a failed phase open" is a refusal,
    and the phase is opened "so the model's write-back has the toolset", the
    read-only skill text never injected.
  - **Actual:** the open goes through `gateTools(false).tw_open` in process with
    `{ skill: "wayfinder", effort }`. A refusal whose reason equals
    `duplicateReason("wayfinder")` is treated as **success** (the toolset is
    already there), so a second `/wayfinder` invocation in a session whose
    wayfinder phase is still open proceeds instead of refusing. The phase is
    left open after the pass for the main thread's write-back. The `ToolContext`
    it builds carries no `ui`, no `hasUI` and no `confirm`, which is what keeps
    ticket 15's deprecation question and feedback row out of a command-route
    open; it also carries no `executeTool`, so the opener's best-effort
    `telemetry_skill_context` row is not recorded for a command-originated open.
  - **Impact:** ticket 15 keeps its settled rule (no question, no deprecation
    row) because both `ui` and `hasUI` are absent. Ticket 16 should not describe
    the command route as recording a skill-invocation telemetry row.

- **Planned (contract 14, live grilling wait):** "in a live session keeps
  waiting on `agent_end` turns through `nextAgentEnd` until the grilling task is
  done or blocked".
  - **Actual:** as planned, gated on `deps.live === true`, a foreground task with
    a path, and a `nextAgentEnd` seam. Settlement is read from the tree
    (`itemDone` or `workflow_state === "blocked"`), with no turn cap and no
    budget: an operator who neither finishes nor blocks the grilling keeps the
    invocation waiting. This is the behaviour the ticket doc's `## Implementation
    notes` already blesses.
  - **Impact:** none on other tickets; wayfinder has no wall-clock budget seam to
    spend.

- **Planned (contract 2, block role labels):** a block's `role` "is one of
  fifteen display labels ..., not an agent preset name, and nothing keys on it."
  - **Actual:** the wayfinder command's roles are the task subtypes
    (`research`, `prototype` for the children's `subagentPrompt`, and
    `grilling`, `manual`, `reconcile` for the main-thread injections), which sit
    outside the fifteen loop labels. Because the phase block's id is
    `phase:<phase>:<role>`, the main-thread builder's per-session sent-block set
    re-emits the phase block for each distinct subtype, and the reconcile
    injection depends on that (it carries its own resource file text).
  - **Impact:** none. The ids differ, which is what the reconcile injection
    needs; nothing reads a role label back.

- **Planned (contract 14, child write-back order):** "applies each child result
  in process in the order notes (`tw_write_task_note`), the `Decisions so far`
  map line (`tw_write_section`), then `tw_mark_done`".
  - **Actual:** the order holds, applied sequentially so successive children
    append to a freshly re-read `Decisions so far` section rather than
    overwriting each other. The map statement is validated (through
    `oneLine`, refused when empty) **after** the notes write, so a
    whitespace-only `map_statement` (which passes the schema's `minLength: 1`)
    throws with the notes already landed and no map line or done-marking. The
    failure is recorded in `result.failed` and the pass still reconciles.
  - **Impact:** none on the architecture; a rare partial write-back on a
    degenerate child answer.

- **Planned (contract 14, session state):** "State lives in memory only; no
  journal and no `.work/` directory is created."
  - **Actual:** no journal write and no `.work/` directory: `wayfinderChildRequest`
    omits the dispatch's `effort` field, so `dispatchStep`'s
    `recordDispatchRow` returns early, and the handler writes only through the
    named writers (notes, map section, done-marking). The handler also calls
    `resetDelegationNodeIds()` at the start of each invocation, clearing the
    module-global attempt map that `delegationNodeId` uses; the architecture
    names no such reset for wayfinder.
  - **Impact:** low but real: an `/effort-loop` run in flight in the same
    process would lose its per-base attempt suffixes, so a later retry dispatch
    of the same step and ticket could reuse an unsuffixed node id. Nothing in
    the chain reads wayfinder's reset back.

- **Planned (contract 14, registration):** "`registerWayfinderCommand`
  registers in `src/pi.ts` beside `/effort-loop`".
  - **Actual:** `registerWayfinderCommand(pi)` is called immediately after
    `registerLoopCommand(pi)` in `src/pi.ts`, mirrors the `/effort-loop`
    precedent's seam wiring (`pi.exec` adapted to the `GitRun` shape with the
    same non-zero-exit throw, `pi.events`, `pi.sendMessage`, `pi.getActiveTools`
    / `pi.setActiveTools`, `ctx.waitForIdle`, `ctx.ui.notify`,
    `ctx.hasUI === true` as `live`, and `pi.on("agent_end", ...)` for
    `nextAgentEnd`), and builds one `createMainThreadPromptBuilder()` per
    registration so the session's sent-block set is the session's. The handler's
    returned `WayfinderResult` is awaited and discarded, as `/effort-loop` does;
    the operator sees the result through the info notification and the
    triggered-turn messages.
  - **Impact:** none.

### Abstraction usage

- Used/was specified: **yes**. The tree derivation is `effortFacts`,
  `effortFrontier` and `itemDone` from the existing state and graph modules,
  with `scanMemo` and `resolveEffort` from `src/tools/support.ts`; no frontier
  or state logic is reimplemented. Every workflow write is the existing named
  writer called in process (`tw_write_task_note`, `tw_write_section` over
  `readMapSection`, `tw_mark_done`), and the children hold no workflow tool. The
  phase open is the `tw_open` handler itself, not a second disclosure path. The
  children go through `dispatchStep` over the delegation event bus, so the
  dispatch identity, the per-role model lookup, the `skill` forwarding and the
  envelope check are the shared ones; the prompt is composed with
  `subagentPrompt` and the `wayfinder` entry of `PHASE_INSTRUCTIONS`, the
  main-thread injections with `createMainThreadPromptBuilder().compose` (one
  builder per session, resource file passed as `instructionFile`, task slug as
  `ticket`). Refusals route through `warn` from `src/warning.ts`, and the no-op
  and pass summary stay plain info notifications.
- The read-only wayfinder skill text is never read or injected: the only file
  reads are the shipped resources under `skills/engineering/wayfinder/resources/`
  (`research.md`, `prototype.md`, `grilling.md`, `manual.md`, `reconcile.md`),
  and one test reads `src/loop/wayfinder-command.ts` to assert it names no
  `SKILL.md`.
- The no-op, refusal and pass messages are rendered through `core/shape.ts`'s
  `oneLine` for the child's map statement; `src/core/shape.ts`'s docstring and
  the `shape-docstring-truth` list in `tests/skills.test.ts` were updated to
  name `src/loop/wayfinder-command.ts` as a `oneLine` consumer, which is what
  that repo test demands of a new caller.

### Out-of-scope changes

- `src/loop/prompt-layers.ts`: `PHASE_INSTRUCTIONS` gains the `wayfinder` entry
  (6 lines), which contract 2 and contract 14 both assign to this ticket: it is
  the byte-stable phase instruction the background children's `subagentPrompt`
  fallback renders.
- `src/core/shape.ts`: the module docstring gains "the wayfinder command's map
  write-back line" in its list of `oneLine` consumers (2 lines changed),
  required by the existing `shape-docstring-truth` test; `tests/skills.test.ts`
  gained the matching file and pattern entries.
- Tests: new `tests/wayfinder-command.test.ts` (28 tests in 8 describes: the
  seven acceptance criteria, one describe each, plus the registered command's
  seam wiring). No existing test file changed apart from the
  `shape-docstring-truth` list above.
- Nothing removed. No shipped skill, docs page, `README.md`, `CHANGELOG.md` or
  `agents/` preset changed: the wayfinder docs page prose and the skill prose are
  tickets 16's and 3's, and the deprecation question and feedback row are ticket
  15's.
- The working tree carries the loop's unstaged `docs/tasks/state.yaml`
  (`task: wayfinder-slash-command`) and the pre-existing untracked `prototypes/`
  directory; this ticket committed neither. This report file is also left
  uncommitted.

### Ticket doc update needed?

yes. `## Implementation notes` should record: the no-op check runs before the
missing-message-seam refusal and before the phase open, so a fully planned map
with no argument answers `outcome: "no-op"` with an info notification even where
no message seam exists; an already-open wayfinder phase is accepted (a duplicate
refusal whose reason equals `duplicateReason("wayfinder")` counts as success) and
the phase is left open after the pass; the in-process `tw_open` ctx carries no
`executeTool`, so a command-originated open records no `telemetry_skill_context`
row; `WayfinderCommandDeps` carries four additive option fields (`resourcesDir`,
`builder`, `settingsDeps`, `childTimeoutMs`) and `WayfinderCommandApi` also picks
`exec` and `on`; the handler calls `resetDelegationNodeIds()` at invocation
start, which resets the shared attempt counter; child write-backs are applied
sequentially so the map's `Decisions so far` section is re-read per child; the
foreground grilling wait loops on `nextAgentEnd` with no turn cap until the task
is done or marked `blocked`; the main-thread phase blocks use the task subtypes
(`grilling`, `manual`, `reconcile`, and `research`/`prototype` for children) as
their role labels; and `src/core/shape.ts` plus the `shape-docstring-truth` list
in `tests/skills.test.ts` now name `src/loop/wayfinder-command.ts` as a
`oneLine` consumer.

### User attention needed?

no. Scope is unchanged and all seven acceptance criteria hold on this checkout:
`/wayfinder` registers through `pi.registerCommand` and `parseWayfinderArgs`
splits `<effort> [argument]`; every ready research and prototype task goes out
as one parallel background child (a 30-minute default timeout, agent `worker`,
the subtype as `skill`, no `effort` field) with the command the single writer of
notes, map statement and done-marking in that order; at most one ready grilling
(else manual) task runs on the main thread with its resource file injected as
`instructionFile`; the wayfinder phase is opened through `tw_open` and no
`SKILL.md` text is read or injected; the reconcile resource is injected after
the foreground task and every child, on every pass path, and each invocation
ends there; a ready map with nothing open and no argument is the no-op naming
`WAYFINDER_USAGE` while an argument feeds the reconcile as the operator's input;
and no journal row, `.work/` directory or cross-invocation state survives a
pass (the builder lives per registration/handler, the frontier is re-derived
each call). The six warning-level refusals now route through `warn` and the pass
summary notifies at info level, both asserted in the tests. `npx vitest run` is
2437 tests passing across 67 files and `npx tsc --noEmit` is clean.

Two forward notes, not blocking. First, `resetDelegationNodeIds()` in the
handler shares a module global with the loop's dispatches; if `/wayfinder` is
ever invoked while an `/effort-loop` run is in flight, the loop's attempt
suffixes reset. Moving the reset into a per-run scope, or leaving wayfinder's
node ids alone, would remove the interaction. Second, `loadInstructionFile`
reads the resource synchronously, so a missing resource file throws out of the
handler rather than refusing through `warn`; the resources ship with the package,
so the path is only reachable through a bad `resourcesDir`.
