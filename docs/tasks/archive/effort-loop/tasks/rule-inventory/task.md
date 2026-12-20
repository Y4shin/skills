---
type: task
subtype: research
title: Which rules that the deprecated implement-ticket and finalize-effort skills carry today must the loop keep, and which can it drop?
status: deprecated
workflow_state: done
blocked_by: []
---

# Research: the rule inventory the loop inherits

## The precise question

The loop is not wired through the two deprecated skills, but it is modelled
on their rules. Produce the inventory: for every rule either skill states
today, name it, cite the file and section, and say whether the loop must keep
it, must change it (and how), or may drop it. Cover at least:

- the ticket frontier and level order, and what a level barrier means;
- the branch step per ticket and the merge into the effort branch;
- the per-ticket chain steps (preconditions gate, implementation, landing,
  checks) and the ok-gates between them;
- the inlined close-out: CI gate with fix-forward, knowledge harvest,
  changelog entry, done-marking, `tw_finalizable`, clearing the task pointer,
  the ticket note commit, and the push step;
- the end-of-effort pass: advisory review, architecture reconcile, coherence
  refactor, suite gate, and what the phase records from each;
- the close: reconciling the architecture, the holistic review, the triage
  dispositions, changeset authoring, the archive gate, and the landing of the
  effort branch;
- the hard stops: human-owned tickets, uncertainty from a tdd step, red CI,
  scope refusals.

## The decision it unblocks

`subagent-contract`: the loop's step set and each step's structured input and
output cannot be designed without knowing which checks and records the loop
must preserve.

## Trusted source boundaries

The repository itself: `skills/engineering/implement-ticket/**` (including
`resources/` and `scripts/`), `skills/engineering/finalize-effort/**`,
`skills/engineering/to-spec/SKILL.md`, `skills/engineering/to-tickets/SKILL.md`
only where they define what the implementation phase receives, and the tools'
own descriptions in `src/tools/*.ts` where a rule is enforced in code. Not
trusted as authority for this question: the loop's own map and the
non-negotiables task, which the inventory informs rather than reads.

## Evidence required for completion

A table or list, one row per rule: the rule in one sentence, its source path
and heading, and the keep / change / drop verdict with the reason. Where a
rule is enforced in code (for example the archive gate reading `review.md`),
cite the file and symbol. Note any rule that exists only in prose and has no
code behind it.

## Likely dependent tasks

`subagent-contract` (grilling), which turns the inventory into the loop's
step set and structured contracts.
