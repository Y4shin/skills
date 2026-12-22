---
type: deviation report
title: Deviation report for warnings-invoke-main-thread-agent
status: stable
---

## Deviation report: warnings-invoke-main-thread-agent

### API surface changes

- **Planned (architecture, per-ticket contract 20 and the "Warning seam"
  section):** `src/warning.ts` exports `warn(deps, message, options?)`,
  `WARNING_MESSAGE` (`"task-workflow.warning"`), `NotifyLevel`,
  `WarningMessage`, `WarningMessageOptions`, `WarningDeps` and `WarningOptions`;
  `warn` notifies the operator at warning level and, when `deps.live === true`
  and a `sendMessage` seam is present, sends a display message with
  `{ triggerTurn: true }`; `options.customType` and `options.content` override
  the message type and text; `ToolContext.sendMessage` (wired to `pi.sendMessage`
  in `src/pi.ts`) and `HandBackDeps.notify` are the seams it reads; the loop
  command notifies at `"info"` only on the accepted hand-back and every other
  ending goes through `stopHandOff`, which notifies at `"warning"` and, except
  an operator stop, calls `warn`.
  - **Actual:** built as specified. `src/warning.ts` exports exactly those seven
    names and nothing else; `warn` is `async`, notifies first at `"warning"`,
    returns early unless `deps.live === true`, and sends
    `{ customType: options.customType ?? WARNING_MESSAGE, content:
    options.content ?? message, display: true }` with `{ triggerTurn: true }`.
    `ToolContext` gains optional `sendMessage` and `HandBackDeps` gains optional
    `notify`. `stopHandOff` appends the timeline entry in a live session for
    every non-accepted ending, notifies and returns without calling `warn` for an
    operator stop, and otherwise calls `warn` with
    `{ customType: EFFORT_LOOP_STOP_MESSAGE, content: <report + instruction> }`.
    `command.ts` notifies `"info"` only in the accepted hand-back arm.
  - **Impact:** none on dependent tickets. Every addition is optional and
    additive; the changes stay under the loop, the tool layer and the extension
    entry.

- **Planned:** `src/pi.ts` spikes three warning sites (manifest diagnostics,
  missing `subagent`, missing `submit_feedback`) plus the gated skill invocation
  and skill-strip warnings, and the spawn-guard pass-through diagnostics stay
  info-level notifications.
  - **Actual:** `src/pi.ts` adds one module-private helper,
    `sessionWarning(pi, ctx, message)`, that builds the `WarningDeps` from
    `ctx.ui.notify`, `pi.sendMessage` when present, and `ctx.hasUI === true`,
    and calls `warn`. The five warning sites call that helper; the spawn-guard
    pass-through diagnostics still call `ctx.ui.notify(..., "info")` directly.
    `gateSkillInvocation` and `stripSkills` take `pi` as a new first parameter so
    they can reach the helper, and the two `pi.on(...)` registrations wrap them.
  - **Impact:** internal only. `pi.ts` imports `warn` from `./warning.js` and the
    wrapper is not exported, so callers still see one warning seam.

- **Planned:** the operator-stop case in per-ticket contract 18 (whose prose
  said every non-accepted ending gets a triggered-turn message) and the ticket's
  rule that an operator stop is not a warning to hand to the model.
  - **Actual:** the operator stop notifies at warning level, appends the
    timeline entry, records the `"expected"` stop-feedback row, and sends no
    model message. `tests/loop-handback.test.ts` rewords the one test that
    asserted the old behaviour to "an operator stop sends no model message" and
    asserts no messages at all.
  - **Impact:** matches contract 20's narrower rule for this case; contract 18's
    prose is the wider statement and reads as narrowed by contract 20.

- **Planned:** one session seam for the operator notification on the loop
  command.
  - **Actual:** `notify` is now resolved from `deps.notify ?? context?.ui?.notify`
    before `runLoopCommand` runs and merged into `effectiveDeps`, where
    previously it was read after the run. The drive reads no `notify` seam, so
    only the handler and `stopHandOff` see it.
  - **Impact:** none; no behaviour change beyond the level split above.

- **Planned:** the warning module's message types.
  - **Actual:** `WarningMessage` and `WarningMessageOptions` in `src/warning.ts`
    are structurally parallel to `HandBackMessage` and
    `HandBackMessageOptions` in `src/loop/handback.ts` (the hand-back's shape
    carries one extra optional `details?`) rather than one shared type. Contract
    20 names both sets of exports, so the shapes are as specified; the two
    declarations are a small duplicate rather than a reuse.
  - **Impact:** none; a later cleanup could have `handback.ts` reuse the warning
    module's types.

- **Planned:** `NotifyLevel` is the warning module's exported union.
  - **Actual:** `src/loop/command.ts` keeps its own module-local
    `type NotifyLevel = "info" | "warning" | "error"` (line 76) instead of
    importing the one from `src/warning.ts`. The two are identical.
  - **Impact:** none; a cosmetic duplicate of a string union.

### Abstraction usage

- Used/was specified: **yes**. Every warning call site named by contract 20
  routes through `src/warning.ts`: the loop command's warning path (`stopHandOff`
  in `src/loop/handback.ts`), the manifest diagnostics (`SKILL_NAME_DIAGNOSTICS`),
  the missing `subagent` and `submit_feedback` warnings, the gated skill
  invocation and the skill-strip warnings in `src/pi.ts`, the gate refusal in
  `src/tools/gates.ts`, and the `/effort-status` refusal in `src/status.ts`.
  `src/tools/gates.ts` and `src/status.ts` pass `ctx.notify`/`ctx.sendMessage`
  or build the deps from `pi.sendMessage` and `ctx.hasUI`; nothing calls
  `ctx.ui.notify(..., "warning")` anywhere in `src/` (grep confirms the only
  literal `"warning"` uses left are the type unions and `stopHandOff`'s operator
  stop). The existing `sendMessage`, `appendEntry`, `notify` and `ctx.hasUI`
  seams are reused rather than replaced.
- Info-level notifications were left alone: the gate diagnostic, the gate-active
  line, the live-line status diagnostic, the spawn-guard pass-through
  diagnostics, and the accepted hand-back notification stay plain
  `notify(..., "info")`. `tests/warnings-invoke-main-thread.test.ts` pins both
  that an info-level notification sends no message and that a spawn-guard
  pass-through diagnostic stays info-level and warning-free.

### Out-of-scope changes

- None in the committed diff. The diff from `effort/effort-loop-followup` is
  `src/warning.ts` (new), `src/pi.ts`, `src/status.ts`, `src/tools/gates.ts`,
  `src/tools/support.ts`, `src/loop/command.ts`, `src/loop/handback.ts`,
  `tests/loop-handback.test.ts` (one test reworded) and
  `tests/warnings-invoke-main-thread.test.ts` (new, 16 tests). Nothing was
  removed or renamed.
- The working tree still carries the loop's unstaged `docs/tasks/state.yaml` and
  the pre-existing untracked `prototypes/` directory; this ticket committed
  neither. This report file is left uncommitted.
- No docs page, README, skill prose, agent preset or CHANGELOG entry is touched,
  and this ticket asks for none. Documentation sync belongs to ticket 16.

### Ticket doc update needed?

no. The ticket doc already carries an `## Implementation notes` section
recording the seam, its wiring and the spawn-guard fix, and the implementation
matches it. The only points worth appending, if the sync ticket wants them, are
that `src/loop/command.ts` still declares its own `NotifyLevel` and that
`src/pi.ts`'s `sessionWarning` wrapper is module-private.

### User attention needed?

no. Scope did not change and no API surface differs from contract 20. The
warnings now reach the main-thread agent in a live session, the operator still
sees the notification, info-level notifications and the operator stop send no
message, and print mode or a session with no message seam keeps the notification
only. Verified on this checkout: `npx vitest run` passes 2264/2264 across 58
files and `npx tsc --noEmit` is clean.
