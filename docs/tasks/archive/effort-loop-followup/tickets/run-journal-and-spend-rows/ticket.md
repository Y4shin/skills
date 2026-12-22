---
type: ticket
subtype: feature
title: Run journal and the per-dispatch spend rows
status: deprecated
workflow_state: done
blocked_by:
- settings-map-and-delegation-passthrough
size: m
---

## What to build

An append-only journal at `docs/tasks/<effort>/.work/journal.jsonl`,
newline-delimited JSON with a `kind` on every row (`dispatch`, `rung`, `note`),
one row per line so a crash cannot corrupt earlier rows, gitignored, travelling
into the archive with the effort, with no pruning.

Each finished dispatch appends one `dispatch` row carrying timestamp, effort,
ticket, step, dispatch node id, role, provider, model, input and output tokens,
cache read and cache write tokens, cost, a priced flag, the request id, the
ticket's dependency level, the ladder rung (null outside the ladder) and the
child's run id. Cost is the provider-reported number in the dispatch response;
when the response carries tokens but no cost, a price lookup in the model store
supplies it and the row is marked `priced: false`. Nothing is written to
telemetry.

## Acceptance criteria

- [ ] A journal row is appended for every finished dispatch, one line per row, in the effort's `.work/` directory.
- [ ] A `dispatch` row carries every settled field, with a null rung outside the ladder.
- [ ] Provider-reported cost is used; a token-only response falls back to a price lookup and marks the row `priced: false`.
- [ ] No telemetry write happens.
- [ ] A truncated final line does not break reading the earlier rows.
- [ ] The file is gitignored and travels into the archive with the effort.

## Blocked by

- `settings-map-and-delegation-passthrough`

## Implementation notes

`src/loop/journal.ts` lands the append-only run journal at `docs/tasks/<effort>/.work/journal.jsonl` (the archived copy once the live directory is gone), and `dispatchStep` appends one `dispatch` row per settled dispatch, failures and timeouts included, swallowing any write failure. Each row carries all eighteen settled fields with nullable ones present as `null`; `provider` and `model` are split from the response's `model` at the first `/` because the peer's response has no provider field, provider-reported `usage.cost` wins, a token-only response prices off `models-store.json` at USD per million tokens with `priced: false`, and nothing is emitted to telemetry. `DelegationResult` gained a required `meta` (`requestId`, `runId`, `model`, `usage`), `DelegateDeps` gained `modelsStorePath`, and `effort`/`level`/`rung` reach the row through `StepRequest` and `DispatchableRequest`, with `drive.ts` taking the level from `ticketLevels(facts)`. Ahead of tickets 8 and 10 the module also exports `spendTotals`/`resetSpendTotals` (`{ effortCost, ticketCost, currentTicket }`, module state seeded from the journal and updated on append) and `unfinishedTicket`/`startingRung`, which read the last `rung` row's `event: "start" | "end"` and `ticket`, so ticket 9's rung rows must carry both; `readJournal` skips every unparseable or kind-less line, not only a truncated last one.
