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
to stand on, the seams, and the per-ticket contracts.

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
the note is the whole line. It is registered so that it is not declared to
the model by default, reachable from a codemode script, and `tw_open`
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

Five new modules, three modified files, one new skill.

New:

- **phase state** (pure): given one effort's readable artifacts, reports each
  phase's state, the position inside the current phase, and the per-artifact
  rows. This is the extraction target for the opener's predicates and the only
  place a phase's completion is decided.
- **status composition** (pure): composes the live line from its segments and
  the detail level; owns the cumulative level thresholds and the segment
  order.
- **effort view renderer** (pure): turns the structured phase state into the
  block lines for both reach paths, and into the one-line text the tool
  returns.
- **status tool family**: the `tw_effort_state` definition and the note tool
  definition, built like every other family (a record of tool definitions,
  file I/O through the support module).
- **subagent client** (impure, injected bus): the pi-subagents `ping` and
  `status` exchange, the coalescing, and the degradation to "unknown".

Modified:

- the gate family: `phaseGate` asks the phase-state module instead of
  carrying its own checks.
- the archive tool family: `tw_archive_effort` asks the phase-state module
  for finalize-effort's completion question instead of filtering scan hits
  itself, so that phase has one implementation.
- the extension entry: registers the command, the entry renderer, the two new
  tools, and the live-line listeners.
- the disclosure registry: the note tool joins the activation that `tw_open`
  performs for every open phase, without joining any skill's toolset.

New skill: `status-notes`, promoted.

## What to reuse, and what not to build twice

Reuse:

- The artifact scan and its memo, and the effort graph view. Every question
  this effort asks about an effort ("does a spec exist", "is it stable",
  "which tickets are done", "is it bug-only", "is there an architecture
  document") is already answered there, and the answer must be the same one
  the openers read.
- The existing artifact accessors: the live-effort resolver, the directory
  leaf lookup, the artifact parser, the scan index, and the graph lookup by
  effort directory.
- The existing settings seam: the settings path pair, the per-key picker with
  its project-over-user precedence and diagnostics, and the section reader
  for the `taskWorkflow` block. The new key is one more `pickSetting` call,
  not a new settings reader.
- The done-ness rule the workflow already uses (workflow state done,
  deprecated counting as done).
- The tool definition helpers and the family-record pattern.
- The renderer idiom the migration report already uses: a pure function
  returning lines, formatted for the terminal, tested as a string.
- The skill registration and documentation surface: `package.json`
  `pi.skills`, the top-level README, the bucket README, the docs page, the
  overview router.

Do not build:

- A second phase-completion rule. If the view needs a question the phase
  state module does not answer, the module gains it and the opener uses it.
- A second effort resolver, or fuzzy effort matching.
- A second settings reader, or an environment variable for the detail level.
- A fourth status-data tool. The view reads the existing graph and artifact
  data; it does not re-expose it as new JSON.
- A child-count bookkeeping loop of our own. The count is asked for, never
  remembered.
- A persisted step or note. There is no state file field for either.
- A terminal renderer of our own. Status, entries and tool results are drawn
  through the extension UI, and the block itself is plain lines.

## Seams

- **Extension UI**: the status surface, the entry append, the entry renderer
  registration, the command registration, and the tool result renderer.
- **Extension events**: tool completion (for refresh), session start (for the
  first refresh and the peer `ping`), and phase open and close (for the
  derived segment and the note reset).
- **pi-subagents event bus**: literal channel names, no import of the peer's
  internals, capability-gated.
- **The artifact scan**: the only source of counts and of phase completion.
- **The settings files**: read through the existing seam, once per refresh at
  most, and never cached across a refresh.

## Per-ticket contracts

### 1. `extract-phase-state`

Exports a pure phase-state module in `src/core/phase-state.ts`:

- `effortFacts(index, dir, archived?)`, which builds an effort's facts from one
  scan index: its graph, its architecture document and its review artifacts.
  No file I/O and no in-process input. Callers get the facts this way; the
  module takes a scan index and an effort directory, not a path.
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

The gate family's opener stops carrying its own checks and asks this module.
Refusal texts, legal-next hints and refusal order stay in the gate.

Contract for later tickets: they call this module and never inspect the tree
for phase questions themselves.

### 2. `effort-status-command`

Consumes ticket 1's phase state and adds:

- the effort resolver: `resolveEffort(root, selector)`, exact slug only, live
  before archive, a refusal naming the candidates;
- the block renderer: `renderEffortBlock(state)`, a pure function returning
  lines;
- the command: resolves the effort, appends one custom entry carrying the
  rendered block, and returns without starting a turn.

Contract for ticket 3: the block renderer is a pure function of the phase
state, so the tool path draws identical lines from the same input, and it reads
the in-flight artifact from `PhaseRow.inFlight`, the same answer the one-line
text reads. The first build derived it a second time from
`workflowState === "in-progress"`, which agreed for `implement-ticket` and not
for other phases; the coherence pass replaced that with `row.inFlight`.

### 3. `effort-state-tool`

Consumes ticket 2's renderer and adds the tool definition: effort parameter,
resolution and refusals shared with the command, a single-line text result,
and a result renderer drawing the block. Contract: the text result names the
effort, the current phase and the position, in one line, and is the only
model-visible cost.

### 4. `live-line-derived-segment`

Consumes ticket 1 and adds the composition module, the settings key, the
refresh trigger set with coalescing, the phase-to-skill mapping, and the
clearance on close.

As built: `src/core/status-line.ts` holds `composeLiveLine(input)` with
`LiveLineInput { phase, effort, position, detail, children?, note? }`, so the
input carries the effort slug the `detail` level draws, and it returns the drawn
line itself. `src/live-line.ts` holds `openPhase`, `liveStateFor`,
`refreshLiveLine`, and the coalescing controller. The settings read is
`readStatusSettings` in `src/core/repo-gate.ts`. The phase comes from the active
tool set through `openSkillsIn`; the position is re-read from the phase-state
module on every refresh.

Contract for tickets 5 and 6: the composition takes optional child and note
segments, so neither modifies the derived segment's rendering path. Both reach
the footer through one segment-source input, `LiveSegmentSources { children?,
note? }`, read at draw time with the same `try/catch`; the note source defaults
to the in-process note store, so `src/pi.ts` injects the child source alone and a
test substitutes either. The coherence pass unified the two hooks: before it,
the child segment arrived as a parameter while the note was read by direct
import, and `composeLiveLine` also returned a `LiveLineStructured` out-port that
nothing in `src/` consumed. That out-port is gone; the drawn line is the whole
answer.

### 5. `live-line-children-segment`

Consumes ticket 4's composition and adds the subagent client: capability
`ping`, coalesced `status`, fleet rows to the child segment, foreground rows
from the `subagent` tool call updates, and "unknown" for every failure mode.
Contract: never a count without a source; absence removes the segment.

### 6. `status-note-tool-and-skill`

Consumes ticket 4's composition and adds the note tool with its in-memory
store, its bound and its single-line strip, its non-defaulted exposure, its
activation by the opener, its clearing on open and close, and the
`status-notes` skill with its registration and documentation. Contract: the
note segment is the last segment, and the tool never touches the filesystem.

## Risks

- The extraction in ticket 1 touches code every phase gate depends on. If it
  lands subtly differently, phases open when they should refuse. Its parity
  test is the guard, and the existing gate tests are the second guard; both
  must pass unchanged.
- The opener gates carry refusal text as well as decisions. The extraction
  moves the decisions, not the wording, so the messages a user sees stay
  where they are and keep their helpful "legal next" hints.
- The live line is refreshed from events. A phase whose work happens without
  tool completions (a long bash call, a child streaming) will show a count
  that is correct as of the last refresh, which is the accepted behaviour.
