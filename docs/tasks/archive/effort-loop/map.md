---
type: map
title: "The effort loop: one command works every ticket, reviews the effort, and creates the tickets it still needs until the effort is ready to archive"
status: deprecated
ready_for_spec: true
---
# The effort loop: one command works every ticket, reviews the effort, and creates the tickets it still needs until the effort is ready to archive

## Destination

One typed Pi command runs a live effort to the point where it is ready to
archive. Its code reads the artifact tree, decides the next state, works each
ready ticket through its own dispatched sub-agents, and runs the whole-effort
review when no ticket is left. What the review finds becomes work by itself:
findings above a nitpick turn into tickets that the loop then picks up, and the
loop repeats until the review finds nothing above a nitpick. A follow-up effort
and the archive stay with the operator. When the loop deems the effort ready to
archive it returns to the session's main-thread agent with a summary and the
close tools enabled, and the operator's word then writes the changesets,
archives, and lands the effort branch.

The two skills this replaces, `implement-ticket` and `finalize-effort`, stay
shipped as the non-preferred fallback, marked deprecated, until the loop is
proven.

## Constraints

- The entry point is a Pi slash command registered by this package's
  extension, not a skill: the operator types it, the model cannot.
- The state machine is code. The code reads the tree, decides the next state,
  and dispatches the individual sub-agents itself, one step at a time, from
  structured inputs, composing their structured outputs. No orchestrator agent
  spends tokens deciding the path.
- The loop is also the orchestrator inside a ticket's chain: it dispatches the
  chain's sub-agents itself step by step rather than launching a whole chain
  as one dispatched unit. The chain position is part of the loop's state and
  may live in memory; what landed stays in the tree.
- The loop does not reuse the deprecated skills' chain scripts; it owns its own
  per-ticket dispatch.
- Loop state is derivable from the artifact tree alone, so invoking the command
  again resumes from where the tree says the effort is.
- Findings carry a severity: major, minor, or nitpick.
- The ticket budget is a project setting, `taskWorkflow.loop.ticketBudget`,
  counting tickets created after the first review.
- The two existing skills stay shipped, marked deprecated and no longer
  authoritative. The loop is modelled on their rules, not wired through them.
- The loop requires a schema-5 tree, drops the legacy shims, and unifies the
  bug review into the end-of-effort and effort reviews.
- The loop drops the phase open and close ceremony for itself; the `tw_open`
  and `tw_close` tools stay because other skills use them.
- Local git tags are created with `--no-sign`, because the operator's git
  configuration signs tags by default and the signing program hangs.

## Non-goals

- Tickets stay serial in one working tree: no worktree isolation, no parallel
  chains.
- A ready `mode: human` ticket stops the loop and hands the effort back to the
  operator.
- No follow-up effort is created without the operator's explicit yes, and a
  finding becomes a follow-up effort only when fixing it in place would be
  large scope creep or would need substantial additional planning. Anything
  smaller is a ticket.
- `to-spec`, `to-tickets`, and Wayfinder are not changed by this effort.
- `implement-ticket` and `finalize-effort` are not deleted in this effort; they
  are marked deprecated and stay available as the non-preferred fallback.
- The loop never archives the effort by itself.
- Nitpicks never become tickets and never block the stop.

## Non-negotiable facts

**Success test:** A typed Pi command carries a live effort from open tickets to a tree the archive gate accepts, with no human turn between tickets, and stops only before a follow-up effort, an archive, or a spent ticket budget.

- The command is a Pi slash command registered by the package extension, not a
  skill. The model cannot invoke it.
- The state machine lives in code: the command reads the artifact tree, picks
  the next state, and dispatches the individual sub-agents itself, one step at
  a time. No orchestrator agent decides.
- The loop has three states, each derivable from the tree alone: open tickets
  remain, ready for review, and reviewed and accepted for archival. Invoking
  the command again resumes from whichever state the tree shows. The chain
  position inside a ticket lives in memory only and is dropped on a new run.
- The accepted-for-archival marker is a field on `review.md` written by the
  review writer, stating that the loop deemed the effort ready to archive.
- Findings carry one of three severities: major, minor, nitpick. A major finding
  gets its own ticket. Related minor findings may be combined into one ticket.
  A nitpick is recorded, never ticketed, and never blocks the stop.
- The loop stops when the whole-effort review finds nothing left above a
  nitpick, and at the ticket budget. The budget is
  `taskWorkflow.loop.ticketBudget` in the project settings, counting tickets
  created after the first review, default 5. Reaching it exits the loop to the
  operator instead of continuing.
- The loop owns its own per-ticket dispatch: sub-agents are redesigned with
  structured inputs and structured outputs that the loop's code composes, and
  the loop is the orchestrator of the chain's individual sub-agents.
- Children hold no `tw_*` tools. The loop's code calls every named writer from
  the step's structured output, and the mechanical close-out covers everything
  except the CI gate's fix-forward and the knowledge harvest.
- The loop works on schema-5 trees only and drops the legacy shims.
- Local-only git tags mark a ticket's start and completion (a tag carrying the
  ticket slug), created with `--no-sign`, never pushed, and deleted when the
  effort is done. They are how a later run sees mechanically that work happened
  since the last close-out.
- When the loop deems the effort ready to archive, the command returns control
  to the session's main-thread agent with a summary and a timeline entry, and
  the close tools are enabled for that session: the operator's yes then covers
  writing the changesets, archiving through `tw_archive_effort`, and landing
  the effort branch as the git profile says. This hand-back happens only in a
  live session.
- Archival and follow-up efforts happen only on the operator's explicit yes.
- The two existing skills stay shipped and marked deprecated; the loop
  implements its own logic modelled on theirs.

## Decisions so far

- The non-negotiables grilling (`non-negotiables`) settled the effort's
  success test, non-goals, and non-negotiable facts: a typed Pi command whose
  code runs the state machine, three severities, a ticket budget, a marker on
  `review.md`, and the operator's yes covering changesets, archive, and
  landing.
- The loop does not reuse the deprecated skills' chain scripts. It owns its own
  per-ticket dispatch with redesigned sub-agents that carry structured inputs
  and outputs.
- `command-feasibility-prototype` proved the control flow works: an extension
  command's own code dispatched structured sub-agent requests over
  `pi-subagents`' delegation events, looped on their schema-validated results
  with no model turn between, activated an inactive tool with
  `pi.setActiveTools`, and handed control to the main-thread agent with
  `pi.sendMessage(..., { triggerTurn: true })`; the main-thread agent then
  called the newly active tool. Print mode ends after the command, so the
  hand-back only happens in a live session.
- `granular-dispatch-prototype` proved the loop can be the orchestrator of the
  individual sub-agents inside a chain: the handler dispatched one leaf agent
  per step, read each structured result, branched to a fix step on a false
  verdict and re-verified, and kept the chain position in a module-level
  object that is never written to the tree. Memory survives repeated
  invocations in one process and is gone in a fresh one.
- The operator's refinement: the loop dispatches the sub-agents themselves,
  step by step, rather than launching whole chains as one dispatched unit.
- `rule-inventory` produced the inventory of rules the two deprecated skills
  carry: 66 keep, 12 change, 7 drop, each with its source path and heading and
  the code symbol where the rule is enforced, plus a nine-group step set
  recommendation and six unresolved questions.
- `subagent-contract` settled the loop's contract: no open and close ceremony
  for the loop (the tools stay for other skills); all nine step groups kept,
  with preflight a plain mechanical function and the close-out mechanical
  except the CI fix-forward and the knowledge harvest; schema-5 only; unified
  bug review; optional feedback telemetry; a timeline entry plus a compact
  hand-back message; the loop owns the state pointer; children hold no `tw_*`
  tools and the code calls every named writer; a stop cancels the in-flight
  delegation; an interrupted run drops its in-memory chain position; local-only
  git tags mark ticket start and complete (never pushed, deleted at effort
  end); a shared status-plus-fields envelope for step outputs, with per-step
  fields left to the spec.
- `mechanical-closeout-prototype` proved the mechanical close-out works: the
  code created the effort, spec, and ticket through the package's own writers,
  a `worker` child with no `tw_*` tools made the change and returned
  structured output, and the handler wrote the changelog, ticket note,
  done-marking, state pointer, commit, and two local tags, then pushed the
  branch with the remote carrying none of the tags. Local tags must be created
  with `--no-sign`, because the operator's git configuration signs tags by
  default and hangs.

## Fog
