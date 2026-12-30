---
type: ticket
subtype: feature
title: Architecture skill flows, review-loop guidance, docs and router sync
status: stable
workflow_state: ready
blocked_by:
- fit-over-codebase
- update-to-head
- architecture-review-tool
- promote-candidate
size: s
---

## What to build

The operator- and agent-facing documentation of the finished capability: both skills state the flows as built, and every place that lists them agrees.

`architecture` states the two modes (`fit`, `update`), the destination and source questions, the review loop over `arch_review` with the reply-and-revise rounds and the approve handoff, promotion on approval with its single replacement question, the tool surface it discloses, the hard blockers that stop a run, and the refusal handling (including the crit download refusal message). `architecture-core` states the procedure, schema rules and vocabulary for producing and consuming an architecture description, with no review responsibility, so another skill can invoke it by instruction. Both tell the agent to delegate to the other skill rather than duplicating its steps.

The two docs pages carry the four sections, the README entries stay in sync, and the workflow overview router names both skills and their relation to `codebase-design` and `improve-codebase-architecture`, which stay unchanged.

## Acceptance criteria

- [ ] `architecture` and `architecture-core` state the finished flows and the tool surface, with one skill named per instruction.
- [ ] Both docs pages carry What it does, When to reach for it, Common questions, and It's working if.
- [ ] The router names both skills and their relation to the two existing architecture skills.
- [ ] The suites that pin registry, package skill list, README entries, docs pages and router mentions pass.
- [ ] No em-dashes in the new prose.

## Blocked by

- `fit-over-codebase`
- `update-to-head`
- `architecture-review-tool`
- `promote-candidate`
