---
type: ticket
subtype: feature
title: Progress notifications while the effort loop runs
status: stable
workflow_state: ready
blocked_by: []
size: m
---

## What to build

`/effort-loop` currently stays silent while it works an effort: the operator sees no message until the accepted hand-back or a stop. Add a one-line progress notification at each meaningful transition so a running loop is visible.

Add `src/loop/progress.ts` exporting `LoopProgress`, `LoopProgressEvent`, `LOOP_PROGRESS_PREFIX` (`"effort-loop:"`) and `progressLine(event)`. `LoopProgressEvent` carries `kind` (one of `"effort-start"`, `"ticket-start"`, `"step"`, `"ticket-closed"`, `"level-reconciled"`, `"effort-pass"`, `"review"`), `effort`, and optional `ticket`, `step` and `detail`. `LoopProgress` is `(event: LoopProgressEvent) => void`. `progressLine(event)` renders one line starting with `effort-loop:` that names the effort and, where the event has them, the ticket, the step and the detail. Add optional `progress?: LoopProgress` to `DriveDeps` and `TicketChainDeps`.

`driveEffort` emits `effort-start` once at the start, `ticket-start` before each ticket chain, `ticket-closed` after each close-out, `level-reconciled` after each level reconcile, `effort-pass` after the end-of-effort pass, and `review` after each review-loop round. `runTicketChain` emits `step` when its step position changes (branch, gate, state, planning-work, uncertainty, tdd, command-gate, verify, deviation, land, diagnostic, split). The loop's command registration wires `progress` to `ctx.ui.notify(progressLine(event), "info")` when the session exposes notify; a session without notify or a run without the progress seam emits nothing and behaves as today. Progress messages are info-level notifications only and send no triggered-turn message.

## Acceptance criteria

- [ ] While `/effort-loop` runs, the operator sees an info-level progress notification at effort start, ticket start, chain step transitions, ticket close-out, level reconcile, end-of-effort pass and review-loop round.
- [ ] Every progress message is one line starting with `effort-loop:`, names the effort, and carries the ticket, step and detail where the event has them.
- [ ] Progress uses the operator notify seam at info level only; no triggered-turn message is sent, and the warning seam is not used.
- [ ] A run with no progress seam (a session without notify or a test without it) emits nothing and its behavior is unchanged.

## Blocked by

- None (can start immediately)
