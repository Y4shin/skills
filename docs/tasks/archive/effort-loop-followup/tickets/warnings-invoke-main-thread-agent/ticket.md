---
type: ticket
subtype: feature
title: Every warning invokes the main-thread agent
status: deprecated
workflow_state: done
blocked_by: []
size: m
---

## What to build

Whenever the workflow raises a warning, it currently only shows a UI
notification (`ctx.ui.notify(..., "warning")`): the operator sees it and the
main-thread model's context stays empty, so the model cannot react until the
operator pastes the text. `loop-stop-hands-off-to-main-thread` added a stop
hand-off for the loop command's non-accepted endings; this ticket makes the
rule general for every warning the package raises.

Add one warning seam in the extension that both notifies the operator and sends
the warning to the main-thread agent as a message with a triggered turn (the
harness's `sendMessage` with `triggerTurn: true`, the seam the hand-back already
uses), and route every warning call site through it: the loop command's warning
path (the stop hand-off becomes one caller of this seam), the manifest,
spawn-guard and missing-subagent warnings in `src/pi.ts`, the gate refusal in
`src/tools/gates.ts`, and the `/effort-status` refusal in `src/status.ts`.
Info-level notifications stay notifications.

Print mode sends no message, and a session with no message seam keeps the
notification only. An operator stop is not a warning to hand to the model.

## Acceptance criteria

- [ ] Every warning the package raises reaches the main-thread agent as a message with a triggered turn, in a live session.
- [ ] The operator still sees the notification.
- [ ] The loop command's warning path and the manifest, spawn-guard, missing-subagent, gate and `/effort-status` warnings all route through one seam.
- [ ] Info-level notifications stay notifications, and an operator stop sends no model message.
- [ ] Print mode and a session with no message seam send no message.

## Blocked by

- None (can start immediately)

## Implementation notes

Implemented as reviewed: `src/warning.ts` exports `warn(deps, message, options?)`, `WARNING_MESSAGE` (`task-workflow.warning`), `NotifyLevel`, `WarningMessage`, `WarningMessageOptions`, `WarningDeps`, `WarningOptions`; `warn` notifies the operator at warning level and, when `deps.live === true` and a `sendMessage` seam is present, sends a display message with `{ triggerTurn: true }`, with `options.customType`/`options.content` overrides (the stop hand-off uses `task-workflow.effort-loop-stop` and the instruction text). `ToolContext.sendMessage` is wired to `pi.sendMessage` in `src/pi.ts`; `HandBackDeps.notify` feeds the operator notification. The loop command notifies info only on the accepted hand-back; every other ending goes through `stopHandOff` (warning-level notify; `warn` unless an operator stop, which appends the timeline entry and sends no model message). Routing covers the stop hand-off, the manifest diagnostics, missing subagent/submit_feedback warnings, gated skill and skill-strip warnings in src/pi.ts, the gate refusal in src/tools/gates.ts, and the /effort-status refusal in src/status.ts. `WarningMessage`/`WarningMessageOptions` mirror the hand-back message types structurally, and the seam is per-call with no de-duplication.

One fix on the next chain run: the spawn-guard pass-through diagnostics in `guardSpawn` (`src/pi.ts`) must stay info-level notifications via `ctx.ui.notify(..., "info")` and must not route through the warning seam; they were info-level before and info-level notifications stay notifications. Update `tests/warnings-invoke-main-thread.test.ts` (and any test asserting the spawn-guard diagnostics warn) to assert the info-level notification only.

Every warning now routes through one seam, `warn(deps, message, options?)` in `src/warning.ts`: it notifies the operator at warning level and, only when `deps.live === true` and a `sendMessage` seam is present, sends a custom message with `{ triggerTurn: true }` to the main-thread agent. Call sites cover the stop hand-off, `src/pi.ts` (manifest diagnostics, missing subagent/submit_feedback, gated skill and skill-strip warnings via a module-private `sessionWarning`), the gate refusal in `src/tools/gates.ts`, and the `/effort-status` refusal in `src/status.ts`; `ToolContext.sendMessage` is wired to `pi.sendMessage` and `HandBackDeps.notify` feeds the notification. Info-level notifications stay plain notifications (the spawn-guard pass-through diagnostics were fixed to stay info-level in the follow-up commit), an operator stop notifies and records the stop with no model message, and print mode or a session with no message seam keeps the notification only. A later ticket adding a warning call site must route it through `warn`, never a bare `ctx.ui.notify(..., "warning")`; `tests/warnings-invoke-main-thread.test.ts` pins the seam, and `docs/testing.md` records the convention.
