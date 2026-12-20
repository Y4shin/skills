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

New modules, all under `src/loop/` except the three pure `src/core/` modules
(`loop-state.ts`, `review-severity.ts`, `deviation-report.ts`), the
generated-agent sources under `src/agents/`, and the sync script under
`scripts/`:

- `src/core/loop-state.ts` (pure): the loop's three states derived from an
  effort's facts, the preflight holds, the next eligible ticket behind the
  level barrier, and the count the ticket budget compares against. No file
  I/O, no in-process state: the caller supplies the scan index and the state
  file's schema version through `loopRoot(index, schemaVersion)`. Exports
  `LOOP_STATES`, `LoopState`, `ACCEPTED_FOR_ARCHIVAL_FIELD`, `LoopHold`,
  `loopStateOf`, `loopStateHolds`, `LoopRoot`, `loopRoot`, `LoopReview`,
  `LoopFacts`, `EffortFactsSource`, `loopFacts`, `PreflightHold`,
  `preflightHolds`, `ticketLevels`, `closedLevelOf`, `nextTicket`, and
  `ticketsCreatedAfterFirstReview`.
- `src/core/review-severity.ts` (pure): the one home of
  `REVIEW_SEVERITIES = ["major", "minor", "nitpick"]` and `ReviewSeverity`;
  `src/tools/effort.ts` re-exports both, `src/loop/review-loop.ts` re-exports
  the type, and `src/loop/steps.ts` imports the list.
- `src/core/deviation-report.ts` (pure): the one home of the deviation
  report's prose shape, `DEVIATION_SECTIONS` (`API surface changes`,
  `Abstraction usage`, `Out-of-scope changes`), `DEVIATION_SECTION_HEADINGS`,
  and `DEVIATION_PLANNED_MARKER` (`**Planned:**`). `deviationLines` in
  `src/loop/effort-pass.ts` reads a report through them, and
  `src/agents/loop-agent-sources.ts` fills them into the shared
  `deviation-procedure` template, so the parser and the reporting template
  cannot drift apart.
- `src/loop/git.ts` (impure, injected git runner): `createLoopGit(run)` over
  the `LoopGit` interface (`createBranch`, `checkout`, `push`, `add`, `commit`,
  `createTag`, `listTags`, `deleteTags`, `diff`), beside `tagName`,
  `LoopTagKind`, and `LOOP_TAG_PREFIX`. Every `git tag` call carries
  `--no-sign` (create, list, delete) and `push` names one branch with no tag
  refspec. The land worker child owns the merge and branch deletion, so the
  git module exposes neither.
- `src/loop/delegation.ts` (impure, injected event bus): one structured
  delegation over the pi-subagents delegation events: `delegate`,
  `dispatchStep`, `delegationNodeId`, `resetDelegationNodeIds`, `checkEnvelope`,
  `envelopeSchema`, the three event-name constants (`DELEGATION_REQUEST_EVENT`,
  `DELEGATION_RESPONSE_EVENT`, `DELEGATION_CANCEL_EVENT`),
  `DEFAULT_OWNER_RUN_ID`, and `DEFAULT_DELEGATION_TIMEOUT_MS`. Degrades to a
  named failure (`timeout`, `cancelled`, `error`) when the peer does not answer;
  every peer status other than `completed`, `timed_out`, and `cancelled`
  collapses into `error` with the peer's status in `detail`. `delegate` takes an
  optional `AbortSignal` and emits the cancel event itself when it aborts (the
  one cancel path). `dispatchStep` is the one node-id plus `delegate` plus
  `checkEnvelope` wrapper the chain, close-out, end-of-effort pass, and review
  loop share, and `messageOf` lives once in `src/core/err.ts`.
- `src/loop/steps.ts` (pure over its inputs): 12 fields schemas
  (`*_FIELDS_SCHEMA`) and 12 request composers, beside `StepPointers`,
  `StepPointerKey`, `StepPointerValue`, `StepRequestInput`, and
  `StepRequest`. Request composers carry identity and
  pointers only, from a closed 15-key pointer set with a per-step allowlist;
  every fields schema is `additionalProperties: false`; a composer returns
  `{ step, agent, ticketSlug?, task, schema }` already wrapped in
  `envelopeSchema`, with no node id. The fields schemas are the one source the
  agent definitions' `outputSchema` blocks are generated from, and the tdd
  schema carries the required `planning_work` field.
- `src/loop/chain.ts` (impure, injected deps): `runTicketChain(deps, input)` and
  its helpers (`ticketBudgetMs`, `TICKET_BUDGET_MINUTES`,
  `RETRY_TIMEOUT_FACTOR`, `escalationQuestion`, `acceptanceCriteriaOf`,
  `splitSeedsFor`), the `UncertaintyQuestion` and `OperatorResolution` types,
  and the step types: the branch step and start tag, the code-only preconditions
  gate that builds its preflight request and rebuilds it once on the first
  refusal, the state pointer, tdd, the planning-work stop, the uncertainty
  ask-and-record-and-resume through `tw_resolve_uncertainty`, verify and
  deviation (feature) or verify alone (bug), the scope stop, land through the
  land worker, and the failure toolbelt (diagnosis in code, mechanical split,
  retry at 1.5x, escalate). `runTicketChain` never throws: every outcome
  resolves to a `ChainResult`.
- `src/loop/closeout.ts` (impure, injected deps): `closeOutTicket(deps, input)`
  and `reconcileLevel(deps, input)`: the inlined close-out (CI gate detection
  and run, fix-forward, harvest and its docs commit, changelog, done marking,
  finalizable, pointer clear and ticket note in one commit, push, completion
  tag) and the level-close reconcile. Also exports `detectCiCommand`,
  `CiDetection`, `CiSource`, `anomaliesOf`, `changelogBody`,
  `CLOSEOUT_STEP_TIMEOUT_MS`, `commitPaths`, `deviationReportsOf`,
  `writeReconciled`, `ReconcileFields`, the `CommandRun` and `CommandOutcome`
  runner types, and the result types. The CI gate needs a command runner the
  chain does not, so `run` is the close-out's third deps seam.
- `src/loop/effort-pass.ts` (impure, injected deps): `runEndOfEffortPass(deps,
  input)` in order, with its three failure paths, beside
  `EFFORT_PASS_STEP_TIMEOUT_MS`, `SUITE_RELAUNCH_MAX_FAILURES`,
  `suiteFailureVerdict`, `deviationLines`, and the result types. It needs no
  command runner: the coherence refactorer and the test runner are agents that
  own their own commands.
- `src/loop/review-loop.ts` (impure, injected deps): `runReviewLoop(deps,
  input)`: the close reconcile record, the holistic effort review, triage and
  disposition, severity enforcement in code (`mapTriage`,
  `isTaskTreeFinding`), the waived-finding stop, ticket creation
  (`ticketSlugForTitle`) up to the budget's remaining allowance, the budget
  count and stop, the follow-up stop and creation behind `operatorYes`, the
  loopback, the accepted-for-archival marker write, and the tag deletion.
  `ReviewLoopResult` is a discriminated union on `outcome` (`loopback`,
  `accepted`, `stop`) over a shared base.
- `src/loop/report.ts` (pure over its inputs): the loop's report shape and its
  text: `LoopReport`, `emptyReport` (the one place the report literal is built),
  `refuseReport` (marks a report refused with its reason and re-renders its
  text), `markStopped` with `OPERATOR_STOP_REASON`, `preflightLine`, and
  `renderReport` with its five module-private renderers (the chain outcome, the
  close-out, the level-close reconcile, the end-of-effort pass, and the
  review-loop round). The command, the drive, and the hand-back all read the
  same report object, so its shape and wording live here rather than beside any
  one caller.
- `src/loop/handback.ts`: the hand-back on the accepted outcome:
  `EFFORT_LOOP_ENTRY`, `EFFORT_LOOP_SUMMARY_MESSAGE`, `EffortLoopEntryData`,
  `HandBackMessage`, `HandBackMessageOptions`, the `HandBackDeps` seam type,
  `activateCloseTools`, and `handBack(deps, report, live)`.
- `src/loop/drive.ts` (impure, injected deps): `driveEffort(deps, report)`,
  `chainBriefFor`, and `stopRequested`, with the module-private helpers
  `workTickets` and `runChainForTicket`, the in-memory chain position
  (`ChainPosition`, `currentChainPosition`), and the `DriveDeps` seam type: the
  ticket state re-derived from a fresh scan each round, ticket driving through
  `chain` and `closeout`, the level-close reconcile, the end-of-effort pass, the
  review loop, the loopback, the accept stop, the operator stop, the operator's
  follow-up yes and uncertainty resolution seams, and the refusals.
- `src/loop/command.ts`: the `/effort-loop` command registration and handler:
  `LOOP_COMMAND`, `runLoopCommand` (the read-only derivation, which builds the
  report once and refuses it through `refuseReport`),
  `createLoopCommandHandler`, `registerLoopCommand`, `LoopCommandDeps` (the
  `DriveDeps` seams, the `HandBackDeps` seams, and the session UI),
  `LoopCommandApi`, and the re-exports of the moved names the command's callers
  and tests reach for (`LoopReport`, `OPERATOR_STOP_REASON`, `EFFORT_LOOP_ENTRY`,
  `EFFORT_LOOP_SUMMARY_MESSAGE`, `EffortLoopEntryData`, `HandBackMessage`,
  `HandBackMessageOptions`, `chainBriefFor`, `currentChainPosition`, and
  `ChainPosition`). The module-private `shellRunner` wraps
  `pi.exec` (`sh -lc`, or `cmd /c` on Windows) into the command runner, and
  `registerLoopCommand` builds the `LoopCommandDeps` seams from the extension
  API and the command context.

New agent definitions (`agents/loop-*.md`), each with an `outputSchema` equal
to `envelopeSchema(<fields schema>)` key for key with `src/loop/steps.ts`,
`defaultContext: fresh`, `inheritProjectContext: true`, the canonical
workflow-failure sentence, and built-in tools only, with no `tw_*` tool in its
allowlist:

- `loop-tdd-worker`, `loop-slice-verifier`, `loop-deviation-reporter`,
  `loop-land-worker` (ticket chain; hold `read`, `write`, `edit`, `bash`);
- `loop-ci-fixer`, `loop-harvest-worker`, `loop-architecture-reconciler`
  (close-out and reconcile);
- `loop-advisory-reviewer`, `loop-coherence-refactorer`, `loop-test-runner`
  (end-of-effort pass);
- `loop-effort-reviewer`, `loop-triage` (effort review and triage; hold `read`,
  `bash`).

Every `outputSchema` block is generated: `src/agents/loop-agent-sources.ts`
(`LOOP_AGENTS` maps the twelve agents to their `*_FIELDS_SCHEMA`;
`renderOutputSchema` serializes `envelopeSchema(fieldsSchema)`;
`renderAgentFile` writes it) is applied by `npm run agents:sync`
(`scripts/sync-loop-agents.mjs`, loading the module through `vitest/node`). Six
of the agents shadow a role agent (`tdd-worker`, `slice-verifier`,
`deviation-reporter`, `land-worker`, `coherence-refactorer`, `test-runner`) and
render one shared procedure fragment under `src/agents/procedures/` between
`<!-- shared:<id>:start -->` and `<!-- shared:<id>:end -->` markers into both
files, each loop agent carrying a `## Loop differences` section. The
`deviation-procedure` fragment carries `{{DEVIATION_SECTION_*}}` and
`{{DEVIATION_PLANNED_MARKER}}` tokens that `readSharedProcedure` fills from
`src/core/deviation-report.ts`. A hand edit fails `tests/loop-agents.test.ts`:
edit the fragment or the step schema and run `npm run agents:sync`.

The deviation reporter writes
`docs/tasks/<effort>/tickets/<slug>/deviation-reports/<slug>.md` itself through
plain `write`; that is the path the end-of-effort pass reads for its
inconsistency list.

Modified files:

- `src/core/repo-gate.ts`: `readLoopSettings(cwd, deps)` and
  `LOOP_SETTINGS_DEFAULTS` beside `readGitSettings` and `readStatusSettings`,
  default `ticketBudget: 5`, with the existing `pickSetting` diagnostics. The
  block helper `loopBlockOf` is module-private, matching the other block
  helpers.
- `src/tools/effort.ts`: the review writer's finding gains an optional
  `severity` (validated to `major`, `minor`, `nitpick`) and the finalize pass
  gains an optional `accepted_for_archival` boolean written to the frontmatter;
  the module re-exports `REVIEW_SEVERITIES` and `ReviewSeverity` from
  `src/core/review-severity.ts`.
- `src/tools/tickets.ts`: `tw_add_ticket` accepts an optional `review_created`
  boolean and writes it to the ticket frontmatter only when true.
- `src/tools/support.ts`: `ticketWorkDirOf` and `uncertaintyPathOf` are the one
  builder of a ticket's `.work` directory and its `uncertainty.md` path; both
  `src/loop/chain.ts` and `tw_resolve_uncertainty` in `src/tools/tickets.ts`
  build the path through `uncertaintyPathOf`.
- `src/pi.ts`: registers `/effort-loop` unconditionally; the seams are built in
  `registerLoopCommand` (`events`, the git runner and `run` over `pi.exec`,
  `getActiveTools`/`setActiveTools`, `appendEntry`, `sendMessage`, `hasUI`,
  `stop` from `ctx.signal`, `operatorYes` over `ctx.ui.confirm` only when
  `ctx.hasUI === true`, `operatorResolution` over `ctx.ui.confirm` then
  `ctx.ui.input` only when `ctx.hasUI === true` and `ctx.ui.input` is a
  function, and `notify` over `ctx.ui.notify`).
- `src/disclosure.ts`: `HAND_BACK_CLOSE_TOOLS = ["tw_write_changesets",
  "tw_archive_effort", "tw_release_plan", "tw_release_apply"]`, named once here
  for the hand-back. The release pair is already `ALWAYS_DECLARED` and
  `activeByDefault`, so the effective activation is the changeset writer and
  the archive tool.
- `src/core/shape.ts`: the `oneLine` docstring's consumer list names the loop
  modules, and the `shape-docstring-truth` pin in `tests/skills.test.ts` covers
  them; `cutTo` and `ELLIPSIS` are what `closeout.ts`'s CI excerpt and
  `chain.ts`'s split sub-ticket titles cut through.
- `src/core/graph.ts` and `src/core/phase-state.ts` export the shared primitives
  once (`levelsOf`, `itemDone`, `allTickets`, `gatingReviews`, `bugOnly`,
  `isStable`).
- `src/loop/steps.ts` is the one step-schema source: tickets 4 to 7 composed
  through it, `loop-stops-planning-work` added the required `planning_work`
  field and re-ran `npm run agents:sync`, and a later schema change is one edit
  here plus `npm run agents:sync`.
- Documentation: `README.md` (a `## The effort loop` section with the stop list
  naming planning work with `/skill:wayfinder`, the uncertainty ask-and-resume
  with its report-channel fallback, and the out-of-scope or API-surface stop,
  plus a pointer in `## How a request moves`, whose steps 5 and 6 name
  `/effort-loop` as the implementation and close path with the two skills marked
  the deprecated fallback), `CONTEXT.md` (the loop glossary),
  `skills/engineering/README.md`,
  `skills/engineering/task-workflow-overview/SKILL.md` (with the
  context-hygiene paragraph and the read-only query rows naming `/effort-loop`
  and marking the deprecated phases),
  `docs/engineering/task-workflow-overview.md`,
  `docs/engineering/implement-ticket.md`,
  `docs/engineering/finalize-effort.md`, and the two skills' `SKILL.md`
  descriptions; `agents/loop-tdd-worker.md` describes `changed_paths` and
  `test_files` as the change it reports. `package.json` gains the `agents:sync`
  script while `pi.skills` is unchanged. There is no separate docs page for
  `/effort-loop`: the command is documented in `README.md` and
  `docs/engineering/task-workflow-overview.md`, and the effort review
  dispositioned the absent page as informational.

## What to reuse, and not build twice

Reuse, as required:

- The artifact scan and effort graph: every loop question about the tree is
  answered from `scanMemo`, `loopFacts` / `effortFacts`, and the existing
  projectors, with the two direct-reader exceptions named below.
- The existing writer families in process: `ticketTools()`, `effortTools()`,
  and `artifactTools()` `execute`, the same in-process seam the close-out
  prototype proved. The loop never reimplements a write the named writers own.
- The git profile resolver: `ticketBrief` and `phaseBrief` give the ticket
  branch, the effort branch, the merge flag, the push policy, the trunk, and
  the trunk-merge mode. `chainBriefFor` in `src/loop/drive.ts` is the one
  place that maps them into `ChainBrief`; the effort branch is
  `phaseBrief("implement-ticket").branch`, falling back to `ticketBrief.base`
  unless it is the literal sentinel `"the effort branch"`. The loop never
  writes a branch name of its own.
- The node-id convention: node ids obey the `KEY_SEPARATOR` dot convention so
  `ticketFromKey` reads the ticket slug from a loop step key. The step comes
  first and the slug last, with the attempt suffix on the step segment
  (`tdd.one`, `tdd-2.one`); effort-level steps are `reconcile` and
  `reconcile-2`. Each segment is normalized to `[A-Za-z0-9_-]` and empty
  segments dropped.
- The settings seam: `readLoopSettings` is one wrapper over `settingsPaths`,
  `readSettingsJson`, `getTaskWorkflow` and `pickSetting`, as the git and
  status settings are. It is read per run from `findRoot(cwd)`.
- The level traversal: `levelsOf` in `src/core/graph.ts` owns the one
  dependency-level traversal. `ticketLevels` in `loop-state.ts` levels every
  ticket (done ones included) and is shared by `nextTicket` and
  `closedLevelOf`; `effortLevels` and `effortFrontier` from `graph.ts` level
  only the unfinished set and are not called by the loop, which would collapse
  a level once its blocker is done and let a higher level overtake an
  unfinished lower sibling.
- The state pointers' writer: `tw_state_set` clears and sets the pointer; the
  loop never edits `state.yaml`.
- The shape helpers: the loop's composers and summaries use `oneLine` and the
  shared truncation from `src/core/shape.ts`, and `isObject` for the envelope
  check.

What the loop does not do:

- A second phase opener or closer. The loop's preflight is its own gate and
  never calls `tw_open` or `tw_close`.
- A second graph traversal or a second done-ness rule. `allTickets`,
  `gatingReviews`, `bugOnly`, and `isStable` are exported once from
  `phase-state.ts` and `itemDone` once from `graph.ts`; the loop state imports
  them instead of re-declaring them, and a deprecated ticket reads done
  everywhere.
- A second severity list. `src/core/review-severity.ts` owns the values; the
  tool module re-exports both, `review-loop.ts` re-exports the type and
  `steps.ts` imports the list, with only the two loop review agents' generated
  `outputSchema` enums and the prose mirroring the literals.
  `EffortPassFinding.severity` in `src/loop/effort-pass.ts` is typed `string`
  rather than `ReviewSeverity`, so the end-of-effort pass's own result type is
  not checked against the vocabulary; `ReviewFinding` in `review-loop.ts` is
  typed `ReviewSeverity`.
- A second settings reader or an environment override for the budget.
- A second archive, changeset, or landing path. The close tools the hand-back
  enables are the existing ones on the main thread.
- A persisted chain position or a resume agent. The tree (`workflow_state`) is
  what a later run resumes from; the local start and completion tags record
  that work happened and are deleted at acceptance, and nothing reads them back
  on resume.
- Hand edits to the existing `agents/*.md` verdict-marker agents. The loop's
  children are new definitions with structured outputs; six existing role
  agents (`tdd-worker`, `slice-verifier`, `deviation-reporter`, `land-worker`,
  `coherence-refactorer`, `test-runner`) gained a generated shared procedure
  block from `src/agents/procedures/`, rendered into both files between the
  `shared:<id>` markers by `npm run agents:sync`.
- A spawn-guard call. `spawnVerdict` rides the `tool_call` hook for `subagent`
  and `subagent_launch`, and the loop dispatches on the delegation event bus, so
  the guard never sees a loop step key. The chain's branch step is the branch
  enforcement: it creates and checks out the ticket branch before the first
  dispatch and stops before any dispatch when git fails.
- Validation of the observed caps (64 KiB schema, 1 MiB value) in code. An
  oversized request comes back from the peer as `invalid_request`, which
  surfaces as the named `error` failure, so the stop rule still holds.
- A reused value validator: the response validator in `delegation.ts` is a
  hand-rolled JSON Schema subset (`type`, `properties`, `required`,
  `additionalProperties`, `items`, bounds, `enum`, `const`,
  `anyOf`/`oneOf`/`allOf`). Nothing in `src/` validated a value with `typebox`
  before, so there was no in-repo validator to reuse; the peer's own check stays
  the real gate.

Two recorded direct readers sit outside the scan: `deviationReportsOf` in
`closeout.ts` and the end-of-effort pass's divergence reader list
`deviation-reports/` with `fs` because the scan does not project report bodies,
and `detectCiCommand` plus the pass's `docs/testing.md` pointer read repo
tooling files directly. Both are read-only.

## Seams

- **Extension API.** `pi.registerCommand("effort-loop", { description, handler })`,
  `pi.getActiveTools()`, `pi.setActiveTools(names)`,
  `pi.sendMessage(message, { triggerTurn: true })`,
  `pi.appendEntry(customType, data)` for the timeline entry, `ctx.hasUI` for
  the live-session check, `ctx.ui.confirm` for the follow-up question,
  `ctx.ui.input` for the uncertainty resolution text (wired only when
  `ctx.hasUI === true`; a live session whose UI lacks `input` falls back to the
  report channel), `ctx.ui.notify` for the report, `ctx.signal` for the
  operator stop, and `pi.exec` for the git and command runners. The handler
  receives the injected seams as one `LoopCommandDeps` object so tests call the
  handler without a live Pi session, and the host discards the handler's return
  value, so the visible report channel is `notify`.
- **pi-subagents event bus.** The structured delegation events: a request emitted
  on `prompt-template:subagent:request`, a response on the matching `:response`
  channel, and the delegation's cancel event. The channel strings live as
  literal constants in `src/loop/delegation.ts`, mirrored from the probe, with
  no import of the peer's internals. The bus is the structural `on`/`emit` seam
  `pi.events` exposes, so tests drive a stub bus. The cancel payload is
  `{ requestId, ownerRunId, nodeId }`, emitted by `delegate`'s abort listener
  when the optional `AbortSignal` aborts, and that listener settles the pending
  delegation as `cancelled`. The abort listener is the single cancel path and
  the module exports no separate cancel entry point.
- **The git runner.** `pi.exec("git", ...)` wrapped by `src/loop/git.ts` so
  tests pass a fake runner and assert the argument lists. `push` is
  `git push origin <branch>` with no tags; every `git tag` call, create, list,
  or delete, carries `--no-sign`. `createBranch` and `createTag` are not
  idempotent: both fail when the ref already exists, and the chain reads that
  `already exists` failure as the resumed state (checking the existing branch
  out and accepting the existing start tag) rather than as a git failure.
- **The command runner.** `LoopCommandDeps.run` (`(command, cwd) => { code,
  stdout, stderr }`), injected from `pi.exec` through `shellRunner` (`sh -lc`,
  or `cmd /c` on Windows). It carries the CI gate's detection and run. With
  only `events` and `git` injected the command works one chain or one
  end-of-effort pass and stops; the close-out, the full drive loop, and the
  review loop need `run` too.
- **The writers.** `ticketTools()` / `effortTools()` / `artifactTools()`
  `execute` called with the same context the extension builds for tools.
- **The artifact scan.** One `scanMemo` per decision point, never cached across
  the run; `loopFacts` attaches review bodies to `effortFacts` for the budget
  count.
- **The settings files.** Read through `readLoopSettings` per run; the budget
  is counted from the tree, never remembered in memory across invocations.

## Per-ticket contracts

### 1. `loop-command-and-state`

Blocked by: none.

`src/core/loop-state.ts` exports:

- `LOOP_STATES`, `LoopState` (`"open-tickets" | "ready-for-review" |
  "accepted-for-archival"`), `ACCEPTED_FOR_ARCHIVAL_FIELD`
  (`"accepted_for_archival"`), and `LoopHold` (`"tickets-unfinished" |
  "no-review" | "not-accepted-for-archival"`). `loopStateOf(facts)` answers
  open-tickets while any ticket is not done (a deprecated ticket counts as
  done), else accepted-for-archival when a finalize review (not
  `pass: end-of-effort`, not deprecated) carries `accepted_for_archival: true`,
  else ready-for-review. `loopStateHolds(facts)` gives the same answer as reason
  codes: `["tickets-unfinished"]`, `["no-review"]`,
  `["not-accepted-for-archival"]`, or `[]` when accepted.
- `LoopRoot = { index, schemaVersion }` and `loopRoot(index, schemaVersion)`: the
  caller supplies the scan index and the state file's `schema_version`, so the
  module does no file I/O.
- `preflightHolds(root: LoopRoot, effort, ticket?)`: the mechanical
  preconditions as `PreflightHold` codes: `tree-not-schema-5`,
  `effort-not-live`, `no-architecture`, `architecture-unstable`,
  `ticket-missing`, `ticket-done`, `ticket-blocked`, `ticket-not-ready`,
  `ticket-human-owned`, `subtype-mismatch`. The architecture is required
  present and stable unless every ticket is `subtype: bug`; a ticket must
  exist, be unfinished, unblocked (no unfinished `blocked_by` target of the
  effort), ready or in-progress (resume), not `mode: human`, and feature or
  bug. An archived effort still yields the checks that need no live effort.
- `LoopReview`, `LoopFacts`, `EffortFactsSource`, and `loopFacts(index, dir,
  archived?)`: `effortFacts` with each review artifact's markdown body attached
  from the scan hits. The budget count reads the body, so ticket 7 calls
  `loopFacts`, not plain `effortFacts`.
- `ticketLevels(facts)`: the dependency levels over every ticket of the graph,
  done ones included, one `dependencyLevels` traversal.
- `closedLevelOf(facts, ticket)`: `{ index, tickets }` when every ticket of the
  ticket's level is done, else `null` (the level-close boundary ticket 5 uses).
- `nextTicket(facts)`: the first eligible ticket of the lowest unfinished
  level, with the level barrier applied: an unfinished lower level stops the
  walk, and an in-progress ticket there is resumed before a ready one. Returns
  `null` when the frontier is empty or the lowest unfinished level has no
  runnable member, even when a higher level does. Tickets 4 and 7 select work
  through `nextTicket`, not `effortLevels`, or they lose the barrier.
- `ticketsCreatedAfterFirstReview(facts)`: the count the budget compares
  against, the tickets the review loop created and not the effort's pre-review
  tickets. A ticket the loop created carries `review_created: true` in its
  frontmatter and counts from the round it is created, before any review
  artifact exists. For trees written before the mark, the fallback is the first
  finalize review's disposition targets: the earliest gating review's
  `## Dispositions` ``- <finding>: ticket `<slug>` `` lines (and a
  machine-readable `findings` list when supplied). Deprecated tickets still
  count while their mark or target remains.

`src/core/repo-gate.ts` exports `readLoopSettings(cwd, deps)` returning
`{ ticketBudget, diagnostics }`, default 5, and `LOOP_SETTINGS_DEFAULTS =
{ ticketBudget: 5 }`. Integer budgets `>= 0` are valid; a negative,
non-integer, or non-numeric value, and a non-object `taskWorkflow.loop`, fall
back to 5 with one `pickSetting` diagnostic labelled
`taskWorkflow.loop.ticketBudget`. The block helper `loopBlockOf` is
module-private, matching the other block helpers.

`src/loop/command.ts` exports `LOOP_COMMAND = "effort-loop"`,
`runLoopCommand(deps, args)` returning a structured `LoopReport` with a rendered
`text`, `createLoopCommandHandler(deps)`, and `registerLoopCommand(pi)`. The
command parses `args` as `<effort> [ticket]`; the optional second token names
the preflighted ticket, and with none the `nextTicket` result is checked. It
derives the facts and state, runs the preflight, reads the budget, and reports
the state with its reason codes, the eligible ticket, the budget, any diagnostic
lines, and any refusal. `src/pi.ts` registers it unconditionally, in every gate
state. The handler's `stop` and the later seams arrive with tickets 4 to 8.

### 2. `review-writer-severity-and-marker`

Blocked by: none.

`src/core/review-severity.ts` owns `REVIEW_SEVERITIES = ["major", "minor",
"nitpick"]` and `ReviewSeverity`; `src/tools/effort.ts` imports and re-exports
both beside the existing `REVIEW_DISPOSITIONS`. On either review pass:

- each finding may carry `severity: "major" | "minor" | "nitpick"`. Any other
  value is refused before target validation and before any write, with
  `invalid severity '<value>' for '<finding>': use major, minor, nitpick, or
  omit it`. Absent severity stays legal. The severity renders as a trailing
  suffix on the disposition line, `- <finding>: <disposition clause>
  (severity: <value>)`, present on both the finalize and the advisory pass,
  and absent (byte-identical to before) when no severity is supplied. The
  budget parser's ``:\s*ticket\s+`([^`]+)` `` match is unaffected because the
  suffix follows the target.
- the finalize pass accepts `accepted_for_archival: boolean` and writes it as
  the review artifact's frontmatter field (the `ACCEPTED_FOR_ARCHIVAL_FIELD`
  of ticket 1). Supplying it (even `false`) on the `end-of-effort` pass is
  refused. On the finalize pass the marker persists across a rewrite that omits
  the argument and `false` clears it, because the write spreads the existing
  frontmatter.
- `dispositioned` and the archive gate keep their meaning: a marker beside an
  untriaged finding leaves `dispositioned: false` and still meets the
  `undispositioned findings` refusal.

Contract for later tickets: the triage step supplies `severity` for every
finding and passes `accepted_for_archival: true` only when it decides nothing
above a nitpick remains; `loop-state.ts` reads the field, no other module writes
it.

### 3. `loop-structured-dispatch`

Blocked by: none.

`src/loop/delegation.ts` exports:

- `delegationNodeId(step, ticketSlug?)`: `<step>.<slug>` for a ticket step and
  `<step>` for an effort-level step, with the attempt suffix (`-2`, `-3`) on the
  step segment, not at the end of the id: `tdd.one`, `tdd-2.one`, `reconcile`,
  `reconcile-2`. A literal trailing suffix would read back through
  `ticketFromKey` as the slug `one-2`. Each segment is normalized to
  `[A-Za-z0-9_-]` and empty segments dropped. Callers build every node id
  through this function and never hand-write or parse one.
- `resetDelegationNodeIds()`: the counts live in a module-level map; the command
  calls this at the top of each handler run. Loopback rounds inside one run keep
  counting.
- `delegate(deps, request)`: emits the structured delegation request on the event
  bus, awaits the matching response, and resolves to `{ ok: true, value }` or
  `{ ok: false, reason, detail? }` with `reason` one of `timeout`, `cancelled`,
  `error`. Every peer status other than `completed`, `timed_out`, and `cancelled`
  collapses into `error` with the peer's status spelled in `detail`. The response
  value is validated against the request's schema before it is returned.
  `DelegateDeps.signal` aborts the pending delegation: the abort listener emits
  the cancel event with `{ requestId, ownerRunId, nodeId }` and settles
  `cancelled`; an already-aborted signal fails `cancelled` without emitting a
  request.
- `envelopeSchema(fieldsSchema)`: wraps a fields schema in the shared envelope
  `{ status: "ok" | "blocked" | "failed", fields }`. A composer already returns
  the wrapped schema, so callers never wrap twice.
- `checkEnvelope(value, fieldsSchema)`: validates the envelope and the step's
  fields and returns the typed fields or a refusal naming the failing field.
  `blocked` carries the human stop reason; `failed` is a failure.
- `dispatchStep(deps, composed, fieldsSchema, timeoutMs?)`: the shared node-id
  plus `delegate` plus `checkEnvelope` wrapper over a composed step request. It
  resolves to the node id and either the typed fields or a refusal carrying
  `status` (`blocked` | `cancelled` | `failed`), `reason` (the delegation reason
  or envelope status), and `detail` (the human text).
- `DEFAULT_OWNER_RUN_ID`, `DEFAULT_DELEGATION_TIMEOUT_MS` (300000), the three
  event-name constants, and the types `JsonSchema`, `DelegationEventBus`,
  `DelegateDeps`, `DelegateRequest`, `DelegationResult`,
  `DelegationFailureReason`, `EnvelopeStatus`, `EnvelopeCheck`,
  `DispatchableRequest`, `DispatchStopStatus`, `DispatchResult`.

`src/loop/steps.ts` exports 12 fields schemas and 12 composers, each composer
paired with its schema; every schema is `additionalProperties: false` and fixes
the keys: `tdd` `{ changed_paths, test_files, uncertainty_stop, planning_work }`
(all four required; `planning_work` is empty when the ticket needs none);
`verify` `{ verdict: pass | refuse, findings }`; `deviation` `{ divergences,
out_of_scope, api_surface_changed }`; `land` `{ merged, branch_deleted }`;
`ci-fix` `{ fixed, changed_paths }`; `harvest` `{ documentation_updates,
ticket_note }`; `reconcile` `{ sections: [{ section, body }], whole_body? }`;
`advisory-review` `{ findings: [{ finding, severity, evidence }] }`;
`coherence` `{ verdict: refactored | scope-stop, reason? }` (a scope stop
requires a reason); `suite-gate` `{ verdict: green | red, failing_tests }` (red
requires at least one); `effort-review` `{ findings: [{ finding, severity,
evidence }], effort_claim: { verdict: holds | drifted, evidence } }`; `triage`
`{ ticket_proposals: [{ title, subtype: feature | bug, size: s | m | l | xl,
body, findings }], dispositions: [{ finding, disposition: ticket | follow-up |
informational, target?, reason? }] }`. The severity enum in the review finding
schemas reads the shared `src/core/review-severity.ts` list.

A composer returns `{ step, agent, ticketSlug?, task, schema }` with no
`nodeId`; the call pattern is `delegate(deps, { ...composed, nodeId:
delegationNodeId(composed.step, composed.ticketSlug), timeoutMs })`. The task is
`effort: <slug>` plus `ticket: <slug>` for a ticket step, then the step's
allowlisted pointer lines sorted by key, each `key: value`, drawn from the
closed 15-key `StepPointers` interface (`architecture`, `base`, `branch`,
`budget`, `context`, `deviation_reports`, `effort_branch`, `failing_tests`,
`inconsistencies`, `map`, `merge_flag`, `review`, `spec`, `testing_guide`,
`ticket_doc`); unknown keys and empty values are dropped, strings pass through
`oneLine`, arrays join with `, `. `context` is `string | readonly string[]`,
`budget` is `number | string`, `inconsistencies` is one string.
`StepRequestInput` and `StepRequest` are the composer input and output types.

### 4. `loop-ticket-chain`

Blocked by: 1, 3.

`src/loop/git.ts` exports `LOOP_TAG_PREFIX = "loop/ticket-"`,
`tagName("started" | "complete", slug)` returning
`loop/ticket-started/<slug>` and `loop/ticket-complete/<slug>`,
`createLoopGit(run)` over the `LoopGit` interface, and `LoopTagKind`. The
argument shapes are fixed: `git branch <branch> <base>` (create without
switching), `git checkout <branch>`, `git push origin <branch>`, `git add --
<paths>` (skipped on an empty list), `git commit -m <message>` (false on
nothing to commit), `git tag --no-sign <name>`, `git tag --no-sign --list
<prefix>*`, `git tag --no-sign -d <names...>`, and `git diff --stat`. Every tag
command carries `--no-sign`; `push` never carries tags.

`src/loop/chain.ts` exports `runTicketChain(deps, input)`, `ticketBudgetMs`,
`TICKET_BUDGET_MINUTES` (s 15, m 30, l 45, xl 60 minutes; absent or unknown is
m), `RETRY_TIMEOUT_FACTOR` (1.5), `escalationQuestion`, `acceptanceCriteriaOf`,
`splitSeedsFor`, the `UncertaintyQuestion` and `OperatorResolution` types, and
the types. `TicketChainDeps` is `{ cwd, events, git, ownerRunId?, signal?,
operatorResolution?, onPosition? }`; `TicketChainInput` is
`{ effort, ticket, subtype: "feature" | "bug", size, brief: ChainBrief,
budgetMs, extraContext? }` with `ChainBrief = { ticketBranch, effortBranch,
mergeFlag, pushPolicy }` all profile-sourced. `ChainResult` is one flat object
(`ok`, `outcome`, `ticket`, `step`, `refs`, `reason`) with optional outcome
fields (`uncertainty_path`, `uncertainty_contents`, `resolution_path`, `holds`,
`attempts`, `findings`, `created`, `question`, `diagnosis`, `merged`,
`branch_deleted`, `deviation`); `outcome` is `landed | uncertainty |
planning-work | scope-stop | gate-refusal | refused | split | escalated |
failed`. Every failure resolves to a `ChainResult`; the function never throws.
`pushPolicy` is carried through `ChainBrief` and never read by the chain: the
push belongs to the close-out, which resolves it again.

It runs:

1. the branch step from the profile: create and check out the ticket branch off
   the effort branch and create the start tag, or, when the profile names no
   branch, skips branch creation and checkout and still creates the start tag. A
   ref that already exists is the resumed state, not a failure: an existing
   ticket branch is checked out instead of re-created and an existing start tag
   is accepted, both through the module-private `isExistingRef` matching git's
   `already exists` diagnostic, so a resumed in-progress ticket proceeds into
   the gate and the rest of its chain. A profile naming a ticket branch without
   an effort branch to create it off, and any other git failure, still stops as
   `failed` at `branch`. The branch step runs before the gate;
2. the preconditions gate in code (no child): it composes a preflight request
   from a fresh scan and a fresh state read, and on the first refusal
   re-resolves the ticket and the tree and rebuilds that request once, at most
   twice, recording `attempts`. A persistent refusal stops as `gate-refusal`
   with the holds and never enters the toolbelt. On the command path the
   command's own preflight refuses first, so the gate is exercised by direct
   `runTicketChain` calls;
3. sets the state pointer to the ticket through `tw_state_set`;
4. dispatches `loop-tdd-worker` with the size budget and a node id keyed on the
   ticket. A non-empty `planning_work` in the tdd answer stops at once as
   `planning-work` with the reason `ticket <slug> needs planning work:
   <detail>; open the planning phase with /skill:wayfinder` (checked on the
   first answer and on a recovered one, before the uncertainty check; the field
   is required, so an envelope without it is refused as malformed and the chain
   stops as `failed` at `tdd`). Otherwise the uncertainty stop: the uncertainty
   file (`docs/tasks/<effort>/tickets/<ticket>/.work/uncertainty.md`, read
   directly with `existsSync`/`readFileSync`) or `uncertainty_stop: true`. With
   the file present and `operatorResolution` injected, the contents go to the
   operator; a non-blank answer is recorded through `tw_resolve_uncertainty`
   (the writer writes `.work/resolution.md` and deletes the file) and the tdd
   step is re-dispatched inside the same `runTicketChain` call with the
   returned path appended to `context` under a fresh node id (`tdd-2.<slug>`),
   looping with no round cap until no uncertainty is reported. No file, no
   seam, a blank answer, or a throwing seam stops as `uncertainty` at step
   `tdd` carrying `uncertainty_path` and `uncertainty_contents`, writing
   nothing; a `tw_resolve_uncertainty` refusal or an empty path is `failed` at
   step `uncertainty`;
5. for a feature ticket, dispatches `loop-slice-verifier` and
   `loop-deviation-reporter` as two separate leaf dispatches composed by code;
   for a bug ticket, verification only. A feature ticket whose deviation answer
   sets `out_of_scope` or `api_surface_changed` stops before landing as
   `scope-stop` at step `deviation`, carrying the `deviation` fields and a
   reason naming the boundary, the divergences, the ticket and branch, and the
   deviation report path;
6. gates landing on the verdicts: a `refuse` verdict, or a `blocked` or
   `cancelled` envelope, stops at once as `refused`; a missing or malformed
   marker and a `timeout` or `error` transport failure count as a missing
   marker, which gets one re-dispatch at the same timeout and then stops as
   `failed` at step `verify` with no toolbelt retry and no escalation question;
7. dispatches `loop-land-worker`, which performs the merge and the branch
   deletion itself through bash and reports `merged` and `branch_deleted`; the
   chain validates both booleans when the profile names a branch and accepts
   the report as is when it names none;
8. on a failed `tdd`, `deviation`, or `land` step, runs the failure toolbelt.
   The diagnosis is code: `step <nodeId> failed (<reason>): <detail>` plus
   `git diff --stat`. Non-atomic is mechanical: a ticket whose
   `## Acceptance criteria` section lists two or more items splits on the first
   failure, with no retry. `splitSeedsFor` creates one sub-ticket per criterion,
   slug `<ticket>-<n>`, title from the criterion text, one size smaller (`xl` to
   `l` to `m` to `s`), `blocked_by` chained to the previous part, body only
   `## What to build` (the original's prose and implementation notes are not
   carried), through `tw_split_ticket`. A ticket with zero or one criterion
   retries once with the timeout raised by 1.5 and the failed step's node id
   and detail appended to `context`, then escalates with the fixed question
   (`escalationQuestion`). A gate refusal bypasses the toolbelt.

The four chain agents are `agents/loop-tdd-worker.md`,
`agents/loop-slice-verifier.md`, `agents/loop-deviation-reporter.md`, and
`agents/loop-land-worker.md`. Each has structured output matching its schema in
`src/loop/steps.ts`, built-in tools only (`read`, `write`, `edit`, `bash`), and
no `tw_*` tool. The chain position is a module-level object in
`src/loop/drive.ts`, read through `currentChainPosition()`, which returns a
defensive copy of `{ run, ticket, step, refs } | null`; `run` increments per
handler run, and `onPosition` fires only on success paths, so a branch-step
failure leaves `step: "start"`. `driveEffort` runs `workTickets` only when
`report.ok`, the effort resolved, and both `events` and `git` are injected;
`workTickets` runs the chain only in the `open-tickets` state for an eligible
ticket, and with `run` absent stops after that one chain. `LoopReport.chain`
carries the outcome, and a non-landed chain sets `report.ok = false` with the
chain's reason.

### 5. `loop-mechanical-closeout`

Blocked by: 4.

`src/loop/closeout.ts` exports `closeOutTicket(deps, input)`,
`reconcileLevel(deps, input)`, `detectCiCommand`, `CiDetection`, `CiSource`,
`anomaliesOf`, `changelogBody`, `CLOSEOUT_STEP_TIMEOUT_MS` (15 min),
`commitPaths`, `deviationReportsOf`, `writeReconciled`, `ReconcileFields`, the
`CommandRun` and `CommandOutcome` runner types, and the result types
(`CloseoutResult`, `CloseoutOutcome`, `CloseoutStepName`,
`LevelReconcileResult`, `LevelReconcileOutcome`).

`CloseoutInput` is `{ effort, ticket, title, brief: Pick<ChainBrief,
"effortBranch" | "pushPolicy"> }`; `LevelReconcileInput` is `{ effort, level,
tickets: Array<{ slug, subtype: string | null }>, brief: { effortBranch } }`.
`LevelReconcileResult` is `{ ok, outcome, level, tickets, reason, sections,
wholeBody, attempts, nodeIds, commits }`. Both deps objects carry the injected
seams, an optional `timeoutMs`, and an optional `signal`; `CloseoutDeps` also
requires the `run` command runner.

`closeOutTicket` runs, in order, from code unless noted:

1. the CI gate: `detectCiCommand` reads the project's command from
   `package.json` scripts, `Makefile`, `.github/workflows/*.yaml`, or
   `docs/testing.md`, and runs it through the `run` seam. No detectable command
   is a human stop (`outcome: "failed"`, step `ci`), not a skip. On red it
   dispatches `loop-ci-fixer` on the effort branch, commits the child's
   `changed_paths` itself (`fix(ci): repair the CI gate for <slug>`; the child
   is told not to commit), and re-runs the gate; a still-red gate is a human
   stop;
2. `loop-harvest-worker`, which returns the documentation updates and the
   ticket note text; the code commits the documentation updates
   (`docs(ticket): harvest knowledge for <slug>`);
3. `tw_write_changelog` with the slug, title, and body. The body is the
   harvest's `ticket_note` when non-empty, else `Landed <title>.`; the loop's
   code authors no prose, and an empty note still reaches
   `tw_write_ticket_note`, whose refusal stops the close-out at the note step;
4. `tw_mark_done` (after the changelog, which the writer enforces);
5. `tw_finalizable`, surfacing any anomaly in the report (`anomaliesOf`);
6. `tw_state_set` clearing the task pointer, and `tw_write_ticket_note` with the
   note, committed together (`docs(ticket): note <slug>`). The commit stages all
   of `docs/tasks/`, so unrelated uncommitted work under `docs/tasks/` rides the
   note commit;
7. the profile-rendered push step: `git push origin <effortBranch>` only when
   the profile's push policy is `"always"` and an effort branch is resolved,
   carrying no tags;
8. the completion tag through the git module.

`reconcileLevel` runs at a closed level (`closedLevelOf`): a level holding no
feature ticket is skipped. Otherwise it dispatches
`loop-architecture-reconciler`, whose structured output names the corrected
sections (or a whole body), writes each through `tw_write_architecture` with
`section` (whole body through `writeReconciled`), and commits the result itself
(`docs(architecture): reconcile level <n> of <effort>`, staging `architecture.md`
and `spec.md` together because the writer leaves the spec's archival note
behind; the child is told not to commit). `wholeBody` sits beside `sections`, so a whole-body answer is
distinguishable from no correction; an answer with no sections and no whole body
reports reconciled with no commit. A reconcile failure retries once with the
identical request, then stops to the operator; a `blocked` answer, a cancelled
delegation, and a refusal from `tw_write_architecture` are not retried.

The three close-out agents are `agents/loop-ci-fixer.md`,
`agents/loop-harvest-worker.md`, and `agents/loop-architecture-reconciler.md`.
The loop needs `run`, `events`, and `git` for the close-out; with only `events`
and `git` the command works one chain or one end-of-effort pass, whichever state
the tree is in, then stops.

### 6. `loop-end-of-effort-pass`

Blocked by: 5.

`src/loop/effort-pass.ts` exports `runEndOfEffortPass(deps, input)`,
`EFFORT_PASS_STEP_TIMEOUT_MS` (15 min), `SUITE_RELAUNCH_MAX_FAILURES` (5),
`suiteFailureVerdict`, `deviationLines`, and the types (`EffortPassBrief`,
`EffortPassDeps`, `EffortPassInput`, `EffortPassStepName`,
`EffortPassOutcomeKind`, `EffortPassFinding`, `EffortPassReconcile`,
`EffortPassCoherence`, `EffortPassSuite`, `EffortPassResult`,
`SuiteFailureVerdict`). `EffortPassDeps` is `{ cwd, events, git, ownerRunId?,
timeoutMs?, signal? }`; `EffortPassInput` is `{ effort, brief: { effortBranch,
startingBranch? }, context? }`, where `startingBranch` is the whole-effort
diff's fixed point, supplied from `phaseBrief`. The pass needs no command
runner.

In order:

1. `loop-advisory-reviewer` over the whole-effort diff; its findings (each with
   a severity) are recorded through `tw_write_review` with `pass:
   "end-of-effort"` and committed (`docs(review): record the advisory
   end-of-effort review for <effort>`, staging `end-of-effort-review.md` only).
   The review is advisory and does not gate;
2. `loop-architecture-reconciler`; corrected sections are recorded through
   `tw_write_architecture` before the pass returns and committed
   (`docs(architecture): reconcile <effort> at the end of the effort`, staging
   `architecture.md` and `spec.md`, because the writer notes the spec). Failure
   retries once with the identical request, then stops; a `blocked` answer and a
   refusal from the writer stop immediately. A bug-only effort skips the
   reconcile (`outcome: "skipped"`) and omits the architecture pointer;
3. `loop-coherence-refactorer` with the inconsistency list built by
   `deviationLines` from the deviation reports and review findings. With an
   empty list the step is skipped with no dispatch (`outcome: "skipped"`). A
   scope stop goes to the operator with no relaunch; a delegation failure
   reports under the same outcome kind with `result.step` and `result.reason`
   carrying the distinction;
4. `loop-test-runner` reading `docs/testing.md` (hardcoded as the
   `testing_guide` pointer). The suite-failure classifier is deterministic: more
   than 5 failing tests is large; an empty list, or an entry that reads as prose
   (whitespace with no path, dot, or `::`), is ambiguous; an entry matching
   `error TS<n>` or containing `typecheck` is an API-surface or typecheck
   failure. All three stop to the operator with no relaunch. A red suite within
   the thresholds adds its failures to the inconsistency list and re-runs
   coherence and the suite with the review steps off.

The pass never pushes: its two commits stay local after the last close-out
push. `LoopReport.effortPass` holds the last pass result; with `driveEffort`
(ticket 7) the pass re-runs in full on every review round, including the
coherence refactorer, and overwrites `end-of-effort-review.md`; earlier rounds'
results are dropped from the report.

New agents: `agents/loop-advisory-reviewer.md`,
`agents/loop-coherence-refactorer.md`, `agents/loop-test-runner.md`.

### 7. `loop-review-triage-loopback`

Blocked by: 6, 2.

`src/loop/review-loop.ts` exports `runReviewLoop(deps, input)` beside
`REVIEW_LOOP_STEP_TIMEOUT_MS` (15 min), `isTaskTreeFinding`, `mapTriage`,
`ticketSlugForTitle`, and the types (`ReviewSeverity`, `ReviewFinding`,
`EffortClaim`, `EffortReviewFields`, `TriageProposal`, `TriageDisposition`,
`TriageFields`, `MappedDisposition`, `MappedProposal`, `MappedTriage`,
`FollowUpProposal`, `ReviewLoopBrief`, `ReviewLoopDeps`, `ReviewLoopInput`,
`ReviewLoopBase`, `ReviewLoopResult`). `ReviewLoopDeps` is `{ cwd, events, git,
ownerRunId?, timeoutMs?, signal?, settingsDeps?, operatorYes? }`;
`operatorYes(proposal)` returns `boolean | Promise<boolean>` and absent means
no. `ReviewLoopInput` is `{ effort, brief: { effortBranch, startingBranch? },
context?, advisoryReviewPath? }`, the advisory path being how the pass's
`reviewPath` reaches the reconcile and effort-review requests.
`ReviewLoopResult` is a discriminated union on `outcome` (`loopback`,
`accepted`, `stop`) over a shared base carrying `ok`, `effort`, `reason`,
`reconcile`, `reconcileSections`, `reconcileWholeBody`, `findings`,
`effortClaim`, `dispositions`, `ticketsCreated`, `followUp`
(`{ target, approved, created } | null`), `budgetCount`, `ticketBudget`,
`reviewPath`, `steps`, `commits`, and `tagsDeleted`.

It:

1. runs the close reconcile itself, re-dispatching `loop-architecture-
   reconciler` with its own two-attempt loop (level scoping makes
   `reconcileLevel` unusable here) and committing (`docs(architecture):
   reconcile <effort> before the effort review`). A second failure, or a
   refusal from `tw_write_architecture`, records `unavailable: <reason>` and
   continues into the review, where the effort can still be accepted on an
   unavailable record; a `blocked` answer or a cancelled delegation stops to the
   operator;
2. dispatches `loop-effort-reviewer`, returning findings with severity and the
   effort-claim verdict;
3. dispatches `loop-triage` over the findings, read through a transient
   `docs/tasks/<effort>/.work/effort-review.md` written by the loop and removed
   after the dispatch, including when the dispatch fails. `mapTriage` enforces
   the rules in code and throws on malformed triage output, which stops the
   loop: a nitpick is informational; a finding whose text or evidence cites
   `docs/tasks/` (a match at the start of the string or after whitespace, a
   quote, or a parenthesis) is informational by construction; a major gets its
   own ticket and no proposal may group one with another finding; a ticket
   disposition must be claimed by exactly one proposal, and a proposal's
   findings are filtered to the ones dispositioned as tickets; a review names
   at most one follow-up effort. An above-nitpick finding dispositioned
   informational outside the `docs/tasks/` class is marked `waived`, keeping its
   reason; the second informational class, a documentary finding whose subject
   is already true in code and tests, is agent judgment only. The triage schema
   has no slug field and no dependency field: ticket slugs are derived from
   proposal titles (`ticketSlugForTitle`, a 48-character cap, `slugRejection`
   fallback to `review-fix`, `-2`/`-3` collision suffixes), and "in dependency
   order" is creation order only, with no `blocked_by` edges between the created
   tickets;
4. handles a follow-up candidate before any ticket is created and before any
   review write: the loop stops with the proposal and creates nothing until the
   operator's yes. On no, no `review.md` exists and the next invocation asks
   again. On yes, it creates the follow-up through `tw_create_effort` with the
   title `Follow-up to <effort>`, commits all of `docs/tasks/`
   (`docs(effort): create follow-up <target> from <effort>`), and goes on to the
   budget check and ticket creation, so a round producing both ticket and
   follow-up dispositions creates the follow-up first, then the tickets, then
   stops;
5. reads the budget count from a fresh scan through
   `ticketsCreatedAfterFirstReview` before creating any ticket: a count at or
   above `readLoopSettings`'s `ticketBudget` stops to the operator at once,
   creating nothing and writing no marker. Otherwise the round creates at most
   `ticketBudget - count` proposals through `tw_add_ticket` with
   `review_created: true`, committing them (`docs(ticket): create ... from the
   effort review`); a sub-ticket later split from a review-created ticket
   through `tw_split_ticket` is not marked, while the superseded original stays
   marked. A round whose proposals exceed the allowance stops after the allowed
   tickets and before the review write, because the uncreated proposals cannot
   be dispositioned as tickets, naming the created follow-up when one was just
   created; a round whose proposals all fit re-counts
   `ticketsCreatedAfterFirstReview` from a fresh scan after creating them;
6. writes the review through `tw_write_review` with the reconcile record, every
   finding dispositioned with its severity and its ticket slug or follow-up
   target, and `follow_up` when one was created, committing `docs(review):
   record the effort review for <effort>`. A truncated round writes no review,
   so its findings and dispositions live in the returned result and the report;
7. returns `stop` after that write, in order: a follow-up was created; the
   re-counted total reached the budget; any finding is `waived`, naming each
   waived finding, its severity, and its reason. The budget stop names the
   budget count and the budget, the command reports a stop as `report.ok =
   false` with the sentence in `report.refusal`, and the accepted marker is left
   unset;
8. when tickets were created, returns `loopback` so the command returns to the
   ticket state. When nothing above a nitpick remains, writes the review again
   with `accepted_for_archival: true` (committing `docs(review): accept
   <effort> for archival`), deletes the effort's local loop tags (those whose
   slug belongs to the effort's current ticket set, relying on `listTags()`
   defaulting to `LOOP_TAG_PREFIX`), and returns `accepted`.

The review loop pushes nothing: its commits stay local. New agents:
`agents/loop-effort-reviewer.md` and `agents/loop-triage.md`, each with
`tools: read, bash` and no `tw_*` tool.

`src/loop/drive.ts` owns the drive: `driveEffort` repeats the rounds (work
open tickets, end-of-effort pass, review loop, loop back, accept, stop),
re-deriving the state from a fresh scan each round. `LoopReport.reviewLoops`
holds one result per round. The review loop runs only when `deps.run` is
present, matching ticket 6's seam rule.

### 8. `loop-handback`

Blocked by: 7.

`src/loop/handback.ts` and `src/disclosure.ts` carry the hand-back on the
accepted outcome. `HAND_BACK_CLOSE_TOOLS = ["tw_write_changesets",
"tw_archive_effort", "tw_release_plan", "tw_release_apply"]` lives once in
`src/disclosure.ts`; `activateCloseTools` unions it onto `getActiveTools()` and
calls `setActiveTools`. The release pair is already always active, so the
effective activation is the changeset writer and the archive tool.
`registerLoopCommand` wires the active-tool seams only when both
`getActiveTools` and `setActiveTools` are functions.

`LoopCommandDeps` carries `getActiveTools`, `setActiveTools`, `appendEntry`,
`sendMessage`, `hasUI`, and `stop`; `LoopReport` carries `stopped` and
`summary`. `registerLoopCommand` wires `operatorResolution` only when
`ctx.hasUI === true` and `ctx.ui?.input` is a function: `ctx.ui.confirm` shows
the uncertainty file's contents and asks whether to record a resolution and
resume, then `ctx.ui.input` collects the free-text resolution; a live UI without
`input`, or a print-mode run, falls back to the report channel and the chain
stops at the uncertainty outcome. On acceptance in a live session the handler:

- calls `activateCloseTools` as above;
- appends a timeline entry with `pi.appendEntry(EFFORT_LOOP_ENTRY, data)` where
  `EFFORT_LOOP_ENTRY = "task-workflow.effort-loop"` and `EffortLoopEntryData`
  is `{ effort, state, ran, worked, created, needsOperator, accepted }`;
- calls `pi.sendMessage({ customType: EFFORT_LOOP_SUMMARY_MESSAGE, content,
  display: true }, { triggerTurn: true })` where `EFFORT_LOOP_SUMMARY_MESSAGE =
  "task-workflow.effort-loop-summary"`: the compact summary naming the state
  reached, what ran, what the loop created, and what needs the operator.

`handBack(deps, report, live)` returns the summary text in both modes; the
handler stores it in `LoopReport.summary` and appends it to `report.text`
through `renderReport`. In print mode nothing is activated, no entry is appended,
and no message is sent. The host discards the command handler's return value,
so the visible channel of the returned summary is `ctx.ui.notify(report.text)`,
which a print-mode run does not wire.

The entry and the triggered message are written on acceptance only: a stop
reports through `report.stopped`, `report.refusal` (`OPERATOR_STOP_REASON =
"operator stop: the run was cancelled"`), and `notify`, with no timeline entry,
so `EffortLoopEntryData.accepted` is always true at its one call site. A stop
that arrives after the accepted review write skips the hand-back (reported as a
stop) and the next invocation recovers. An invocation on an effort already
`accepted-for-archival` returns from `driveEffort` at once and still hands back,
so repeat invocations append repeat entries and send repeat triggered turns.

`LoopCommandDeps.stop?: AbortSignal` (with `ctx.signal` fallback from the
extension context) is threaded into the deps of `chain`, `closeout`,
`effort-pass`, `review-loop`, and `delegate`. `delegate` emits the cancel event
itself and settles `cancelled`: the abort listener is the single cancel path.
`markStopped(report)` is called at every step boundary in `driveEffort` and
`workTickets`, and once in the handler when the signal fired unread; a
cancelled chain's ticket is not pushed to `report.worked`. Production wiring is
inert because `ctx.signal` is the agent's streaming-run signal, undefined when
the session is idle, which is when a slash command runs.

### 9. `deprecate-old-skills-and-docs`

Blocked by: 1.

- `skills/engineering/implement-ticket/SKILL.md` and
  `skills/engineering/finalize-effort/SKILL.md`: the description prefix and the
  first body paragraph mark the skill deprecated and name `/effort-loop` as the
  preferred path, while keeping the skill shipped, registered, and reachable.
- `docs/engineering/implement-ticket.md` and
  `docs/engineering/finalize-effort.md`: a deprecation note at the top, same
  wording.
- `README.md`: the two skills are marked deprecated in their entries, and the
  `/effort-loop` command is documented in a `## The effort loop` section (what
  it does, when to run it, the three states, the stops, the budget, and the
  hand-back boundary) and in a pointer paragraph in `## How a request moves`.
- `skills/engineering/README.md`: the two bucket entries read deprecated with
  `/effort-loop` as the preferred path (required by the repository rule that
  each promoted bucket README keeps a one-line description per skill).
- `skills/engineering/task-workflow-overview/SKILL.md` and
  `docs/engineering/task-workflow-overview.md`: the router names
  `/effort-loop` as the preferred implementation path, routes to the two skills
  only as the fallback, and the human-facing page is re-synced.
- `CONTEXT.md`: the five loop glossary entries (Effort loop, Loop state, Ticket
  budget, Hand-back, Accepted for archival) plus two Relationships bullets, with
  `tests/skills.test.ts` pinning them and banning `handback` and
  `ready for archival` across the loop prose.
- `npm run agents:sync` (`scripts/sync-loop-agents.mjs`): the regeneration entry
  point for the agent definitions' generated `outputSchema` blocks and shared
  procedure blocks.
- `package.json` `pi.skills` is unchanged (both skills stay shipped,
  registered, and model-invoked).
- `tests/deprecation-docs.test.ts` pins the prose: descriptions, first
  paragraphs, docs-page tops, manifest membership and reachability, README
  command docs and deprecation entries, the README steps 5 and 6 and the
  context-hygiene sentence naming `/effort-loop`, the overview router's
  context-hygiene paragraph and read-only query rows, the docs-page mirrors, the
  em-dash ban, and vocabulary. The deprecated set is derived from `package.json`
  `pi.skills` (the entries whose `SKILL.md` description carries the `Deprecated`
  prefix) and asserted equal to the settled two-skill pin rather than to a
  hand-written list. `tests/loop-agents.test.ts` pins that
  `agents/loop-tdd-worker.md` describes `changed_paths` and `test_files` as the
  change it reports rather than a divergence output.

## Risks

- Structured delegation is foreground and one leaf per request, so the feature
  chain's parallel verify and deviation steps run one after the other under the
  loop. This costs time, not correctness.
- Node-id uniqueness spans one handler run: a review loop that runs several
  rounds must suffix each round, or the peer refuses the duplicate id. The
  attempt suffix on the step segment and `resetDelegationNodeIds()` per handler
  run are what prevent that.
- The non-atomic split is mechanical (two or more acceptance criteria): for such
  a ticket the 1.5x retry path with the larger timeout is unreachable, and a
  `deviation` or `land` failure deprecates an already-implemented ticket and
  replaces it with fresh sub-tickets that drop its `## What to build` prose and
  implementation notes.
- The resumed-ref detection in the chain's branch step matches git's English
  `already exists` diagnostic, so a localized git message would still stop a
  resumed in-progress ticket at `branch`; `LoopGit` keeps its non-idempotent
  surface and the tolerance lives in the chain.
- The spawn guard does not run on the loop's dispatch path; the chain's branch
  step is the only branch enforcement, and land's merge is trusted from the
  child's `merged` and `branch_deleted` booleans.
- The operator stop is test-only in production (`ctx.signal` is undefined when
  the session is idle); a stop after the accepted review write skips the
  hand-back.
- `driveEffort` re-runs the whole end-of-effort pass on every review round,
  coherence refactorer included, and overwrites `end-of-effort-review.md`; only
  the last round's pass result survives in `LoopReport.effortPass`.
- The review-loop commits (reconcile, created tickets, review writes, accepted
  marker, follow-up) are local and never pushed, so after the last close-out
  push the effort branch carries unpushed commits until landing.
- The budget count reads `review_created: true` with the first-review
  disposition-target fallback. It is compared before a round creates tickets (a
  count already at the budget stops, and a round creates at most the remaining
  allowance) and again after creation for the post-write stop; a round truncated
  by the allowance stops before the review write, so the uncreated proposals
  leave no record. A sub-ticket split from a review-created ticket is not
  marked, though the superseded original stays marked and counted.
- The planning-work, scope, and declined-uncertainty stops leave the ticket
  branch checked out and the start tag in place; a re-run re-uses both and
  re-dispatches the tdd step over whatever the interrupted run left in the
  tree.
- The uncertainty ask has no round cap: a worker that keeps leaving
  `uncertainty.md` while the operator keeps answering re-dispatches tdd under
  fresh node ids (`tdd`, `tdd-2`, ...) until a decline or the budget; a
  `tw_resolve_uncertainty` refusal reports `failed` at step `uncertainty`.
- Planning work is checked before uncertainty when a worker reports both; the
  tdd schema requires `planning_work`, so an older envelope without it is
  refused as malformed and stops as `failed` at `tdd`.
- Agent definitions and shared procedure blocks are generated: a schema or
  procedure change needs `npm run agents:sync` or `tests/loop-agents.test.ts`
  fails; the shared procedure text also lands in the deprecated skills' role
  agents, where the loop's pointer vocabulary is not always a task key.
- `operatorResolution` is wired only when `ctx.hasUI === true` and
  `ctx.ui?.input` is a function; a live UI without `input` leaves the
  uncertainty contents to the report channel and stops the chain without
  resuming.
- `mapTriage`'s `docs/tasks/` regex is broader than the settled class: a finding
  about implementation code whose evidence cites a path under `docs/tasks/` is
  forced informational, even at `major`; the "documentary finding already true
  in code and tests" class is agent judgment only.
- A `waived` above-nitpick informational disposition stops the loop after the
  review write with the marker unset, naming the finding, its severity, and its
  reason; the loop never accepts an effort with a waived finding. A nitpick and
  a `docs/tasks/` finding stay informational without a waiver.
- `TRIAGE_FIELDS_SCHEMA` has no slug and no dependency field, so ticket slugs
  come from titles and "in dependency order" is creation order with no
  `blocked_by` edges.
- A follow-up candidate stops before any review write: on the operator's no no
  `review.md` exists and the next invocation re-runs the review; on the
  operator's yes the created follow-up is reported as a command refusal
  (`report.ok === false`).
- The note commit stages all of `docs/tasks/`, so unrelated uncommitted work
  under `docs/tasks/` rides it; `LoopGit.commit` commits whatever is staged.
- The end-of-effort pass hardcodes `docs/testing.md` as the testing guide, so
  an effort whose guide lives elsewhere is not covered; `chain.ts` likewise
  couples to `git-profile.ts`'s literal sentinel `"the effort branch"`.
- The loop's mechanical close-out and the deprecated skill's close-out both call
  the same writers in process. A change to a writer's refusal conditions binds
  both; the writer's own tests are the guard.
- Print mode cannot hand back, and the host discards the handler's return value;
  the visible report channel is `notify`, which a print-mode run does not wire.
- Re-invoking `/effort-loop` on an accepted effort repeats the hand-back (a
  fresh timeline entry and another triggered turn).
- Direct `readFileSync`/`readdirSync`/`existsSync` reads in `closeout.ts` and
  `effort-pass.ts` (deviation reports, CI detection, testing guide, the
  uncertainty file) sit outside the scan.
- The local loop tags are never read on resume: `listTags` runs only at
  acceptance to delete them, and resume reads `workflow_state` and the tree, so
  the specification's "a later run sees mechanically that work happened" is not
  what a run does; the review dispositioned this informational.
