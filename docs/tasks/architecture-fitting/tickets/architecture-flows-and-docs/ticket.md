---
type: ticket
subtype: feature
title: Architecture skill flows, review-loop guidance, docs and router sync
status: stable
workflow_state: done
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

## Implementation notes

Landed the operator- and agent-facing documentation of the finished architecture capability: both skills now state the flows and the tool surface as built (`architecture` the two modes, the review loop over `arch_review` with its reply-and-revise rounds, the approve handoff, promotion and the replacement question, the hard blockers and the crit download refusal; `architecture-core` the procedure, schema rules and vocabulary with no review responsibility), each delegating to the other rather than duplicating steps. The two docs pages carry the four sections, the README and bucket READMEs list both, and the workflow overview router names both beside `codebase-design` and `improve-codebase-architecture` as unchanged. The gated-skill count moved from ten to eleven across README, `skill-creator/references/target-pi.md`, `docs/repo-gating.md` and `tests/gate-factory.test.ts`, and WORKFLOW-INTERNALS now states the opener effort rule (a `gate: "none"` entry opens with no effort). `tests/arch-skill-surface.test.ts` grew the pins for all of it, including a one-skill-per-instruction sweep that only knows four skill names and five verbs, same-line tool-and-argument regexes, and the refusal wording; a harvest added the suite's shape to `docs/testing.md`. No behaviour or tool code changed; a new gated skill has to edit the manifest, README, `target-pi.md`, `docs/repo-gating.md` and the gate-factory assertion together.
