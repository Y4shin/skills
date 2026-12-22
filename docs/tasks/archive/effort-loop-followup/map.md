---
type: map
title: "Effort loop follow-up: mechanical gates, provider-aware finalization, escalation ladder, and a semi-automated wayfinder"
status: deprecated
ready_for_spec: true
---
# Effort loop follow-up: mechanical gates, provider-aware finalization, escalation ladder, and a semi-automated wayfinder

## Destination

Eight changes to the workflow package, built on the tree the archived
`effort-loop` left behind. The loop runs a repository's declared commands as a
mechanical gate before any LM review. A ticket that outruns the budget its size
predicts escalates along an explicit ladder that ends at the operator. One
place in the global settings sets the models the workflow's roles use. Every
run's spend is recorded in a local record attributed to the effort, the ticket
and the step, and is readable while the run is going (pi-telemetry already
records each turn's cost). The effort close opens a pull request on the
provider the repository's remote names. Wayfinder gains a `/wayfinder` command
that drives the planning loop, with delegated research and prototype tasks and
grillings on the main thread. Sub-agent prompts are laid out so the provider's
cache stays warm. And a local run journal records what was already dispatched.

## Constraints

- The base effort `effort-loop` is archived and landed; this effort starts on the
  tree as it stands now, where the git profile seam (`taskWorkflow.git`) and its
  `trunkMerge: "local" | "handoff"` setting already exist.
- No em-dashes in prose written into the repository, per `AGENTS.md`.
- Every piece is opt-in: a repository that configures nothing behaves as it does
  today, with four exceptions the effort shipped: the absent-command-config
  stop, the deprecation question every `tw_open` asks for `wayfinder`,
  `implement-ticket` and `finalize-effort`, the warning seam's triggered-turn
  message in a live session, and the journal row every dispatch appends under
  `docs/tasks/<effort>/.work/`.
- The artifact tree stays the source of what is done and what is ready; the
  local journal and the spend record are absent-safe records beside it.
- The eight ideas share seams: the per-dispatch record (spend, journal, prompt
  layout) carries one dispatch identity; the ladder and the gate share the
  failure path; the settings keys for commands and models share one shape.

## Non-goals

- Level concurrency and worktree isolation.
- Eval coverage for the effort loop.
- A second git provider implemented end to end: one provider ships, the seam
  stays open for the rest.
- Archival, the approval of changesets, and landing: creating a changeset may be
  automatic, but approving it is the operator's act at archive, together with
  either the merge or the pull request the repository configures.
- A local record that travels between clones: the journal and the spend record
  stay per checkout, even where the journal moves into the archive with the
  effort.
- Migrating a repository that already keeps a command config of its own.
- Shipping a command config for this repository itself as the gate's first
  user: the effort builds the gate and the config seam, and a repository's own
  commands are its own deployment choice.

## Non-negotiable facts

**Success test:** A repository that declares its commands runs them as a hard gate before any review; a ticket that outruns its budget escalates along an explicit order that ends by escalating to the operator; one place in the global settings sets the roles' models and every run's spend is readable while it runs; the close opens a pull request when the remote names a supported provider; and a `/wayfinder` command drives research and prototype tasks in sub-agents while running any ready grilling on the main thread of its own session.

- The artifact tree is the source of what is done and what is ready. The local
  journal may carry what the tree cannot hold: the attempt history, the ladder
  position of a ticket in flight, and the identity of the unfinished ticket, so
  a resumed or updated run continues that ticket rather than re-selecting. The
  journal is absent-safe: without it the loop selects from the tree and starts
  at rung 1. The local spend record stays write-only for the loop.
- One `/wayfinder` invocation runs at most one human-facing task, a grilling or
  a manual task (a grilling preferred when both are ready), on the main thread
  and never in a sub-agent, and may run it alongside delegated work that is
  already unblocked. Everything else it does is delegated research and
  prototype work in dependency order, in parallel where the work does not
  collide.
- The `/wayfinder` command carries the whole wayfinder job: it re-evaluates the
  map, resolves fog, promotes fog lines into new planning tasks, and runs the
  reconcile pass.
- `/skill:wayfinder` keeps its behaviour; its text gains one sentence naming the
  command as the other entry point and stating which rule applies to which.
- A repository with no command config stops the loop at the gate and hands back
  with recommended commands to configure. Every other piece keeps today's
  behaviour when unconfigured, and a remote with no recognised provider falls
  back to the local merge.
- Every rung of the escalation ladder is explicit and the last one hands the
  ticket to the operator.
- A changeset may be created automatically; approving it stays the operator's,
  through archive plus either the merge or the pull request.
- Skills stay usable as they are. Where a skill has a command successor,
  `tw_open` asks the operator a yes/no question before the deprecated route
  continues.

## Decisions so far

- `non-negotiables` settled the effort's success test, its non-negotiable
  facts, and its non-goals: the tree stays the only source of workflow state,
  the local journal and spend record are write-only for the loop, the new
  command runs at most one grilling per invocation on the main thread and
  carries the whole wayfinder job including fog resolution and reconcile, the
  escalation ladder ends at the operator, a changeset may be created
  automatically while approving it stays the operator's, and skills with a
  command successor ask a yes/no question before the deprecated route
  continues.
- `gate-seam-research` settled where the mechanical command gate goes: a new
  step in `runTicketChain` right after the tdd step and before the verify
  dispatch, so a failing command skips every LM review and every downstream
  commitment; the chain needs a command runner seam it does not have today, and
  the close-out CI gate infers a single command by heuristic after landing.
- `provider-remote-research` settled that the origin is read only from `origin`
  and normalised to a lowercased `host/org/repo` with the host as the first
  segment; `trunkMerge: "handoff"` is skill prose that prints a pull request
  instruction and calls no provider; 27 of 35 repositories and this repo name
  GitHub with `gh` 2.106.1 installed and authenticated, and 8 name Codeberg with
  no CLI configured.
- `telemetry-spend-research` settled that pi-telemetry's cost lives on `turns`
  with session, run and model identifiers but no effort, ticket or step key,
  that the loop's dispatch node id (`<step>.<ticket>`, attempt-suffixed) is the
  per-dispatch identity, that the delegation response already carries `usage`
  which the loop discards, and that the eval ledger is a separate provider-direct
  JSONL.
- `prompt-assembly-research` settled that the prompt is the role preset and
  system prompt first, then one user message of `key: value` lines with
  `ticket:` as the second line, and that the date line, the cwd, the ticket
  line and the pointer set vary inside the prefix; every provider family in the
  operator's settings caches prefixes, the active DeepSeek model does so
  automatically and free to write, so stable-prefix-first ordering is worth it.
- `pi-command-surface-research` settled that a sibling command registers with
  `pi.registerCommand` and can read files and inject them via `pi.sendMessage`,
  that a tool can pose a yes/no confirm via `ctx.ui.confirm` behind a `ctx.hasUI`
  check, and that `/effort-loop` is the working precedent for driving a state
  machine in a live session.
- `ladder-shape` settled the escalation ladder: run 1 at the size-derived budget
  and run 2 at 1.5x, raising the wall-clock budget only; run 3 dispatches a
  diagnostic agent whose three outcomes are redeploy (one more run at 100 to 150
  percent of the original budget, clamped, with a failure escalating
  automatically), escalate to the operator behind a high bar, or split through a
  separate split agent that replaces the toolbelt's automatic split. The ladder
  replaces the toolbelt retry for the same failures plus an exhausted budget,
  while a verifier refusal and a scope stop do not climb. Light settings beside
  the ticket budget; ladder position lives in memory so a resumed run restarts
  at rung 1; the final hand-back stops the loop with the attempt history and the
  proposal, and its last option returns the effort to Wayfinder as a new
  planning task.
- `repo-command-config` settled the command config: `taskWorkflow.commands` in
  the repository's committed project settings as a map from a name to a command
  line, run in the file's JSON key order, with integer-like names diagnosed;
  per-user settings such as model choice stay in the global settings. The names
  `typecheck`, `lint`, `test` and `format` carry only a one-line warning when
  missing, shown to the operator and to the implementation agent, silenced by
  `null`. An entry is a command line plus an optional timeout, with no setup
  command and no environment block. A missing config is a stop that recommends
  commands and does not write them, which amended the opt-in non-negotiable
  fact. Any failing command passes back to implementation inside the rung's
  remaining wall-clock budget, and only a spent budget climbs the ladder; short
  output rides in the brief and long output gives its first lines plus a path
  to a written file. The close-out gate reads the config when present and falls
  back to the heuristic when not, and the settled fog line says a gate failure
  feeds the diagnostic agent's evidence.
- `spend-surface` settled the local spend record: one row per completed
  dispatch carrying timestamp, effort, ticket, step, dispatch node id, role,
  provider, model, input and output tokens, cache read and cache write tokens,
  cost, a priced flag, the request id, the ticket's dependency level, the ladder
  rung, and the child run id. Cost is the provider-reported number in the
  dispatch response, with a `models-store.json` lookup and `priced: false` as
  the fallback. Nothing is written to telemetry: pi-telemetry already encodes
  the parent-child relationship, so the local record is the attributed one. The
  live line gains one segment with the effort total and the current ticket
  total, updated when a dispatch finishes, with no timer.
- `run-journal` settled the local run journal: `docs/tasks/<effort>/.work/journal.jsonl`,
  newline-delimited JSON with `kind` rows (`dispatch`, `rung` with a start and
  an end row, `note`), no pruning, travelling into the archive with the effort.
  It decides which ticket a resumed run continues when it records an unfinished
  ticket, and which rung it starts at: an unterminated rung restarts that rung
  with its full budget, an ended rung advances, no rows means rung 1; the tree
  decides what is done and what is ready, and without the journal the loop
  selects from the tree. This amended the non-negotiable fact on the tree as
  the only source of workflow state.
- `wayfinder-command` settled the `/wayfinder <effort> [argument]` command and
  its state machine: derive the open planning tasks from the tree, dispatch
  every ready research and prototype task to background children in parallel
  (each returning a structured result carrying its notes body and its map
  write-back sentence, with the command as the single writer of the notes, the
  map statement and the done-marking), run exactly one human-facing task on the
  main thread (a grilling or a manual task, grilling preferred), wait for both
  the foreground task and every child, then run the reconciliation pass after
  every invocation: the model writes back the foreground task first, then
  re-evaluates the map, resolves fog, promotes fog lines, and marks the map
  ready for the specification when nothing remains. The extension injects the
  matching resource instruction and the task context instead of the wayfinder
  skill text; the flush reconcile step moves into a new `reconcile.md` that both
  entry points read; a map already ready for the specification with nothing
  open is a no-op naming the argument form, while any argument feeds the
  reconciliation path as the operator's input. State is in memory for the
  invocation only and wayfinder gets no journal; the command opens the
  wayfinder phase so the toolset is present for the model's write-back.
- `model-config-shape` settled the per-role model setting: `taskWorkflow.models`
  as one map from role name to model id string, the same shape as
  `taskWorkflow.commands` (which settles the fog line that asked whether the
  two seams share one shape). The workflow applies an entry as the `model` on
  the sub-agent request, which the request already accepts, for the twelve
  roles the loop dispatches itself; the skill-facing agents keep
  `subagents.agentOverrides.<name>.model`. No shipped default models: a role
  with no entry resolves as today (the override if set, otherwise the model in
  use), and a map entry wins for the role it names. The key is read through the
  existing settings seam, so a project settings entry would also set the model
  and win over global, with no guard; per-user model choice belongs in the
  global settings file. An entry is the model id string alone, with no thinking
  level. The spend record's per-role totals use these role names, and the
  warm-cache prompt layout shares this dispatch seam.
- `prompt-layout` settled the three-layer prompt layout and the two prompt
  builders: layer one is the effort (effort-stable, nothing about the phase),
  layer two is the phase and role (the phase, the role and the instruction for
  that role's task type, the state-specific instruction text such as the
  reconcile or grilling instructions included), layer three is the task at hand
  and every per-ticket, per-retry and per-step value, with `effort:` first,
  then the effort-stable pointers, then `ticket:`, then the volatile ones last.
  The same shape applies to the implementation chain's sub-agents; an edit
  inside a layer only invalidates that layer and those after it. The sub-agent
  prompt builder (the dispatch seam in `src/loop/steps.ts` plus the agent
  presets) is stateless and always emits all three layers. The main-thread
  prompt builder is a separate, context-aware code path: it tracks in memory for
  the session which layer blocks it already sent, skips those, sends everything
  in a fresh session, always sends the task layer, and injects the concrete
  effort into the markdown instruction files it loads. Both builders read the
  same text for each layer block. No Pi API preheats a prefix for a later
  request, so the first dispatch of a role warms it for that role's later
  dispatches; no measurement gate ships with this. This settles the fog line
  asking whether the main-thread prompts share the warm-cache layout: they do,
  through their own context-aware builder.
- `provider-finalization` settled the provider-aware close: `trunkMerge` keeps
  its two values, `handoff` grows the provider behaviour and `local` is
  untouched. In `handoff`, a normalised `origin` whose host is exactly
  `github.com` opens a pull request; any other host, `gh` missing or
  unauthenticated, a failed call, or no push command configured ends at today's
  printed instruction. The finalize-effort phase gains a landing tool beside
  `tw_write_changesets` and `tw_archive_effort` that step 7 of the skill calls:
  it gates on the push policy, dispatches a new loop agent `loop-pr-writer` with
  the `pr` skill attached through the request's `skill` field and the effort
  branch's diff plus the changeset entries as input, writes the returned title
  and body to `pr-body.md` under the archived effort's `.work/` directory, runs
  `gh pr create` with `--title` and `--body-file`, and reports the URL. A failed
  body dispatch falls back to a short body composed in code from the effort
  title and landed ticket list. Approval and merge stay the operator's: the
  landing never merges or deletes the effort branch.
- `deprecation-ack` settled the yes/no acknowledgement at open time: `tw_open`
  asks it for `wayfinder`, `implement-ticket` and `finalize-effort`, naming
  `/wayfinder` or `/effort-loop` as the normal route and asking whether to
  continue on the skill route anyway, with the skill text unchanged. Yes opens
  and records; no refuses the open and names the command as the legal next call;
  no answer (print mode, no UI, a sub-agent) opens and records. The question is
  asked once per session per skill, held in memory, and each outcome is one
  workflow feedback row naming the skill.

## Fog
