---
type: ticket
subtype: feature
title: One source for the loop agents' output schemas and their shared prose
status: deprecated
workflow_state: done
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

## Implementation notes

One schema source is `src/agents/loop-agent-sources.ts`: `LOOP_AGENTS` maps the twelve `agents/loop-*.md` names to their `*_FIELDS_SCHEMA` in `src/loop/steps.ts`, and `renderOutputSchema` renders the frontmatter `outputSchema: |` block from `envelopeSchema(fieldsSchema)`. The rendered blocks are byte-identical to the previous inline literals, so the ticket added the drift guard and not new schema text.
One procedure source per shadowing pair lives under `src/agents/procedures/<id>.md` (`tdd-procedure`, `verify-procedure`, `deviation-procedure`, `land-procedure`, `coherence-procedure`, `test-runner-procedure`); `AGENT_SHARED_PROCEDURES` maps both the role agent and its `loop-*` counterpart to the id, and the block renders between `<!-- shared:<id>:start -->` and `<!-- shared:<id>:end -->`. Each of the six loop agents states its differences under `## Loop differences`.
Regenerate with `npm run agents:sync` (`scripts/sync-loop-agents.mjs`). It loads the module through `vitest/node`'s Vite SSR loader because plain Node type stripping cannot resolve the repo's `.js`-suffixed TS import specifiers; it is idempotent and prints `loop agents are in sync` when nothing changed.
`tests/loop-agents.test.ts` pins each agent file against `renderAgentFile` (a drift fails naming `npm run agents:sync`), pins each shared block against its fragment, and checks `## Loop differences` on the six loop agents. Edit the fragments, not the agent files: the six role agents' prose changed when their procedures moved into the shared text.
