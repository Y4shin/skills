---
type: deviation report
title: Deviation report for effort-state-tool
status: stable
---

## Deviation report: effort-state-tool

Scope read: architecture per-ticket contract 3 (`consumes ticket 2's renderer and
adds the tool definition: effort parameter, resolution and refusals shared with
the command, a single-line text result, and a result renderer drawing the
block`), the module layout (`status tool family`, `effort view renderer`), the
ticket doc's six acceptance criteria, and the diff
`effort/workflow-visibility...HEAD` (8 commits, 12 files, +514/-18).

### API surface changes

- **Planned:** `tw_effort_state` in the architecture's "status tool family"
  module, built like every other family (a record of tool definitions, file I/O
  through the support module). One `effort` parameter, resolution and refusal
  wording shared with the command, a one-line text result naming the effort, the
  current phase and the position, and a result renderer drawing the block from
  ticket 2's pure renderer. The architecture also says the effort view renderer
  module produces "the block lines for both reach paths, and the one-line text
  the tool returns". No `tw_*` signature changes are named beyond that.
- **Actual:** as specified, plus three additive surfaces the ticket text does not
  name.
  - `src/tools/status.ts` (new): `statusTools()` records `tw_effort_state`;
    `renderEffortStateResult(result)` is the result renderer. The tool resolves
    through `effortStatusView` (the command's pipeline), returns
    `renderEffortLine(state)` as its text, carries the whole `EffortPhaseState`
    in `details.state`, and draws `renderEffortBlock(details.state)`. Matches the
    contract.
  - `src/core/effort-view.ts`: `renderEffortLine(state): string` added beside
    `renderEffortBlock`. Matches the module layout's sentence about the one-line
    text.
  - `src/tools/support.ts`: the shared tool contract grew
    `Tool.renderResult?`, `ToolOutcome.isError?`, `ToolRenderInput`,
    `ToolResultComponent`, and a `renderResult` option on `defStructured`.
    Nothing previously rendered a tool result, so this is the minimum seam for
    "the tool's result renderer draws the same block", but it is a change to
    every family's contract, not one tool's.
  - `EffortResolution`'s refusal branch gained a **required** `candidates:
    string[]`; `EffortStatusView`'s `view` branch gained `state:
    EffortPhaseState` and its `refused` branch gained `candidates`. Additive for
    the command (wording unchanged, existing callers read `entry`/`reason`
    only), but it is ticket 2's API changed by ticket 3.
  - `src/pi.ts`: spreads `statusTools()` and forwards `renderResult` and
    `isError` into `pi.registerTool` (the forwarder takes `(result: any)`).
  - `src/disclosure.ts`: `tw_effort_state` joins `ALWAYS_DECLARED`, with
    `activeByDefault: true`. The always-declared set goes from seven tools to
    eight.
- **Impact:** ticket 6 (`status-note-tool-and-skill`) now has its home: the note
  tool belongs in `src/tools/status.ts` and gets `renderResult` free if it ever
  needs to draw something. Two consequences it inherits: (a) a gated work repo
  registers `tw_open`, `tw_close`, `tw_feedback` and skill-creator's scripts, so
  `tw_effort_state` is not registered there even though `/effort-status` is
  registered in every gate state, which leaves the two reach paths asymmetric in
  a gated repo; (b) every future tool may now declare a result renderer, so
  ticket 6 should not re-invent a renderer table in the entry. Tickets 4 and 5
  are unaffected (`src/tools/status.ts` imports nothing from the live line).

### Abstraction usage

- Used/was specified: **yes, with one slip inside the ticket's own headline
  promise.** The tool adds no second resolver, no second scan and no second
  phase rule: it goes `effortStatusView` -> `resolveEffort` / `effortFacts` /
  `phaseState` and renders through `renderEffortLine`/`renderEffortBlock`. The
  archived case needed no production code because the phase state already
  answers it. Against that, the one-line text and the block it is paired with
  do not read the same in-flight answer: `renderEffortLine` reads
  `PhaseRow.inFlight` (`rows.find(!done)`) while `renderEffortBlock` still
  re-derives it from `workflowState === "in-progress"`, ticket 2's recorded
  limitation inherited rather than fixed. Because both now ship in one call, the
  two halves of one answer can contradict each other. Verified with a throwaway
  probe (since deleted) against a seeded tree whose current-phase ticket is
  `ready`, not `in-progress`:

  ```text
  line:  effort alpha: implement-ticket, 1/3, t1 in progress
  block: [~] implement-ticket 1/3
               [>] t1 (next)
               [ ] t2 (ready)
               [x] t0 (done)
  ```

  So "the two surfaces cannot disagree" holds for the shared renderer and fails
  for the in-flight fact, for every current phase whose artifact is not marked
  `in-progress`.

### Out-of-scope changes

- The shared result-renderer seam in `src/tools/support.ts` and its forwarding in
  `src/pi.ts` (`renderResult`, `isError`). Necessary for the criterion, wider
  than the ticket text, and it now applies to every family.
- `EffortResolution`/`EffortStatusView` widened so a refusal carries its
  candidates as data (the criterion asks for an error result "that carries the
  candidates"; the resolver's phrasing was the only carrier before).
- Five foreign enumeration assertions updated, all surface lists, none weakened:
  `tests/skills.test.ts` (tool count 40 -> 41, family spreads 7 -> 8, `status` in
  the family list, a `statusTools` factory assertion, `status` in the
  factory-import loop), `tests/gate-factory.test.ts` (`FULL_TOOL_SURFACE`),
  `tests/plugin.test.ts` (the exact registered surface).
- Documentation: one README paragraph beside the `/effort-status` one, and
  `WORKFLOW-INTERNALS.md` from "Seven tools" to "Eight tools", a disclosure-scope
  sentence explaining why the effort view rides along, and a `tw_effort_state`
  row in the tool table. No per-tool documentation page was created; this repo
  has docs pages for skills only, so the README plus `WORKFLOW-INTERNALS.md` is
  the tool documentation surface, the same place ticket 2 documented the
  command.
- No removals and no new files outside `src/tools/status.ts` and
  `tests/effort-state-tool.test.ts`. `docs/tasks/state.yaml` is dirty in the
  working tree (`task: effort-state-tool`, workflow bookkeeping) and is not part
  of this ticket's commits.

### Ticket doc update needed?

**Yes.** Append to `## Implementation notes`:

- Where it lives: `src/tools/status.ts` exports `statusTools()` and
  `renderEffortStateResult(result)`; `src/core/effort-view.ts` gains
  `renderEffortLine(state)`. Ticket 6's note tool belongs in the same family
  module.
- Text form, chosen here because the criterion names only "one line": `effort
  <slug>` plus ` (archived)` when archived, a colon, the current phase, the
  position as `done/total` (or `no artifacts yet`), and `, <slug> in progress`
  when the phase state names an artifact in flight; every phase through reads
  `effort <slug>: every phase through`.
- The tool result is `{ text, details: { effort, archived, state }, isError? }`;
  a refusal returns the command's own `reason` as the text, `details.candidates`
  beside it, and `isError: true`, so the model reads an error and a caller reads
  data.
- Shared surfaces this ticket created: `Tool.renderResult`,
  `ToolOutcome.isError`, `ToolRenderInput`, `ToolResultComponent`,
  `defStructured`'s `renderResult` option, and `pi.registerTool` forwarding both.
  `EffortResolution`'s refusal now carries `candidates: string[]`; the command's
  wording is unchanged.
- Disclosure: `tw_effort_state` is in `ALWAYS_DECLARED` with
  `activeByDefault: true` (the always-declared set is now eight), because no
  phase owns a read-only view. A gated repo does not register it, since gated
  registration is the three-tool passive set plus skill-creator's scripts.
- Known limitation inherited from ticket 2 and now reachable in one answer: the
  text reads `PhaseRow.inFlight` while the block re-derives in-flight from
  `workflowState === "in-progress"`, so for a current phase whose artifact is
  `ready` the line says "in progress" and the block marks it `[>] next`. The
  end-of-effort pass owns the correction.
- Tests: `tests/effort-state-tool.test.ts` (9 tests) covers the one-line text,
  the structured state, the renderer against the command's own block,
  ambiguous/missing refusals as error results (both in-process and through a real
  session), an archived effort as fully through, and the surface plus
  documentation. The archived criterion passed without new production code: it
  pins behaviour ticket 2's phase state already had.
- Residual: the error path's result renderer returns the refusal text but is not
  asserted separately; only the text, `isError` and `candidates` are.

### User attention needed?

**Yes**, on three points.

1. **The text and the block disagree about the artifact in flight** for any
   current phase whose artifact is not marked `in-progress`
   (`src/core/effort-view.ts`). This is ticket 2's known limitation, which its
   Implementation notes asked ticket 3 to "fix or inherit"; it was inherited, and
   the architecture defers it to the end-of-effort pass. Inheriting it now means a
   single tool call contradicts itself, which is the one promise this ticket
   exists to keep. The fix is small in either direction: make `renderEffortBlock`
   read `row.inFlight`, or make `renderEffortLine` use the same derivation as the
   block.
2. **Disclosure placement is a decision this ticket text does not settle.** The
   architecture says which module registers the tool, not where it is disclosed.
   Always-declared means every session, including an idle one, pays one more tool
   declaration, and a gated work repo does not register the tool at all while
   still registering `/effort-status`. Defensible (a gated repo has no workflow
   running, and the view is read-only), but it is the largest surface this
   ticket adds and the operator should confirm it.
3. **The shared result-renderer seam is new precedent.** `renderResult` and
   `isError` now exist on every tool record and are forwarded from
   `src/tools/support.ts` through `src/pi.ts`; ticket 6 and later tools should use
   them instead of adding a renderer table to the entry. Worth confirming before
   the next tool needs to draw something.
