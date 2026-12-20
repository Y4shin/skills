---
type: task
subtype: grilling
title: Settle the loop's step set, each step's structured input and output, and who activates the close tools
status: deprecated
workflow_state: done
blocked_by:
- rule-inventory
---

# Grilling: the loop's sub-agent contract

## The decision to settle

Which steps the loop's own sub-agents carry, the structured input and output
of each, how the loop's code composes them into the three-state machine, and
who activates the close tools once the loop returns to the main-thread agent.

## Parent decisions

- `non-negotiables`: the state machine is code, the loop owns its own
  per-ticket dispatch, sub-agents take structured input and return structured
  output, no orchestrator tokens are spent unless necessary.
- `command-feasibility-prototype`: the control flow works over
  `pi-subagents`' structured delegation events; a command's code may call
  `pi.setActiveTools` itself; the hand-back only happens in a live session.

## Known choices

- One delegation per leaf agent, foreground, schema-validated structured
  result; node ids must be unique per dispatch.
- The loop's code reads and writes the artifact tree through the package's own
  core modules, not through a phase opener.
- Severities: major, minor, nitpick. The review step must return findings
  carrying a severity.

## Recommended starting answer

- Steps: implement one ticket; review the whole effort; triage findings into
  tickets (and proposals for a follow-up); and the finish steps after the
  operator's yes (changesets, archive, landing).
- Each step's output is a small schema-validated object that the loop's code
  checks before the next dispatch, so a failed or malformed result stops the
  loop and reports rather than guessing.
- The loop activates the close tools with `pi.setActiveTools` and reports
  which; the opener's conflict checks do not apply to the command.

## Downstream work the answer may create

The implementation tickets: the command, the loop module, the extended review
writer (severity and the accepted-for-archival marker), the dispatch steps,
and the deprecation of the two old skills.

## Notes

### Shared-understanding confirmation

After the round 2 summary, the operator issued `/skill:wayfinder effort-loop`
to advance the effort, without objecting to any part of the summary. That is
the confirmation the grilling method asks for; the settled decision set stands
as written above and in the map.

## Round 1 answers (operator, in their terms)

- **Q1 phase ceremony.** Agreed: the loop drops the open and close ceremony for itself. The `tw_open` and `tw_close` tools stay as they are because other skills use them. If a dispatched sub-agent ever needs the ceremony to reach tools, that is a separate question; the package already relies on pi-subagents' native per-agent tool allowlists.
- **Q2 step set.** Keep all nine step groups, with one change: preflight becomes a purely mechanical check, a plain function rather than a model step. The old skills had it in a model because the chain script could not do generic code; the loop's own engine can. Also look at making the close-out mechanical where possible. This effort does not change how the steps' core mechanics work; it wires them differently.
- **Q3 tree shape.** Schema-5 only; legacy tolerance is dropped.
- **Q4 bug review.** Unified into the end-of-effort and effort reviews; no bug-only per-ticket review.
- **Q5 feedback.** Optional telemetry; the loop records its own adjustments in step outputs.
- **Q6 hand-back.** A transcript entry with the run's timeline (no context cost) plus a compact message naming the state reached, what ran, what the loop created, and what needs the operator.
- **Q7 state pointer.** Set when a ticket begins, cleared at its close, committed with the ticket note. The operator flagged this answer as lower confidence on their side, though it sounds right.
- **Q8 interrupted runs.** Lost memory is simply lost: do not re-derive the chain position. Add one thing: a check for work already in progress before the first implementation step, handed as extra context to the first implementing agent.
- **Q9 cancellation.** Yes: a stop that cancels the in-flight delegation, halts at the next step boundary, leaves the tree re-derivable, and reports.

## Round 2 answers (operator, in their terms)

- **Q10 mechanical close-out.** Accepted: the CI gate command is run by code and a red gate's fix-forward is an agent step; the knowledge harvest is an agent step; everything else in the close-out is code, and the named-writer tools are called by the loop's code, never by a child.
- **Q11 resume look.** Replaced, not accepted as an agent. The operator proposed a mechanical equivalent: local-only git tags. The close-out always leaves everything committed and tags the ticket complete, with the ticket's slug in the tag name (for example a ticket-complete tag per slug). Tags are never pushed and are deleted when the effort is done. One can add tags for other states too, for example a tag when a ticket is started. Then a run can see mechanically that work happened since the last close-out, without the extra agent. The operator called the agent a waste of time at the start of every run for an edge case.
- **Q12 writer boundary.** Accepted. The operator likes the terse child context that comes from children holding no `tw_*` tools, and asked for a prototype exercising a mock ticket through this to confirm that everything that needs writing is actually written before the contract relies on it.
- **Q13 contract detail level.** Accepted: settle the shared envelope and the stop rule here, and leave each step's exact fields to the spec.

### Rejected options

- A read-only resume agent before the first implementation step (replaced by mechanical local tags).
- Re-deriving the chain position from the tree after an interrupted run.
- Preflight as a model step.
- Keeping the phase open and close ceremony for the loop itself.

## Scope refinement from the operator (after the first prototype)

The loop is not to dispatch whole chains as units. It is the orchestrator of
the individual sub-agents inside a ticket's chain: it dispatches them one at a
time, composes each step's structured input from the previous step's
structured output, and may branch or loop between steps from code. Because
the chain position is not all stored in the artifact tree, part of the loop's
state is expected to live in memory during a run.

This task therefore also waits on `granular-dispatch-prototype`, which tests
the fine-grained orchestration and the in-memory chain position before the
contract is designed.
