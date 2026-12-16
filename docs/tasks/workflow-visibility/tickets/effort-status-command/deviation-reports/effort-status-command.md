---
type: deviation report
title: Deviation report for effort-status-command
status: stable
---

## Deviation report: effort-status-command

### API surface changes

- **Planned:** the ticket adds "the effort resolver: slug, live before archive, exact refusal with candidates", "the block renderer: phase-state rows to lines", and "the command: resolves the effort, appends one custom entry carrying the rendered block, and returns without starting a turn". The architecture also says the effort resolution "follows the tools' existing resolver" and lists under *Do not build*: "A second effort resolver, or fuzzy effort matching."
- **Actual:** three new modules plus one new accessor.
  - `src/core/effort-view.ts` exports `renderEffortBlock(state: EffortPhaseState): string[]`, pure over the phase state, marked `[x]` through/done, `[~]` current/in progress, `[>]` next, `[ ]` not started/not reached. This matches the contract for ticket 3 (same function, same lines).
  - `src/tools/support.ts` gains `resolveEffort(root, selector): EffortResolution` and the `EffortResolution` type. It is a **new** resolver beside `liveEffortDir`, not the tools' existing one. It resolves exact slug only (live before archive), refuses an empty name, a missing name, and a name matching several efforts, and names the candidates. Candidate selection for the refusal uses case-insensitive substring matching (`n.includes(name) || name.includes(n)`), which yields "did you mean '<one candidate>'?" for a single near match: a suggestion, never a resolution.
  - `src/status.ts` exports `EFFORT_STATUS_ENTRY` (`"task-workflow.effort-status"`), `EffortStatusEntryData { effort, archived, block: string[] }`, `EffortStatusView = { kind: "view" } | { kind: "refused", reason }`, `effortStatusView(root, selector)`, `registerEffortStatus(pi)`. The command handler reads one memoised scan, renders, and calls `pi.appendEntry`; a refusal is `ctx.ui.notify(..., "warning")` and appends nothing.
  - `src/pi.ts` calls `registerEffortStatus(pi)` unconditionally, in every gate state.
- **Impact:** ticket 3 (`effort-state-tool`) gets its shared seam: it can import both `resolveEffort` and `renderEffortBlock`, so command and tool cannot drift on the block or on resolution. Two consequences it must inherit or fix: (a) resolution is exact-slug only, so a path or artifact selector that `liveEffortDir` accepts is refused here, and the tool will answer the same way; (b) `renderEffortBlock` does not read `PhaseRow.inFlight`, so an in-flight artifact whose `workflowState` is not `"in-progress"` draws as `[>] next`. Ticket 3's result renderer will inherit that line for line.

### Abstraction usage

- Used/was specified: **no, with one real gap.** The command consumes `effortFacts`/`phaseState` from `src/core/phase-state.ts` and the scan memo from `support.ts`, so no phase question is re-derived and the archived case is the module's own answer. The block renderer takes `EffortPhaseState` and nothing else. Against that, the artifact marks are partly recomputed inside the renderer: `effort-view.ts` ignores `row.inFlight` (the phase state's own "artifact in flight") and instead searches for `!done && workflowState === "in-progress"`, falling back to the first unfinished row. Its own comment claims the opposite ("the phase state has already decided which artifact is in flight; the mark reads that answer rather than a second rule"). For `implement-ticket` the ticket order puts `in-progress` first, so the two agree; for `to-tickets` (unstable architecture) or `finalize-effort` (undispositioned review) the in-flight row renders as `[>] next`, verified against a hand-built state. This is exactly the "do not build a second rule" boundary the architecture draws.

### Out-of-scope changes

- `tests/gate-factory.test.ts`, `tests/spawn-guard.test.ts`, `tests/branch-gate.test.ts`: each `ExtensionAPI` stub gains no-op `registerCommand`, `registerEntryRenderer` and `appendEntry`, because `src/pi.ts` now calls `registerEffortStatus` in every gate state. No assertion changed. Necessary, but not named by the ticket.
- `README.md` (paragraph beside the `tw_next` guidance) and `skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md` (new `## The command surface` table): in scope, the ticket's last acceptance criterion asks for the documented command surface, and it lands in the two places an operator and a skill author read.
- No `getArgumentCompletions` on the command. Reasonable: a candidate lister here would be the second effort lister the architecture forbids.
- No change to `docs/tasks/state.yaml`; it was already dirty in the working tree and is untouched by the ticket's commits.

### Ticket doc update needed?

**Yes.** Append to `## Implementation notes`:

- Render format, chosen here because the spec named none: header `effort <slug> (live|archived)`; phase lines two spaces, name padded to 16 columns, then `done/total` or `state word`; current-phase artifact lines six spaces; marks `[x]`/`[~]`/`[>]`/`[ ]`. Ticket 3 must draw these same lines from `renderEffortBlock`.
- Resolver lives in `src/tools/support.ts` as `resolveEffort` beside `liveEffortDir`: exact slug only, live before archive, refusal names candidates. It does not accept path or artifact selectors, which `liveEffortDir` does.
- The command is registered in every gate state (read-only, model-free, no `tw_*` tool); a gated work repo gets it too.
- Known limitation: `renderEffortBlock` re-derives the in-flight artifact from `workflowState === "in-progress"` instead of reading `PhaseRow.inFlight`, so a non-ticket phase's in-flight artifact shows as `[>] next`.
- Test-harness note: pi's extension runner spreads the UI context, so `ctx.ui.notify` is lost in the recording harness; refusal text is asserted through a fake `ExtensionAPI`, while the real-session test asserts that a refusal appends nothing and starts no turn.

### User attention needed?

**Yes**, on two points:

1. **The in-flight mark does not use the phase state's answer** (`src/core/effort-view.ts`). It is the one place the "single rule" contract slipped; either the renderer should read `row.inFlight` or `phase-state` should expose the in-progress distinction it already holds. The current behaviour is correct for the common `implement-ticket` case and wrong for the other phases, and ticket 3 will copy it into the tool path.
2. **The command registers in every gate state** while no ticket text decides it. That is the defensible reading (read-only, no model turn, appends nothing to context), but it is a surface decision the gating documentation should confirm before ticket 3 mirrors it.
