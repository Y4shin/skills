---
type: ticket
subtype: feature
title: /effort-status renders an effort's timeline into the transcript
status: deprecated
workflow_state: done
blocked_by:
- extract-phase-state
size: m
---

## What to build

An operator can type `/effort-status <effort>` and read the state of that effort as a rendered timeline in the transcript, at no context cost and with no model turn.

The block shows the effort's phases in order, each marked through, current or not started, and the current phase expanded into its artifacts with their states (which tickets are done, which is next, what is running). An archived effort renders as fully through. An ambiguous or unknown name produces a clear refusal naming the candidates, never a guess.

The command appends a custom entry and registers the renderer that draws it, which is what keeps the block out of model context. The renderer is a pure function from the phase state to lines, so the same function can draw the tool path later.

## Acceptance criteria

- [ ] Running the command for a live effort appends one rendered block to the transcript.
- [ ] Running it adds no message to the model context and starts no turn.
- [ ] The block lists every phase in order with a distinguishable mark per state.
- [ ] The current phase lists its artifacts, with done, next and in-flight visible.
- [ ] A live effort resolves before an archived one of the same name.
- [ ] A missing or ambiguous effort produces a refusal that names the candidates and changes nothing.
- [ ] An archived effort renders, and shows every phase as through.
- [ ] The renderer is a pure function tested on its string output for a through, a current and a not-started phase.
- [ ] The command appears in the package's documented command surface.

## Blocked by

- `extract-phase-state`: the block's marks must come from the one phase-state module, not from a second reading of the tree.

## Implementation notes

`/effort-status <effort>` renders an effort's timeline as a custom entry: one appended block, no model message, no turn. `src/core/effort-view.ts` exports `renderEffortBlock(state: EffortPhaseState): string[]`, a pure function of the phase state, so the effort-state tool can draw the same lines from the same input. `src/status.ts` exports `EFFORT_STATUS_ENTRY`, `EffortStatusEntryData`, `effortStatusView(root, selector)` and `registerEffortStatus(pi)`; `src/pi.ts` registers the command and the entry renderer in every gate state, because the block is read-only, appends no model-visible message and exposes no `tw_*` tool.

Render format, chosen here because the spec named none: header `effort <slug> (live|archived)`; phase lines indented two spaces, name padded to 16 columns, then `done/total` or the state word; current-phase artifact lines indented six spaces; marks `[x]` through or done, `[~]` current or in progress, `[>]` next, `[ ]` not started or not reached. Only the current phase expands into rows; every other phase is one line with its position.

Effort resolution lives in `src/tools/support.ts` as `resolveEffort(root, selector)` beside `liveEffortDir`: exact slug only, live before archive, and a refusal that names the candidates for a missing or several-matching name. It does not accept the path or artifact selectors `liveEffortDir` accepts, so the effort-state tool will answer the same way.

Tests: `tests/effort-status-command.test.ts` (18 tests) covers renderer output for through, current and not-started phases, phase order, artifact marks (done, in flight, next, blocked), an archived effort rendering every phase through, the resolver (live before archive, archived only, several candidates, missing, empty), the registered command and renderer through a fake extension API, the command through a real `AgentSession` (one custom entry, zero model messages, no `agent_start`), and the documented surface. The three gate-factory, spawn-guard and branch-gate stubs gained no-op `registerCommand`, `registerEntryRenderer` and `appendEntry`; no assertion changed.

Known limitation to fix or inherit in ticket 3: `renderEffortBlock` re-derives the in-flight artifact from `workflowState === "in-progress"` instead of reading `PhaseRow.inFlight`, and its comment claims the opposite. The two agree for `implement-ticket`, where ticket order puts `in-progress` first, but diverge elsewhere: a non-ticket phase's in-flight artifact draws as `[>] next`. This is the one place the single-rule contract slipped and it will be copied into the tool path unless corrected.

Residual risks: the block has never been looked at in a terminal, so green tests plus the recorded sample output are the whole evidence; the renderer ignores the width argument, so a long phase name overflows instead of wrapping; and the refusal notification is not covered end to end through a real session, because pi's extension runner spreads the UI context and the recording harness loses `ctx.ui.notify`.
