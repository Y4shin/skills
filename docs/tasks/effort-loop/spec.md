---
type: spec
title: The effort loop command
status: stable
---

# The effort loop command

## Problem Statement

Carrying a planned effort from open implementation tickets to an effort the
archive gate accepts takes many operator turns today. Every implementation
ticket is one run of `implement-ticket`, whose close-out interleaves tool
calls and shell commands by hand. When the last ticket lands, `finalize-effort`
is another run for the end-of-effort pass, the whole-effort review, the triage
of its findings, the changesets, the archive, and the branch landing. Between
those runs the operator holds the state in their head: which ticket is next,
what the review found, what is still owed before the effort may archive.

The loopback is the worst of it. Findings from the holistic review are a list
the operator must act on: create the tickets, then run the per-ticket chain
again, then run the review again until it finds nothing. That round trip is
entirely manual, and every turn spends orchestrator tokens deciding a next step
the artifact tree already determines.

## Solution

One Pi slash command, registered by this package's extension and typed by the
operator in a live session (the model cannot invoke it). Its handler is code.
It reads the artifact tree, decides which of the loop's three states the effort
is in, and dispatches the individual sub-agents itself, one step at a time,
composing each step's structured input from the previous step's structured
output.

While implementation tickets remain, the loop works each ready ticket through
its own per-ticket chain and inlined close-out, one ticket at a time, with no
human turn between tickets. When no ticket remains, the loop runs the
end-of-effort pass and the holistic whole-effort review. Findings above a
nitpick become implementation tickets the loop then picks up, and the review
runs again. Nitpicks are recorded and never ticketed. When the review finds
nothing above a nitpick, the loop marks the review artifact as
accepted for archival, returns control to the session's main-thread agent with
a timeline entry and a compact summary, and enables the close tools for that
session: the operator's yes then covers writing the changesets, archiving
through `tw_archive_effort`, and landing the effort branch as the git profile
says.

The loop stops and hands the effort back to the operator at eight places: a
ready human-owned ticket, planning work discovered mid-implementation, an
uncertainty stop, a red CI gate, an out-of-scope or large coherence refactor,
a candidate follow-up effort, a spent ticket budget, and a step result that is
failed or malformed. Archival, follow-up efforts, changesets, and landing
never happen without the operator's explicit yes.

`implement-ticket` and `finalize-effort` stay shipped and reachable as the
non-preferred fallback, marked deprecated, until the loop is proven.

## User Stories

1. As the operator, I want to type one Pi command on a live effort and have it
   carry the effort from open tickets to ready for archival, so that I do not
   run the per-ticket chain and the effort close by hand one at a time.
2. As the operator, I want no human turn between tickets, so that a long effort
   does not need me watching each landing.
3. As the operator, I want the loop to work tickets serially in dependency
   level order with a strict level barrier, so that every ticket sees its
   blockers' code on the effort branch.
4. As the operator, I want the loop to compute the ready edge itself from the
   ticket graph, so that I do not pick the next ticket.
5. As the operator, I want the loop to turn what the whole-effort review finds
   above a nitpick into implementation tickets by itself, so that findings
   become work instead of a list I have to act on.
6. As the operator, I want a major finding to get its own ticket, so that the
   work it implies can be sized and worked on its own.
7. As the operator, I want related minor findings to combine into one ticket,
   so that a cluster of small fixes does not become a dozen tickets.
8. As the operator, I want nitpicks recorded in the review artifact and never
   ticketed, so that polish notes stay visible without extending the effort.
9. As the operator, I want the loop to run the end-of-effort pass (advisory
   review, architecture reconcile, coherence refactor, suite gate) before the
   effort review, so that the review judges a reconciled, coherent tree.
10. As the operator, I want the loop to repeat review, triage, and ticket work
    until the review finds nothing above a nitpick, so that the effort reaches
    the state the close would archive at.
11. As the operator, I want the loop to stop when the number of tickets it
    created after the first review reaches a configured budget, so that a
    review that keeps finding things cannot run forever.
12. As the operator, I want that budget to be a project setting,
    `taskWorkflow.loop.ticketBudget`, defaulting to 5, so that each repository
    chooses its own ceiling.
13. As the operator, I want a ready human-owned ticket (`mode: human`) to stop
    the loop and hand the effort back, so that I work that ticket myself.
14. As the operator, I want the loop to stop when implementation discovers
    planning work, and to point me at Wayfinder, so that no plan is made
    hidden inside an implementation run.
15. As the operator, I want an uncertainty stop to ask me with the
    uncertainty file's contents, record my resolution through
    `tw_resolve_uncertainty`, and resume with the resolution as context, so
    that the implementation never guesses.
16. As the operator, I want a red CI gate to stop the loop and repair forward
    on the effort branch before the next ticket, so that a broken effort branch
    never feeds the next chain.
17. As the operator, I want the loop to stop and ask when a TDD worker changed
    code or an API surface outside the architecture, or when a coherence
    refactor would cross that boundary, so that scope stays mine.
18. As the operator, I want the loop to stop and ask before a finding becomes a
    follow-up effort, so that scope-changing decisions stay mine.
19. As the operator, I want the loop never to archive the effort, so that
    finishing decisions stay mine.
20. As the operator, I want a failed or malformed step result to stop the loop
    and report instead of guessing, so that a bad dispatch never corrupts the
    tree.
21. As the operator, I want the loop to mark the effort accepted for archival
    on the review artifact when the review finds nothing above a nitpick, so
    that a later invocation of the command sees the same state the run ended
    in.
22. As the operator, I want invoking the command again to resume from the
    artifact tree, so that an interrupted run continues from where the tree
    says the effort is instead of starting over.
23. As the operator, I want the loop to record the ticket's start and completion
    as local-only git tags carrying its slug, so that a later run sees
    mechanically that work happened since the last close-out.
24. As the operator, I want those tags never pushed and deleted when the effort
    is done, so that the remote stays clean.
25. As the operator, I want the loop's code, not its children, to call every
    named writer, so that the artifact tree stays consistent and children stay
    tool-light.
26. As the operator, I want the loop's mechanical close-out (changelog,
    done-marking, finalizable check, pointer clear, ticket note, commit, push)
    to run from code, so that it happens identically for every ticket.
27. As the operator, I want the changelog written before the ticket is marked
    done, so that the done-marking stays code-valid.
28. As the operator, I want the ticket note and the cleared state pointer
    committed together, so that the tracked state pointer never crosses into
    the next ticket's checkout dirty.
29. As the operator, I want the loop to obey the git profile for branch names,
    the merge flag, the push policy, the trunk, and the trunk-merge mode, never
    branch names written into the loop, so that the loop works in any
    repository.
30. As the operator, I want the loop to dispatch individual sub-agents step by
    step with structured input and structured output, so that no orchestrator
    agent spends tokens deciding the path.
31. As the operator, I want each ticket branch created off the effort branch
    and merged back and deleted on landing, so that the next ticket sees its
    blockers' code.
32. As the operator, I want the architecture document to stay owned by
    reconcile, never edited in place by a worker, so that the living contract
    stays current through the loop's own record.
33. As the operator, I want the close to reconcile the architecture and record
    the reconcile outcome in the review artifact, so that the archive gate's
    evidence is written.
34. As the operator, I want a stop from the operator to cancel the in-flight
    delegation, halt at the next step boundary, leave the tree re-derivable,
    and report, so that cancelling never leaves half-written records.
35. As the operator, I want the loop to hand control back to the main-thread
    agent with a timeline entry and a compact summary naming the state reached,
    what ran, what the loop created, and what needs me, so that the summary
    costs no context and tells me what to do next.
36. As the operator, I want the close tools enabled in the session at the
    hand-back, so that my yes can be carried out by the main-thread agent.
37. As the operator, I want the hand-back only in a live session, so that a
    print-mode run ends cleanly instead of pretending to return control.
38. As the operator, I want the loop to diagnose a failure, split a non-atomic
    ticket through `tw_split_ticket`, retry once with a 50 percent timeout
    increase and the failed step's output as extra context, and then escalate
    to me, so that transient failures recover and real ones reach me with the
    evidence.
39. As the operator, I want the loop to work on schema-5 trees only, so that
    legacy shims do not become loop invariants.
40. As the operator, I want the loop to record its own designed-for adjustments
    in its step outputs, with feedback telemetry optional, so that the loop does
    not depend on the telemetry extension.
41. As the operator, I want `implement-ticket` and `finalize-effort` to stay
    shipped as the non-preferred fallback, marked deprecated, so that I can
    still reach the old path while the loop is being proven.
42. As the operator, I want the loop to report a refusal from its preconditions
    step differently from a worker failure, so that a bad dispatch is not
    misdiagnosed.
43. As the operator, I want the loop to refuse a missing or unstable
    architecture document, except for bug-only efforts, so that implementation
    never starts against an unsettled contract.
44. As the operator, I want the loop to stop when the effort has nothing left
    to do in its current state, so that a stray invocation reports rather than
    errors.

## Implementation Decisions

- **Entry point.** A Pi slash command registered by the package extension in
  the same registration path the `tw_*` tools use. The handler is code that
  owns the loop. No phase open or close ceremony runs for the loop: the
  `tw_open` and `tw_close` tools stay because other skills use them, but the
  loop's own preconditions replace the opener, and the command activates its
  own tools. The command's exact name is not fixed by the settled record; it is
  chosen during implementation and documented in the README and docs page.
- **State machine and resume.** Three states, each derivable from the artifact
  tree alone: open tickets remain; ready for review; reviewed and accepted for
  archival. A new invocation of the command reads the tree and continues from
  whichever state it finds. Nothing about the three states is stored in
  `docs/tasks/state.yaml`.
- **Accepted-for-archival marker.** A field on the review artifact, written by
  the review writer (`tw_write_review`), stating that the loop deemed the
  effort ready to archive. It is separate from the `dispositioned` flag: that
  flag says every finding carries a disposition, the marker says the last
  review found nothing above a nitpick.
- **Findings carry a severity.** Major, minor, or nitpick, validated by the
  review writer to those three values. The loop's review step must return a
  severity for every finding. A major finding gets its own ticket, related
  minor findings may combine into one ticket, a nitpick is recorded, never
  ticketed, and never blocks the stop.
- **Ticket budget.** A project setting, `taskWorkflow.loop.ticketBudget`, read
  on the same settings seam as the git profile, default 5, counting tickets
  created after the first review. Reaching it stops the loop and hands the
  effort to the operator. A malformed value falls back to the default with the
  same diagnostic style the git profile settings use.
- **Nine step groups.** The loop keeps the step set the rule inventory
  recommends: (1) effort entry and preflight; (2) frontier and level selection;
  (3) the per-ticket branch step; (4) the per-ticket chain; (5) the inlined
  close-out; (6) level close with the architecture reconcile; (7) the
  end-of-effort pass; (8) the effort review, triage, loopback, and hand-back;
  (9) the cross-cutting contracts (failure toolbelt, uncertainty resolution,
  context-pointer-only child tasks, named-writer boundary, structured feedback
  records).
- **Mechanical steps are plain functions, agent steps are structured
  delegations.** Preflight, frontier and level selection, the branch step, the
  CI command's detection and run, and the mechanical part of the close-out are
  plain functions in code, with no model turn. The tdd step, the verification
  step, the deviation report, the land step, the knowledge harvest, the
  end-of-effort steps (review, reconcile, coherence refactor, suite gate), the
  effort review, and the triage grouping are dispatched sub-agents. The four
  steps the operator named as agent steps in the settled contract stay agent
  steps: the CI gate's fix-forward, the knowledge harvest, and the review
  family.
- **Structured dispatch contract.** One delegation per leaf agent over
  `pi-subagents`' structured delegation events. A request carries a JSON schema
  and the response is schema-validated before code reads it. Delegation is one
  leaf per request and foreground, so the code awaits each response inside the
  handler and the loop schedules one step at a time. Node ids must be unique
  per dispatch (`duplicate_node` is refused per owner run), so the id is built
  from the ticket slug and the step name. The observed caps are 64 KiB of
  schema and 1 MiB of value.
- **Shared envelope and the stop rule.** Every step returns a
  status-plus-fields envelope; the per-step fields are listed below. The handler
  checks the envelope status and validates the step's fields against the step's
  schema before composing the next dispatch. A result that is missing,
  malformed, or carries a failure status stops the loop, leaves the tree
  re-derivable, and reports, rather than guessing.
- **Per-step fields.** The shape each step's fields must carry, drawn from the
  records later steps depend on:
  - preconditions gate: `{ ok, failed?, step?, refs }`, with its own refusal
    path (a gate refusal is not a worker failure: re-resolve and rebuild the
    request once, then hand a second refusal to the operator).
  - tdd step: the changed paths, the test files added or changed, and whether
    the uncertainty stop fired (the uncertainty file is left behind for the
    host check).
  - verification: a verdict marker (pass or refuse) plus findings; fail-closed
    on a missing marker with one retry, and a stated refusal is never retried
    automatically.
  - deviation report (feature tickets only; the bug chain omits it): each
    divergence from the architecture, and whether a TDD worker touched
    out-of-scope code or an API surface not in the architecture.
  - land step: whether the merge into the effort branch happened and the ticket
    branch was deleted.
  - knowledge harvest: the documentation updates to commit and the ticket note
    text.
  - reconcile: the corrected sections, one entry per corrected section, with
    the whole body only when the design changed throughout.
  - coherence refactor: a verdict marker (refactored, or a scope stop with its
    reason).
  - suite gate: green, or red with the failing tests.
  - effort review: each finding with its severity and evidence, plus the
    effort-claim verdict on whether the map's success test and non-goals still
    describe what landed.
  - triage: the ticket proposals (for each proposal: title, subtype, size,
    body, and the findings it settles) and the disposition for every finding.
- **Writer boundary.** Children hold no `tw_*` tools. The loop's code calls
  every named writer in process: `tw_write_changelog`, `tw_mark_done`,
  `tw_finalizable`, `tw_write_ticket_note`, `tw_state_set`, `tw_add_ticket`,
  `tw_split_ticket`, `tw_write_review`, `tw_write_architecture`,
  `tw_resolve_uncertainty`, `tw_create_effort`, and `tw_archive_effort` when
  the operator's yes later calls for it. The prototype proved the in-process
  writer calls work and that the `docs/tasks/` write lockdown guards only the
  built-in write and edit tools.
- **Mechanical close-out.** From code: CI gate, knowledge harvest result,
  changelog entry, `tw_mark_done` (only after the changelog references the
  slug), `tw_finalizable` with its anomalies surfaced, state pointer clear,
  ticket note, commit, and the profile-rendered push step. The CI gate's
  fix-forward and the knowledge harvest are the two agent steps inside the
  close-out.
- **Local git tags.** Two local-only tags per ticket, one for the start and one
  for the completion, each carrying the ticket slug in its name (for example a
  start tag and a complete tag per slug). They are created with `--no-sign`
  because the operator's git configuration signs tags by default and the
  signing program hangs. They are never pushed and are deleted when the effort
  is done. They are how a later run sees mechanically that work happened since
  the last close-out; no resume agent runs.
- **In-memory chain position.** The position inside a ticket's chain lives in a
  module-level object in the extension and is never written to the tree. A
  fresh process starts with no position and re-derives from the tree; an
  interrupted run drops its position and does not re-derive the chain step. The
  tree is the durable record of what landed.
- **Cancellation.** A stop cancels the in-flight delegation through the
  delegation cancel event, halts at the next step boundary, leaves the tree
  re-derivable, and reports.
- **Human stops.** A ready human-owned ticket, planning work discovered
  mid-implementation (the report points the operator at Wayfinder), an
  uncertainty stop, a red CI gate that fix-forward could not repair, an
  out-of-scope or large coherence refactor, a candidate follow-up effort, a
  spent ticket budget, and a failed or malformed step after the failure
  toolbelt's retries.
- **Failure toolbelt.** The loop never implements. Diagnose first from the
  worker outputs and the partial diff; split a non-atomic ticket through
  `tw_split_ticket` (sub-tickets inherit subtype and `blocked_by`, chain their
  edges, supersede the original as deprecated and done); retry a second attempt
  with the timeout increased by 50 percent and extra context pointing at the
  failed step's output; after two consecutive failed retries escalate to the
  operator with the fixed question. The loop never authors worker prompts;
  child tasks are composed from identity and pointers.
- **End-of-effort pass and failure paths.** In order: advisory whole-effort
  review recorded through `tw_write_review` with `pass: "end-of-effort"`,
  architecture reconcile recorded through `tw_write_architecture` before the
  report, coherence refactor with its scope stop, and the suite gate reading
  the testing guide. A red suite adds the failures to the inconsistency list
  and relaunches coherence with the review step off; a large, ambiguous, or
  API-surface suite failure goes to the operator. A coherence scope stop goes
  to the operator without a relaunch. A reconcile failure relaunches once; a
  second failure goes to the operator.
- **Effort review, triage, and loopback.** The close reconcile runs before the
  review and its outcome is recorded in the review write (`done`, `none`, or
  `unavailable`), which the archive gate requires. The effort review is
  read-only and two-level: the effort's claim, and the delivered code. Triage
  gives every finding exactly one disposition through `tw_write_review`:
  above-nitpick findings are dispositioned as tickets in the current effort
  (`tw_add_ticket`), nitpicks are recorded as informational. Two classes are
  informational by construction: a fix that would live under `docs/tasks/`
  (no implementation writer), and a documentary finding whose subject is
  already true in code and tests. A follow-up is proposed when fixing in place
  would be large scope creep or would need substantial planning, and it is
  created only after the operator's yes with `origin_effort` as a field, never
  a graph edge. When tickets were created the loop returns to the ticket state;
  when nothing above a nitpick remains the loop sets the accepted-for-archival
  marker.
- **Hand-back.** When the effort is accepted for archival the handler calls
  `pi.setActiveTools` to enable the close tools (changesets, archive, landing)
  and `pi.sendMessage` with `triggerTurn: true` carrying a compact message
  naming the state reached, what ran, what the loop created, and what needs the
  operator, plus a timeline entry with the run's history. The hand-back happens
  only in a live session; a print-mode run ends after the command. Archival,
  changesets, and landing then run on the main thread against the operator's
  yes.
- **Git profile and branch step.** The branch names, the merge flag, the push
  policy, the trunk, and the trunk-merge mode come from the git profile brief,
  never from names written into the loop. Per ticket the loop creates and
  checks out the ticket branch off the effort branch before dispatch (or
  dispatches directly when the profile requires no branch). The spawn guard
  stays the dispatch precondition. Landing merges the finished ticket's branch
  into the effort branch and deletes it; there is no separate landing branch.
- **Tree shape.** Schema-5 trees only. The legacy `arch-spec.md` tolerance and
  the schema-4 reconcile shim are dropped. The loop requires the architecture
  document present and stable, except for bug-only efforts, which have none.
- **Bugs.** One ticket subtype selects the chain variant: a bug ticket runs the
  lean chain (tdd with the bug-diagnosis skill, then verification, then
  landing), with no deviation report, and bug evidence lives in the ticket body
  with optional pointers when the body names separate evidence. The bug-only
  per-ticket advisory review is gone; the end-of-effort and effort reviews
  cover it.
- **Feedback records.** The loop records its designed-for adjustments in its own
  structured step outputs. Telemetry through `tw_feedback` is optional and must
  not be a hard loop dependency.
- **Deprecated skills.** `implement-ticket` and `finalize-effort` stay shipped
  in the promoted set (the settled constraint is that they stay reachable as
  the non-preferred fallback), marked deprecated in their descriptions and
  their docs pages, with the loop named as the preferred path. They are not
  deleted in this effort.

## Testing Decisions

- **Good tests for this feature check external behaviour.** They build a
  fixture artifact tree plus a scratch git repository and assert what the loop's
  code derives and writes: the state it reads, the next step it chooses, the
  records it writes through the writers, the stop it takes, the settings it
  reads. They never assert that a particular model call or prompt happened.
  Where a step is a dispatched child, the test replaces the delegation with a
  stub that returns a structured value.
- **Modules to test:**
  - the settings reader for `taskWorkflow.loop.ticketBudget`: default 5, a
    valid override, a malformed value falling back with a diagnostic;
  - state derivation from a fixture tree, including the accepted-for-archival
    marker and resume in each of the three states;
  - preflight: missing ticket, done or blocked ticket, human-owned ticket,
    subtype mismatch, missing or unstable architecture, bug-only exemption;
  - the frontier and level barrier, and serial selection in level order;
  - budget counting of tickets created after the first review;
  - the review writer's severity field and the accepted-for-archival marker,
    including refusal of an unknown severity, the `dispositioned` flag
    interaction, and the reconcile record the archive gate reads;
  - the local tag helper: it passes `--no-sign`, never pushes, and deletes the
    tags at effort end;
  - the dispatch loop against a stubbed delegation bus: one leaf per request,
    unique node ids per dispatch, envelope and schema validation, the stop rule
    on a failed or malformed result, and cancellation at a step boundary;
  - the mechanical close-out against a fixture tree in a temp git repository
    with a bare origin: changelog before done-marking, finalizable anomalies,
    pointer clear, ticket note and pointer in one commit, push carrying no tags,
    the tag helper's signing flag;
  - the step ordering of the end-of-effort pass and its failure paths (suite
    relaunch without review, coherence scope stop, one reconcile retry);
  - the structural invariants through the existing structure tests: the two
    skills still shipped and registered as deprecated, the command registered
    by the extension, and the docs page present.
- **Prior art.** The existing tests for a registered command
  (`effort-status-command.test.ts`), the tree-fixture tests for the gates and
  the git profile, the spawn-guard tests, and the skill and manifest structure
  tests. The three prototypes' scratch-repository recipe (a temp repo with a
  bare origin, a structured delegation over the event bus, an RPC driver) is
  the end-to-end prior art: real delegation, real commits, real tags, real
  push, and the remote verified empty of tags.
- **Provider caveat.** The suite drives the faux provider, which does not
  validate tool schemas the way a real provider does; the loop's structured
  delegation schemas must also be verified against a real provider and a real
  child in a throwaway agent directory, the way the testing guide describes.

## Out of Scope

- Worktree isolation or parallel chains: tickets stay serial in one working
  tree.
- Automatic follow-up efforts: created only after the operator's explicit yes,
  and only when fixing a finding in place would be a large scope creep or need
  substantial additional planning.
- Archival by the loop: archival stays the operator's act.
- Nitpicks becoming tickets, or blocking the stop.
- Changes to `to-spec`, `to-tickets`, or Wayfinder.
- Deleting `implement-ticket` and `finalize-effort`; they are marked
  deprecated and stay available.
- Human-mode implementation inside the loop: a ready human-owned ticket stops
  the loop.
- Legacy schema-4 trees and the `arch-spec.md` tolerance.
- A bug-only per-ticket advisory review.
- Changesets, archive, and branch landing inside the loop's own run: they run
  on the main thread against the operator's yes after the hand-back.
- A hard dependency on the telemetry extension.

## Further Notes

- The rule inventory in the planning task `rule-inventory` (`findings.md`) is
  the working checklist for `to-tickets`: its keep, change, and drop verdicts
  name every rule the loop inherits and the code symbol behind each, and its
  list of rules with no code behind them names what the loop must now enforce
  in code.
- The three prototypes under `prototypes/effort-loop-probe/` are throwaway
  evidence for the three feasibility questions (structured delegation from a
  command handler, in-memory chain orchestration, the mechanical close-out).
  Their recorded limits are design inputs: foreground one-leaf delegation, 64
  KiB schema and 1 MiB value caps, unique node ids per dispatch, print mode
  ending before the hand-back, and `--no-sign` for local tags.
- The prose rules of this repository apply throughout: no em-dashes in any
  prose, domain vocabulary from `CONTEXT.md` (implementation ticket, planning
  task, effort, review artifact, advisory review, disposition, frontier,
  dependency level, state pointers), and one operative instruction per skill
  crossing where a skill is involved.

> The architecture content in this specification is archival: the living architecture document is [architecture.md](architecture.md); update it there, not here.
