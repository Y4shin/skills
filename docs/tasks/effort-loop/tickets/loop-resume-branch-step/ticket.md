---
type: ticket
subtype: bug
title: Let a resumed in-progress ticket pass its branch step
status: stable
workflow_state: ready
blocked_by: []
size: s
---

## What to build

Resuming an effort whose run was interrupted mid-chain must continue from the tree. `nextTicket` prefers an in-progress ticket, and the chain's branch step then re-runs `git branch <branch> <base>` and `git tag --no-sign loop/ticket-started/<slug>` (`src/loop/chain.ts:423-426`), both of which fail when the refs already exist, so the run stops as `failed` at `branch`.

## Defect record

- **Expected:** invoking `/effort-loop` again after an interruption continues the in-progress ticket through its chain (spec story 22: "invoking the command again to resume from the artifact tree ... instead of starting over"; the README's "a later invocation reads the tree again and continues from the state it finds").
- **Actual:** the ticket branch and its start tag exist from the interrupted run, so `createBranch` and `createTag("started")` throw, and `runTicketChain` returns `failed` at step `branch` with no dispatch.
- **Reproduction:** a ticket with `workflow_state: in-progress`, its `ticket/<slug>` branch checked out and the local tag `loop/ticket-started/<slug>` present. Any `runTicketChain` call for it stops at `branch`.

## Acceptance criteria

- An existing ticket branch is checked out rather than re-created, and an existing start tag is accepted, so an in-progress ticket proceeds through tdd, verification, deviation, and landing.
- A branch that does not exist is still created off the effort branch, and any git failure other than an already-existing ref still stops the chain as `failed` at `branch`.
- Tests pin both: a resumed in-progress ticket with the refs present proceeds past the branch step and lands; a fresh ticket still creates the branch and the start tag.

## Evidence

Finding 1 of `docs/tasks/effort-loop/review.md`; `docs/tasks/effort-loop/spec.md` story 22; `src/loop/chain.ts` branch step; the architecture's Risks section records the current behaviour.
