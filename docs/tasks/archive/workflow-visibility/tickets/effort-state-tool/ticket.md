---
type: ticket
subtype: feature
title: tw_effort_state draws the same block inside an answer
status: deprecated
workflow_state: done
blocked_by:
- effort-status-command
size: m
---

## What to build

When the operator asks where an effort stands, the model answers from artifacts instead of prose: a new tool returns one line naming the effort, its current phase and the position in it, and the same tool call draws the full timeline block in the transcript through its result renderer.

The model pays one line of context. The operator sees the same block the command draws, from the same renderer, so the two surfaces cannot disagree. Effort resolution and refusals are the command's: same resolver, same wording for a missing or ambiguous name.

## Acceptance criteria

- [ ] The tool returns a single-line text result naming the effort, the current phase and the position.
- [ ] The tool's result renderer draws the same block the command draws, from the same pure renderer.
- [ ] A missing or ambiguous effort returns the same refusal the command gives, as an error result that carries the candidates.
- [ ] An archived effort renders as fully through.
- [ ] The tool appears in the package's tool surface, with a description that says when to call it, and in its documentation.
- [ ] A test asserts the text payload is one line and that the structured result carries the full phase state.

## Blocked by

- `effort-status-command`: there is one renderer, and the command introduces it. Building the tool first would duplicate the block.

## Implementation notes

`tw_effort_state` answers where an effort stands from artifacts. It lives in `src/tools/status.ts` (`statusTools()` records it, `renderEffortStateResult(result)` is the result renderer), and `src/core/effort-view.ts` gains `renderEffortLine(state)` beside `renderEffortBlock`. The tool resolves through the command's own pipeline (`effortStatusView`), so there is no second resolver, no second scan and no second phase rule; it returns `renderEffortLine(state)` as its text, carries the whole `EffortPhaseState` in `details.state`, and draws `renderEffortBlock(details.state)` in the transcript. Ticket 6's note tool belongs in the same family module.

Text form, chosen here because the criterion names only "one line": `effort <slug>` plus ` (archived)` when archived, a colon, the current phase, the position as `done/total` (or `no artifacts yet`), and `, <slug> in progress` when the phase state names an artifact in flight; every phase through reads `effort <slug>: every phase through`.

The tool result is `{ text, details: { effort, archived, state }, isError? }`; a refusal returns the command's own `reason` as the text, `details.candidates` beside it, and `isError: true`, so the model reads an error and a caller reads data.

Shared surfaces this ticket created: `Tool.renderResult`, `ToolOutcome.isError`, `ToolRenderInput`, `ToolResultComponent`, and `defStructured`'s `renderResult` option; `src/pi.ts` forwards both into `pi.registerTool`. `EffortResolution`'s refusal now carries `candidates: string[]`, and `EffortStatusView` carries `state` on a view and `candidates` on a refusal; the command's wording is unchanged.

Disclosure: `tw_effort_state` is in `ALWAYS_DECLARED` with `activeByDefault: true` (the always-declared set is now eight), because no phase owns a read-only view. A gated work repo does not register it, since gated registration is the three-tool passive set plus skill-creator's scripts.

Known limitation inherited from ticket 2 and now reachable in one answer: `renderEffortLine` reads `PhaseRow.inFlight` while `renderEffortBlock` still re-derives in-flight from `workflowState === "in-progress"`, so for a current phase whose artifact is `ready` the line says "in progress" and the block marks it `[>] next`. The end-of-effort pass owns the correction.

Tests: `tests/effort-state-tool.test.ts` (9 tests) covers the one-line text, the structured state, the renderer against the command's own block, ambiguous and missing refusals as error results (in-process and through a real session), an archived effort as fully through, and the surface plus documentation. Five foreign enumeration assertions changed with the surface (tool count 40 to 41, family spreads 7 to 8, `FULL_TOOL_SURFACE`, the registered surface), none weakened.

Residual risk: the error path's result renderer returns the refusal text but is not asserted separately; only the text, `isError` and `candidates` are.
