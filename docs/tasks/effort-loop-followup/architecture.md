---
type: architecture
title: "Architecture: effort loop follow-up"
status: stable
---

# Architecture: effort loop follow-up

Produced by `to-tickets` from the specification at `../spec.md`, whose
`## Implementation Decisions` section is inlined below in full and is archival
from this point. Everything after the inlined content is the
implementation-facing material: the module layout, the existing abstractions to
stand on, the seams, and the per-ticket contracts. Where the inlined text and
the material below disagree, the material below is what is built.

## Inlined from the specification

### Command gate

- The command config is `taskWorkflow.commands` in the repository's committed
  project settings: a map from a name to a command line, run in the file's JSON
  key order. `JSON.parse` preserves key order for ordinary names and moves
  integer-like keys to the front, so an integer-like name is diagnosed.
- Per-project settings live in the project settings file and per-user settings
  (such as a model choice) in the global settings file. No reserved ordering
  names exist.
- The names `typecheck`, `lint`, `test`, and `format` carry only a one-line
  warning when missing, shown to the operator and to the implementation agent,
  and assigning `null` to one of them silences the warning.
- An entry is a command line plus an optional timeout. There is no setup
  command and no environment block.
- A repository with no command config stops the loop at the gate with
  recommended commands. The loop does not write the config. This is the
  amendment to the opt-in fact that the command gate settles.
- The gate is a step of the per-ticket chain, placed after the tdd step and
  before the verify dispatch, so a failing command skips every agent review and
  every downstream commitment. The chain gains a command runner seam it does not
  have today.
- Any gate failure passes back to implementation, repeatedly, inside the rung's
  remaining wall-clock budget; each implementation dispatch receives the
  remaining budget. Only a spent budget climbs the ladder.
- The gate leaves one record per run: for each declared command its name, exit
  status, and output, where a short output is carried inline and a long output
  keeps its first lines plus the path of a file the gate wrote.
- The gate's record is carried into the brief of every agent the chain
  dispatches after the gate that reviews the ticket (the verifier, the deviation
  report where it runs, the landing step, and the effort reviewers), with one
  line saying the commands ran and their statuses, so the agent knows not to
  re-run them, plus the readable output or its file path.
- The gate results are per-ticket values and sit in the task layer of the prompt
  layout, never in the effort or phase layer.
- The close-out CI gate reads the config when it exists and falls back to
  today's single-command heuristic when it does not.
- A failing gate command feeds the diagnostic agent's evidence.

### Escalation ladder

- Rung 1 is a run at the size-derived wall-clock budget (s 15, m 30, l 45,
  xl 60 minutes). Rung 2 is 1.5 times that budget. Rung 3 is the diagnostic
  agent. A rung raises the wall-clock budget only; model and thinking level are
  not ladder knobs.
- The diagnostic agent has three outcomes: redeploy (one more run with a budget
  between 100 and 150 percent of the original, clamped in code, with an
  automatic escalation if it fails), escalate (high bar, one instruction in its
  prompt), or split (it only says a split is needed).
- A separate split agent carries the split out; it replaces the toolbelt's
  automatic split.
- The ladder replaces the failure toolbelt's retry. It governs the same
  failures it handled (a failed implementation, deviation, or landing step) plus
  an exhausted budget. A verifier refusal and a scope stop do not climb.
- The ladder's light settings sit beside `taskWorkflow.loop.ticketBudget` on the
  same settings seam, nested under `taskWorkflow.loop.ladder`, with the values
  above as defaults and per-repository override.
- The ladder's position lives in memory for one invocation. A resumed
  invocation reads the journal for which rung to start at.
- The final hand-back offers redeploy, split, or return to planning as a new
  planning task; it carries the attempt history, the last failure's output and
  the diagnostic agent's proposal, leaves the ticket in progress, and stops the
  loop.

### Per-role model settings

- `taskWorkflow.models` is one map from role name to model id string, the same
  shape as `taskWorkflow.commands`.
- The workflow passes an entry as the `model` on the sub-agent request for the
  fifteen roles the loop dispatches itself, keyed by the exact agent names it
  already uses.
- Skill-facing agents keep `subagents.agentOverrides.<name>.model`.
- No shipped default models: a role with no entry resolves as today, and a map
  entry wins for the role it names.
- The key is read through the existing settings seam, so a project settings
  entry would also set the model and win over global, with no guard and no
  warning.
- An entry is the model id string alone, with no thinking level.
- The spend record's per-role totals use these role names.

### Local spend record and live line

- One row per finished dispatch: timestamp, effort, ticket, step, dispatch node
  id, role, provider, model, input tokens, output tokens, cache read tokens,
  cache write tokens, cost, a priced flag, the request id, the ticket's
  dependency level, the ladder rung (null outside the ladder), and the child's
  run id when the response carries one.
- Cost is the provider-reported number in the dispatch response; otherwise a
  price lookup in the model store with the row marked `priced: false`.
- Nothing is written to telemetry.
- The loop appends the row when a dispatch finishes and updates the in-memory
  running total then; no timer or polling redraw.
- The live line gains one segment with the effort total and the current ticket
  total.

### Run journal and resume

- The journal sits at `docs/tasks/<effort>/.work/journal.jsonl`,
  newline-delimited JSON with a `kind` on every row: `dispatch`, `rung` (a start
  row and an end row per attempt), and `note`.
- One row per line; no pruning and no rotation; gitignored; travels into the
  archive with the effort.
- The tree remains the source of what is done and what is ready. The journal
  carries the attempt history, the ladder position of a ticket in flight, and
  the identity of the unfinished ticket.
- A resumed run works the journal's unfinished ticket first. An unterminated
  rung restarts that rung with its full budget; an ended rung advances; no rows
  means rung 1. The journal is absent-safe. The report names the ticket and rung
  it resumed from.

### Prompt layout

- Three layers by what varies: the effort layer (nothing about the phase), the
  phase-and-role layer (the phase, the role, and the instruction for that role's
  task type, state-specific instruction text included), the task layer (every
  per-ticket, per-retry and per-step value, with `effort:` first, then the
  effort-stable pointers, then `ticket:`, then the volatile ones last).
- Nothing run-specific may enter the first two layers.
- The same three-layer shape applies to the implementation chain's sub-agents.
- The sub-agent prompt builder (the dispatch seam plus the agent presets) is
  stateless and always emits all three layers. It owns the task text order; the
  agent presets own the static role block; nothing in pi-subagents changes.
- The main-thread prompt builder is a separate, context-aware code path: it
  tracks in memory for the session which layer blocks it already sent, skips
  those, sends everything in a fresh session, always sends the task layer, and
  injects the concrete effort into the markdown instruction files it loads.
- Both builders read one shared block library.
- No preheat API exists; the first dispatch of a role warms its prefix.
- No measurement gate; the spend record's cache columns are the instrument.

### Provider-aware close

- `trunkMerge` keeps its two values. In `handoff`, a normalised `origin` remote
  whose host is exactly `github.com` opens a pull request; `local` is unchanged.
  Any other host, a missing or unauthenticated `gh`, a failed call, or a push
  policy that names no push command ends at today's printed instruction.
- The effort close gains a landing tool beside the changeset and archive
  writers, invoked from the skill's landing step. It takes `{ effort }` alone:
  it gates on the push policy, dispatches the body writer over the session's
  event bus, writes the body, runs `gh pr create` with the returned title and
  the body file, and reports the URL.
- The body writer is a new loop agent (`loop-pr-writer`) dispatched with the
  `pr` skill attached through the sub-agent request's `skill` field, given the
  effort branch's diff against the trunk and the changeset entries the close
  wrote. It returns the title and the body.
- The body file is `pr-body.md` under the effort's `.work/` directory, written
  before the call and reused by a rerun; `pr-title.txt` beside it holds the
  title, so the posted body carries the body alone, and `pr-diff.patch` beside
  them is the diff the writer's request points at. The directory is the archived
  effort's when it exists (the normal case after the archive), else the live
  `docs/tasks/<effort>`.
- A failed body dispatch falls back to a short body composed in code from the
  effort title and the landed ticket list.
- Approval and merge stay the operator's: the landing never merges or deletes
  the effort branch.

### The `/wayfinder` command

- One Pi slash command, `/wayfinder <effort> [argument]`, registered by the
  extension. It never interviews the operator and never runs a grilling in a
  sub-agent.
- On invocation it derives the open planning tasks from the tree and takes the
  ready frontier. If nothing is open and the map is already ready for the
  specification: no argument gives a no-op message naming the argument form; an
  argument runs the reconciliation path with that text as the operator's input.
- Every ready research and prototype task goes to a background child in
  parallel. Each child returns a structured result carrying its notes body and
  its map write-back sentence, and calls no workflow tool; the command writes
  the notes, writes the map statement, and marks the task done.
- Exactly one human-facing task runs on the main thread per invocation: a
  grilling or a manual task, a grilling preferred when both are ready.
- The extension injects the task's context and the matching resource
  instruction from the wayfinder resources directory instead of the wayfinder
  skill text. It opens the wayfinder phase so the toolset is present for the
  model's write-back.
- Wait for the foreground task and every background child, then run the
  reconciliation pass: the extension injects a new `reconcile.md` resource; the
  model first writes back the foreground task, then re-evaluates the map,
  resolves fog, promotes fog lines into new tasks, folds what belongs elsewhere,
  records what is out of scope, and marks the map ready for the specification
  when nothing remains.
- Every invocation ends after the reconciliation pass. State is in memory for
  the invocation only, and wayfinder gets no journal.
- The wayfinder skill's reconcile step moves into `reconcile.md`, which both
  entry points read; the skill text otherwise stays and gains the sentence
  naming the command.

### Deprecation acknowledgement

- `tw_open` asks a yes/no question for `wayfinder`, `implement-ticket`, and
  `finalize-effort`, naming `/wayfinder` or `/effort-loop` as the normal route
  and asking whether to continue on the skill route anyway.
- Yes opens and records; no refuses the open and names the command as the legal
  next call; no answer (print mode, no UI, a sub-agent) opens and records.
- The question is asked once per session per skill, held in memory.
- Each outcome is one workflow feedback row naming the skill.

### Shared contracts

- One dispatch identity runs through the spend row, the journal row, the prompt
  layering, and the live line: the dispatch node id.
- The two settings keys share one shape and one reader.
- Every piece is opt-in except the absent-command-config stop, the deprecation
  question every `tw_open` asks, the warning seam's triggered-turn message in a
  live session, and the journal row every dispatch appends under
  `docs/tasks/<effort>/.work/`.
- Schema-5 trees only; no migration is added by this effort.

## Module layout

Existing modules, and what this effort does to each:

- `src/core/repo-gate.ts` owns the settings seam (`pickSetting`,
  `readSettingsJson`, `settingsPaths`, `walkToGitRoot`, `codingAgentDir`) and
  the remote helpers (`readOriginRemote`, `normalizeRemote`). It gains the map-valued settings
  reader `readSettingsMap`, whose return shape is also exported as the
  interfaces `SettingsMapEntry` and `SettingsMap`, and the ladder's light
  settings beside the ticket budget:
  `LadderSettings`, `LADDER_SETTINGS_DEFAULTS` beside `LOOP_SETTINGS_DEFAULTS`,
  `readLadderSettings(cwd, deps)` and the `ladder` field on `LoopSettings`,
  read from the nested `taskWorkflow.loop.ladder` block (`rungTwoMultiplier`,
  `redeployMinPercent`, `redeployMaxPercent`, `sizeMinutes.{s,m,l,xl}`). A
  non-object `ladder` or `sizeMinutes` block, a non-number, non-finite or
  non-positive value, and `redeployMinPercent > redeployMaxPercent` are each
  diagnosed and fall back to defaults (both percentages reset together in the
  last case); the diagnostics ride `readLoopSettings`' diagnostics into the
  report's budget diagnostics.
- `src/core/slug.ts` owns slug validation and gains the exported
  `referencesSlug(body, slug)`: a stand-alone-token predicate, true when the slug
  appears neither after nor before a word character or a hyphen, so a longer
  hyphenated slug that merely contains this one is not a reference. One copy
  serves `tw_mark_done`'s changelog and map preconditions in
  `src/tools/tickets.ts`, which imports it rather than holding its own, and the
  wayfinder child write-back's predicted refusal in
  `src/loop/wayfinder-command.ts`, so a prediction cannot drift from the
  writer's.
- `src/loop/delegation.ts` owns `DelegateRequest`, `delegate`, `dispatchStep`,
  `delegationNodeId` and `resetDelegationNodeIds`, and now the per-role model
  map: `roleModelFor(cwd, role, deps)` and the `MODELS_SETTINGS_KEY` constant
  (`"models"`), applied in
  `dispatchStep` as `composed.model ?? roleModelFor(deps.cwd, composed.agent,
  deps.settingsDeps ?? {})`, so the key is the agent preset name. The node-id
  attempt counters are keyed by owner run id: `DEFAULT_OWNER_RUN_ID`
  (`"effort-loop"`) is the default for `delegationNodeId(step, ticketSlug?,
  ownerRunId?)` and `resetDelegationNodeIds(ownerRunId?)`, so one command
  resetting its own sequence never clears an overlapping run's counters, and
  the owner run id rides the delegation request and cancel events; the optional
  `ownerRunId` on `DelegateDeps` and on every dispatch deps type that forwards
  to it (`TicketChainDeps`, `CloseoutDeps`, `LevelReconcileDeps`,
  `EffortPassDeps`, `ReviewLoopDeps`, `PullRequestBodyDeps`) selects the
  namespace. The request
  types gain optional `model` and `skill`, forwarded on the delegation request
  event; `dispatchStep` writes the journal row on completion. `DelegationResult`
  carries a required `meta` on both its ok and failure branches
  (`DelegationMeta`: `{ requestId, runId?, model?, usage? }`, the counters typed
  by `DelegationUsage`), `DelegateDeps` gains `settingsDeps` and
  `modelsStorePath` (the price-lookup fallback), and `DispatchableRequest` gains
  `model` and `skill`.
- `src/loop/steps.ts` owns the step composers and `composeTask`. `composeTask`
  now returns `TaskPointer[]`, ordering `effort:`, the effort-stable keys,
  `ticket:`, then the volatile keys, so a new pointer key defaults to volatile;
  it stays private to that module. The effort-stable key set
  (`EFFORT_STABLE_POINTERS`) and the pointer renderer (`renderPointer`) live in
  the shared block library, `src/loop/prompt-layers.ts`, so both prompt
  builders order and render the task layer through one copy. The composers
  move onto the layered prompt builder,
  each naming a fixed `{ phase, role }` with `StepRequestInput.phase`
  overriding the phase for a step that runs in more than one; `StepRequest`
  gains an optional `skill`, the dispatch's `effort` and the journal row's
  `level` and `rung`, forwarded by `dispatchStep` to `delegate`, and
  `StepPointers` gains `gate`, `changesets`, `diff`, `attempts`,
  `last_failure` and `proposal` for the task layer. New exports: the ladder's
  `DIAGNOSTIC_FIELDS_SCHEMA`, `SPLIT_FIELDS_SCHEMA`, `diagnosticRequest` (step
  `diagnostic`, agent `loop-diagnostic`, phase `implement-ticket`, role label
  `diagnostician`, pointers `architecture`, `attempts`, `gate`, `last_failure`
  and `ticket_doc`) and `splitRequest` (step `split`, agent `loop-split`, phase
  `implement-ticket`, role label `splitter`, pointers `architecture`,
  `attempts`, `last_failure`, `proposal` and `ticket_doc`); and
  `prWriterRequest` with `PR_WRITER_FIELDS_SCHEMA`.
- `src/loop/chain.ts` owns `runTicketChain`, `TICKET_BUDGET_MINUTES` (now
  `LADDER_SETTINGS_DEFAULTS.sizeMinutes`) and `ticketBudgetMs(size, settings?)`,
  and the escalation ladder around the attempts replaces the failure toolbelt's
  retry and automatic split. The gate step lands between tdd and verify, and
  the absent-config stop fires at the head of `runTicketChain`, before the
  branch step: a repository with no runnable command stops with the
  recommended commands before a ticket branch is created, before the preflight
  holds and the state pointer, before any rung row, and before an
  implementation dispatch is paid. The
  rung's budget (`attemptBudgetMs`, which is `input.budgetMs` at rung 1 and the
  raised budget on rungs 2 and 4) bounds the whole attempt: the private attempt
  helper starts one mutable remaining value from it, spends it down around
  every dispatch and through the gate's reported `remainingMs`, and hands what
  is left to each later dispatch and to the gate as its timeout, so the tdd
  dispatch, the command gate, verify, the deviation report and the land step
  all share it and a ticket cannot overrun its rung by the time those later
  steps take; a budget already spent before a step starts climbs the ladder at
  that step with a `wall-clock budget` detail; and `refs` is cleared at the
  start of each rung attempt, so `ChainResult.refs`
  names the final attempt's node ids only. `ChainResult` gains
  `gate`, `gate_warnings`, `gate_diagnostics`, `recommended_commands` and
  `escalation` (an `EscalationSummary` of `attempts`, `last_failure`, `proposal`
  and `menu`, present on an escalation stop), `ChainStepName` gains
  `command-gate` and `diagnostic`, `ChainOutcomeKind` gains `command-config`,
  and `TicketChainInput` gains `level`, while its `rung` is now the starting
  rung (default 1) carried on every dispatch row. `ChainBrief` keeps its four
  fields (`ticketBranch`, `effortBranch`, `mergeFlag`, `pushPolicy`). The
  toolbelt exports `splitSeedsFor`, `acceptanceCriteriaOf` and
  `RETRY_TIMEOUT_FACTOR` and the private `ticketBodyAt` are removed;
  `escalationQuestion(ticket)` names redeploy, split and return to planning.
  Rung 1 runs the size budget, rung 2 runs it at `rungTwoMultiplier`, rung 3
  dispatches `loop-diagnostic`, and a diagnostic redeploy runs rung 4 at the
  clamped redeploy budget. A resumed run that starts above rung 2 reads the
  ticket's last rung-3 end row: rung 4 is authorised by that row's `redeploy`
  outcome, whose `nextBudgetMs` sets the budget, or by its `escalated` outcome,
  which is the final hand-back, so an operator who re-runs `/effort-loop` takes
  the hand-back's redeploy option at the clamped 100 percent base budget; any
  other start past the diagnostic rung, a rung past 4 or a rung 4 with no
  authorising row, writes no rung row, makes no dispatch, and returns the
  `escalated` stop at step `diagnostic`, its `diagnosis` reading `the escalation
  ladder already ended`, so a failed rung 4 ends at the operator rather than looping.
  A diagnostic or split dispatch whose reason is
  `cancelled` returns a refused stop, while any other dispatch failure
  (including `blocked`) settles into an escalation stop, and a diagnostic
  `redeploy` whose dispatch fails escalates. The ladder loop lives inside
  `runTicketChain` around a private attempt helper, and the chain reads the
  ladder settings itself through `readLoopSettings(root, deps.settingsDeps ??
  {}).ladder` for the rung arithmetic, so `TicketChainInput` gains no ladder
  field.
- `src/loop/closeout.ts` owns `detectCiCommand` and `closeOutTicket`. The CI
  gate reads the command config first and falls back to the heuristic;
  `CiSource` gains `"commands"`, `CloseoutDeps` gains `settingsDeps` and
  `CloseoutInput` gains `level`, and the module re-exports the shared
  `CommandRun` and `CommandOutcome` from the command-gate module so the
  close-out and the chain run one seam.
- `src/loop/git.ts` owns the loop's local git operations (`createLoopGit`,
  `LoopGit`, the local loop tags). `LoopGit` gains `branchExists(branch)`,
  answered with `git rev-parse --verify --quiet refs/heads/<branch>` where a
  runner failure answers false.
- `src/loop/drive.ts` and `src/loop/command.ts` own the loop's state derivation
  and the command handler. The drive ensures the effort branch exists once per
  run, before the first ticket chain, the end-of-effort pass, or the review
  loop, through `effortBranchFor` and `ensureEffortBranch` (exported with the
  `EffortBranchTarget` and `EnsureEffortBranchResult` shapes) and the same
  resolution `chainBriefFor` reads. Resume reads the journal before the tree's
  selection through the private `journalResumeFor(root, effort, facts)`, which
  asks `unfinishedTicket` for the journal's unfinished ticket, looks it up over
  `allTickets(facts)`, drops the resume when the tree no longer holds the
  ticket or marks it done (`itemDone`), and then asks `startingRung` for the
  rung; the rung rule applies to every selection (`resumed?.rung ??
  startingRung(effort, ticket.slug, root)`), so a ticket the tree picks whose
  journal rows end in an advancing outcome (a failed attempt, a diagnostic
  redeploy or a diagnostic escalation) starts at the next rung while a
  non-climbing stop restarts the same rung, and the rung
  reaches the chain through `runChainForTicket`'s trailing argument into
  `TicketChainInput.rung`. The command handler hands every non-accepted ending
  to the main-thread agent and records the stop feedback row. The hand-back
  gains the ladder menu. `DriveDeps.run` and `DriveDeps.runCommand` are the
  timeout-arg `CommandRun` the close-out and the chain's gate read through (the
  gate runner defaults to `run`), and `command.ts` builds it with
  `shellRunner(exec, findRoot(ctx.cwd))`, closing over the directory the runner
  no longer takes. The drive derives each ticket's dependency level through
  `ticketLevels(facts)` for the journal row and threads `settingsDeps` into the
  chain, the close-out, the end-of-effort pass and the level reconcile; it
  reads `readLoopSettings(root, settingsDeps).ladder` and passes it to
  `ticketBudgetMs`. The pre-run report's `eligible` (the `next:` line) still
  derives from `nextTicket(facts)`, so a run that resumes a ticket the tree
  would not pick names the tree's pick on `next:` until `workTickets` sets
  `report.eligible` to the worked ticket.
- `src/loop/handback.ts` and `src/loop/report.ts` own the hand-back and the
  report text. The report renders `chain.findings` for a verification refusal,
  and the hand-back carries the stop hand-off, `stopHandOff`, for every ending
  that is not the accepted one, with the `EFFORT_LOOP_STOP_MESSAGE` and
  `STOP_HAND_OFF_INSTRUCTION` constants that `src/loop/command.ts` re-exports;
  the stop path appends the same `EFFORT_LOOP_ENTRY` timeline entry with
  `accepted: false`. `src/loop/report.ts` gains the exported `ResumeRecord`
  (`{ ticket, rung }`) and the `resume` field on `LoopReport` (default `null`
  in `emptyReport`), which the drive sets when the journal drove the selection
  or the rung exceeds 1 and which `renderReport` renders as an indented
  `resume: <ticket> at rung <rung>` line between the `next:` and `preflight:`
  lines, so a fresh selection renders as it did before and a preflight refusal
  before any chain names only the tree's pick. The report renders the chain's
  gate warnings and diagnostics as `gate warning:` and `gate diagnostic:`
  lines and a `command config` chain line; it never renders the `GateRecord`
  itself, so a chain's per-command statuses and output reach the briefs through
  `gateBrief` (and an escalation's last failure where a gate climb recorded its
  brief) but not the report text. On an escalated
  chain the report says the ticket stays in progress and the loop stops, then
  renders `escalationLines`: the ladder attempts with budgets, the last
  failure's output, the diagnostic proposal, the hand-back menu and
  `JOURNAL_RESUME_NOTE`, the exported line naming
  `docs/tasks/<effort>/.work/journal.jsonl` as the absent-safe record that
  governs resume and saying that clearing the ticket's rung rows starts it
  again at rung 1 while its dispatch rows carry its spend record. `stopHandOff`
  appends the same note once after `report.text` when the report does not
  already carry it, so every stop names where the ladder's position lives; it
  still does not special-case an escalation stop.
- `src/live-line.ts` and `src/core/status-line.ts` own the live line and its
  segment sources; `spendSegment` is one more source and `SpendTotals` is
  declared here (re-exported from `src/loop/journal.ts`, which owns the totals
  and their reset), and `src/pi.ts`'s session-start handler calls
  `resetSpendTotals()` beside `resetStatusDiagnosticMemory()` and
  `resetDeprecationAnswers()`.
- `src/tools/support.ts` owns `ToolContext`. It gains the optional `exec`
  (`ToolExec`, `ToolExecResult`), `sendMessage` (`WarningMessage`,
  `WarningMessageOptions`) and `events` (`DelegationEventBus`) seams.
- `src/tools/gates.ts` owns `tw_open`, the phase briefs and the opener's gates;
  the phase toolsets it reads and `HAND_BACK_CLOSE_TOOLS` live in
  `src/disclosure.ts`. Ticket 15 adds three private helpers (`deprecationGate`,
  `recordDeprecationOutcome` and `deprecationRefusal`) and the `deprecationGate`
  call in the `tw_open` handler, placed between the `branchGate` refusal block
  and the toolset disclosure, so an open the earlier checks refuse asks
  nothing, records nothing and consumes no session answer; it keeps `gateTools`
  as the module's only export, and the `/wayfinder` command opens the wayfinder
  phase by calling `gateTools(gated).tw_open` in process with the repository's
  gate state, so the opener stays a closure inside `gateTools` and a gated work
  repo refuses the phase open there too. The deprecation question, its route
  table, its per-session answer memory and its feedback row live in
  `src/tools/deprecation.ts`.
- `src/tools/release.ts` owns `tw_land_effort`, which reads the profile and
  calls `landEffort` in `src/loop/provider.ts`. It carries the `ToolExec` to
  `ProviderCommandRun` adapter. It takes `{ effort }` alone: it derives the
  body path, dispatches the body writer and writes the body files through
  `preparePullRequestBody` in `src/loop/provider.ts` before the landing, and
  keeps `effortLandingContent` as the short-body fallback source.
- `src/status.ts` owns the `/effort-status` refusal, which now routes through
  `src/warning.ts`.
- `src/pi.ts` owns the extension registration and the command registrations
  (`/effort-loop` is the precedent). `/wayfinder` registers beside it. The tool
  context gains the `exec` seam wired to `pi.exec`, the `sendMessage` seam
  wired to `pi.sendMessage`, and the `events` seam wired to `pi.events`, and a
  module-private `sessionWarning` wrapper builds the warning deps for the
  extension's own warning sites.
- `agents/` holds the agent presets (`loop-*.md`, `tdd-worker.md`, and the
  rest). New presets: the ladder's diagnostic agent `loop-diagnostic` and split
  agent `loop-split`, and `loop-pr-writer`; `LOOP_AGENTS` now names fifteen
  agents, and the two ladder presets resolve through `roleModelFor` by agent
  name.
- `skills/engineering/wayfinder/resources/` holds the instruction resources;
  `reconcile.md` joins them, and `skills/engineering/wayfinder/SKILL.md` points
  at it in place of its reconcile text.
- `docs/workflow-settings.md` is the new settings documentation page, a sibling
  of `docs/repo-gating.md` and `docs/git-workflows.md`, added to
  `package.json`'s `files` array and linked from `README.md`: it documents
  `taskWorkflow.commands`, `taskWorkflow.models` and the `taskWorkflow.loop`
  block with the ladder nested at `taskWorkflow.loop.ladder.*`. The same
  documentation ticket rewrites `docs/engineering/wayfinder.md` for the
  command, the reconcile resource and the acknowledgement, adds the
  acknowledgement paragraph to the wayfinder, implement-ticket and
  finalize-effort skills and their docs pages, and names `/wayfinder` in
  `README.md`, `skills/engineering/task-workflow-overview/SKILL.md` and its
  `WORKFLOW-INTERNALS.md`, with `tw_land_effort` named in
  `WORKFLOW-INTERNALS.md` alone.

New modules this effort adds:

- `src/loop/prompt-layers.ts`, the prompt-layer module shared by both prompt
  builders (the block library and the stateless sub-agent builder);
- `src/loop/command-gate.ts`, the command-config module: `readCommandConfig`
  over the shared map reader, `runCommandGate` over the `CommandRun` seam, the
  `GateRecord` with its `gateBrief` and `gateDetailLines` rendering, the
  long-output path `gateOutputFilePath`, and the absent-config stop with
  `absentCommandConfigReason`, `recommendedCommands`, `RECOMMENDED_COMMANDS`
  and `CONVENTIONAL_COMMANDS`;
- `src/loop/journal.ts`, the journal module: `appendJournalRow`, `readJournal`,
  `dispatchRow`, `journalPath`, `unfinishedTicket`, `startingRung`, the
  in-memory `spendTotals` and `resetSpendTotals`, and the `DispatchRow`,
  `RungRow`, `NoteRow`, `SpendTotals`, `JournalUsage` and `ModelPricing` types;
- `src/loop/ladder.ts`, the escalation ladder module: the rung constants
  `FIRST_RUNG` (1), `SECOND_RUNG` (2), `DIAGNOSTIC_RUNG` (3) and `REDEPLOY_RUNG`
  (4), `LADDER_DEFAULTS` (an alias of the repo gate's
  `LADDER_SETTINGS_DEFAULTS`), `LadderState` and `ladderState`, `rungBudgetMs`,
  `clampRedeployPercent`, `redeployBudgetMs`, `writeRungStart` and
  `writeRungEnd`, `ticketRungRows`, `ladderAttempts`, `ladderHistoryText`,
  `lastFailureOf`, `escalationSummary`, `escalationMenu` and
  `ESCALATION_MENU_ITEMS`, with the types `LadderAttempt`, `RungStartInput`,
  `RungEndInput`, `EscalationMenuItem` and `EscalationSummary`. `rungBudgetMs`
  answers the original budget for rung 1 and every rung past 2 and the
  multiplier for rung 2; `redeployBudgetMs` clamps the percentage it is given to
  the configured window and applies it to the original budget, serving both a
  diagnostic's redeploy percentage and the hand-back-authorised rung 4, which
  asks for 100 percent when the diagnostic row carries no `nextBudgetMs`. Start rows
  carry `rung` and optional `budgetMs`; end rows carry `rung` and `outcome`
  with optional `reason`, `step`, `detail`, `created`, `proposal` and
  `nextBudgetMs`; both are written through `appendJournalRow`, and a journal
  write failure never breaks the attempt. Every attempt writes both rows: a
  landed rung ends `outcome: "landed"`, a climbing failure `outcome: "failed"`
  with its `step`, `reason` and `detail` (which is what `lastFailureOf` reads),
  a non-climbing stop its chain outcome kind (or `stopped` when its chain
  result is `failed`, so it never reads as the climbing `failed`), and the
  diagnostic rung `redeploy` with `nextBudgetMs`, `escalated`, `split` or
  `cancelled`.
  `ladderAttempts` pairs one ticket's rows by rung and keeps a `start` row with
  no `end` row as a `running` attempt, so a resumed rung's aborted `start` reads
  back as `running` beside its restart: the chain's diagnostic pointer filters
  `running` attempts out of the evidence while `escalationSummary` and
  `report.ts`'s `escalationLines` render them. The three menu item ids are
  `redeploy`, `split` and `planning`; `escalationMenu()` answers fresh copies so
  a caller cannot mutate `ESCALATION_MENU_ITEMS`, and the `redeploy` item's
  description says to re-run `/effort-loop` at the clamped base budget and to
  clear the ticket's rung rows once the ladder has ended, noting that its
  dispatch rows carry its spend record;
- `src/loop/main-thread-prompt.ts`, the context-aware main-thread prompt
  builder: `createMainThreadPromptBuilder`, `injectEffort` and
  `loadInstructionFile`;
- `src/loop/progress.ts`, the loop's progress seam: `LoopProgress`,
  `LoopProgressEvent`, the additive `LoopProgressKind` union,
  `LOOP_PROGRESS_PREFIX` and `progressLine`;
- `src/loop/stop-feedback.ts`, the stop feedback row and its emitter;
- `src/warning.ts`, the one warning seam;
- `src/tools/deprecation.ts`, the deprecation acknowledgement module:
  `DEPRECATION_ROUTES`, `deprecationCommandFor`, `deprecationQuestion`,
  `deprecationFeedbackRow`, `deprecationAnswerFor`, `rememberDeprecationAnswer`,
  `answeredDeprecationSkills`, `resetDeprecationAnswers`, and the types
  `DeprecationQuestion`, `DeprecationOutcome` and `DeprecationFeedbackRow`;
- a provider module (`src/loop/provider.ts`: host detection, the push-policy
  gate, the `gh` invocation, the printed instruction, the short pull-request
  body composer, the body-writer preparation with its body and title files, and
  the landing step that pushes then opens or falls back);
- `src/loop/wayfinder-command.ts`, the wayfinder command module (state machine,
  child results, write-back, reconciliation hand-off):
  `registerWayfinderCommand`, `createWayfinderCommandHandler`,
  `parseWayfinderArgs`, `wayfinderResourcePath`, `wayfinderChildRequest`, the
  constants `WAYFINDER_COMMAND` (`"wayfinder"`), `WAYFINDER_MESSAGE`
  (`"task-workflow.wayfinder"`), `WAYFINDER_PHASE` (`"wayfinder"`),
  `WAYFINDER_USAGE` (`"/wayfinder <effort> [argument]"`),
  `WAYFINDER_DECISIONS_SECTION` (`"Decisions so far"`),
  `WAYFINDER_CHILD_TIMEOUT_MS` (30 minutes), `WAYFINDER_CHILD_AGENT`
  (`"worker"`) and `WAYFINDER_CHILD_FIELDS_SCHEMA` (`{ notes, map_statement }`),
  with the types `WayfinderCommandDeps`, `WayfinderHandler`, `WayfinderResult`,
  `WayfinderMessage`, `WayfinderMessageOptions`, `WayfinderNotifyLevel`,
  `WayfinderOutcome`, `WayfinderFailure`, `WayfinderChildFields`,
  `WayfinderChildInput`, `WayfinderChildSubtype`, `WayfinderResourceName` and
  `WayfinderCommandApi`. One invocation is one pass and it writes no journal and
  creates no `.work/` directory: the handler resets its own delegation node-id
  sequence (`resetDelegationNodeIds(WAYFINDER_OWNER_RUN_ID)`, the
  module-private `WAYFINDER_OWNER_RUN_ID` being `"wayfinder"`) and passes
  `ownerRunId: WAYFINDER_OWNER_RUN_ID` on its child dispatches, so an invocation
  overlapping an in-flight `/effort-loop` run neither clears the loop's
  counters nor reuses its node ids; it refuses a missing effort, an unresolved effort, an archived effort and
  an effort with no map, answers the no-op for a map with no open tasks,
  `ready_for_spec: true` and no argument, refuses a missing message seam and a
  failed phase open, dispatches every ready research and prototype task as a
  parallel background child (agent `worker`, the subtype as `skill`, no
  `effort` field, so no journal row), runs at most one ready grilling (else
  manual) task on the main thread with its resource file as `instructionFile`,
  waits for the children, applies each child's result in process (notes, the
  `Decisions so far` line, then the done-marking, one child at a time), and
  then always injects `reconcile.md` and ends. The write-back is
  all-or-nothing: before any write it refuses a blank `map_statement` and
  predicts the done-marking's map refusal with `referencesSlug` on the map body
  with the new line already applied, and if a writer still refuses it restores
  `task.md` and `map.md` to their prior bytes unconditionally, because a writer
  can throw after writing its file and rewriting unchanged bytes leaves the
  file as it was, so the child's task stays open with nothing stranded on disk
  and the failure reason ends `the tree was left unchanged`. A restore that
  itself fails is named in that reason beside the original refusal instead
  (`restoring the write-back failed (<file>: <error>; ...): the tree may hold a
  partial write-back`), so a restore error never hides the refusal that caused
  it. The no-op check runs before the
  missing-message-seam refusal and before the phase open, so a fully planned
  map with no argument answers `outcome: "no-op"` with an info notification
  without either seam, and never opens the phase. The phase open is
  `gateTools(gated).tw_open` called in process with the repository's gate
  state (the registration hands `gate.active` in, so a gated work repo refuses
  the phase like the opener does), and an already-open wayfinder
  phase is accepted (a refusal whose reason is `duplicateReason("wayfinder")`);
  the in-process `ToolContext` carries no `ui`, `hasUI`, `confirm` or
  `executeTool`, so the open asks no deprecation question, records no feedback
  row and no `telemetry_skill_context` row, and the phase is left open for the
  main thread's write-back. Its main-thread blocks take the task subtype
  (`grilling`, `manual`, `reconcile`) as the block's `role`, and its background
  children render the `wayfinder` entry of `PHASE_INSTRUCTIONS` through
  `subagentPrompt` with their subtype (`research`, `prototype`).

## Existing abstractions to stand on

- The settings seam in the repo gate: `pickSetting`, `readSettingsJson`,
  `settingsPaths` with project-beats-global precedence, and the diagnostic
  string shape. Both new keys go through it; nothing reads settings directly.
- `readOriginRemote` and `normalizeRemote` already give the lowercased
  `host/org/repo`; the host is the first segment. No new remote reading.
- The structured delegation contract: `delegate` sends a request over the
  `prompt-template:subagent:request` event with a JSON schema, awaits the
  matching response, and `dispatchStep` validates the envelope. It already
  accepts `model` and `skill` on the peer's `SubagentDelegationRequest`; this
  effort only forwards them.
- `delegationNodeId` builds the dispatch identity (`<step>.<ticket>` with an
  attempt suffix). It is the one id the journal row, the spend row, the prompt
  layering and the live line share.
- The agent presets in `agents/` and their source registry
  (`src/agents/loop-agent-sources.ts`): a new role is a new preset plus its
  registry entry, with its output schema in the preset's frontmatter.
- The writer boundary: children hold no `tw_*` tools; the loop's code calls
  every named writer in process (`tw_write_section`, `tw_mark_done`,
  `tw_write_task_note`, `tw_write_ticket_note`, `tw_split_ticket`, and the
  rest). Every new child result is written by the command, not the child.
- The command precedent: `/effort-loop` registers with `pi.registerCommand`,
  drives a state machine in the handler, and reports through `pi.sendMessage`
  with `triggerTurn` for the main-thread turn. `/wayfinder` follows it.
- The phase openers in `src/tools/gates.ts`: the `tw_open` handler is the one
  path that activates a phase's toolset, so the `/wayfinder` command can open
  the wayfinder phase in process by calling that path. `gateTools` is the
  module's only export today, so the opener is a closure inside it and ticket
  14 either extracts it or calls the tool in process.
- `ctx.ui.confirm` behind a `ctx.hasUI` check is the one interactive confirm
  available to a tool; the deprecation question uses it and treats a missing UI
  as no answer.

## Do not reimplement

- The settings reader: one reader for map-valued keys, used by both new keys.
  Do not write a second JSON settings reader beside the repo gate's.
- The remote normaliser and origin reader: the host comes from
  `normalizeRemote`'s existing output.
- The dispatch identity: `delegationNodeId` already exists; do not build a
  second id format for the journal or the spend row.
- The prompt prefix: Pi and pi-subagents own the system prompt tail (the agent
  name tag, the date line, the cwd, the child boundary). This effort owns only
  the task text and the block library it composes from.
- The toolbelt's existing split and retry helpers: the ladder replaces their
  call sites; no second copy of the split logic.
- The tree's state derivation and frontier computation (`src/core/loop-state.ts`,
  `src/core/graph.ts`, `tw_frontier`): the `/wayfinder` command calls them.
- The writers: every write to `docs/tasks/` goes through the existing named
  writers; the command calls them in process.
- The `pr` skill: the body writer follows the skill; the skill's prose is not
  copied into code.
- The model-overrides machinery of pi-subagents: the workflow only passes a
  `model` on its own requests; it does not touch the peer's resolution order.

## Seams and their contracts

- **Settings seam.** `readSettingsMap(cwd, key, deps = {})` in
  `src/core/repo-gate.ts` returns `{ entries: { name, value: unknown }[],
  diagnostics: string[] }` for a map-valued key under `taskWorkflow` (`key` is
  the bare name; a `taskWorkflow.<key>` prefix reads the same). The return
  shape is also exported as the interfaces `SettingsMapEntry` and
  `SettingsMap`. Callers know nothing of files. Entries come back in merge
  order: the project file's entries in the project file's key order, then the
  entries only the global file names in the global file's key order; a name
  both files name appears once, at the project's position, with the project's
  value. Project settings beat global settings with no guard, and a malformed
  project entry is diagnosed and skipped while still shadowing the global
  entry of the same name. A block that is not an object, `null` included, is
  diagnosed as not an object and reads as absent, reading
  `taskWorkflow.<key> is not an object in <scope> settings, ignoring` (the
  sibling block readers end theirs `using defaults`; a map-valued key has no
  default to fall back on), and the entry diagnostics reuse
  `UNKNOWN_VALUE_MARKER`. "Integer-like" means a canonical array index (`0` to
  `4294967294`), which `JSON.parse` reorders; `01`, `-1`, and `1.5` are
  ordinary names. Entry values stay raw (`unknown`): a string, `null`, or a
  plain entry object; any other value is malformed, diagnosed and skipped. The
  loop's `taskWorkflow.loop` block, including the nested ladder settings, reads
  through `readLoopSettings` and `readLadderSettings` in the same module with
  `pickSetting`.
- **Command runner seams.** One seam serves both the chain's gate and the
  close-out CI gate: `CommandRun = (command: string, timeoutMs: number) =>
  Promise<CommandOutcome>` with `CommandOutcome` (`{ code, output, durationMs,
  outputFile? }`; stderr merged into `output`), defined in the command-gate
  module and re-exported from `src/loop/closeout.ts`, whose older cwd-arg
  `CommandRun` and `{ code, stdout, stderr }` `CommandOutcome` are gone.
  `TicketChainDeps.runCommand` and `DriveDeps.runCommand` take it, the chain's
  runner defaulting to `DriveDeps.run`, and `src/loop/command.ts` builds it as
  the exported `shellRunner(exec, findRoot(ctx.cwd))` so the directory is closed
  over rather than passed per call. A process the exec seam killed on its
  timeout is reported as exit code 124 with a timeout note in `output`: the
  exec seam resolves a signal-killed process with exit code zero, so the
  original code would have read as a pass. A chain run with no runner seam
  stops at the gate as `failed`. A long command output is written by the gate,
  not the runner, to
  `gateOutputFilePath`'s
  `tmpdir()/task-workflow-gate/<effort>/<ticket>/<name>.log` (1200-character
  inline limit, 12 kept lines, 800-character head); a runner that reports its
  own `outputFile` has that path used instead. The file lives in the OS temp
  directory, not under the effort's `.work/`, so it is not archived with the
  effort. That write is best-effort: a temp directory the gate cannot create or
  write leaves a long output with its head lines inline and no `outputFile`
  rather than throwing out of the gate, so `runCommandGate` keeps its
  never-throws contract and no attempt is left without its rung end row. The provider landing tool is called from the main-thread
  finalize-effort phase rather than from the chain, so it runs `gh` through the
  tool context's argv seam instead: `ToolContext.exec` (`ToolExec`,
  `ToolExecResult` in `src/tools/support.ts`, `ProviderCommandRun` in
  `src/loop/provider.ts`), wired to `pi.exec` in `src/pi.ts` (only when
  `typeof pi.exec === "function"`) and paralleling `ToolContext.git`. The two
  seam types do not match: `ToolExec` takes an options bag (`(command, args,
  options?: { cwd?: string })`) while `ProviderCommandRun` takes `cwd`
  positionally, so the `tw_land_effort` handler in `src/tools/release.ts`
  carries a small adapter closure between them. Nothing shells out directly,
  and a missing exec seam ends at the printed instruction.
- **Gate record.** `GateRecord` is `{ commands: [{ name, ok, exitCode, output?,
  outputFile? }], line }`, produced by the gate step and carried on
  `ChainResult.gate`. `gateBrief(record, warnings?)` renders it for a brief and
  `gateDetailLines(record)` the per-command details; the brief composers render
  `line` first and the details after it, in the task layer, through
  `StepPointers.gate`. The tdd composer already carries it; ticket 5 renders the
  same `gateBrief` into the verify, deviation and land briefs from
  `chain.gate` through `StepPointers.gate` (the `gate` pointer is allowlisted
  by each composer), and into the advisory review and effort review briefs
  through the additive optional `EffortPassInput.gate` and `ReviewLoopInput.gate`
  fields, with `advisoryReviewRequest` and `effortReviewRequest` allowlisting
  the `gate` pointer. `drive.ts` renders the last ticket chain's
  `ChainResult.gate` once through its private `effortGateBrief` and hands the
  same string to both the end-of-effort pass and the review loop, so the effort
  reviewers see one ticket's gate record rather than a roll-up across the
  effort; it unions `chain.gate_warnings` and `chain.gate_diagnostics` into the
  warnings argument, matching the chain's `gateWarningsList()`. The record is
  absent (`chain.gate` undefined) on an attempt whose budget was spent before
  the gate ran, which climbs the ladder as a `command-gate` failure, and an
  absent `gate` field renders no pointer. A climb carries the attempt's gate
  record, so a failing gate's record survives a later implementation failure
  and reaches the diagnostic request's `gate` pointer; the ladder's escalation
  carries the last attempt's record. `readCommandConfig` answers `{
  entries, warnings, diagnostics }`, whose warnings and diagnostics ride
  `ChainResult.gate_warnings` and `gate_diagnostics`; a string entry is the
  command line and an object entry is `{ command, timeout? }` with the timeout
  in seconds.
- **Dispatch request.** `DelegateRequest` and `DispatchableRequest` gain
  `model?: string` and `skill?: string | string[]`; `dispatchStep` forwards both
  to `delegate`. The response's `model`, `runId` and `usage` are read for the
  journal row. Absent values are omitted from the forwarded request, not sent
  as null. `DelegationResult` carries `meta` (`DelegationMeta`:
  `{ requestId, runId?, model?, usage? }`, the counters typed by
  `DelegationUsage`) on both branches, and `DelegateDeps` gains
  `modelsStorePath` for the price lookup and `settingsDeps` for the per-role
  model map. `ToolContext.events` (`DelegationEventBus` in
  `src/tools/support.ts`, wired from `pi.events` in `src/pi.ts`) is the
  main-thread tool's path to that contract: the landing tool dispatches the
  pull-request body writer over it, and a session without it falls back to the
  short body.
- **Journal seam.** `src/loop/journal.ts` owns it: `appendJournalRow(effort,
  row, root?)` appends one line (prepending a newline when the file does not end
  in one), `readJournal(effort, root?)` parses it, skipping any line that does
  not parse or carries no known `kind` (a truncated final line included),
  `dispatchRow(input)` builds a `dispatch` row, and `journalPath(root, effort)`
  answers the file, which is the live effort's `.work/journal.jsonl` and the
  archived effort's when the live directory is gone. `unfinishedTicket(effort,
  root?)` and `startingRung(effort, ticket, root?)` derive the resume state.
  The trailing `root` is a test seam defaulting to the process directory. A
  missing file is an empty journal, never an error. `unfinishedTicket` answers
  the last rung row's ticket only while that row is an unterminated `start`
  row, and `startingRung` answers that row's rung while it is unterminated and
  the next rung once it is an `end` row whose outcome advanced the ladder (a
  climbing `failed`, a diagnostic `redeploy` or a diagnostic `escalated`); an
  end row for a non-climbing stop restarts the same rung. Ticket 10 consumes
  `unfinishedTicket` and `startingRung`; the ladder's `writeRungStart` and
  `writeRungEnd` in
  `src/loop/ladder.ts` write the `rung` rows through `appendJournalRow` and
  catch a write failure so a local record never breaks an attempt.
  `ladderAttempts` pairs one ticket's rung rows by rung and keeps a `start` row
  with no `end` row as a `running` attempt, so a resumed rung's aborted `start`
  reads back as `running` beside its restart: the chain's diagnostic pointer
  filters `running` attempts out of the evidence, while `escalationSummary`
  carries them and `report.ts`'s `escalationLines` renders them.
- **Live-line seam.** The totals live beside the journal as `spendTotals(effort,
  root?)`, returning `SpendTotals` (`{ effortCost, ticketCost, currentTicket }`):
  seeded once from the journal on first read, then updated by every
  `appendJournalRow` of a `dispatch` row, with no timer and no redraw, and
  `resetSpendTotals()` clears them for a fresh session (called in `src/pi.ts`'s
  session-start handler). Ticket 8's spend segment is
  `spendSegment(totals: SpendTotals): LiveSegment | null` in
  `src/core/status-line.ts`, re-exported from `src/live-line.ts`, with
  `LiveSegment` (`{ text, priority }`) and `SPEND_SEGMENT_PRIORITY` (15): it
  renders `$<effort> effort` and, when a ticket is named,
  ` · $<ticket> ticket`, two decimals with four then six below one cent, and it
  answers `null` when the effort total is zero and no ticket is named, so a
  journal whose rows are only zero-cost still draws a `$0.00` segment.
  `LiveLineInput` gains `spend?: string | null` and `LiveSegmentSources` gains
  `spend?: () => string | LiveSegment | null`, defaulting to
  `spendSegment(spendTotals(state.effort, root))` at draw time and skipped when
  the state names no effort, so the text is computed at the next scheduled
  refresh rather than scheduled by the journal append. The priority rides the
  segment but nothing compares it: `composeLiveLine` takes the pre-rendered
  text and places it after the derived facts and before the children and the
  note, and `readSegment` unwraps a `LiveSegment` to its `text`.
- **Prompt builder seam.** `src/loop/prompt-layers.ts` is the block library:
  `effortBlock(effort)`, `phaseRoleBlock({ phase, role, instruction? })` and
  `taskBlock(pointers)`, each returning `{ id, text }`, plus `composePrompt`,
  `subagentPrompt`, `PHASE_INSTRUCTIONS`, `phaseInstruction`, the shared
  `EFFORT_STABLE_POINTERS` set and `renderPointer`, and the types
  `PromptBlock`, `TaskPointer`, `PhaseRoleInput` and `SubagentPromptInput`. The
  block ids are `effort:<slug>`, `phase:<phase>:<role>` and `task`, so the
  effort block's id is per effort rather than one shared id. `subagentPrompt`
  is stateless and always emits all three layers. `PHASE_INSTRUCTIONS` holds
  `implement-ticket`, `finalize-effort` and `wayfinder`, and `phaseInstruction`
  answers `""` for any other phase, so a caller passes a phase's instruction
  through `phaseRoleBlock`'s explicit `instruction`. The `wayfinder` entry is
  the byte-stable phase instruction the background children's `subagentPrompt`
  fallback renders; the main-thread command always passes its resource file as
  `instructionFile`, which wins over the fallback. A block's `role` is a display
  label, not an agent preset name: the loop's own composers pass the fifteen
  role labels contract 2 names (`implementer`, `verifier`, and the thirteen
  others), and the `/wayfinder` command passes the task subtype instead
  (`research` and `prototype` for the background children, `grilling`, `manual`
  and `reconcile` for the main-thread injections). Nothing reads a role label
  back, but the block id embeds it, so a distinct subtype is a distinct
  sent-block id: the main-thread builder re-emits the wayfinder phase block per
  subtype, which is what lets the reconcile injection carry its own resource
  file. Both builders read the library; the main-thread builder orders its own
  pointers through `taskBlock` (the ordered pointer list is built by
  `composeTask`, private to `src/loop/steps.ts`) and keeps a per-session set of
  the block ids it has already sent. The main-thread side lives in
  `src/loop/main-thread-prompt.ts`: `createMainThreadPromptBuilder()` answers a
  `MainThreadPromptBuilder` (`compose`, `sentBlocks`, `reset`), with
  `injectEffort(text, values)` and `loadInstructionFile(path, values)` for the
  instruction files. `compose` takes `{ effort, phase, role, instruction?,
  instructionFile?, ticket?, pointers? }`, `instructionFile` winning over
  `instruction`, and records only the two stable layer ids as sent, so the task
  block is always re-emitted. The injected placeholders are `<effort>` and
  `<effort-slug>` (the effort slug) and `<task-slug>` (the task slug), literal
  replacements, each left as written when its value is absent. Its stable-key
  set and pointer renderer are the shared block library's
  (`EFFORT_STABLE_POINTERS` and `renderPointer`), the same ones
  `src/loop/steps.ts` uses.
- **Phase tool disclosure.** The phase toolsets and `HAND_BACK_CLOSE_TOOLS`
  live in `src/disclosure.ts`, which `src/tools/gates.ts` reads. A new tool is
  disclosed by the phase that needs it: the landing tool by finalize-effort
  (and it stays out of the always-declared set), and `HAND_BACK_CLOSE_TOOLS`
  also names `tw_land_effort` so the loop's hand-back grants it; the wayfinder
  word by nothing (the command opens the existing wayfinder phase). The
  opener stays a closure inside `gateTools`, which remains `src/tools/gates.ts`'s
  only export: the `/wayfinder` command opens the phase by calling
  `gateTools(gated).tw_open` in process with the repository's gate state, and
  treats a refusal whose reason is
  `duplicateReason("wayfinder")` from `src/disclosure.ts` as success.
- **Command registration.** `/wayfinder` registers through the same
  `pi.registerCommand` path as `/effort-loop`, immediately after
  `registerLoopCommand(pi)` in `src/pi.ts`, and takes an effort slug plus an
  optional argument string. `registerWayfinderCommand(pi)` builds one
  `MainThreadPromptBuilder` per registration (one per session, so the
  sent-block set is the session's) and wires the session seams the handler
  takes: `pi.exec` adapted to the `GitRun` shape with a non-zero exit throwing,
  as the loop's adapter does, `pi.events`, `pi.sendMessage`,
  `pi.getActiveTools` and `pi.setActiveTools`, `ctx.waitForIdle`,
  `pi.on("agent_end", ...)` for `nextAgentEnd`, `ctx.ui.notify`, and
  `ctx.hasUI === true` as `live`. `WayfinderCommandApi` is `registerCommand`
  plus the optional `events`, `exec`, `getActiveTools`, `setActiveTools`,
  `sendMessage` and `on` picks, and `WayfinderCommandDeps` carries those
  session seams plus the additive option fields `resourcesDir`, `builder`,
  `settingsDeps`, `childTimeoutMs`, `foregroundTimeoutMs` and `gated`.
  `registerWayfinderCommand(pi, options?)` takes the repository's gate state
  as `{ gated }`, which `src/pi.ts` passes as `gate.active`; the registration
  passes none of
  `resourcesDir`, `builder` or `settingsDeps`, so a child's model resolves
  through `roleModelFor(deps.cwd, "worker", {})` over the default settings
  paths, which is the `taskWorkflow.models.worker` lookup contract 6 names. The
  handler's returned `WayfinderResult` is awaited and discarded, as
  `/effort-loop` does.
- **Stop feedback seam.** `src/loop/stop-feedback.ts` exports
  `stopFeedbackRow(report)` returning `{ kind, data }`, `recordStopFeedback(bus,
  report)` returning whether it emitted, and the two supporting types
  `StopFeedbackData` and `StopFeedbackRow`. Every report with `ok === false`
  records exactly one workflow-feedback row before the stop hand-off:
  `recordStopFeedback` emits `pi-telemetry:submit-feedback` with
  `{ source: "workflow", kind, data }` on the command's events bus
  (`DelegationEventBus`); it returns false for an absent bus or a report whose
  `ok` is true, catches a bus whose emit throws, and never throws. The kind is
  `"expected"` for an operator stop and `"bad"` otherwise. The data is one JSON
  object: `event: "effort-loop-stop"`, `effort`, `state`, `eligible`, `stopped`,
  `refusal`, `chain` (the chain's `ticket`, `step`, `outcome`, `reason`, or
  null), `closeout` (the last close-out's `ticket`, `step`, `outcome`, `reason`,
  or null), `effortPass` (`step`, `outcome`, `reason`, or null), `reviewLoop`
  (the last review round's `outcome`, `reason`, or null), and `worked`.
- **Warning seam.** `src/warning.ts` exports `warn(deps, message, options?)`
  (async), `WARNING_MESSAGE` (`"task-workflow.warning"`), `NotifyLevel`,
  `WarningMessage`, `WarningMessageOptions`, `WarningDeps` and
  `WarningOptions`. `warn` notifies the operator first at warning level and,
  when `deps.live === true` and a `sendMessage` seam is present, then sends a
  display message with `{ triggerTurn: true }`; `options.customType` and
  `options.content` override the message's type and text. The stop hand-off
  passes `EFFORT_LOOP_STOP_MESSAGE` (`"task-workflow.effort-loop-stop"`) and
  `STOP_HAND_OFF_INSTRUCTION`, both from `src/loop/handback.ts` and re-exported
  from `src/loop/command.ts`. `ToolContext.sendMessage`, wired to
  `pi.sendMessage` in `src/pi.ts`, and `HandBackDeps.notify` are the seams it
  reads; `HandBackMessage` extends the warning module's `WarningMessage` with
  the entry's optional `details`, `HandBackMessageOptions` is the warning
  module's `WarningMessageOptions`, and `command.ts` imports the warning
  module's `NotifyLevel` rather than declaring its own. The `/wayfinder`
  command's warning-level refusal paths
  (missing effort, unresolved effort, archived effort, no map, missing message
  seam, failed phase open) route through `warn` using `WayfinderCommandDeps`'
  `live`, `notify` and `sendMessage`; its no-op and pass-summary notifications
  stay info-level. Info-level notifications and the spawn-guard pass-through
  diagnostics stay plain notifications.
- **Loop progress seam.** `src/loop/progress.ts` exports `LoopProgress`
  (`(event: LoopProgressEvent) => void`), `LoopProgressEvent`, the additive
  `LoopProgressKind` union, `LOOP_PROGRESS_PREFIX` (`"effort-loop:"`) and
  `progressLine(event)`. `LoopProgressEvent` carries `kind` (`"effort-start"`,
  `"ticket-start"`, `"step"`, `"ticket-closed"`, `"level-reconciled"`,
  `"effort-pass"` or `"review"`), `effort`, and optional `ticket`, `step` and
  `detail`; `progressLine(event)` renders one line starting with `effort-loop:`
  that names the effort and, where the event has them, the ticket, the step and
  the detail. `DriveDeps.progress` and `TicketChainDeps.progress` are the
  optional seams. `driveEffort` emits `effort-start`, `ticket-start`,
  `ticket-closed`, `level-reconciled`, `effort-pass` and `review`;
  `runTicketChain` emits `step` when its step position changes (branch, gate,
  state, planning-work, uncertainty, tdd, command-gate, verify, deviation,
  land, diagnostic, split). `src/loop/command.ts` wires `progress` to the
  resolved notify seam (`deps.notify ?? ctx.ui.notify`) as
  `notify(progressLine(event), "info")`, only when the session exposes a notify
  and the caller supplied no `progress` of its own; an absent seam emits
  nothing, and progress is info-level notification only, sending no
  triggered-turn message and never routing through `warn`.

## Per-ticket contracts

1. **Shared settings map reader and delegation passthrough.** Exports
   `readSettingsMap(cwd, key, deps)` in `src/core/repo-gate.ts` returning
   `{ entries: { name, value: unknown }[], diagnostics: string[] }`, with that
   shape also named by the exported interfaces `SettingsMapEntry` and
   `SettingsMap`, and `model?` and `skill?` (`string | string[]`) on both
   `DelegateRequest` and `DispatchableRequest`, forwarded by `delegate` and
   `dispatchStep`. Later tickets assume both exist and assume the reader keeps
   file key order with project entries ahead of global-only entries, a
   malformed project entry shadowing the global entry of the same name, and a
   non-object block (a `null` block included) diagnosed as absent.
2. **Three-layer prompt layout.** Exports `src/loop/prompt-layers.ts` with
   `effortBlock`, `phaseRoleBlock`, `taskBlock`, `composePrompt`,
   `subagentPrompt`, `PHASE_INSTRUCTIONS`, `phaseInstruction` and the types
   `PromptBlock`, `TaskPointer`, `PhaseRoleInput` and `SubagentPromptInput`, so
   every step composer renders through the builder. The block ids are
   `effort:<slug>`, `phase:<phase>:<role>` and `task`, and the effort block is
   per effort. Later tickets add values to the task block, except that ticket 14
   adds the `wayfinder` phase instruction the background children's
   `subagentPrompt` fallback renders. Three things a later ticket builds
   against: the ordered pointer list is built by `composeTask` in
   `src/loop/steps.ts`, which is private to that module, so the main-thread
   builder orders its own pointers through `taskBlock`; `PHASE_INSTRUCTIONS`
   holds `implement-ticket`, `finalize-effort` and `wayfinder` only, and
   `phaseInstruction` answers `""` for any other phase, with `phaseRoleBlock`'s
   explicit `instruction` the way a caller supplies one; and a block's `role`
   is one of fifteen display labels (`implementer`, `verifier`, and the rest),
   not an agent preset name.
3. **Reconcile resource extraction.** Produces
   `skills/engineering/wayfinder/resources/reconcile.md`, headed `# Wayfinder
   Planning Resource, Reconcile`, holding the reconcile text moved into it
   verbatim, and the skill sentence naming `/wayfinder`; the skill's reconcile
   section is a summary plus a relative link to the resource. Ticket 14 reads
   that file by name; the wayfinder docs page prose stays ticket 16's.
4. **Command gate.** Shipped as `src/loop/command-gate.ts`:
   `readCommandConfig(cwd, deps)` answering `{ entries, warnings, diagnostics }`
   (a string entry is the command line, an object entry is `{ command,
   timeout? }` with the timeout in seconds, `null` runs nothing and silences the
   name's warning, anything else is diagnosed and skipped), `runCommandGate`
   over the `CommandRun` seam, the `GateRecord` with `gateBrief` and
   `gateDetailLines`, `gateOutputFilePath` (the long-output file under
   `tmpdir()/task-workflow-gate/<effort>/<ticket>/<name>.log`, not under
   `.work/`), and the absent-config stop with `absentCommandConfigReason` and
   `recommendedCommands`. The chain's remaining budget is a single mutable value
   for the whole attempt, spent down around each tdd dispatch, each command run
   and each later dispatch, so verify, the deviation report and the land step
   each receive what is left of the rung's budget as their timeout.
   `ChainResult` carries `gate`,
   `gate_warnings`, `gate_diagnostics` and `recommended_commands`, and a
   missing `runCommand` seam stops the chain at the gate as `failed`. The
   stop fires on zero runnable entries, so an all-`null` config stops the chain
   while the close-out CI gate falls back to its heuristic. The report's
   `command config` chain line renders `recommended_commands` when the stop
   carries them and falls back to `chain.reason` when it does not, so the
   recommended list has a reader in production. A budget already spent before
   the gate runs climbs the ladder as a `command-gate` failure and carries no
   `gate` record, and a budget spent before verify, the deviation report or the
   land step climbs at that step. Ticket 5 consumes the record and renders
   `gateBrief` from `chain.gate`; ticket 9 replaces the retry path.
5. **Gate record to reviewing agents.** Shipped as `gateBrief(record,
   warnings?)` and `gateDetailLines(record)` in `src/loop/command-gate.ts`, and
   the tdd composer already carries it through `StepPointers.gate`. Ticket 5
   wires the same rendering into the verify, deviation and land briefs from the
   chain's `gateRecord` through `StepPointers.gate`, passing
   `gateBrief(gateRecord, gateWarningsList())`, and adds the additive optional
   `gate?: string` field to `EffortPassInput` in `src/loop/effort-pass.ts` and
   `ReviewLoopInput` in `src/loop/review-loop.ts` for the effort reviewers;
   `verifyRequest`, `deviationRequest`, `landRequest`, `advisoryReviewRequest`
   and `effortReviewRequest` allowlist the `gate` pointer in their task layer.
   `drive.ts` renders the last ticket chain's `ChainResult.gate` once through a
   private `effortGateBrief` and hands the same string to both the
   end-of-effort pass and the review loop, so the effort reviewers see the last
   ticket's gate record rather than a roll-up across the effort; `effortGateBrief`
   unions `chain.gate_warnings` and `chain.gate_diagnostics` as the warnings
   argument, matching the chain's `gateWarningsList()`. An absent gate renders
   no pointer, there is no second rendering, and no gate value sits outside the
   task layer.
6. **Per-role model map.** Exports `roleModelFor(cwd, role, deps)` and
   `MODELS_SETTINGS_KEY` (`"models"`) from `src/loop/delegation.ts`, applied by
   `dispatchStep` to the composed request's agent name; an explicit composed
   `model` wins over the map, and a non-string entry (`null`, a blank string, an
   entry object) resolves as no entry with the shared reader's diagnostics
   dropped. `settingsDeps` on `DelegateDeps`, `EffortPassDeps` and
   `LevelReconcileDeps` is the settings seam, threaded from the drive. The loop
   dispatches fifteen agents, all keyed by agent preset name; ticket 12's
   `loop-pr-writer` and the ladder's `loop-diagnostic` and `loop-split` resolve
   through `roleModelFor` by agent name. The `/wayfinder` background children
   go through `dispatchStep` as pi-subagents' `worker` agent (there is no
   wayfinder preset), so `taskWorkflow.models.worker` sets their model through
   the same lookup.
7. **Run journal and spend rows.** Shipped as `src/loop/journal.ts`:
   `appendJournalRow(effort, row, root?)`, `readJournal(effort, root?)`,
   `dispatchRow(input)`, `journalPath(root, effort)`, `unfinishedTicket(effort,
   root?)`, `startingRung(effort, ticket, root?)`, `spendTotals(effort, root?)`
   and `resetSpendTotals()`, with the `DispatchRow` (`kind: "dispatch"` plus the
   settled eighteen fields), `RungRow`, `NoteRow`, `SpendTotals` (`{ effortCost,
   ticketCost, currentTicket }`), `JournalUsage` and `ModelPricing` types. A
   `RungRow` has `kind: "rung"`, `event: "start"` or `"end"`, `ticket` and
   `rung`; a start row carries optional `budgetMs`, and an end row carries
   `outcome` with optional `reason`, `step`, `detail`, `created`, `proposal`
   and `nextBudgetMs`, which a resumed redeploy rung reads for its budget. The
   ladder writes rows through `writeRungStart` and `writeRungEnd` in
   `src/loop/ladder.ts`, which call `appendJournalRow` and swallow a write
   failure. The row is written by `dispatchStep` after `delegate` settles, so a
   failed or timed-out dispatch still gets one with zero tokens, `cost: 0` and
   `priced: false`; `provider` and `model` are split from the response's `model`
   at the first `/`; the journal appends to the archived effort's `.work/` when
   the live effort directory is gone. Tickets 8 and 10 consume it: 8 renders the
   live line's segment from `spendTotals`, which the append updates and the
   first read seeds from the journal, and 10 uses `unfinishedTicket` and
   `startingRung`.
8. **Live-line spend segment.** Exports the spend segment source over
   `SpendTotals` from `src/loop/journal.ts`, the in-memory totals the journal
   append updates, with `resetSpendTotals()` as the fresh-session seam.
9. **Escalation ladder.** Shipped as `src/loop/ladder.ts`: exports `LadderState`
   and `ladderState`, `rungBudgetMs`, `clampRedeployPercent`, `redeployBudgetMs`,
   `writeRungStart`, `writeRungEnd`, `ticketRungRows`, `ladderAttempts`,
   `ladderHistoryText`, `lastFailureOf`, `escalationSummary`, `escalationMenu`,
   `ESCALATION_MENU_ITEMS`, the constants `FIRST_RUNG` (1), `SECOND_RUNG` (2),
   `DIAGNOSTIC_RUNG` (3), `REDEPLOY_RUNG` (4) and `LADDER_DEFAULTS`, and the
   types `LadderAttempt`, `RungStartInput`, `RungEndInput`,
   `EscalationMenuItem` and `EscalationSummary`. Rung 1 runs the size budget,
   rung 2 runs it at `rungTwoMultiplier`, rung 3 dispatches the diagnostic agent
   on the original budget, and a redeploy runs as rung 4 at `redeployBudgetMs`,
   clamped to `[redeployMinPercent, redeployMaxPercent]` of the original budget;
   `rungBudgetMs` answers the original budget for rung 1 and every rung past 2
   and the multiplier for rung 2. The ladder settings live at
   `taskWorkflow.loop.ladder.{rungTwoMultiplier, redeployMinPercent,
   redeployMaxPercent, sizeMinutes.{s,m,l,xl}}`, read by `readLadderSettings` and
   the `ladder` field on `LoopSettings` in `src/core/repo-gate.ts`, defaults 1.5,
   100, 150 and s 15 / m 30 / l 45 / xl 60 (`LADDER_SETTINGS_DEFAULTS` beside
   `LOOP_SETTINGS_DEFAULTS`); a non-object `ladder` or `sizeMinutes` block, a
   non-number, non-finite or non-positive value, and `redeployMinPercent >
   redeployMaxPercent` are each diagnosed and fall back to defaults (both
   percentages reset together in the last case), and the diagnostics ride
   `readLoopSettings`' diagnostics into the report's budget diagnostics. The
   chain wiring: `ticketBudgetMs(size, settings?)` takes the ladder settings the
   drive reads through `readLoopSettings(root, settingsDeps).ladder`,
   `ChainStepName` gains `"diagnostic"`, `ChainResult` gains `escalation?` (an
   `EscalationSummary` of `attempts`, `last_failure`, `proposal` and `menu`),
   `TicketChainInput.rung` is the starting rung (default 1) carried on every
   dispatch row, `StepPointers` gains `attempts`, `last_failure` and `proposal`,
   and `src/loop/steps.ts` exports `DIAGNOSTIC_FIELDS_SCHEMA`,
   `SPLIT_FIELDS_SCHEMA`, `diagnosticRequest` and `splitRequest`; the two
   presets `loop-diagnostic` and `loop-split` register in `LOOP_AGENTS`. The
   chain no longer exports `splitSeedsFor`, `acceptanceCriteriaOf` or
   `RETRY_TIMEOUT_FACTOR` (and drops the private `ticketBodyAt`);
   `escalationQuestion(ticket)` names redeploy, split and return to planning;
   `tw_split_ticket` is called only with the split agent's seeds. A diagnostic
   or split dispatch whose transport reason is `cancelled` returns a refused
   stop; any other failure (including `blocked`) settles into an escalation stop
   naming the failure; a diagnostic `redeploy` whose dispatch fails also
   escalates. The final hand-back is exported data plus report text:
   `ESCALATION_MENU_ITEMS` and `escalationMenu()` carry the three moves
   (redeploy, split, return to planning), `report.ts` renders `escalationLines`
   (attempt history, last failure output, diagnostic proposal and the menu) on
   an escalated chain and says the ticket stays in progress and the loop stops,
   and the chain's `question` names the three moves; no interactive menu exists.
   `JOURNAL_RESUME_NOTE` in `src/loop/report.ts` names
   `docs/tasks/<effort>/.work/journal.jsonl` as the absent-safe record that
   governs resume and says that clearing the ticket's rung rows starts the
   ticket again at rung 1 while its dispatch rows carry its spend record;
   `escalationLines`
   renders it under the menu, and `stopHandOff` appends it once when the report
   text does not already carry it, so `src/loop/handback.ts` reads the report
   module's note without special-casing an escalation stop. The ladder's exit is
   reachable: a resumed run that starts past rung 2 reads the ticket's last
   rung-3 end row, authorises rung 4 on that row's `redeploy` outcome (budget
   from its `nextBudgetMs`) or on its `escalated` outcome (the hand-back, at the
   clamped 100 percent base budget), and otherwise returns the `escalated` stop
   at step `diagnostic`, its `diagnosis` reading `the escalation ladder already
   ended`, writing no rung row and making no dispatch; a failed rung 4 ends `failed`, so
   `startingRung` answers 5 and the next run takes that ladder-ended path, which
   is what makes clearing the ticket's rung rows the route back to rung 1. The
   `redeploy` menu item's description says so and notes that the ticket's
   dispatch rows carry its spend record, and the implement-ticket skill, its
   docs page and `docs/workflow-settings.md` carry the same operator prose.
10. **Journal-driven resume.** Exports the resume decision (unfinished ticket,
    starting rung) used by the drive loop before its tree selection.
    `unfinishedTicket(effort, root?)` and `startingRung(effort, ticket, root?)`
    live in `src/loop/journal.ts`, and the drive's `journalResumeFor` asks them
    before the tree's selection and hands the rung to the chain through
    `TicketChainInput.rung`.
11. **Provider-aware landing.** Exports `src/loop/provider.ts`:
    `ProviderCommandRun`, `remoteHost`, `detectProvider`, `pushNamesCommand`,
    `pullRequestInstruction`, `ghPullRequestArgs`, `ghReady`,
    `openPullRequest`, `shortPullRequestBody`, `LandedTicket`,
    `LandEffortInput`, `LandEffortDeps`, `LandEffortResult` and `landEffort`,
    beside five additive exports: `GITHUB_HOST` (`"github.com"`), `ProviderId`
    (`"github"`), `CommandResult`, `PullRequestInput` and
    `OpenPullRequestResult`. `LandEffortResult` is a three-way union by `kind`
    (`"local"`, `"opened"`, `"instruction"`), and the tool wraps it in the
    envelope below. Exports the `tw_land_effort` tool, disclosed by the
    finalize-effort phase and named in `HAND_BACK_CLOSE_TOOLS`, and the
    `ToolContext.exec` argv seam (`ToolExec`, `ToolExecResult` in
    `src/tools/support.ts`) wired to `pi.exec` in `src/pi.ts`; the chain's
    `runCommand` seam is not used because the landing tool is called from the
    main-thread phase. The handler lives in `src/tools/release.ts`, takes
    `{ effort }` alone, adapts `ToolExec` (an options bag) to
    `ProviderCommandRun` (`cwd` positionally), and keeps `effortLandingContent`
    (the archived effort's map title, then the live one's, then the slug, with
    every directory under the effort's `tickets/` listed unfiltered by state)
    as the short-body fallback source. In `handoff`, the landing pushes the
    effort branch when the push policy is `always`, then opens a pull request
    when the origin host is exactly `github.com` and `gh` is installed and
    authenticated; every other case (an unrecognised host, a missing or
    unauthenticated `gh`, a failed call, an absent exec or git seam, a push
    policy that names no push command, or a failed push) ends at the printed
    instruction. The landing never merges or deletes the effort branch, and
    returns an additive structured envelope (`effort`, `mode`, `profile`,
    `branch`, `trunk`, `push`, `opened`, `url`, `provider`, `reason`,
    `instruction`, `merged: false`, `deleted: false`, `diagnostics`). A handoff
    profile that names no effort branch answers `branch: null` with
    `instruction: ""` and the sentence saying there is no branch to open from.
    The short pull-request body composer ships here; ticket 12 reuses it as the
    fallback, prepares `pr-body.md` through `preparePullRequestBody`, and
    passes it through `LandEffortInput.bodyFile`, which the landing already
    accepts and which wins over the inline `body` when present.
12. **Pull request body writer.** Exports the `loop-pr-writer` preset with its
    output schema (title, body, exported as `PR_WRITER_FIELDS_SCHEMA` and
    registered in `LOOP_AGENTS`), the request composer `prWriterRequest` (step
    `pr-body`, phase `finalize-effort`, role label `pull request writer`) with
    `skill: pr` and the `changesets` and `diff` task pointers, and in
    `src/loop/provider.ts` `preparePullRequestBody`, `prBodyPath`,
    `effortBaseDir`, `renderPullRequestBody`, `renderPullRequestTitle`,
    `PR_BODY_FILE_NAME`, `PR_TITLE_FILE_NAME`, `PR_DIFF_FILE_NAME`,
    `PR_WRITER_TIMEOUT_MS`, `PrWriterFields`, `PullRequestBodyDeps`,
    `PullRequestBodyInput`, `PullRequestBodyResult` and `PullRequestBodySource`;
    the heading-based `pullRequestTitleOf` is removed. `tw_land_effort` keeps
    `{ effort }` alone: the handler in `src/tools/release.ts` derives the path,
    dispatches the writer over `ToolContext.events` only when the landing will
    open a pull request (`handoff`, a named effort branch, a push command, a
    `github.com` origin, an authenticated `gh`), so `local` mode, an
    unrecognised host and a missing `gh` dispatch nothing and write no file.
    It reads `ghReady` once and hands that answer to `landEffort` through
    `LandEffortInput.ghNotReady` (`null` when ready, the reason otherwise), so
    one landing runs one readiness check and the writer decision and the
    landing's own gate read the same answer; an absent `ghNotReady` makes the
    landing read readiness itself. `preparePullRequestBody` never throws and
    answers `title`, `body`, `bodyFile` (`null` when no file is used), `source`
    (`"reused"`, `"written"` or `"fallback"`), `reason` and `nodeId`. The
    writer's request points at `pr-diff.patch` (the effort branch's diff against
    the trunk) and carries the changeset entries the close wrote. Under `.work/`,
    `pr-body.md` carries the body alone, rendered by
    `renderPullRequestBody(body)` as the trimmed body plus a trailing newline;
    `pr-title.txt` carries the title, rendered by `renderPullRequestTitle(title)`
    as the one-line title plus a trailing newline; `pr-diff.patch` carries the
    diff. The landing passes `--title` and `--body-file pr-body.md` to `gh pr
    create`, so the posted body does not repeat the title heading, and a rerun
    reuses the written body and title with no dispatch (a missing or empty
    `pr-title.txt` falls back to `fallbackTitle`); an empty or whitespace-only
    `pr-body.md`, or a writer body that trims to empty, is not a body and falls
    back to the short body instead. The directory is
    `effortBaseDir`'s answer: the archived effort's when it exists, else the live
    `docs/tasks/<effort>`. The writer dispatch defaults to
    `PR_WRITER_TIMEOUT_MS` (15 minutes), overridable through `timeoutMs`, because
    the main-thread landing has no wall-clock budget to hand the dispatch. The
    short-body fallback is the composer from ticket 11, not a second one, used
    when the dispatch fails, the writer returns an empty body, the events seam
    is absent, or the file cannot be read (or is empty) or written.
13. **Context-aware main-thread prompt builder.** Shipped as
    `src/loop/main-thread-prompt.ts`, exporting `createMainThreadPromptBuilder()`
    (a `MainThreadPromptBuilder`: `compose`, `sentBlocks`, `reset`),
    `injectEffort(text, values)`, `loadInstructionFile(path, values)` and the
    types `MainThreadPromptInput`, `MainThreadPointers`,
    `MainThreadPointerValue`, `InstructionValues`. It reads the landed block
    library's `effortBlock`, `phaseRoleBlock`, `taskBlock` and `composePrompt`,
    orders its own task pointers `effort:` first, then the effort-stable keys
    (`architecture`, `effort_branch`, `map`, `merge_flag`, `spec`,
    `testing_guide`, sorted), then `ticket:`, then the volatile ones, ignores an
    `effort` or `ticket` key handed in the pointer bag, and records only the two
    stable layer ids in its per-session sent-block set so the task block is
    always re-emitted. `instructionFile` wins over `instruction` and substitutes
    three tokens, `<effort>` and `<effort-slug>` (the effort slug) and
    `<task-slug>` (the task slug), each left as written when its value is
    absent. Its stable-key set and pointer renderer are the shared block
    library's (`EFFORT_STABLE_POINTERS` and `renderPointer`), the same ones
    `src/loop/steps.ts` uses. Ticket 14 composes every
    injection through it with one builder per session, passing the resource file
    as `instructionFile` and the task slug as `ticket`.
14. **The `/wayfinder` command.** Shipped as `src/loop/wayfinder-command.ts`,
    beside the `/effort-loop` precedent `src/loop/command.ts`. Exports
    `registerWayfinderCommand(pi)`, `createWayfinderCommandHandler(deps)`,
    `parseWayfinderArgs`, `wayfinderResourcePath`, `wayfinderChildRequest`, the
    constants `WAYFINDER_COMMAND` (`"wayfinder"`), `WAYFINDER_MESSAGE`
    (`"task-workflow.wayfinder"`), `WAYFINDER_PHASE` (`"wayfinder"`),
    `WAYFINDER_USAGE` (`"/wayfinder <effort> [argument]"`),
    `WAYFINDER_DECISIONS_SECTION` (`"Decisions so far"`),
    `WAYFINDER_CHILD_TIMEOUT_MS` (30 minutes), `WAYFINDER_CHILD_AGENT`
    (`"worker"`), `WAYFINDER_CHILD_FIELDS_SCHEMA` (`{ notes, map_statement }`)
    and the types `WayfinderCommandDeps`, `WayfinderHandler`, `WayfinderResult`,
    `WayfinderMessage`, `WayfinderMessageOptions`, `WayfinderNotifyLevel`,
    `WayfinderOutcome`, `WayfinderFailure`, `WayfinderChildFields`,
    `WayfinderChildInput`, `WayfinderChildSubtype`, `WayfinderResourceName` and
    `WayfinderCommandApi`. `registerWayfinderCommand` registers in `src/pi.ts`
    beside `/effort-loop` and builds its session seams (active tools, events,
    exec-to-git adapter, sendMessage, waitForIdle, agent_end, ui.notify,
    hasUI). The handler is one-pass and one invocation: it parses
    `<effort> [argument]`; refuses on a missing effort, an unresolved effort, an
    archived effort, an effort with no map, a missing message seam and a failed
    phase open; computes the ready frontier; dispatches every ready research
    and prototype task as a parallel background child through `dispatchStep`
    with agent `worker`, the task subtype as `skill` (`research` or
    `prototype`), a 30-minute default timeout and no `effort` field (so no
    journal row), composing through the layered builder with the `wayfinder`
    phase instruction; runs at most one ready grilling (else manual) foreground
    task on the main thread through `sendMessage` and `waitForIdle`, and in a
    live session keeps waiting on `agent_end` turns through `nextAgentEnd` until
    the foreground task, grilling or manual alike, is done or blocked or the
    foreground wait limit (`foregroundTimeoutMs`, 30 minutes by default) passes,
    after which the pass reconciles with the task still unsettled; waits for every background child;
    applies each child result in process in the order notes
    (`tw_write_task_note`), the `Decisions so far` map line
    (`tw_write_section`), then `tw_mark_done`; then always injects the reconcile
    resource with the argument, context, worked and failed pointers and ends the
    invocation. A map with no open tasks, `ready_for_spec: true` and no argument
    is a no-op naming the usage; any argument feeds the reconcile path as the
    operator's input. The pass path notifies its one-line `result.text` summary
    at info level. State lives in memory only; no journal and no `.work/`
    directory is created, and the handler keeps its own node-id namespace
    (`resetDelegationNodeIds("wayfinder")` at entry and `ownerRunId:
    "wayfinder"` on every child dispatch), so an invocation overlapping an
    in-flight `/effort-loop` run neither clears the loop's attempt counters nor
    reuses its ids. A `tw_open` made in process by this command carries no
    ui or hasUI; because the command is already the normal route, ticket 15
    skips the deprecation question, writes no feedback row and consumes no
    session answer for a command-originated open.
15. **Deprecation acknowledgement.** Shipped as `src/tools/deprecation.ts`:
    exports `DEPRECATION_ROUTES` (`wayfinder` to `/wayfinder`, and
    `implement-ticket` and `finalize-effort` to `/effort-loop`),
    `deprecationCommandFor(skill)`, `deprecationQuestion(skill)` (returning
    `DeprecationQuestion` `{ skill, command, title, message }` or null),
    `DeprecationOutcome` (`"continued" | "refused" | "unanswered"`),
    `DeprecationFeedbackRow`, `deprecationFeedbackRow(skill, outcome)`,
    the in-memory answer store behind `deprecationAnswerFor(skill)`,
    `rememberDeprecationAnswer(skill, outcome)`, `answeredDeprecationSkills()`
    and `resetDeprecationAnswers()`. The question title is `Continue on the
    <skill> skill route?` and its message names the skill as deprecated, the
    command as the normal route and asks whether to continue on the skill route
    anyway. `src/tools/gates.ts` keeps `gateTools` as its only export and adds
    three private helpers (`deprecationGate`, `recordDeprecationOutcome` and
    `deprecationRefusal`) and the `deprecationGate` call in the `tw_open`
    handler; `tw_open` asks the question
    after the gated-restriction check, `validateOpenArgs`, the duplicate and
    conflict checks, the tree precondition and the branch gate, before toolset
    disclosure, so an open those earlier checks refuse asks nothing, records
    nothing and consumes no session answer. Yes opens and records `continued`;
    no refuses with a `GateRefusal` whose `legal_next` is `[question.command]`
    and records `refused`; a session with no UI, no `hasUI`, or a `confirm` that
    returns nothing opens and records `unanswered`; a remembered refusal refuses
    subsequent opens of that skill in the same session without re-asking or a
    second row, and a remembered `continued` or `unanswered` opens without
    re-asking, so one row is written per skill per session rather than per open
    attempt. The feedback row uses kind `"friction"` with data
    `{ event: "deprecation-acknowledgement", skill, command, outcome }` through
    `sendWorkflowFeedback` (source `"workflow"`), best effort: the outcome is
    remembered even when the session exposes no `executeTool` seam, and no row
    is written then, while every session where the feedback route is reachable
    records exactly one row. `src/pi.ts`'s session-start handler calls
    `resetDeprecationAnswers()` beside `resetSpendTotals()` and
    `resetStatusDiagnosticMemory()`, so a fresh session asks again. A
    command-originated open is detected by the in-process context having no
    `hasUI`, no `confirm` and no `executeTool`: it skips the question, writes no
    feedback row and consumes no session answer, so `/wayfinder` invocations
    write no deprecation row and a later skill-route open still asks.
16. **Documentation sync.** Updates the wayfinder docs page, the settings
    documentation for the two new keys and the ladder settings (nested at
    `taskWorkflow.loop.ladder.*`, beside the ticket budget, with the per-role
    model map naming all fifteen loop agents), and the affected skill prose; no
    code export. The implement-ticket skill and its docs page also name the
    escalation ladder as the failure route for tickets the `/effort-loop`
    command works, and mark the failure toolbelt the skill describes as the
    deprecated skill route's.
17. **The loop creates a missing effort branch.** Exports
    `effortBranchFor(root, effort, settingsDeps, ticket?)` and
    `ensureEffortBranch(root, effort, settingsDeps, git, ticket?)` in
    `src/loop/drive.ts` with the `EffortBranchTarget` and
    `EnsureEffortBranchResult` result types, and `LoopGit.branchExists(branch)`
    in `src/loop/git.ts`. `chainBriefFor` resolves the effort branch through
    the same `effortBranchFor`, so the branch ensured and the branch the chain
    uses are one resolution: the implement-ticket phase's branch, else the
    effort-level template the ticket brief resolves as its base. `ChainBrief`
    keeps its four fields and gains none. The ensure runs once per drive run,
    before the first ticket chain, the end-of-effort pass, or the review loop,
    leaves an existing branch untouched, does nothing for a profile that names
    no branch, and creates a missing branch off `PhaseBrief.trunk` without
    switching the checkout; a failed creation stops the run with a reason
    naming the branch and its base. It resolves the effort branch with the next
    ready ticket's slug when a round has one and without a ticket on a round
    that has no open tickets.
18. **Main-thread hand-off for every loop stop.** The command handler sends a
    triggered-turn message to the main-thread agent for every ending that is
    not the accepted hand-back, in a live session: the report text with the
    refusal reason, the verifier's findings for a verification refusal, and one
    instruction to investigate and propose a fix, changing nothing without the
    operator's explicit permission. `report.ts` renders `chain.findings` for a
    verification refusal. An operator stop is not a warning to hand to the
    model: it notifies the operator at warning level and appends the timeline
    entry, and sends no triggered-turn message. Print mode sends no message,
    and the accepted hand-back keeps its shape.
19. **Stop feedback row.** Exports `stopFeedbackRow(report)`,
    `recordStopFeedback(bus, report)` and the types `StopFeedbackData` and
    `StopFeedbackRow` in `src/loop/stop-feedback.ts`. The command handler calls
    `recordStopFeedback` once for every report with `ok === false`, before the
    stop hand-off; accepted and `ok` runs record nothing, an absent bus or a
    bus whose emit throws records nothing, and the call never throws. An
    operator stop is kind `"expected"`, every other stop `"bad"`. The emitted
    event and the data fields are the stop feedback seam's list.
20. **Warning seam.** Exports `src/warning.ts`: `warn(deps, message, options?)`
    (async), `WARNING_MESSAGE` (`"task-workflow.warning"`), `NotifyLevel`,
    `WarningMessage`, `WarningMessageOptions`, `WarningDeps` and
    `WarningOptions`. `warn` notifies the operator first at warning level and,
    when `deps.live === true` and a `sendMessage` seam is present, sends a
    display message with `{ triggerTurn: true }`; callers may override
    `customType` and `content` (the stop hand-off passes
    `task-workflow.effort-loop-stop` and the instruction text). `ToolContext`
    gains optional `sendMessage` (`WarningMessage`, `WarningMessageOptions`),
    wired to `pi.sendMessage` in `src/pi.ts`; `HandBackDeps` gains optional
    `notify`. The loop command notifies at `"info"` only on the accepted
    hand-back; every other ending goes through `stopHandOff`, which notifies at
    `"warning"` and, except an operator stop, calls `warn`. Every warning call
    site routes through `warn`: the stop hand-off, the manifest diagnostics, the
    missing `subagent` and `submit_feedback` warnings, the gated skill invocation
    and skill-strip warnings in `src/pi.ts`, the gate refusal in
    `src/tools/gates.ts`, the `/effort-status` refusal in `src/status.ts`, and
    the `/wayfinder` command's warning-level refusal paths (missing effort,
    unresolved effort, archived effort, no map, missing message seam, failed
    phase open). The `/wayfinder` command's no-op message and pass-summary
    notification stay info-level. Info-level notifications stay notifications,
    and the spawn-guard pass-through diagnostics stay info-level notifications,
    not warnings. Print mode and a session with no message seam send no message.
21. **Loop progress messages.** Exports `src/loop/progress.ts`: `LoopProgress`
    (`(event: LoopProgressEvent) => void`), `LoopProgressEvent`,
    `LOOP_PROGRESS_PREFIX` (`"effort-loop:"`) and `progressLine(event)`.
    `LoopProgressEvent` carries `kind` (`"effort-start"`, `"ticket-start"`,
    `"step"`, `"ticket-closed"`, `"level-reconciled"`, `"effort-pass"` or
    `"review"`), `effort`, and optional `ticket`, `step` and `detail`.
    `progressLine(event)` renders one line starting with `effort-loop:` that
    names the effort and, where the event has them, the ticket, the step and the
    detail. `DriveDeps.progress` and `TicketChainDeps.progress` are the optional
    seams. `driveEffort` emits `effort-start` once at the start, `ticket-start`
    before each ticket chain, `ticket-closed` after each close-out,
    `level-reconciled` after each level reconcile, `effort-pass` after the
    end-of-effort pass, and `review` after each review-loop round;
    `runTicketChain` emits `step` when its step position changes (branch, gate,
    state, planning-work, uncertainty, tdd, command-gate, verify, deviation,
    land, diagnostic, split). `src/loop/command.ts` wires `progress` to
    `ctx.ui.notify(progressLine(event), "info")` when the session exposes
    notify; an absent seam emits nothing, and progress is info-level
    notification only, sending no triggered-turn message and never routing
    through `warn`.
