---
type: task
subtype: research
title: How spend is recorded today, in pi-telemetry and in the eval ledger
status: deprecated
workflow_state: done
blocked_by: []
---

## The question

What spend data exists today, where, and with what identifiers that tie one row
to an effort, a ticket, and a dispatch?

## What it unblocks

`spend-surface`, the grilling that decides what the local spend record holds and
what the live view shows.

## Trusted sources

The local telemetry store (`~/.pi/telemetry.db` and the pi-telemetry package
under `~/.pi/agent/npm/node_modules/@y4shin/pi-telemetry`), the eval harness
ledger (`evals/lib/spend.ts`, `evals/spend.ts`, `evals/lib/config.ts`), and the
workflow's own telemetry seam (`src/core/feedback.ts`, `src/tools/support.ts`,
and wherever the workflow currently writes to telemetry). Follow the
`telemetry-eval-analyze` skill for read-only queries.

## Evidence required

- The tables and columns pi-telemetry exposes for cost or tokens, and which of
  them carry a session id, a step or dispatch id, a model, or an effort or
  ticket name.
- What identifies one sub-agent dispatch today (`src/loop/delegation.ts`'s step
  keys), so a spend row can be tied to it.
- What the eval ledger records and how it differs from pi-telemetry.
- The live surface that could show a running spend (`src/live-line.ts`,
  `src/core/status-line.ts`), and how much of a per-ticket or per-level total
  it could carry.
- A recommendation with confidence on the fields the local record should hold.

## Likely dependent tasks

`spend-surface`, then `run-journal`.

## Notes

## Findings

Sources: `~/.pi/telemetry.db` (read-only), `@y4shin/pi-telemetry` (`src/db.ts`,
`src/capture/*.ts`, and its `schema.md`), `evals/lib/spend.ts`,
`evals/spend.ts`, `evals/lib/config.ts`, `src/loop/delegation.ts`,
`src/loop/steps.ts`, `src/core/feedback.ts`, `src/core/status-line.ts`,
`src/live-line.ts`, `src/subagent-client.ts`, and the installed pi-subagents
0.90.0 delegation response.

**pi-telemetry (high).** Cost lives on `turns` (`provider`, `model`,
`input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`,
`cost_total_usd`, plus session, run and turn ids). `llm_requests` declares token
and cost columns but they are nearly always null in this database (59 of 43,587
rows). `sessions` carries `parent_session_id`, a `name` such as
`subagent-<role>-<uuid>-1`, and `cwd`; it has no effort, ticket, step or
dispatch column. `feedback` is the only workflow-writable table and its `kind`
is restricted to quality signals. No telemetry table can tie a cost row to an
effort, a ticket or a dispatch.

**Dispatch identity today (high).** `delegationNodeId` builds `<step>.<ticket>`
or `<step>`, with a `-2` attempt suffix on repeats. `delegate` adds a fresh
`requestId` and a constant `ownerRunId` of `effort-loop`. The step keys are tdd,
verify, deviation, land, ci-fix, harvest, reconcile, advisory-review,
coherence, suite-gate, effort-review, triage. The task text carries
`effort:` and `ticket:` lines but telemetry does not persist them.

**Spend available and discarded (high).** pi-subagents' structured delegation
response returns `usage` (input, output, cacheRead, cacheWrite, cost, turns,
toolCalls, durationMs), `model`, `runId` and the status metadata; the loop's
`resultFromResponse` keeps only `result.value` and drops all of it. That is the
cleanest per-dispatch spend source and it is already at the seam.

**The eval ledger (high).** A separate append-only JSONL at
`~/.pi/agent/evals/spend.jsonl` with `ts`, `script`, `phase`, `provider`,
`model`, prompt/completion/cached tokens, `cost_usd` priced from
`~/.pi/agent/models-store.json`, a `priced` flag, and a free-form `item`. No
session, run, turn or workflow identifiers.

**Live surface (high).** `composeLiveLine` builds one line from phase,
position/detail, children, and the manual note. `LiveSegmentSources` has only
`children` and `note`; `liveStateFor` knows the effort slug and the in-flight
artifact's slug and type, not its dependency level. Refresh fires on `tw_*`
completion, session start, and subagent client changes; there is no timer.

## Recommendation

One row per dispatch written at dispatch completion from the delegation
response: timestamp, effort, ticket, dependency level, step, node id, role,
provider, model, input and output tokens, cache read and cache write tokens,
cost in USD, and a `priced` flag (high confidence on the identity and token
core, medium on level and run ids). The local file under the checkout's
gitignored `.work/` is the only place that can carry effort, ticket, step and
role without a telemetry schema change. The live line can carry an effort
total and a current-ticket total as a new segment; per-level and per-role
views belong in an on-demand view.

## Unresolved

Which cost is authoritative (delegation response, telemetry `turns`, or local
pricing), whether a child `runId` joins to a telemetry session, whether
telemetry is written at all for spend, whether `level` means dependency level
or ladder rung, how live the live total must be, and the null
`llm_requests` columns.
