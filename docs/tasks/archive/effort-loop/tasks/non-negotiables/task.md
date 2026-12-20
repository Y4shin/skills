---
type: task
subtype: grilling
title: Settle the effort loop's non-goals and non-negotiable facts
status: deprecated
workflow_state: done
blocked_by: []
---

# Non-negotiables grilling: the effort loop

## The decision to settle

This effort's non-goals and non-negotiable facts, including the effort-level
success test, for a command that runs an effort to the point where it is ready
to archive: it works every available ticket, then reviews the effort, creates
the tickets the review finds it still needs, and repeats until nothing above a
nitpick is left.

## Raw request (verbatim)

> I want you to create an effort that reworks the implement ticket and finalize effort skills. Basically, I want it to be such that I can run a it would probably be a slash command that basically starts a loop that works basically like a state machine. It just picks up tickets from the list of available tickets. If there are none left over, it does what finalize would have done, right? So if there's a ticket, it does what implement ticket would have done on a single ticket. Then it goes back, checks whether there's another ticket, takes the next ticket that has no, that is free to work on, and so on and so forth, right? And once there are no tickets left over, it does what Finalize would have done, except that it doesn't really ask me and just you know continues creating tickets or rather just creates tickets by itself that it thinks it needs to do in order to meet the definition of done of this effort, and then you know go back into the state machine which now picks up the new tickets and so on and so forth until the effort is actually implemented against the specification. So that's basically the idea that I'm trying to go for

## Destination

One command takes an effort from open tickets to ready to archive: it works
each available ticket, runs the whole-effort review when none remain, turns
what the review finds into tickets, and repeats until the effort is done.

## Actor

The operator who owns the effort, as the person who types the command and the
person the loop stops for.

## Classification

Feature.

## Stories

1. As the operator, I want one command that carries an effort from open
   tickets to ready to archive, so that I do not run the per-ticket chain and
   the effort close by hand one at a time.
2. As the operator, I want the loop to turn what the whole-effort review finds
   into tickets by itself and pick them up, so that findings become work
   instead of a list I have to act on.
3. As the operator, I want the loop to stop and ask me before it spins out a
   follow-up effort and before the effort is archived, so that scope-changing
   and finishing decisions stay mine.
4. As the operator, I want the loop to resume from the artifact tree when I
   invoke it again, so that an interrupted run continues where it stopped
   instead of starting over.
5. As the operator, I want the loop to stop and hand back to me rather than
   create tickets forever, so that a review that keeps finding things cannot
   run away.

## Constraints and answers recorded at intake

- **Relationship to the two existing skills.** `implement-ticket` and
  `finalize-effort` stay in the package but are deprecated and no longer
  authoritative. The loop implements its own logic; it does not call them as
  internals, and it is modelled on the rules and logic they carry today. They
  stay reachable while the loop is being proven, and are removed once the loop
  is trusted through extensive testing.
- **Human gates.** The loop stops for the operator's yes in exactly two
  places: before a finding becomes a follow-up effort, and before the effort is
  archived.
- **Follow-up efforts are rare.** A finding becomes a follow-up effort only
  when fixing it in place would be a large scope creep or would need
  substantial additional planning. Anything smaller is a ticket, and a ticket
  is the default.
- **Stop condition.** The loop ends at the same point the close would archive
  at: the review finds nothing left. Nitpicks in the review do not block that
  stop; anything above a nitpick does.
- **Ticket budget.** Configurable. The loop may create the number of tickets
  the effort started with plus a configured number of extra tickets. Exceeding
  it forces the loop to exit to the operator for review rather than continue.
- **State lives in the artifact tree.** The loop's state machine has three
  states, each derivable from the files alone: tickets remain, ready for
  review, and reviewed and accepted for archival. Archival is the operator's
  act and cannot be the marker, so a marker other than archival records the
  accepted-for-archival state.
- **Resume.** Invoking the command again reads the tree and continues from
  whichever of the three states it finds.

## Notes

### Round 2 answers (operator, in their terms)

- **Q8 what the code dispatches.** (b): the loop does not reuse the old skills' chain scripts. The loop owns its own per-ticket dispatch, because no orchestrator tokens should be spent controlling the loop unless it is necessary. The sub-agents are redesigned to take structured inputs and return structured outputs, and the loop's code composes those. The operator asked for a prototype that checks whether a Pi slash command can do what the loop needs: registered by the extension, dispatching subagents from code, then returning control to the main-thread agent with a summary and with named tools enabled.
- **Q9 the archive yes covers.** (a): the operator's yes after the loop covers all three remaining close acts: write the changesets, archive through `tw_archive_effort`, and land the effort branch as the profile says.

### Shared-understanding confirmation

After the round 2 summary, the operator issued `/skill:wayfinder effort-loop`
to advance the effort, without objecting to any part of the summary. That is
the confirmation the grilling method asks for; the settled decision set stands
as written above and in the map's canonical sections.

## Round 1 answers (operator, in their terms)

- **Q1 success test.** Accepted, with "optionally" struck out: the loop command is the preferred and only forward path, while the old skills stay as the non-preferred fallback.
- **Q2 entry point.** An actual Pi slash command registered by the extension, not a skill. The operator can type it; the model cannot. The state machine is implemented in code: the code dispatches subagents. There is no orchestrator agent deciding the path.
- **Q3 accepted-for-archival marker.** Accepted: a field on `review.md`, written by the review writer, meaning the loop deemed the effort ready to archive.
- **Q4 ticket budget.** Accepted: project setting `taskWorkflow.loop.ticketBudget`, counting tickets created after the first review, default 5.
- **Q5 severity.** Findings carry three severities: major, minor, nitpick. A major finding gets its own ticket. Related minor findings may combine into one ticket. Nitpicks are recorded, never ticketed, and never block the stop.
- **Q6 after the loop.** When the implementation loop is done and the effort is deemed ready for archival, the command returns control to the main-thread agent of the Pi session with a summary of what was done. The archive tool is enabled for that session, so the operator can tell the agent to archive and it can. Archival stays the operator's act.
- **Q7 non-goals.** All accepted as recommended: serial tickets in one working tree (no worktree isolation, no parallel chains); a ready `mode: human` ticket stops the loop and hands the effort back; no follow-up effort without the operator's yes; no change to `to-spec`, `to-tickets`, or Wayfinder; `implement-ticket` and `finalize-effort` stay shipped but marked deprecated, not deleted.

### Rejected options

- Marking the loop as an "optional" alternative to the old skills (the operator reads the old skills as the non-preferred fallback, not a peer).
- A skill as the entry point, and an orchestrator agent that decides what to do next.
- Reusing `review.md`'s `dispositioned` flag as the accepted-for-archival state.
- A two-level severity (blocking, nitpick) with no minor tier.
- Auto-archiving inside the loop, and a separate command to finish after the loop.
