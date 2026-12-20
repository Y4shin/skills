---
type: ticket
subtype: feature
title: One source for the loop agents' output schemas and their shared prose
status: stable
workflow_state: ready
blocked_by: []
size: m
---

## What to build

The loop agents stop carrying a second copy of the code's schemas, and the six agents that shadow an existing role stop repeating its prose.

- Each `agents/loop-*.md` currently inlines an `outputSchema` JSON literal that reproduces what `envelopeSchema()` generates from the step schemas in `src/loop/steps.ts`. One source feeds both, and a drift between an agent definition and its step schema fails a test rather than being maintained by hand in twelve files.
- `loop-tdd-worker` against `tdd-worker`, `loop-slice-verifier` against `slice-verifier`, `loop-deviation-reporter` against `deviation-reporter`, `loop-land-worker` against `land-worker`, `loop-coherence-refactorer` against `coherence-refactorer`, and `loop-test-runner` against `test-runner` carry near-identical prose. Each pair reads from one place, so a change to a procedure reaches both or the loop agent states plainly where it differs.
- The agent pins in `tests/loop-agents.test.ts` and the prose guards keep holding after the change.

## Evidence

Finding 9 of `docs/tasks/effort-loop/review.md`; `agents/loop-*.md`, `envelopeSchema` in `src/loop/delegation.ts`.
