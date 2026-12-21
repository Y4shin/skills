---
type: spec
title: "Effort loop follow-up: mechanical gates, provider-aware finalization, escalation ladder, and a semi-automated wayfinder"
status: stable
---

## Problem Statement

The effort loop carries an effort from open implementation tickets to an
accepted-for-archival stop, but eight rough edges remain for the operator who
runs it.

The loop spends review tokens before it ever runs the checks the repository
already declares, and a repository that keeps its own command list somewhere has
no way to tell the loop what to run. A ticket that will not land is retried by
the failure toolbelt without an order to the attempts, so a stuck ticket either
loops or escalates with nothing between.

The models the workflow's roles use are set in fourteen separate per-agent
overrides. Nothing shows what a run costs while it runs, and pi-telemetry's turn
rows carry no effort, ticket, or step, so the spend cannot be attributed to the
work that caused it.

A repository that forbids a local trunk merge gets a printed instruction to open
a pull request by hand, even though its remote names a provider whose CLI is
installed and authenticated. Planning is the last hand-driven phase: each
wayfinder pass is an orchestrator turn that dispatches research or prototype
work one child at a time and reads the resources itself, and nothing shortens a
many-pass effort. Sub-agent prompts put per-ticket values at the top of the
message, so the provider's prefix cache never warms across the dispatches of one
effort. And an interrupted run cannot tell a resumed process what was already
attempted, so it re-burns a ticket's budget.

## Solution

Eight changes to the workflow package, each opt-in, each keeping a repository
that configures nothing on today's behaviour except one deliberate stop.

The loop runs the repository's declared commands as a hard gate before any
review, reading them from one map in the project settings, and the agents that
review afterwards receive those commands' results so they do not run them again.
A ticket that outruns its wall-clock budget climbs a fixed ladder: a second run
at half again the budget, then a diagnostic agent that redeploys, escalates, or
splits the ticket, and finally the operator, whose last option is to send the
effort back to planning.

One setting in the global settings file maps a role to a model. Every dispatch
the loop makes carries its role's model, and a local record holds one row per
finished dispatch with the tokens, cache counts, cost, and identity of the work.
The live line shows the effort total and the current ticket total.

In handoff mode the close opens a pull request on GitHub, with a body written by
a sub-agent that reads the diff and the changesets and follows the `pr` skill,
and falls back to today's printed instruction whenever anything is missing.

`/wayfinder` drives the planning loop: it dispatches ready research and
prototype tasks to background children, runs at most one human-facing task on
the main thread, and then hands the map to the main-thread model for the
reconciliation pass. Prompts are built in three layers so the provider's cache
stays warm across the dispatches of an effort. A local journal beside the effort
records what was dispatched and what the ladder did, and a resumed run finishes
the ticket it left unfinished.

## User Stories

1. As the operator, I want the loop to run the checks my repository already
   declares before any agent review, so that a broken ticket is caught by the
   repository's own tools instead of by review tokens.
2. As the operator, I want to declare those checks once, in the project
   settings my repository commits, so that every checkout of it runs the same
   gate.
3. As the operator, I want the declared commands to run in the order I wrote
   them in the file, so that the cheapest check fails first.
4. As the operator, I want the gate to tell me when a conventional check name
   is missing, so that I know the gate may be incomplete.
5. As the operator, I want to silence that warning for a name my repository
   genuinely does not need.
6. As the operator, I want a repository with no command config to stop at the
   gate with recommended commands, so that I never mistake a gate that did not
   run for a gate that passed.
7. As the operator, I want a failing command to hand the implementation agent
   the failure, short in the brief or with a file to read when it is long, so
   that the fix starts from the real output.
8. As the operator, I want a failure to go back to implementation while the
   ticket's budget remains, so that one failing check does not cost the ticket
   its whole attempt.
9. As the operator, I want the ticket's wall-clock budget to be the only thing
   the ladder counts, so that I can reason about where a stuck ticket is.
10. As the operator, I want a second run at half again the budget before anyone
    diagnoses the ticket, so that a slow but working ticket is not escalated.
11. As the operator, I want a diagnostic agent at the third rung to choose
    between redeploying with one more bounded run, escalating to me, or saying
    the ticket must be split.
12. As the operator, I want a redeploy to carry a capped budget and an automatic
    escalation if it fails, so that the ladder always ends.
13. As the operator, I want the split carried out by its own agent, so that the
    diagnostic agent's answer stays simple.
14. As the operator, I want a verifier refusal and a scope stop to stay where
    they are instead of climbing, so that a stated refusal is respected.
15. As the operator, I want the final hand-back to offer redeploy, split, or a
    return to planning, so that a ticket that climbed every rung becomes a
    planning question.
16. As the operator, I want one global setting to pick the model each workflow
    role uses, so that I stop editing fourteen per-agent overrides.
17. As the operator, I want a role I leave out to keep the model it resolves to
    today, so that the setting is opt-in.
18. As the operator, I want a missing model entry to cost me nothing, so that
    the workflow ships without default model ids that go stale.
19. As the operator, I want every finished dispatch recorded locally with its
    effort, ticket, step, role, model, tokens, cache counts, and cost, so that
    spend is attributed to the work that caused it.
20. As the operator, I want the cost to come from the provider's own response
    with a price lookup as the fallback, so that the record survives telemetry
    being off.
21. As the operator, I want the live line to show the effort total and the
    current ticket total, so that I can see spend while the run goes.
22. As the operator, I want a record beside the effort that survives a crash row
    by row, so that an interrupted run leaves evidence.
23. As the operator, I want a resumed run to finish the ticket that was in
    flight instead of re-selecting one, so that an upgrade mid-run does not
    switch tickets under me.
24. As the operator, I want a resumed run to restart an unterminated rung with
    its full budget and advance past an ended one, so that resume is cheap and
    always terminating.
25. As the operator, I want the journal to stay absent-safe, so that deleting it
    costs a re-attempt and never correctness.
26. As the operator, I want the repo's gate config and the model map to share
    one settings shape, so that I learn one way of writing settings keys.
27. As the operator, I want the prompt to carry the effort first, then the phase
    and role, then the task at hand, so that the provider's cache warms across
    the dispatches of one effort.
28. As the operator, I want the volatile values pushed last, so that a ticket
    change never invalidates the effort layer.
29. As the operator, I want the same layering for the implementation chain's
    sub-agents, so that later steps of a chain hit the cache the first step
    warmed.
30. As the operator, I want the main-thread prompts laid out the same way but
    without repeating what the session already carries, so that a second
    instruction turn costs fewer tokens.
31. As the operator, I want the effort injected into the instruction files the
    command loads, so that the resources stop being plain prose.
32. As the operator, I want the close to open a pull request on GitHub when the
    remote names it and the CLI is authenticated, so that the effort's landing
    is one step instead of a pasted instruction.
33. As the operator, I want any missing piece (another host, a missing or
    unauthenticated CLI, no push command, a failed call) to end at the printed
    instruction, so that the fallback is always there.
34. As the operator, I want the pull request body written by a sub-agent that
    reads the diff and the changesets with the `pr` skill, so that the body
    describes what landed.
35. As the operator, I want the body kept in the archived effort, so that a
    rerun reuses it.
36. As the operator, I want approval and merge to stay my acts, so that the
    close never merges or deletes the branch on my behalf.
37. As the operator, I want one `/wayfinder` command that works a whole planning
    pass, so that a many-pass effort is not a conversation I drive step by step.
38. As the operator, I want ready research and prototype tasks dispatched to
    background children in parallel, so that they cost me no orchestrator turns.
39. As the operator, I want the children to return structured results and the
    command to be the single writer of the tree, so that parallel children never
    race on the map.
40. As the operator, I want exactly one human-facing task per invocation, so
    that the interview I am part of stays one interview.
41. As the operator, I want every invocation to end with the reconciliation
    pass, so that fog is resolved while it is fresh and the map is marked ready
    for the specification when nothing remains.
42. As the operator, I want to pass text to the command as planning input, so
    that an already-planned effort can take new input without a fresh intake.
43. As the operator, I want a skill whose command successor exists to ask me once
    per session whether to continue on the skill route, so that the preferred
    path is visible without nagging me.
44. As the operator, I want a no in that question to name the command, and no
    answer (print mode, a sub-agent) to let the open through, so that scripted
    runs never break.
45. As the operator, I want the use of a deprecated route recorded as workflow
    feedback, so that the skills' retirement is informed by real use.
46. As the operator, I want the reviewing agents to receive the gate's command
    results and to be told those commands already ran, so that a review does not
    waste time running the checks the loop just ran.
47. As a reviewing agent, I want the gate's command results and their output
    advertised in my brief and readable from there, so that I can judge what the
    checks covered without re-executing them.

## Implementation Decisions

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
  command and no environment block; environment plumbing belongs to the
  repository's own tooling.
- A repository with no command config stops the loop at the gate with
  recommended commands. The loop does not write the config. This is the one
  amendment to the opt-in fact: every other piece keeps today's behaviour when
  unconfigured.
- The gate is a step of the per-ticket chain, placed after the tdd step and
  before the verify dispatch, so a failing command skips every agent review and
  every downstream commitment. The chain gains a command runner seam it does not
  have today.
- Any gate failure passes back to implementation, repeatedly, inside the rung's
  remaining wall-clock budget; each implementation dispatch receives the
  remaining budget. Only a spent budget climbs the ladder.
- The gate leaves one record per run: for each declared command its name, exit
  status, and output, where a short output is carried inline and a long output
  keeps its first lines plus the path of a file the gate wrote. This is the same
  output shaping a failing command hands to implementation.
- The gate's record is carried into the brief of every agent the chain
  dispatches after the gate that reviews the ticket (the verifier, the deviation
  report where it runs, the landing step, and the effort reviewers), with one
  line saying the commands ran and their statuses, so the agent knows not to
  re-run them, plus the readable output or its file path. The advertisement is
  part of the brief, so the agent does not have to guess that a gate ran.
- The gate results are per-ticket values and therefore sit in the task layer of
  the prompt layout, never in the effort or phase layer.
- The close-out CI gate reads the config when it exists and falls back to
  today's single-command heuristic when it does not.
- A failing gate command feeds the diagnostic agent's evidence.

### Escalation ladder

- Rung 1 is a run at the size-derived wall-clock budget (s 15, m 30, l 45,
  xl 60 minutes, unchanged). Rung 2 is 1.5 times that budget. Rung 3 is the
  diagnostic agent. A rung raises the wall-clock budget only; model and
  thinking level are not ladder knobs.
- The diagnostic agent has three outcomes: redeploy (one more run with a budget
  between 100 and 150 percent of the original, clamped in code, with an
  automatic escalation if it fails), escalate (high bar, expressed as one
  instruction in its prompt), or split (it only says a split is needed).
- A separate split agent carries the split out; it replaces the toolbelt's
  automatic split.
- The ladder replaces the failure toolbelt's retry. It governs the same
  failures it handled (a failed implementation, deviation, or landing step) plus
  an exhausted budget. A verifier refusal and a scope stop do not climb.
- The ladder's light settings sit beside `taskWorkflow.loop.ticketBudget` on the
  same settings seam, with the values above as defaults and per-repository
  override.
- The ladder's position lives in memory for one invocation. A resumed
  invocation reads the journal (below) for which rung to start at.
- The final hand-back offers redeploy, split, or return to planning as a new
  planning task; it carries the attempt history, the last failure's output and
  the diagnostic agent's proposal, leaves the ticket in progress, and stops the
  loop.

### Per-role model settings

- `taskWorkflow.models` is one map from role name to model id string, the same
  shape as `taskWorkflow.commands`.
- The workflow passes an entry as the `model` on the sub-agent request, which
  the request already accepts, for the twelve roles the loop dispatches itself,
  keyed by the exact agent names it already uses.
- Skill-facing agents (`architecture-scout`, `code-reviewer`, `tdd-worker` and
  the rest) keep `subagents.agentOverrides.<name>.model`, which already works
  for them because the workflow is not in the path of a model's own sub-agent
  call.
- No shipped default models: a role with no entry resolves as today (the
  override if set, otherwise the model in use), and a map entry wins for the
  role it names.
- The key is read through the existing settings seam, so a project settings
  entry would also set the model and win over global, with no guard and no
  warning. Per-user model choice belongs in the global settings file.
- An entry is the model id string alone, with no thinking level.
- The spend record's per-role totals use these role names.

### Local spend record and live line

- One row per finished dispatch: timestamp, effort, ticket, step, dispatch node
  id, role, provider, model, input tokens, output tokens, cache read tokens,
  cache write tokens, cost, a priced flag, the request id, the ticket's
  dependency level, the ladder rung (null outside the ladder), and the child's
  run id when the response carries one.
- Cost is the provider-reported number in the dispatch response. When the
  response carries tokens but no cost, a price lookup in the model store
  supplies it and the row is marked `priced: false`.
- Nothing is written to telemetry: pi-telemetry already encodes the
  parent-child relationship between the orchestrator and the child sessions, so
  the local record is the attributed one. No telemetry schema change is asked
  for.
- The loop appends the row when a dispatch finishes and updates the in-memory
  running total then; no timer or polling redraw.
- The live line gains one segment with the effort total and the current ticket
  total.

### Run journal and resume

- The journal sits beside the effort at `docs/tasks/<effort>/.work/journal.jsonl`,
  newline-delimited JSON with a `kind` on every row: `dispatch` (the spend
  row), `rung` (a start row and an end row per attempt), and `note`.
- One row per line so a crash cannot corrupt earlier rows. No pruning and no
  rotation in this effort. The file is gitignored and travels into the archive
  with the effort.
- The tree remains the source of what is done and what is ready. The journal
  carries what the tree cannot hold: the attempt history, the ladder position
  of a ticket in flight, and the identity of the unfinished ticket.
- A resumed run works the journal's unfinished ticket first, whatever the
  tree's selection order would pick. An unterminated rung restarts that rung
  with its full budget; an ended rung advances; no rows means rung 1. The
  journal is absent-safe: without it the loop selects from the tree and starts
  at rung 1. The report names the ticket and rung it resumed from.

### Prompt layout

- Prompts are laid out in three layers by what varies. Layer one is the effort:
  everything that relates to the effort and nothing about the phase. Layer two
  is the phase and role: the phase, the role, and the instruction for that
  role's task type, including state-specific instruction text such as the
  reconcile or grilling instructions. Layer three is the task at hand: every
  per-ticket, per-retry and per-step value, with `effort:` first, then the
  effort-stable pointers, then `ticket:`, then the volatile ones last.
- Nothing run-specific may enter the first two layers: no timestamps, request
  or node ids, step keys, budget numbers, retry counts, failing output, gate
  output, or deviation reports. An edit inside a layer only invalidates that
  layer and the ones after it.
- The same three-layer shape applies to the implementation chain's sub-agent
  prompts.
- The sub-agent prompt builder (the dispatch seam plus the agent presets) is
  stateless and always emits all three layers. It owns the task text order;
  the agent presets own the static role block; nothing in pi-subagents changes.
- The main-thread prompt builder is a separate, context-aware code path: it
  tracks in memory for the session which layer blocks it already sent, skips
  those, sends everything in a fresh session, always sends the task layer, and
  injects the concrete effort into the markdown instruction files it loads.
- Both builders read one shared block library, so the text of a layer block has
  one home.
- Pi exposes no API to preheat a prefix for a later, different request. Pi's
  cache warming refreshes only the active session's own cache and only for
  models that declare a cache lifetime, which the DeepSeek model the roles use
  does not. No preheat is used; the first dispatch of a role warms its prefix
  for that role's later dispatches.
- No measurement gate ships with the change; the spend record's cache read and
  cache write columns are the instrument if one is wanted later.

### Provider-aware close

- `trunkMerge` keeps its two values. In `handoff`, a normalised `origin` remote
  whose host is exactly `github.com` opens a pull request; `local` is
  unchanged. Any other host, a missing or unauthenticated `gh`, a failed call,
  or a push policy that names no push command ends at today's printed
  instruction.
- The effort close gains a landing tool beside the changeset and archive
  writers, invoked from the skill's landing step. It gates on the push policy,
  dispatches the body writer, writes the body, runs `gh pr create` with the
  returned title and the body file, and reports the URL.
- The body writer is a new loop agent (`loop-pr-writer`) dispatched with the
  `pr` skill attached through the sub-agent request's `skill` field, given the
  effort branch's diff against the trunk and the changeset entries the close
  wrote. It returns the title and the body.
- The body file is `pr-body.md` under the archived effort's `.work/` directory,
  written before the call and reused by a rerun.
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
  the notes, writes the map statement, and marks the task done, so it is the
  single writer while the children run.
- Exactly one human-facing task runs on the main thread per invocation: a
  grilling or a manual task, a grilling preferred when both are ready.
- The extension injects the task's context and the matching resource
  instruction from the wayfinder resources directory instead of the wayfinder
  skill text, because picking and executing tasks is the command's job. It
  opens the wayfinder phase so the toolset is present for the model's
  write-back.
- Wait for the foreground task and every background child, then run the
  reconciliation pass: the extension injects a new `reconcile.md` resource; the
  model first writes back the foreground task, then re-evaluates the map,
  resolves fog, promotes fog lines into new tasks, folds what belongs
  elsewhere, records what is out of scope, and marks the map ready for the
  specification when nothing remains.
- Every invocation ends after the reconciliation pass. State is in memory for
  the invocation only (the frontier picked this pass), and wayfinder gets no
  journal.
- The wayfinder skill's reconcile step moves into `reconcile.md`, which both
  entry points read; the skill text otherwise stays and gains the sentence
  naming the command.

### Deprecation acknowledgement

- `tw_open` asks a yes/no question for `wayfinder`, `implement-ticket`, and
  `finalize-effort`, naming `/wayfinder` or `/effort-loop` as the normal route
  and asking whether to continue on the skill route anyway. The skill text is
  unchanged.
- Yes opens and records; no refuses the open and names the command as the legal
  next call; no answer (print mode, no UI, a sub-agent) opens and records.
- The question is asked once per session per skill, held in memory, and asked
  again in a fresh session.
- Each outcome is one workflow feedback row naming the skill.

### Shared contracts

- One dispatch identity runs through the spend row, the journal row, the prompt
  layering, and the live line: the dispatch node id the loop already builds from
  step and ticket with an attempt suffix.
- The two settings keys (`taskWorkflow.commands`, `taskWorkflow.models`) share
  one shape and one reader.
- Every piece is opt-in except the absent-command-config stop.
- Repositories on schema 5 only; no migration is added by this effort.

## Testing Decisions

- **Good tests for this work check external behaviour.** They build a fixture
  artifact tree and a scratch git repository, then assert what the code derives
  and writes: the config it reads, the command it runs and in what order, the
  rung it climbs to, the rows it appends, the prompt it composes, the remote it
  detects, the state the command reaches, and the toolset it discloses. Where a
  step is a dispatched child, the test replaces the delegation with a stub that
  returns a structured value. They never assert that a particular model call or
  prompt reached a provider.
- **Modules to test:**
  - the settings reader for `taskWorkflow.commands`: key order preserved, an
    integer-like name diagnosed, a missing conventional name warned, `null`
    silencing the warning, an entry's optional timeout, an absent config
    producing the stop with recommendations;
  - the gate step's position in the chain, the fail-back into implementation
    inside one budget, the budget being spent across the loop, and the output
    shaping (short in the brief, long as first lines plus a file path);
  - the gate record reaching each later step's brief, with the statuses named
    and the output or its path readable from the brief, and the gate values
    staying out of the stable prompt layers;
  - the close-out gate reading the config when present and falling back to the
    heuristic when not;
  - the ladder: rung 1 budget by ticket size, rung 2 at 1.5x, the diagnostic
    agent's three outcomes, the clamped redeploy budget and its automatic
    escalation, the split agent replacing the toolbelt split, the verifier
    refusal and scope stop not climbing, and the final hand-back stopping the
    loop with the ticket still in progress;
  - the model map: a role with an entry gets it passed on the request, a role
    without resolves as today, the same shape and reader as the commands key,
    and a project entry winning over a global one;
  - the spend record: one row per finished dispatch with every field, the
    provider-reported cost, the price-lookup fallback marked `priced: false`, no
    telemetry write, and the live line segment showing both totals;
  - the journal: NDJSON rows, an unterminated rung read as an interrupted
    attempt, the unfinished ticket selected first on resume, the rung restart
    and advance rules, the absent-file path, and the archive carrying the file;
  - the prompt layout: the three layers in order, no volatile value in the
    first two, the sub-agent builder stateless, the main-thread builder skipping
    blocks already sent in the session and sending everything in a fresh one,
    the effort injected into the loaded instruction files;
  - provider detection: `github.com` recognised, another host unrecognised, a
    missing or unauthenticated `gh` and a failing call all ending at the printed
    instruction, the push policy gate, the body file written and reused, the
    short-body fallback, and no merge or branch deletion in `handoff`;
  - `/wayfinder`: the state machine (no-op with no argument on an already ready
    map, argument feeding reconcile), the frontier snapshot, parallel research
    and prototype children returning structured results, the command writing the
    notes, the map statement and the done-marking, one human-facing task per
    invocation with a grilling preferred, the injected resource and phase open,
    the reconciliation pass always ending the invocation;
  - the deprecation question: asked for the three skills, once per session,
    yes opening and recording, no refusing with the command as the legal next
    call, and no answer opening and recording.
- **Prior art.** The existing loop tests (`loop-chain`, `loop-closeout`,
  `loop-delegation`, `loop-drive`, `loop-settings`, `loop-handback`,
  `loop-command`, `loop-steps`), the fixture-tree tests for the gates and the
  git profile (`git-profile`, `opener-gate`, `disclosure`), the live-line tests,
  the command tests (`effort-status-command`), and the structure tests that
  check the shipped skills, the manifest, and the docs pages
  (`deprecation-docs`, `plugin`). The scratch-repository recipe the loop's
  prototypes established (a temp repo with a bare origin, a structured
  delegation over the event bus) remains the end-to-end prior art.
- **Caveat.** The suite drives the faux provider, which does not validate tool
  schemas the way a real provider does, so the new structured schemas (the
  `loop-pr-writer` envelope and the wayfinder child results) need one run
  against a real child.

## Out of Scope

- Level concurrency and worktree isolation.
- Eval coverage for the effort loop.
- A second git provider implemented end to end: GitHub ships, the seam stays
  open for the rest. Codeberg is not built.
- Archival, the approval of changesets, and landing: creating a changeset may be
  automatic, but approving it is the operator's act at archive, together with
  either the merge or the pull request the repository configures.
- A local record that travels between clones: the journal and the spend record
  stay per checkout, even where the journal moves into the archive with the
  effort.
- Migrating a repository that already keeps a command config of its own.
- Shipping a command config for this repository itself as the gate's first user.
- A thinking level in the model map, and shipped default model ids.
- A heavily configurable ladder, and any attempt to store the ladder's position
  in the tree.
- A prompt preheat API or a cache-warm measurement gate.
- Telemetry writes from the loop for spend attribution.
- The wayfinder skill's behaviour changes beyond the reconcile extraction and the
  sentence naming the command.

## Further Notes

- The five research tasks (`gate-seam-research`, `provider-remote-research`,
  `telemetry-spend-research`, `prompt-assembly-research`,
  `pi-command-surface-research`) hold the repository-read evidence under each
  task's `## Findings`, with the exact seams, the provider cache facts, and the
  command-registration precedents this specification rests on.
- The ten grilling tasks' `## Notes` are the long form of the settled decisions,
  including the alternatives considered and rejected (raising the model tier per
  rung, the diagnostic agent performing its own split, storing the ladder
  position, mirroring spend into telemetry feedback, re-deriving the in-flight
  ticket from the selection order, telling skill dispatch instructions to pass a
  model on the sub-agent call).
- The `/wayfinder` command's state machine and the wayfinder skill's reconcile
  extraction are one change across two entry points: `reconcile.md` becomes the
  single copy of the reconcile instructions.
- Two seams this effort inherits rather than builds: the git profile settings
  seam and its `trunkMerge` mode, and the delegation contract that already
  carries `model` and `skill` on a sub-agent request.
- The gate's results being advertised to the reviewing agents was added at the
  specification stage by the operator: without it a review would re-run the
  checks the gate already ran.
- One friction was recorded during planning: `tw_write_section` replaces a
  whole section, so every planning write-back resends the map section it edits.
- The prose rules of this repository apply throughout: no em-dashes, and the
  domain vocabulary of `CONTEXT.md` (effort, map, planning task, implementation
  ticket, frontier, dependency level, specification, architecture, ladder, hand
  back, review artifact, disposition, workflow feedback).

> The architecture content in this specification is archival: the living architecture document is [architecture.md](architecture.md); update it there, not here.
