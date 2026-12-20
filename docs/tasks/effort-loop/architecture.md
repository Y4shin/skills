---
type: architecture
title: "Architecture: the effort loop command"
status: stable
---

# Architecture: the effort loop command

Produced by `to-tickets` from the specification at `../spec.md`, whose
`## Implementation Decisions` section is inlined below in full and is archival
from this point. Everything after the inlined content is the
implementation-facing material: the module layout, the existing abstractions
to stand on, the seams, and the per-ticket contracts. Where the inlined text
and the material below disagree, the material below is what is built.

## Inlined from the specification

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

## Scope boundary

This effort adds the loop command, its engine, its git operations helpers, and
the loop's own agent definitions. It does not change what any phase of the
existing skills allows, when a ticket counts as done, how tickets are created,
how the archive moves, or what `docs/tasks/state.yaml` models. The one piece of
existing writer behaviour it extends is the review writer, which gains a
per-finding severity and the accepted-for-archival frontmatter field; existing
callers that pass neither keep their current answers. The git profile, the
spawn guard, the graph and frontier tools, the gate family, and the release
tools are used as they are.

Nothing here changes the two deprecated skills' chain scripts or agent
definitions; they keep their verdict-marker children until they are retired.

The loop command is named `/effort-loop`. It is registered in every gate state
alongside the existing command, and a gated repository (the repo gate inactive)
still registers it: the loop reads the artifact tree and acts only on a work
repo.

## Module layout

New modules, all under `src/loop/` except the pure state module in `src/core/`:

- `src/core/loop-state.ts` (pure): the loop's three states derived from an
  effort's facts, the preflight holds, the next eligible ticket from the frontier
  and dependency levels, and the count of tickets created after the first
  review. No file I/O, no in-process state; the caller supplies the scan index.
- `src/loop/git.ts` (impure, injected git runner): the loop's git operations.
  Branch create and checkout, merge and delete, push, and local tags created
  with `--no-sign` (create, list by prefix, delete). It never runs `git tag`
  without `--no-sign`.
- `src/loop/delegation.ts` (impure, injected event bus): one structured
  delegation over the pi-subagents delegation events, the node-id builder, the
  envelope check, schema validation, and cancellation. Degrades to a named
  failure when the peer does not answer.
- `src/loop/steps.ts` (pure over its inputs): the per-step request composers and
  output schemas. Request composers carry identity and pointers only; the
  output schemas are the per-step fields plus the shared envelope.
- `src/loop/chain.ts` (impure, injected deps): the per-ticket chain: preconditions,
  tdd, verify and deviation (feature) or verify alone (bug), land, the
  uncertainty stop, and the failure toolbelt (diagnose, split, retry, escalate).
- `src/loop/closeout.ts` (impure, injected deps): the inlined close-out (CI gate
  detection and run, fix-forward and harvest agent steps, changelog, done
  marking, finalizable, pointer clear, ticket note, commit, push, completion
  tag) and the level-close reconcile.
- `src/loop/effort-pass.ts` (impure, injected deps): the end-of-effort pass in
  order, with its three failure paths.
- `src/loop/review-loop.ts` (impure, injected deps): the close reconcile record,
  the holistic effort review, triage and disposition, ticket creation, the
  budget count, the follow-up stop, the loopback, the accepted-for-archival
  marker write, and the tag deletion.
- `src/loop/command.ts`: the `/effort-loop` command registration and handler.
  It derives the state, dispatches to the orchestrator modules, owns the stop
  and report shapes, the in-memory chain position, and the hand-back.

New agent definitions (`agents/loop-*.md`), each with structured output and no
`tw_*` tools in its allowlist:

- `loop-tdd-worker`, `loop-slice-verifier`, `loop-deviation-reporter`,
  `loop-land-worker` (ticket chain);
- `loop-ci-fixer`, `loop-harvest-worker`, `loop-architecture-reconciler`
  (close-out and reconcile);
- `loop-advisory-reviewer`, `loop-coherence-refactorer`, `loop-test-runner`
  (end-of-effort pass);
- `loop-effort-reviewer`, `loop-triage` (effort review and triage).

Modified files:

- `src/core/repo-gate.ts`: `readLoopSettings` and `loopBlockOf` beside
  `readGitSettings` and `readStatusSettings`, default `ticketBudget: 5`, with
  the existing `pickSetting` diagnostics.
- `src/tools/effort.ts`: the review writer's finding gains an optional
  `severity` (validated to `major`, `minor`, `nitpick`) and the finalize pass
  gains an optional `accepted_for_archival` boolean written to the frontmatter.
- `src/pi.ts`: registers the `/effort-loop` command and hands it the extension
  API plus the injected seams (git runner, event bus, active-tool setter,
  message sender, session live-session flag).
- `src/disclosure.ts`: whatever the command needs declared for the close tools
  it activates at the hand-back is named here, once.
- Documentation: `README.md`, `skills/engineering/task-workflow-overview/SKILL.md`,
  `docs/engineering/implement-ticket.md`, `docs/engineering/finalize-effort.md`,
  and the two skills' `SKILL.md` descriptions.

## What to reuse, and not build twice

Reuse, as required:

- The artifact scan and effort graph: every loop question about the tree is
  answered from `scanMemo`, `effortFacts`, `effortGraphs`, `itemFinalizable`,
  and the existing projectors, never by reading files directly.
- The existing writer families in process: `ticketTools()` and `effortTools()`
  `execute`, the same in-process seam the close-out prototype proved. The loop
  never reimplements a write the named writers own.
- The git profile resolver: `ticketBrief` and `phaseBrief` give the ticket
  branch, the effort branch, the merge flag, the push policy, the trunk, and the
  trunk-merge mode. The loop never writes a branch name of its own.
- The spawn guard: node ids obey the `KEY_SEPARATOR` dot convention so
  `ticketFromKey` reads the ticket slug from the loop's step keys, and the loop
  creates and checks out the ticket branch before dispatching the first child.
- The settings seam: `readLoopSettings` is one wrapper over `settingsPaths`,
  `readSettingsJson`, `getTaskWorkflow` and `pickSetting`, as the git and status
  settings are.
- The graph and frontier tools: `tw_frontier` / `artifacts.ts` and the graph
  module answer the ready edge and the BFS levels; the loop's level barrier is a
  selection rule on top of those levels, not a second graph traversal.
- The state pointers' writer: `tw_state_set` clears and sets the pointer; the
  loop never edits `state.yaml`.
- The shape helpers: the loop's message and summary builders use `oneLine` and
  the shared truncation from `src/core/shape.ts`.

Do not build:

- A second phase opener or closer. The loop's preflight is its own gate and
  never calls `tw_open` or `tw_close`.
- A second graph traversal or a second done-ness rule.
- A second settings reader or an environment override for the budget.
- A second archive, changeset, or landing path. The close tools the hand-back
  enables are the existing ones on the main thread.
- A persisted chain position or a resume agent. The tags and the tree are the
  durable record.
- Edits to the existing `agents/*.md` verdict-marker agents. The loop's
  children are new definitions with structured outputs.

## Seams

- **Extension API.** `pi.registerCommand("effort-loop", { description, handler })`,
  `pi.setActiveTools(names)`, `pi.sendMessage(message, { triggerTurn: true })`,
  `pi.appendEntry(...)` for the timeline entry, and `ctx.hasUI` for the
  live-session check. The handler receives the injected seams as one deps object
  so tests call the handler without a live Pi session.
- **pi-subagents event bus.** The structured delegation events the prototype
  exercised: a request emitted on `prompt-template:subagent:request`, a response
  on the matching `:response` channel, and the delegation's cancel event. The
  channel strings live as literal constants in `src/loop/delegation.ts`,
  mirrored from the probe, with no import of the peer's internals.
- **The git runner.** The `pi.exec("git", ...)` seam the tool context already
  exposes, wrapped by `src/loop/git.ts` so tests pass a fake runner and assert
  the argument lists (in particular `--no-sign` on every tag creation and the
  push never carrying tags).
- **The writers.** `ticketTools()` / `effortTools()` / `artifactTools()`
  `execute` called with the same context the extension builds for tools.
- **The artifact scan.** One `scanMemo` per decision point, never cached across
  the run.
- **The settings files.** Read through `readLoopSettings` per run; the budget
  is counted from the tree, never remembered in memory across invocations.

## Per-ticket contracts

### 1. `loop-command-and-state`

Blocked by: none.

As built, `src/core/loop-state.ts` exports:

- `LoopState = "open-tickets" | "ready-for-review" | "accepted-for-archival"`.
  `loopStateOf(facts)`: open tickets remain when any ticket is not done; else
  accepted-for-archival when the review artifact carries the
  accepted-for-archival marker; else ready-for-review.
- `loopStateHolds(facts)`: the same answer as reason codes, in the style of
  `phaseHolds`, so the command's report names why it stopped.
- `preflightHolds(root, effort, ticket?)`: the mechanical preconditions: the
  tree is schema-5 (`schema_version: 5`), the effort is live, the architecture
  document is present and stable unless the effort is bug-only, the target
  ticket exists, is not done or blocked, is ready or in-progress (resume), and
  is not `mode: human`. Returns reason codes; the command turns them into
  prose.
- `nextTicket(facts)`: the first ready ticket in dependency-level order, with
  the level barrier applied (level N+1 is not eligible until every ticket in
  level N is done). Returns `null` when the frontier is empty.
- `ticketsCreatedAfterFirstReview(facts)`: the count the budget compares
  against. The first review is the earliest review artifact the effort holds;
  tickets created after it are those whose slug does not appear in the first
  review's disposition record's ticket targets.

`src/core/repo-gate.ts` exports `readLoopSettings(cwd, deps)` returning
`{ ticketBudget, diagnostics }`, default 5, and `LOOP_SETTINGS_DEFAULTS`.

`src/loop/command.ts` registers `/effort-loop`: it builds the facts, derives
the state, runs preflight, reads the budget, and, with no orchestrator yet,
returns a report naming the state, the eligible ticket or tickets, the budget,
and any refusal. Nothing is dispatched and nothing is written.

### 2. `review-writer-severity-and-marker`

Blocked by: none.

`src/tools/effort.ts` review writer gains, on the finalize pass:

- each finding may carry `severity: "major" | "minor" | "nitpick"`. Any other
  value is refused with a named error. Absent severity stays legal so the
  deprecated finalize path keeps working. The severity is rendered in the
  dispositions section beside its finding, so a reader of the artifact sees
  it.
- the finalize write accepts `accepted_for_archival: boolean` and writes it as
  a frontmatter field of the review artifact. It is refused on the advisory
  (`end-of-effort`) pass, which never carries the marker.
- `dispositioned` is unchanged in meaning; the archive gate is unchanged.

Contract for later tickets: the triage step supplies `severity` for every
finding and passes `accepted_for_archival` only when it decides nothing above a
nitpick remains; `loop-state.ts` reads the field, no other module writes it.

### 3. `loop-structured-dispatch`

Blocked by: none.

`src/loop/delegation.ts` exports:

- `delegationNodeId(step, ticketSlug?)`: `${step}.${ticketSlug}` for a ticket
  step and `${step}` for an effort-level step, always unique per dispatch by
  appending an attempt suffix (`-2`, `-3`) when the same step is dispatched
  again in one handler run. No character outside letters, digits, `.`, `_`, `-`.
- `delegate(deps, request)`: emits the structured delegation request on the
  event bus, awaits the matching response, and resolves to
  `{ ok: true, value }` or a named failure (`timeout`, `cancelled`, `error`).
  A foreground one-leaf request; the response value is validated against the
  request's schema before it is returned.
- `checkEnvelope(value, fieldsSchema)`: validates the shared envelope
  `{ status: "ok" | "blocked" | "failed", fields }` and the step's fields.
  Returns the typed fields or a refusal naming the failing field. `blocked`
  carries the human stop reason; `failed` is a failure.
- `cancelDelegation(deps, nodeId)`: emits the delegation cancel event; the
  command calls it on operator stop.

`src/loop/steps.ts` exports one schema per agent step (the per-step fields from
the settled list) and one request composer per step that emits identity and
pointers only.

### 4. `loop-ticket-chain`

Blocked by: 1, 3.

`src/loop/git.ts` exports `tagName("started" | "complete", slug)` returning
`loop/ticket-started/<slug>` and `loop/ticket-complete/<slug>`, `LOOP_TAG_PREFIX
= "loop/ticket-"`, and a `LoopGit` built over the injected runner with
`createBranch`, `checkout`, `merge`, `deleteBranch`, `push`, `createTag`
(always passing `--no-sign`), `listTags`, and `deleteTags`.

`src/loop/chain.ts` exports `runTicketChain(deps, input)` where input carries
the effort, the ticket, the resolved brief (ticket branch, effort branch, merge
flag, push policy), the size-derived budget, and optional extra context
pointers. It:

1. asserts the branch from the profile (or dispatches directly when the profile
   requires none), creating and checking out the ticket branch off the effort
   branch, and creates the start tag;
2. dispatches `loop-preconditions`-equivalent checks in code (the mechanical
   preflight, no child) and, on refusal, re-resolves the ticket and rebuilds the
   request once, then stops to the operator;
3. sets the state pointer to the ticket through `tw_state_set`;
4. dispatches `loop-tdd-worker` with the size budget, a node id keyed on the
   ticket, and the uncertainty stop checked after the step (the uncertainty file
   present aborts the chain and yields the uncertainty stop);
5. for a feature ticket, dispatches `loop-slice-verifier` and
   `loop-deviation-reporter` as two separate leaf dispatches composed by code
   (the peer takes one leaf per request, so the loop runs them one after the
   other); for a bug ticket, verification only;
6. gates landing on the verdicts: a stated refusal is never retried, a missing
   verdict marker gets one retry;
7. dispatches `loop-land-worker` to merge the ticket branch into the effort
   branch and delete it;
8. on any failed step, runs the failure toolbelt: diagnose from the step's
   output and the partial diff, split a non-atomic ticket through
   `tw_split_ticket`, retry once with the timeout raised by 50 percent and extra
   context pointing at the failed step's output, then escalate with the fixed
   question. A gate refusal bypasses the toolbelt.

The three ticket agents get their definitions here:
`agents/loop-tdd-worker.md`, `agents/loop-slice-verifier.md`,
`agents/loop-deviation-reporter.md`, `agents/loop-land-worker.md`. Each has
structured output matching its schema in `src/loop/steps.ts` and no `tw_*` tool
in its allowlist. The loop's in-memory chain position (`{ run, ticket, step,
refs }`) lives in a module-level object in `src/loop/command.ts`, never written
to the tree.

### 5. `loop-mechanical-closeout`

Blocked by: 4.

`src/loop/closeout.ts` exports `closeOutTicket(deps, input)` and
`reconcileLevel(deps, input)`.

`closeOutTicket` runs, in order, from code unless noted:

1. the CI gate: detect the project's command (package scripts, Makefile, CI
   config, the testing guide), run it, and on red dispatch `loop-ci-fixer` on
   the effort branch and re-run the gate; a still-red gate is a human stop;
2. `loop-harvest-worker`, which returns the documentation updates and the
   ticket note text; the code commits the documentation updates;
3. `tw_write_changelog` with the slug, title, and body;
4. `tw_mark_done` (after the changelog, which the writer enforces);
5. `tw_finalizable`, surfacing any anomaly in the report;
6. `tw_state_set` clearing the task pointer, and `tw_write_ticket_note` with
   the note, committed together;
7. the profile-rendered push step when the push policy names one, carrying no
   tags;
8. the completion tag through the git module.

`reconcileLevel` runs after every ticket of one dependency level is done: for a
level holding feature tickets, it dispatches `loop-architecture-reconciler`,
whose structured output names the corrected sections, and writes each through
`tw_write_architecture` with `section`. A reconcile failure retries once and
then stops to the operator.

New agents here: `agents/loop-ci-fixer.md`, `agents/loop-harvest-worker.md`,
`agents/loop-architecture-reconciler.md`.

### 6. `loop-end-of-effort-pass`

Blocked by: 5.

`src/loop/effort-pass.ts` exports `runEndOfEffortPass(deps, input)` returning a
structured outcome. In order:

1. `loop-advisory-reviewer` over the whole-effort diff; its findings (each with
   a severity) are recorded through `tw_write_review` with
   `pass: "end-of-effort"`. The review is advisory and does not gate;
2. `loop-architecture-reconciler`; the corrected sections are recorded through
   `tw_write_architecture` before the pass returns; failure relaunches once,
   then stops;
3. `loop-coherence-refactorer` with the inconsistency list built from the
   deviation reports and review findings; a scope stop goes to the operator
   with no relaunch;
4. `loop-test-runner` on the testing guide; a red suite adds its failures to
   the inconsistency list and re-runs step 3 with the review step off (steps 1
   and 4 off, coherence and suite only); a large, ambiguous, or API-surface
   failure goes to the operator instead.

New agents: `agents/loop-advisory-reviewer.md`,
`agents/loop-coherence-refactorer.md`, `agents/loop-test-runner.md`.

### 7. `loop-review-triage-loopback`

Blocked by: 6, 2.

`src/loop/review-loop.ts` exports `runReviewLoop(deps, input)` returning one of
`{ outcome: "loopback", ticketsCreated }`, `{ outcome: "accepted" }`, or
`{ outcome: "stop", reason }`. It:

1. runs the close reconcile (the reconciler from ticket 5) and carries its
   record for the review write;
2. dispatches `loop-effort-reviewer`, which returns findings with severity and
   the effort-claim verdict;
3. dispatches `loop-triage`, which proposes ticket groups (one ticket per major
   finding, related minors combined, nitpicks informational) and the
   disposition of every finding;
4. writes the review through `tw_write_review` with the reconcile record, the
   findings (slug targets for ticket dispositions), `dispositioned` when every
   finding carries one; a follow-up candidate stops to the operator with no
   creation until the operator's yes;
5. creates each approved ticket through `tw_add_ticket` in dependency order;
6. counts `ticketsCreatedAfterFirstReview` against the budget from
   `readLoopSettings`; reaching the budget stops to the operator instead of
   continuing;
7. when tickets were created, returns `loopback` so the command returns to the
   ticket state; when nothing above a nitpick remains, writes the review again
   with `accepted_for_archival: true`, deletes the effort's loop tags, and
   returns `accepted`.

New agents: `agents/loop-effort-reviewer.md`, `agents/loop-triage.md`.

### 8. `loop-handback`

Blocked by: 7.

`src/loop/command.ts` gains the hand-back on the accepted outcome:

- `pi.setActiveTools` adds the close tools (the changeset writer, the archive
  tool, and the release helpers the landing needs) to the active set and keeps
  the existing ones;
- `pi.appendEntry` records the run's timeline: state reached, tickets worked,
  tickets created, the stop or acceptance;
- `pi.sendMessage(..., { triggerTurn: true })` sends the compact summary: the
  state reached, what ran, what the loop created, and what needs the operator;
- when the session is not live (`ctx.hasUI` false, print mode), the same summary
  is returned as the command's output and no turn is triggered.

### 9. `deprecate-old-skills-and-docs`

Blocked by: 1.

- `skills/engineering/implement-ticket/SKILL.md` and
  `skills/engineering/finalize-effort/SKILL.md`: the description prefix and the
  first body paragraph mark the skill deprecated and name `/effort-loop` as the
  preferred path, while keeping the skill shipped, registered, and reachable.
- `docs/engineering/implement-ticket.md` and `docs/engineering/finalize-effort.md`:
  a deprecation note at the top, same wording.
- `README.md`: the two skills are marked deprecated in their entries, and the
  `/effort-loop` command is documented with what it does and when to run it.
- `skills/engineering/task-workflow-overview/SKILL.md`: the router names
  `/effort-loop` as the preferred implementation path and routes to the two
  skills only as the fallback.
- `package.json` `pi.skills` is unchanged (both skills stay shipped).

## Risks

- Structured delegation is foreground and one leaf per request, so the
  feature chain's parallel verify and deviation steps run one after the other
  under the loop. This costs time, not correctness.
- The per-ticket chain (ticket 4) is the largest slice: git operations, four
  agents, the failure toolbelt, and the bug variant. If it outgrows one context
  window, `tw_split_ticket` is the escape hatch, and the natural cut is the git
  operations module from the chain.
- Node-id uniqueness spans one handler run: a review loop that runs several
  rounds must suffix each round, or the peer refuses the duplicate id. The
  attempt-suffix rule in ticket 3 is what prevents that.
- The loop's mechanical close-out and the deprecated skill's close-out both
  call the same writers in process. A change to a writer's refusal conditions
  binds both; the writer's own tests are the guard.
- Print mode cannot hand back; a test asserting the hand-back must drive a live
  session or stub the seams, the way the prototype's RPC driver did.
