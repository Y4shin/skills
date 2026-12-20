---
type: ticket
subtype: feature
title: Structured delegation client, envelope, and stop rule
status: deprecated
workflow_state: done
blocked_by: []
size: m
---

## What to build

The loop's dispatch layer: the code's way to send one leaf sub-agent a
structured request and read a structured answer back, with no model turn in
between.

- One delegation per leaf agent over the pi-subagents structured delegation
  events, awaiting the matching response inside the handler.
- A node-id builder keyed on the step name and the ticket slug, always unique
  per dispatch within one handler run (an attempt suffix when the same step runs
  again), using only the characters the delegation runtime accepts and the dot
  convention the spawn guard reads the ticket slug from.
- A request schema per step: the shared status-plus-fields envelope
  (`ok`, `blocked`, or `failed`, plus the step's own fields). The client
  validates the response against the request's schema before code reads it.
- The stop rule: a missing, malformed, or failed result resolves to a named
  failure the caller reports instead of guessing.
- Cancellation through the delegation cancel event, callable from code on an
  operator stop.
- The request composers for the agent steps, carrying identity and pointers
  only, never authored prose instructions.

This ticket ships the client, the envelope check, the schemas, and the request
composers; the step families themselves arrive in later tickets.

## Acceptance criteria

- [ ] A structured delegation round-trips through a stubbed event bus, and the handler's code reads the validated value.
- [ ] A response that fails the schema, is missing, or carries a failed status resolves to a named failure, not a thrown crash.
- [ ] Node ids are unique across repeated dispatches of one step in one run and carry the ticket slug where a ticket is named.
- [ ] Cancellation emits the cancel event for the in-flight node id.
- [ ] Request composers emit identity and pointers only, pinned by tests.

## Blocked by

- None (can start immediately)

## Implementation notes

Landed `src/loop/delegation.ts` (structured delegation client, envelope check, node ids, cancel) and `src/loop/steps.ts` (per-step field schemas and request composers), with 83 tests in `tests/loop-delegation.test.ts` and `tests/loop-steps.test.ts`. `src/core/shape.ts`'s docstring and the shape-consumer pin in `tests/skills.test.ts` were updated because the new modules import `isObject` and `oneLine`.

Contracts later tickets must honour:

- Node ids are `<step>.<slug>` with the attempt suffix on the step segment (`tdd.one`, `tdd-2.one`); effort-level steps are `<step>` and `<step>-2`. `ticketFromKey` reads the slug from every form. Call `resetDelegationNodeIds()` at the top of each `/effort-loop` handler run.
- Build every node id through `delegationNodeId`, never by hand.
- Composers return `{ step, agent, ticketSlug?, task, schema }`; pair them with `delegationNodeId(step, ticketSlug)` before calling `delegate`.
- Per-step field names and pointer allowlists are fixed in `src/loop/steps.ts` (`changed_paths`, `test_files`, `uncertainty_stop`, `verdict`, `findings`, `divergences`, `out_of_scope`, `api_surface_changed`, `merged`, `branch_deleted`, `fixed`, `documentation_updates`, `ticket_note`, `sections`, `whole_body`, `effort_claim`, `ticket_proposals`, `dispositions`). Every step schema is `additionalProperties: false`, so the loop agent definitions must match key for key; widening a composer requires updating the pins in `tests/loop-steps.test.ts`.
- `cancelDelegation` returns true only when a matching in-flight delegation was settled; a payload without `requestId` is ignored by pi-subagents, so cancel while the delegation is awaited.
- `delegate` maps every non-`completed` peer status except `timed_out` and `cancelled` to `error`, with the peer's status in `detail`.
- `envelopeSchema(fieldsSchema)` is the wire schema a request carries; a composer already returns it, so callers never wrap a schema twice.
- Extra exports beyond the contract list: `envelopeSchema`, `resetDelegationNodeIds`, `DEFAULT_OWNER_RUN_ID`, `DEFAULT_DELEGATION_TIMEOUT_MS`, `DELEGATION_CANCEL_EVENT`.
- The architecture's observed caps (64 KiB schema, 1 MiB value) are not enforced in code; an oversized schema returns `invalid_request` and surfaces as the named `error` failure.
