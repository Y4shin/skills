---
type: architecture
title: "Architecture: live phase status and effort state visualization"
status: stable
---

# Architecture: live phase status and effort state visualization

Produced by `to-tickets` from the specification at `../spec.md`, whose
`## Implementation Decisions` section is inlined below in full and is
archival from this point. Everything after the inlined content is the
implementation-facing material: the module layout, the existing abstractions
to stand on, the seams, and the per-ticket contracts. Where the inlined text
and the material below disagree, the material below is what was built.

## Inlined from the specification

### The phase is in-process state, never a file

The open phase is read from the extension's own activation state, the same
set `tw_open` and `tw_close` change and `getActiveTools` reports, mapped
through the existing skill registry from tool names back to skill names. No
phase field is added to `state.yaml`, and no phase is inferred from which
artifacts happen to exist. The consequence is accepted: a fresh process shows
no phase until the next `tw_open`.

### The line is composed from ordered segments

Four segments exist, drawn in this fixed order: the derived phase and
position, the running children, the manual note. The manual note is the last
segment by construction, so neither the derived segment nor the child segment
can be displaced by it. Segment text is plain, single-line, and truncated to
the terminal width by the renderer.

A new module owns the composition as a pure function of `(phase, position,
children, note, detailLevel)`, returning the string to hand to the status
surface and, separately, the structured form the effort view needs. That
module also owns the detail-level thresholds, so the three levels are
cumulative by construction rather than by three separate branches.

### Settings

The detail level is read from the `taskWorkflow` section of the Pi settings,
key `status.live`, with the values `off`, `phase`, `position` and `detail`,
defaulting to `position`. The project settings file wins over the user file.
An unknown value falls back to the default and reports one diagnostic rather
than throwing, matching how the package already treats a malformed profile.

### Refresh is event-triggered and artifact-read

One refresh runs a bounded read of the effort named by the state pointer,
then redraws. It is triggered by: a `tw_*` workflow tool completing, a phase
opening, a phase closing, and a session starting. It is not triggered on a
timer, and no count is carried between refreshes. Refreshes are coalesced, so
a burst of tool completions produces one read.

### Phase predicates move out of the openers

Each phase's completion predicate currently lives inside the opener gate.
Those predicates move into one shared module, and the openers call it, so the
opener and the effort view answer the same question from the same code. This
is a refactor with a parity test, not a reimplementation: the test asserts,
for each phase, that the view's mark agrees with what the opener decides about
leaving that phase.

Predicates read only the artifact tree and the map's `ready_for_spec` flag.
They never read the in-process phase, which is why an archived effort renders
correctly.

### One renderer, two reach paths

A single renderer turns the structured view into the block. Two callers:

- `/effort-status <effort>` appends a custom entry through the entry API and
  registers an entry renderer for it. Custom entries do not enter model
  context, which is the requirement this path exists to satisfy.
- `tw_effort_state` returns one line of text and defines a result renderer
  that draws the same block. A tool result always enters model context, so
  the text payload is deliberately one line: the model gets the facts, the
  operator gets the picture.

Effort resolution follows the tools' existing resolver: slug first, live tree
before archive, and an exact refusal naming the candidates when a name is
ambiguous, with no fuzzy guessing.

### Children come from pi-subagents, over its own seam

A small client talks to pi-subagents over the in-process event bus: a `ping`
request at session start to learn whether the peer advertises a fleet status
and job events, then a `status` request per coalesced event. Event names and
channel names are literal strings in this repository, because the peer's
public subpath exports types only. The client answers "unknown" and the
segment disappears when the capability is absent, when the reply omits the
fleet, or when the peer does not answer at all.

Foreground children are read differently: their progress arrives as updates
to the `subagent` tool call, so the client reads those result rows rather than
asking for status.

### The manual note tool

One tool, holding its text in memory only, never written to disk. Its text is
bounded in length and stripped to one line. Inside a workflow it sets the note
segment, which is cleared on phase open and phase close. Outside a workflow
the note is the whole line. It is registered so that it is not declared to the
model by default, reachable from a codemode script, and `tw_open`
activates it into the phase toolset so a workflow skill can call it directly.

### One new skill

`status-notes` is a model-invoked skill: reachable by the model and by
`/skill:status-notes`. It explains when the note tool applies, how to phrase
a note, and what the note must not be used for, namely restating derived
facts or narrating routine steps. It ships as a promoted skill, so it carries
the `package.json` entry, the top-level README reference, the bucket README
line, the docs page, and an entry in the overview router.

### Registration and documentation obligations

The new tool joins the package's tool family and its doc surface; the new
skill joins the promoted set. The top-level README and the bucket README gain
the skill, the workflow overview router names it where it fits the flow, and
the skills test that compares `pi.skills` against the docs tree stays green.

## Scope boundary

This effort adds display surfaces and one small tool. It does not change what
any phase allows, when a ticket counts as done, how tickets are created, how
the archive moves, or what `state.yaml` holds. The one piece of existing
behaviour it touches is the opener gate, and there the change is a move, not
an edit: the same questions must get the same answers before and after.

Nothing here writes to `docs/tasks/**` except the tools that already do, plus
the new note tool, which writes nothing at all.

## Module layout

As built: eight new source modules, one new skill, and seven modified source
files. The plan counted three new modules holding five responsibilities;
three of the responsibilities grew their own module.

New:

- `src/core/phase-state.ts` (pure): given one effort's facts, reports each
  phase's state, the position inside every phase, and the per-artifact rows.
  The extraction target for the opener's predicates and the only place a
  phase's completion is decided.
- `src/core/status-line.ts` (pure): composes the live line from its segments
  and the detail level; owns the cumulative level thresholds and the segment
  order.
- `src/core/effort-view.ts` (pure): `renderEffortBlock(state)` turns the phase
  state into the block lines for both reach paths, and `renderEffortLine(state)`
  into the one-line text the tool returns.
- `src/tools/status.ts`: the status tool family, `statusTools()`, holding both
  `tw_effort_state` and `tw_status_note`, plus `renderEffortStateResult`.
- `src/subagent-client.ts` (impure, injected bus): the pi-subagents `ping` and
  `status` exchange, the coalescing, the foreground listener, and the
  degradation to "unknown".
- `src/status.ts`: the `/effort-status` command, its entry type, and its entry
  renderer. The plan folded this into the extension entry; a command, an entry
  type and a renderer are their own surface.
- `src/live-line.ts`: the phase mapping, the refresh, and the coalescing
  controller. The plan put the listeners in the extension entry; the entry
  only imports and calls.
- `src/status-note.ts`: the note store, its bound and its single-line strip.
  The plan folded it into the tool; it is memory-only state another module
  reads, so it is its own module.

Modified:

- `src/tools/gates.ts`: `phaseGate` asks the phase-state module instead of
  carrying its own checks, the note is granted on every open and cleared on a
  real phase change in both tools, and `activeAfterClose` releases the grant.
- `src/tools/effort.ts`: `tw_archive_effort` asks the phase-state module for
  finalize-effort's completion question instead of filtering scan hits itself,
  so that phase has one implementation.
- `src/pi.ts`: registers the command, the entry renderer, the two new tools,
  the subagent client and the live-line listeners; forwards `renderResult` and
  `isError` into `pi.registerTool`; adds the note tool to the gated passive
  registration set.
- `src/disclosure.ts`: `tw_effort_state` joins `ALWAYS_DECLARED`;
  `STATUS_NOTE_TOOL` and `PHASE_GRANTED_TOOLS` are the note's grant, outside
  every skill's toolset.
- `src/core/repo-gate.ts`: `readStatusSettings` and `statusBlockOf`, and an
  optional `label` on `pickSetting`, so the new key reports under its own name.
- `src/tools/support.ts`: `resolveEffort` and `EffortResolution`, plus the
  shared result-renderer seam (`Tool.renderResult`, `ToolOutcome.isError`,
  `ToolRenderInput`, `ToolResultComponent`, and `defStructured`'s
  `renderResult` option).
- Documentation: `README.md`, `skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md`
  (tool count, tool table, command surface), `docs/migration-target.yaml`
  (`promoted_skills`), and the `status-notes` docs page.

New skill: `status-notes`, model-invoked and promoted.

## What to reuse, and what not to build twice

Reuse, as honoured:

- The artifact scan and its memo, and the effort graph view: every phase
  question is answered from `effortFacts` built over one scan index, and the
  phase-state module never reads a file, so the view and the opener answer from
  the same scan.
- The existing settings seam: `readStatusSettings` is one wrapper over
  `settingsPaths`, `readSettingsJson`, `getTaskWorkflow` and `pickSetting`,
  with project-over-user precedence and the existing diagnostics. `pickSetting`
  gained an optional `label` so `taskWorkflow.status.live` does not report
  itself as `taskWorkflow.git.live`.
- The existing artifact accessors, with one narrowing: the phase state uses
  `effortGraphs` and `itemFinalizable` from `graph.ts` and the caller's scan
  memo, and reads `graph.map` / `graph.spec` from the scan. It does not use
  `directoryLeaf` or `parseArtifactFile`, and it deleted the gate file's
  private `graphForEffortDir`, `architectureDocIn` and `isBugOnly` so no second
  rule survives. `liveEffortDir` remains the opener's own effort selector.
- The done-ness rule the workflow already uses (`itemFinalizable`).
- The tool definition helpers and the family-record pattern; `tw_effort_state`
  and `tw_status_note` are two entries in one family record.
- The renderer idiom the migration report already uses: a pure function
  returning lines, tested as a string.
- The skill registration and documentation surface: `package.json`
  `pi.skills`, the top-level README, the bucket README, the docs page, the
  overview router, and `docs/migration-target.yaml`'s `promoted_skills`.

Do not build, as honoured unless noted:

- A second phase-completion rule. Honoured: the opener and the archive tool
  both call the module.
- A second effort resolver, or fuzzy effort matching. Partly honoured. No
  fuzzy matching exists, and a candidate is only ever suggested, never
  resolved. A new exact-slug resolver (`resolveEffort`) does sit beside
  `liveEffortDir`, because the plan's reuse list and ticket 2's contract
  disagreed about it and ticket 2's contract won.
- A second settings reader, or an environment variable for the detail level.
- A fourth status-data tool. The view presents existing data and adds none.
- A child-count bookkeeping loop of our own. The count is asked for, never
  remembered.
- A persisted step or note. No state-file field carries either.
- A terminal renderer of our own. The block is plain lines drawn through the
  extension UI.
- An out-port nothing consumes. Honoured: the end-of-effort pass removed
  `LiveLineStructured` and `LiveLineOutput`, so `composeLiveLine` returns the
  drawn line itself and no export lacks a consumer.

## Seams

- **Extension UI**: `setStatus` under `LIVE_STATUS_KEY = "task-workflow"`,
  `appendEntry` plus an entry renderer for `task-workflow.effort-status`,
  `registerCommand("effort-status")`, a tool result renderer forwarded through
  `pi.registerTool`, and `notify`, read as optional.
- **Extension events**: `tool_execution_end` filtered on
  `event.toolName.startsWith("tw_")` for the refresh. A phase open and a phase
  close are `tw_*` completions, so there are no separate open and close
  listeners. The entry's one `session_start` handler does the first read and
  the peer `ping`. Foreground children arrive on `tool_execution_update` and
  `tool_execution_end` for `subagent`. The note is not cleared from an event of
  its own: `tw_open` and `tw_close` clear it when the derived phase changes.
- **pi-subagents event bus**: literal channel constants in
  `src/subagent-client.ts`, capability-gated by one `ping` per session, with no
  import of the peer's internals.
- **The artifact scan**: `scanMemo(root)`, a fresh memo per refresh, so no
  count or artifact survives from one refresh to the next.
- **The settings files**: read once per refresh through `readStatusSettings`,
  never cached across refreshes.

## Per-ticket contracts

### 1. `extract-phase-state`

As built, `src/core/phase-state.ts` exports:

- `effortFacts(index, dir, archived?)`, which builds an effort's facts from one
  scan index: its graph, its architecture document and its review artifacts.
  No file I/O and no in-process input. Callers pass a scan index and an effort
  directory, not a path.
- `PHASES`, the ordered phase list.
- `phaseThrough(facts, phase)`, the single question the opener asks, so a
  caller that needs one answer does not compute six.
- `phaseHolds(facts, phase)`, the same answer as reason codes (`no-map`,
  `map-not-ready`, `no-spec`, `spec-not-stable`, `no-tickets`,
  `no-architecture`, `architecture-unstable`, `tickets-unfinished`,
  `findings-undispositioned`, `not-archived`). It exists so the opener keeps
  its refusal wording and legal-next hints; `phaseThrough` is
  `phaseHolds(...).length === 0`.
- `undispositionedReviews(facts)`, finalize-effort's completion question, read
  by the archive tool as well so that phase has one implementation.
- `phaseState(facts)`, the ordered phases each with a state (`through`,
  `current`, `not-started`), the position (done count, total count, artifact in
  flight), and the per-artifact rows. It populates position and rows for every
  phase, a superset of the original "current phase only" contract; a caller that
  wants only the current phase's rows filters on `status === "current"`.

The gate family's opener no longer carries its own checks and asks this module.
Refusal texts, legal-next hints and refusal order stay in the gate.

Behaviour the extraction changed, all recorded by the implementer and none of
them a decision: a `map.md` or `spec.md` that exists but does not parse now
refuses with the `no-map` / `no-spec` sentence instead of "is not a readable
artifact"; a bare effort directory with no readable artifact refuses
`implement-ticket` with "no architecture document" instead of falling through
to the target checks; and each `spec-ready` / `tickets-ready` open now runs a
full artifact scan instead of a single-file read. The parity test covers every
phase decision, and it asserts the bare-directory case explicitly rather than
by agreement, because the opener's `effort` gate is the resolver and no tool
creates that tree.

Contract for later tickets: they call this module and never inspect the tree
for phase questions themselves.

### 2. `effort-status-command`

As built:

- `src/tools/support.ts` gains `resolveEffort(root, selector)` and the
  `EffortResolution` type, beside `liveEffortDir`. It is a new resolver, not a
  reuse of the tools' existing one: exact slug only, live before archive,
  refusing an empty name, a missing name and a name matching several efforts,
  with the candidates named. Candidate selection for the refusal is a
  case-insensitive substring match, so a single near match reads as "did you
  mean"; it is a suggestion, never a resolution. A path or artifact selector
  that `liveEffortDir` accepts is refused here, and the tool answers the same
  way.
- `src/core/effort-view.ts` holds `renderEffortBlock(state)`, pure over
  `EffortPhaseState`: a header line naming the effort and whether it is live or
  archived, one line per phase (name padded to 16 columns, then `done/total` or
  a state word), and, under the current phase only, one line per artifact.
  Marks are `[x]` through or done, `[~]` current or in progress, `[>]` next,
  `[ ]` not started or not reached.
- `src/status.ts` holds `EFFORT_STATUS_ENTRY` (`"task-workflow.effort-status"`),
  `EffortStatusEntryData`, `EffortStatusView`, `effortStatusView(root, selector)`
  (one memoised scan, resolve, phase state, render) and `registerEffortStatus(pi)`.
  The command appends one entry through `pi.appendEntry` and starts no turn; a
  refusal is a `ctx.ui.notify` warning and appends nothing.
- `src/pi.ts` calls `registerEffortStatus(pi)` unconditionally, in every gate
  state, so even a gated work repo has the command. There is no
  `getArgumentCompletions`: a candidate lister would be the second effort
  lister the reuse rules forbid.
- Three foreign `ExtensionAPI` stubs (`tests/gate-factory.test.ts`,
  `tests/spawn-guard.test.ts`, `tests/branch-gate.test.ts`) gained no-op
  `registerCommand`, `registerEntryRenderer` and `appendEntry`.
- The documented surface is one README paragraph beside the `tw_next`
  guidance and a `## The command surface` table in `WORKFLOW-INTERNALS.md`.

Corrected in the end-of-effort pass: `renderEffortBlock` reads
`PhaseRow.inFlight`, the same answer the one-line text reads, so a single tool
answer cannot contradict itself. `next` resolves to the following unfinished
artifact, and a test pins the ready-but-in-flight case, which fails against the
pre-refactor block.

### 3. `effort-state-tool`

As built: `src/tools/status.ts` exports `statusTools()` (the record holding
`tw_effort_state` and `tw_status_note`) and `renderEffortStateResult(result)`.
`src/core/effort-view.ts` also exports `renderEffortLine(state)`, the one-line
text form.

- The tool takes one `effort` parameter and resolves through
  `effortStatusView`, so command and tool share resolution, refusal wording and
  rendering. Its text is `effort <slug>`, ` (archived)` when archived, then
  `: <phase>, <done>/<total>` (or `no artifacts yet`), and `, <slug> in
  progress` when the phase state names an artifact in flight; a fully through
  effort reads `effort <slug>: every phase through`. `details.state` carries
  the whole `EffortPhaseState`, and the result renderer draws
  `renderEffortBlock` from it.
- A refusal returns the command's own reason as the text, the candidates in
  `details.candidates`, and `isError: true`: the model reads an error, a caller
  reads data.
- `src/tools/support.ts` grew the shared result-renderer seam every family now
  has: `Tool.renderResult?`, `ToolOutcome.isError?`, `ToolRenderInput`,
  `ToolResultComponent`, and a `renderResult` option on `defStructured`.
  `src/pi.ts` forwards both into `pi.registerTool`. A tool that needs to draw
  its result uses that seam; no renderer table lives in the entry.
- `EffortResolution`'s refusal branch and `EffortStatusView`'s refused branch
  gained a required `candidates: string[]`; the view branch gained `state`.
  Additive for the command, whose wording is unchanged.
- Disclosure: `tw_effort_state` is in `ALWAYS_DECLARED` with
  `activeByDefault: true`, because no phase owns a read-only view and a refused
  open must not refuse the answer. The always-declared set is now eight. A
  gated work repo registers `GATED_REGISTERED_TOOLS` (the passive set) plus
  skill-creator's scripts, so `/effort-status` exists there and
  `tw_effort_state` does not.

Contract, as shipped: the one-line text and the block are one answer, both
reading the phase state's own in-flight artifact.

### 4. `live-line-derived-segment`

As built:

- `src/core/status-line.ts` is the composition module: `composeLiveLine(input)`
  over `LiveLineInput { phase, effort, position, detail, children?, note? }`,
  plus `LIVE_DETAIL_LEVELS`, `LiveDetail`, `DEFAULT_LIVE_DETAIL = "position"`,
  `isLiveDetail`, `LiveLineArtifact` and `LiveLinePosition`. `composeLiveLine`
  returns the drawn line string. The input carries the effort slug,
  which the five-field signature the plan named omitted; the `detail` level
  draws it, so it has to come from somewhere. Cumulativity is structural: one
  `parts` array with two level guards, so `phase` is a prefix of `position`,
  which is a prefix of `detail`. Children then note are appended after the
  derived segment and joined with ` · `, so the note is last by construction.
- `src/live-line.ts` holds `LIVE_STATUS_KEY = "task-workflow"`,
  `LiveStatusSurface`, `LiveState`, `openPhase(activeTools)` (`PHASES` iterated
  over `openSkillsIn`, so a nested discipline draws nothing),
  `liveStateFor(root, activeTools)`, `refreshLiveLine(root, activeTools, ui,
  sources?)`, `LiveSegmentSources { children?, note? }`, `createLiveLine` (the
  coalescing controller) and `registerLiveLine`. Both segment sources go
  through one `readSegment`; the note defaults to `currentStatusNote`.
- Line format: `off` clears the line; `phase` draws the phase name; `position`
  adds `beta (ticket 2 of 4)`; `detail` adds `workflow-visibility, 3
  remaining`. The ordinal is `done` plus one when something is in flight,
  clamped at `total`, and the segment disappears at `total === 0`.
- `src/core/repo-gate.ts` gains `StatusSettings`, `statusBlockOf` and
  `readStatusSettings(cwd, deps?)`. Precedence is project, then global, then
  `DEFAULT_LIVE_DETAIL`. An unknown value, and a `taskWorkflow.status` key that
  is not an object, each return the defaults and report one diagnostic naming
  the key.
- `src/pi.ts` calls `registerLiveLine(pi, undefined, { children: () => subagentClient.segment() })`
  beside `registerEffortStatus(pi)`. The first read is a `schedule(ctx)` call
  inside the existing `session_start` handler, so the extension keeps one
  session-start handler. One `tool_execution_end` listener filters on
  `event.toolName.startsWith("tw_")`.
- Coalescing is one queued closure behind a single `setTimeout(..., 0)`; the
  active tool set is read when the queued read runs, so the newest phase wins,
  and a queued read whose session is gone is swallowed rather than thrown.

As built, the segment sources are unified by the end-of-effort pass:
`refreshLiveLine`, `createLiveLine` and `registerLiveLine` take one
`LiveSegmentSources { children?, note? }` input, both sources are read through
one `readSegment`, and the note source defaults to `currentStatusNote`. So
production behaviour is unchanged while either segment is substitutable, and
ticket 5's `children` parameter and ticket 6's direct import no longer
diverge. The composition is untouched by both tickets, so the derived
segment's rendering path and the note-last order hold. The refresh is
scheduled at session start in every repo, including a gated or
workflow-disabled one, where it reads settings and the tree and then clears a
footer that was never drawn. An unknown detail level notifies once per refresh,
not once per session.

### 5. `live-line-children-segment`

As built: `src/subagent-client.ts` holds
`createSubagentClient({ bus?, onChange? })`, returning
`{ ping, segment, observeForeground, clearForeground, dispose }`, plus
`registerSubagentChildren(pi, client)`, `childSegmentText(rows)`, `ChildRow`,
`EventBusLike`, and the literal channel constants
(`SUBAGENT_RPC_REQUEST_EVENT`, `SUBAGENT_RPC_REPLY_PREFIX`,
`SUBAGENT_RPC_VERSION`). The jobs-changed channel is learned from the peer's
ping reply, so no fallback literal for it lives in `src/`. It never imports the
peer: everything crosses the injected bus.

- One `ping` per session, inside the existing `session_start` handler. One
  `status` request per coalesced jobs-changed burst, behind a `statusQueued`
  flag and one `setTimeout(..., 0)` that is not reset per event. The reply's
  `data.fleet.entries` replaces the stored rows wholesale, so a finished child
  leaves on the next read. Nothing is cached across refreshes and nothing is
  persisted.
- Segment format: `2 children: tdd-worker (implement alpha), reviewer (review
  beta)`, singular `1 child: ...`, `null` for zero rows. Goals are stripped to
  one line but not length-bounded; an entry with no goal draws the agent alone,
  and an entry with no `agent` is dropped.
- Foreground children come from the `subagent` tool call's
  `tool_execution_update` rows, filtered to `running` or `pending`, and clear
  on `tool_execution_end`. While any foreground row exists it is the segment and
  the fleet is not drawn: the two sources replace each other rather than
  merging, so a foreground call hides background children for its window.
- Every failure mode answers `null`: an absent bus, a silent peer, `success !==
  true`, a missing `data.fleet`, a non-list `entries`, an entry without a string
  `agent`, a non-object reply. The capability gate tests presence, so a peer
  replying `fleetStatus: false` still subscribes and still yields nothing.
- `refreshLiveLine`, `createLiveLine` and `registerLiveLine` take one
  `LiveSegmentSources` input; each source is read at draw time inside a
  `try/catch`, so a throwing source loses only its segment and the derived line
  still draws. Three-argument callers are unchanged.
- `src/pi.ts` keeps the latest session `ExtensionContext` in `liveContext` and
  the controller in `liveLine`, so the client's asynchronous reply can schedule
  a redraw; a stale context fails open inside the coalescer's `try/catch`.
  `dispose()` is wired to the extension's `session_shutdown` handler, drops the
  stale live context and the rows, and guards the ping and reply handlers so a
  late reply cannot re-subscribe.

Contract, as shipped: never a count without a source, and absence removes the
segment.

### 6. `status-note-tool-and-skill`

As built: the note store is its own module, `src/status-note.ts`, one more than
the plan enumerated: `STATUS_NOTE_BOUND` (120), `normalizeStatusNote(text)`,
`currentStatusNote()`, `setStatusNote(text)` and `clearStatusNote()`, over one
module-level string. No filesystem import, so the note is process-global: two
sessions in one process share it, two agents in two processes do not.

- `tw_status_note` sits in `src/tools/status.ts` beside `tw_effort_state`, with
  one `note` parameter (empty clears), a one-line result, `details.note`, and no
  `activeByDefault`.
- Disclosure: `src/disclosure.ts` adds `STATUS_NOTE_TOOL` and
  `PHASE_GRANTED_TOOLS = [STATUS_NOTE_TOOL]`, a grant list outside
  `SKILL_REGISTRY` because toolset membership would make a closed skill derive
  as open. `tw_open` adds the grant to every open. `activeAfterClose` keeps it
  while any skill remains open and releases it with the last close, so a nested
  close does not drop it. The open-set derivation is untouched, and a test
  proves granting the note changes no skill's derived open state.
- `src/pi.ts` adds `tw_status_note` to `GATED_REGISTERED_TOOLS`, inactive as
  everywhere, so a gated repo's `tw_open` never grants an unregistered tool.
- Clearing fires on a real phase change: both `tw_open` and `tw_close` clear
  through the footer's own `openPhase` derivation, plus `remaining.size === 0`
  on close, so a nested `skill-creator` open or close under a phase that stays
  open leaves the note alone. A test pins that case and fails against the old
  gates.
- `src/live-line.ts` reads the note through the `LiveSegmentSources` note
  source, which defaults to `currentStatusNote`, into the composer's `note`
  slot. Inside an open phase the note is the last segment; with no phase open it
  is the whole line, so a repository with no workflow still has a status
  surface, and clearing the note clears the line.
- Redraw is the existing `tw_*` `tool_execution_end` listener's, so the tool
  itself draws nothing: its own result is the only in-turn feedback.
- The skill ships as `status-notes`, model-invoked and promoted: `package.json`
  `pi.skills`, the top-level README, the bucket README, `docs/engineering/status-notes.md`,
  and the overview router, plus `docs/migration-target.yaml`'s
  `promoted_skills`, which a suite test compares against `pi.skills`.

Contract: the note segment is the last segment, and the tool never touches the
filesystem.

## Risks

- The extraction in ticket 1 touched code every phase gate depends on, and it
  landed with two user-visible wording changes: an unreadable `map.md` or
  `spec.md` now reads as `no map` or `no spec` instead of "is not a readable
  artifact", and an effort directory with no readable artifact refuses
  `implement-ticket` with "no architecture document" rather than falling
  through to the target checks. Every decision and every legal-next hint is
  unchanged and no test covered those branches. The parity test plus the
  unchanged gate suite is the guard that the decisions did not move.
- One artifact state the module and the opener necessarily part on: a bare
  effort directory. The opener's `effort` gate is the resolver, so no two
  functions can agree there; the parity test asserts that state explicitly. No
  tool creates that tree.
- Each `spec-ready` / `tickets-ready` open now runs a full artifact scan rather
  than a single-file read. The suite time is unchanged on this tree; a very
  large tree pays a scan per open.
- The in-flight artifact has one derivation: both the one-line text and the
  block read `PhaseRow.inFlight`. The end-of-effort pass corrected the block's
  earlier re-derivation, and a test pins the ready-but-in-flight case.
- Reach-path asymmetry in a gated repo: `/effort-status` registers in every
  gate state and `tw_effort_state` does not, because gated registration is the
  passive set plus skill-creator's scripts.
- Child rows are a footer, not a report: foreground rows replace the fleet
  while a foreground `subagent` call runs, goals are not length-bounded, and
  `dispose()` is wired to session shutdown. The capability gate accepts a peer
  that answers `fleetStatus: false`.
- The live line refreshes from events. A phase whose work happens without tool
  completions (a long bash call, a child streaming) shows a count correct as of
  the last refresh, which is the accepted behaviour. The child segment can lag
  one redraw behind the burst that triggered it, because the status reply is
  asynchronous.
- An unknown `taskWorkflow.status.live` notifies on every refresh, not once per
  session: noise during a phase that the operator cannot dismiss.

## Follow-on tickets

The finalize review added five implementation tickets to this effort. They are
corrections to the delivered surfaces, not new features, and the existing
module boundaries hold.

### `live-line-width-truncation`

`src/core/effort-view.ts`: `renderEffortBlock(state, width?)` truncates each
produced line to `width` with one ellipsis marker when the line is longer, and
returns the lines unchanged when `width` is absent. `src/tools/status.ts`'s
`renderEffortStateResult` forwards the width from `ToolRenderInput` it already
receives. The live line's status string carries no width, so it stays as is and
the host's status surface wraps; record that in the note rather than inventing
a width.

### `child-capability-gate`

`src/subagent-client.ts`: the component's ping handler treats `fleetStatus` as
advertised only when it is truthy or an object. `false`, `0`, `""`, `null` and
absence all mean unsupported: no job-event subscription, no `status` request,
no segment. `events.jobsChanged` handling is unchanged. No pi-subagents type
import is added; the accepted shapes are pinned in tests.

### `child-goal-bound`

`src/subagent-client.ts`: `childSegmentText` bounds each goal after whitespace
collapse and trim, using one bound and one ellipsis marker shared with the
singular form. The agent name is never truncated, and an entry with no goal
still draws the agent alone.

### `status-setting-diagnostic-dedupe`

`src/core/repo-gate.ts` or `src/live-line.ts`: the unknown-value diagnostic is
reported once per session for a given offending value and scope, held in
memory and reset at session start, and reported again only when the offending
value changes. `readStatusSettings` keeps its return shape; the dedupe sits
between the read and the `notify` call, or in the read through injected state.
Nothing is persisted.

### `shared-status-helpers`

One named artifact-reference shape (`ArtifactRef`) replaces the three
declarations (`LiveLineArtifact`, the inline shape in `src/live-line.ts`, and
the identity fields of `ArtifactRow`), and one `oneLine(text)` helper replaces
the five whitespace-collapse sites. No rendered string changes and no
behaviour changes; the existing suite is the guard.
