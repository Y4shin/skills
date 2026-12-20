---
type: ticket
subtype: feature
title: The /effort-loop command and the three-state derivation
status: deprecated
workflow_state: done
blocked_by: []
size: m
---

## What to build

The operator types `/effort-loop` and the package's extension runs a handler
that derives the effort's loop state from the artifact tree alone and reports
what it found. This ticket delivers the command, the state derivation, the
mechanical preflight, and the ticket-budget setting; it dispatches no
sub-agent yet.

In detail:

- The command `/effort-loop` is registered by the extension and is reachable in
  every gate state. It takes the effort as its argument (defaulting to the
  state file's map pointer when none is given) and reports a refusal naming the
  candidates when the effort cannot be resolved.
- The loop state is derived from the tree, never stored: open tickets remain,
  ready for review, or accepted for archival (the review artifact carries the
  accepted-for-archival marker). A new invocation prints the state it found,
  with the reason codes behind it.
- The preflight is a plain mechanical check with no model turn: a schema-5
  tree, a live effort, the architecture document present and stable unless the
  effort is bug-only, and, when a ticket is named or ready, that the ticket
  exists, is not done or blocked, is ready or in progress for resume, and is
  not a human-owned ticket.
- The next eligible ticket comes from the frontier and the dependency levels,
  with the level barrier applied: level N+1 is not eligible until every ticket
  in level N is done.
- `taskWorkflow.loop.ticketBudget` is read from the project settings over the
  user settings on the existing settings seam, default 5, and a malformed value
  falls back to the default with one diagnostic.
- The command ends with a report of the state, the eligible ticket, the budget,
  and any refusal. It writes nothing and dispatches nothing.

The architecture document holds the module names, exports, and interface
contracts this ticket must deliver.

## Acceptance criteria

- [ ] `/effort-loop` is registered by the extension and runs in every gate state.
- [ ] The three loop states are derived from a fixture tree, with resume in each state, and no state is written to the state file.
- [ ] Preflight refuses each failure case by name: missing ticket, done or blocked ticket, human-owned ticket, subtype mismatch, missing or unstable architecture, non-schema-5 tree; the bug-only effort passes without an architecture document.
- [ ] The next eligible ticket is the first ready ticket in level order, and the level barrier holds when a lower level is unfinished.
- [ ] The budget setting reads project over user, defaults to 5, and reports a malformed value with a diagnostic.
- [ ] Tests cover the state derivation, the preflight holds, the level barrier, and the settings reader; the command reports and writes nothing.

## Blocked by

- None (can start immediately)

## Implementation notes

Landed `src/core/loop-state.ts` (state derivation, preflight, `nextTicket`, `ticketsCreatedAfterFirstReview`), `readLoopSettings` in `src/core/repo-gate.ts`, and `src/loop/command.ts` registered unconditionally from `src/pi.ts`.

Contracts later tickets must honour:

- `preflightHolds(root, effort, ticket?)` takes a pure `LoopRoot = { index, schemaVersion }` snapshot built with `loopRoot(scanMemo(root)(), schemaVersion)`, not a repo path; the caller supplies `schema_version` from the state file.
- `loopFacts(index, dir, archived?)` attaches review bodies to `effortFacts`, which `ticketsCreatedAfterFirstReview` needs; read the budget count through `loopFacts`, not plain `effortFacts`.
- `loopStateHolds` returns `["tickets-unfinished"]` while tickets remain, `["no-review"]` for a done-ticket effort with no finalize review, `["not-accepted-for-archival"]` when a finalize review lacks the `accepted_for_archival` marker, and `[]` when accepted.
- `nextTicket` computes levels over every ticket (done included) so the level barrier holds, prefers an in-progress ticket over a ready one in the lowest unfinished level, and returns `null` when that level has no runnable member.
- Tickets 4 and 7 must select work through `nextTicket`, not `effortLevels`, or they lose the barrier.
- `readLoopSettings` accepts integer budgets `>= 0`; a non-object `taskWorkflow.loop` or a malformed value falls back to 5 with one diagnostic.
- The command parses `<effort> [ticket]`; with no second token the ticket preflight uses is the `nextTicket` result.
- Command deps are `{ cwd, settingsDeps?, notify? }`; the git runner, event bus, active-tool setter, message sender, and live-session seams arrive with tickets 4 and 8.
