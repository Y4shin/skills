---
type: task
subtype: grilling
title: Settle what an effort's spend records locally and what the live view shows
status: deprecated
workflow_state: done
blocked_by:
- telemetry-spend-research
---

## The decision to settle

What the local spend record holds, what the live surface shows while a run is
going, and what identifiers tie a record to an effort, a ticket, and a
dispatch.

## Parent decisions

Settled by `non-negotiables`: the tree stays the only source of workflow state,
so the spend record is write-only for the loop; every piece is opt-in; the
record stays per checkout.

## What the answer rests on

`telemetry-spend-research` reports what pi-telemetry holds, what identifies one
dispatch today, and what the live line can carry.

## Choices to put to the operator

- What the live line shows: a running total for the effort, the current
  ticket's total, a per-level total, a per-role split, or one of these with the
  others on demand.
- What the local record's fields are: timestamp, effort, ticket, dependency
  level, step or role, model, tokens in and out, cost, the dispatch key.
- Where it lives, given the journal decision will hold the same record (a
  `.work/` file per effort, or one file per run).
- What is written to telemetry and whether it is the same row as the local
  record.
- How cost is obtained: from the provider's reported usage, from the session
  usage, or from a price table.

## Recommended starting answer

One row per dispatch: timestamp, effort, ticket, level, step key, role, model,
input and output tokens, and cost from the provider's reported usage. The rows
go to both pi-telemetry and a local append-only file under the effort's gitignored
work directory. The live line shows the effort's running total and the current
ticket's total, since the line is short; the per-role and per-level views come
from the file.

## What the answer may create

`run-journal`, which holds this record together with the ladder's history, and
the fog line about how a resumed run shows the journal to the operator.

## Notes

## Settled, in the operator's terms

**The live line (Q1).** Both totals, as one new segment, for example
`$1.87 effort · $0.42 ticket`. Per-role and per-level totals do not fit on one
line and belong to the local file or an on-demand view.

**Where the cost comes from (Q2).** The provider-reported usage and cost in
the dispatch response, because it arrives with the dispatch and survives
telemetry being off. When a response carries tokens but no cost, fall back to a
price lookup in `models-store.json` and mark the row `priced: false`.

**The row's fields (Q3).** One row per dispatch: timestamp, effort, ticket,
step, dispatch node id, role, provider, model, input tokens, output tokens,
cache read tokens, cache write tokens, cost, the priced flag, the request id,
the ticket's dependency level, the ladder rung (null outside the ladder), and
the child's run id when the response carries one, so a row can be tracked to
the child session.

**The telemetry half (Q4).** No telemetry write at all. pi-telemetry already
encodes the parent-child relationship between the orchestrator session and the
child sessions, so it holds the spend with that relationship itself. The local
record is the attributed record and nothing is mirrored into `feedback`.

**Freshness (Q5).** The loop appends a row when a dispatch finishes and updates
the in-memory running total then; the line shows it at the next redraw. No
timer.

## Alternatives considered and rejected

- Writing a `feedback` row with kind `spend` to give telemetry attribution
  (rejected: pi-telemetry already carries the parent-child relationship, and
  spend in the feedback table would mix cost rows into quality feedback).
- A local price lookup as the primary cost (rejected: the provider-reported
  number arrives with the dispatch; the lookup is the fallback).
- A timer or polling redraw for the live total (rejected).

## Consequences for dependent tasks

- `run-journal` holds this record and the ladder's history in one append-only
  file under the checkout's gitignored `.work/`, and decides its exact path.
- The live line gains a new segment source beside children and note.
- The telemetry store keeps its own child-session rows; no telemetry schema
  change is asked for.
- The ladder rung field ties a row to the ladder history the journal holds.
