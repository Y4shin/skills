---
type: ticket
subtype: feature
title: Structured delegation client, envelope, and stop rule
status: stable
workflow_state: ready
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
