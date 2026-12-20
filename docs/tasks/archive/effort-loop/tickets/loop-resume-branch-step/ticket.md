---
type: ticket
subtype: bug
title: Let a resumed in-progress ticket pass its branch step
status: deprecated
workflow_state: done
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

## Implementation notes

The chain's branch step in `src/loop/chain.ts` now treats an already-existing ref as the resumed state: an existing `ticket/<slug>` branch is checked out instead of re-created and an existing `loop/ticket-started/<slug>` tag is accepted, both via the module-private `isExistingRef` helper matching git's `already exists` diagnostic. Any other git failure still stops the chain as `failed` at `branch`, and a fresh ticket still creates both refs. `LoopGit` keeps its non-idempotent surface and no exported API changed.
Residual risk: the detection matches git's English diagnostic, so a localized git message would still stop at `branch`. The same pattern already exists in `src/loop/git.ts` for "nothing to commit".
`tests/loop-chain.test.ts` gained four tests: the resumed in-progress ticket landing through tdd, verification, deviation, and landing; the fresh ticket creating branch and start tag; and both non-already-exists failures.
Still stale in `docs/tasks/effort-loop/architecture.md`: the per-ticket contract's step 1 and three Risks bullets describe the branch step as non-idempotent and a resumed ticket as stopping at `branch`. Belongs to the reconcile.
