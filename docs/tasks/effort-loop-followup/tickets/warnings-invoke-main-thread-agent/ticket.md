---
type: ticket
subtype: feature
title: Every warning invokes the main-thread agent
status: stable
workflow_state: ready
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
