---
type: ticket
subtype: feature
title: Shared settings map reader and delegation model/skill passthrough
status: stable
workflow_state: ready
blocked_by: []
size: s
---

## What to build

One settings reader for map-valued keys under `taskWorkflow` (the shape both
`taskWorkflow.commands` and `taskWorkflow.models` use): it returns the entries in
the file's key order, lets project settings beat global settings with no guard,
and reports a diagnostic for a key whose name would not keep its order
(integer-like names) or whose value is malformed. Reading it for a repository
that sets neither key changes nothing.

The sub-agent delegation request type carries an optional `model` and an
optional `skill` from its caller to the peer, omitted from the request when
absent. Today's dispatches send neither and behave as before.

## Acceptance criteria

- [ ] Map-valued settings read in file key order; project settings win over global settings.
- [ ] An integer-like key name is diagnosed, with the diagnostic naming the key.
- [ ] A malformed entry is diagnosed and skipped without failing the read.
- [ ] A repository that sets neither key behaves exactly as today.
- [ ] A delegation request forwards `model` and `skill` when set and omits them when not.

## Blocked by

- None (can start immediately)
