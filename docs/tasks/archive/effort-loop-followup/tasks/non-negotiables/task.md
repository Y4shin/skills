---
type: task
subtype: grilling
title: Settle the follow-up effort's non-goals and non-negotiable facts
status: deprecated
workflow_state: done
blocked_by: []
---

## The decision to settle

This effort's non-goals and non-negotiable facts, including the effort-level
success test, for a follow-up to the archived `effort-loop` effort: eight
changes to the workflow package, from mechanical repository gates and
provider-aware finalization to an escalation ladder for long-running tickets and
a state-machine driven wayfinder.

## Raw request (verbatim)

> I want to capture some ideas for a follow-up effort on the currently active effort loop effort Don't create anything yet in this directory just like create some temporary file somewhere where you just collect these so once I have collected everything we can just create an intake call for all of them combined my first idea is to add some sort of configuration that we can put into each repository that tells the effort basically like a list of commands that it can run for doing stuff like tests linting and whatever naming them so that the loop can actually programmatically do all of these quality checks as a hard like programmatic gate on top of some you know lm assisted like quality checks but let's say we have an implementer that implementer would then you know implement some you know solution but if that solution doesn't pass tests there is no point in checking quality yet we just pass it back to implementation without having to waste tokens on checking on doing like the verifier just as one example

> Another thing I would like to do is to semi-automate the wayfinder loop. So basically for every grilling we do still use the model in the main thread, right? But all research and prototype tasks would be in sub-agents and those would be controlled by a similar state machine. That one, however, would be not under the same command, it would be a sibling command of like slash wayfinder. Not a skill, but a slash command this time around, where the necessary instructions are being fed into the model by the command, with some resource directory being pointed to to read relevant resources if they are to be model read, but if we already know that the model will need those resources, then we just inject them into the context ourselves via the command. Another thing I was thinking about is to maybe make it such that to create the prompts that each sub-agent gets, we try to organize them in such a way that we can use pre-warned KV caches on the provider.

> Another thing I want to do is to kind of expand the git operations. So basically, right now the finalization would merge things back to the develop or main branch, depending on what is configured. I want to make it such that we can tell, or rather, that the extension looks at the remote from the Git repository and therefore derives what the which Git provider is being used. For example, let's say GitHub. And for GitHub, for example, that we then have the standard practice of not just merging, but instead opening a pull request.

> Can you come up with some more ideas that we might want to add to this?

> I would drop five then for six I would rephrase it or reframe it into configuring like a ladder of escalation right we have a ticket that's let's say an S or an M, and then it has X minutes in the first run in the first try and then if it fails we just relaunch it with you know a somewhat increased budget and then we have like a separate agent just look at things and try to figure out why this is taking longer and propose a solution and basically figuring out a ladder of escalation like that seven sounds good if we can do this in a way that we basically have like one setting globally in our like global settings.json where we define the models that we want to use for each that would be great right now I just manually set the models for each in the settings.json globally but if we have like and I'm doing it like for each individual sub-agent but if we can centralize this into like one or two keys or whatever then yeah that sounds good eight sounds good not only as in like adding it to the metrics or into the observability stuff I forgot what the plugin that we hook into is called PyTelemetry I think but also just you know recording it locally so we can show it to the user in our like visualization of what's currently going on I guess we can keep nine as well and I would drop 10 I would drop the eval

> Create the effort with the stuff we discussed. The base effort is now finished too.

## Destination

A follow-up effort to the archived `effort-loop`: the loop gains mechanical
repository gates, provider-aware finalization, an escalation ladder, a
centralized model setting, a spend record, and a run journal; wayfinder gains a
state-machine driven command for its research and prototype tasks, and
sub-agent prompts are laid out to keep the provider's cache warm.

## Actor

The operator who runs efforts and the workflow runs they dispatch.

## Classification

Feature.

## Stories

1. As the operator, I want the loop to run the commands a repository declares
   in its own config (tests, lint, typecheck, and whatever else is named) as a
   mechanical gate before any LM review, so that a candidate that fails its own
   tests returns to implementation without spending verifier tokens.
2. As the operator, I want a ticket that runs past the budget its size predicts
   to escalate along a ladder (a larger budget, then a diagnostic agent that
   proposes the way out), so that a hard ticket either converges or comes back
   with a reason instead of retrying blindly.
3. As the operator, I want the models the workflow's roles use configured in
   one or two keys of the global settings, and every run's spend recorded both
   in telemetry and locally, so that I can change the cost profile in one place
   and see what an effort, a ticket, or a level cost while the run is going.
4. As the operator, I want the effort close to open a pull request on the
   provider the repository's remote names instead of merging, so that the close
   follows the repository's standard practice.
5. As the operator, I want wayfinder's research and prototype tasks driven by a
   command and a state machine while grilling stays in the main thread, with
   sub-agent prompts assembled in a stable prefix order so the provider's cache
   stays warm, so that a planning pass moves without me relaying each task at
   full token cost.

## The eight ideas (captured before intake, restated here as the record)

1. **Per-repository command configuration as a hard programmatic gate.** Each
   target repository commits a config naming the commands the workflow may run
   (tests, lint, typecheck, format and whatever else the repo defines), each
   under a name the tools can look up. The commands run mechanically, layered
   under the LM-assisted review: when a command fails, the candidate goes
   straight back to implementation with no verifier, reviewer, or advisory pass
   dispatched. Open questions: schema and file location, discovery and fallbacks
   when the key is absent, which roles read it, failure semantics per named
   command, whether it carries non-command metadata (setup, timeouts,
   toolchain).
2. **Semi-automated wayfinder loop as a sibling command.** Grilling stays in
   the main thread with the model and the operator; research and prototype
   tasks go to sub-agents tracked by a state machine like the loop's. The
   delivery vehicle is a slash command beside the existing wayfinder entry
   point, not a skill, feeding its instructions in itself. Resources split by
   certainty: point at a directory when the model should read on demand, inject
   directly when the command already knows the file is needed. Noted during
   collection: wayfinder already delegates research and prototype to
   sub-agents, so the delta is the state machine, the auto-continuation, and
   the delivery vehicle; the current wayfinder is deliberately "one bounded
   pass, never a background loop", so this idea amends that rule and the
   amendment needs an explicit answer. Open questions: the command surface
   (a Pi package can ship a static prompt template or an extension-registered
   command, and injecting file contents requires the latter), the state
   machine's states and where its state lives, the inject-versus-point rule,
   and how sub-agent results fold back into wayfinder artifacts.
3. **Prompt layout that keeps the provider's KV cache warm.** Stable prefix
   order for sub-agent prompts: role preset, then the effort text, then a short
   transition line ("now I am telling you what the task is"), then the task
   markdown, then the concrete instructions last. The volatile part lands at
   the end so the prefix survives across dispatches from the same role in the
   same effort. Open questions: which providers and sizes make it worthwhile,
   how strictly the prefix is held constant (a timestamp or run id in the
   stable part kills the whole cache), where assembly lives, whether the
   main-thread prompts share the layout. Collected with the note that this
   should be "make the prefix deterministic and ordered, then measure".
4. **Git-provider-aware finalization: open a pull request instead of merging.**
   Finalization reads the repository's remote, derives the hosting provider,
   and follows that provider's standard practice instead of unconditionally
   merging into develop or main. For GitHub that means opening a pull request;
   the direct merge path stays for configs that ask for it. Open questions:
   detection rules including self-hosted instances and multiple remotes, how
   the operation runs (provider CLI, API, or push plus printed link) and what it
   requires installed and authenticated, which current merge behaviours survive
   and how PR mode interacts with the profile's merge decisions, whether the PR
   body is generated and from what, and what finalization reports when it stops
   at an open PR rather than a merge.
5. **Per-ticket attempt ceiling.** Proposed at collection and **dropped** at
   triage in favour of idea 6.
6. **Escalation ladder for a ticket that runs long.** A ticket carries a size
   (s or m) and the first dispatch runs with a budget derived from that size.
   If it does not land, the next rung relaunches it with a somewhat larger
   budget. At a further rung the loop stops raising the budget and dispatches a
   separate diagnostic agent, whose job is not to build but to look at why the
   ticket is taking longer than its size predicts and to propose the way out;
   that proposal decides the next rung. Open questions: which budget the ladder
   raises (wall clock, tokens, thinking level, retries), how many rungs, the
   rung where the diagnostic agent enters, what the last rung ends in (hand
   back, re-size, split), whether the ladder is a workflow setting or per-repo
   config, how the size maps to a starting budget, and how its history is
   recorded (see 9).
7. **Centralized per-role model configuration.** The models the workflow's
   roles use must collapse into one or two keys in the global `settings.json`.
   Today the operator maintains `subagents.agentOverrides.<agent>.model` one
   agent at a time in `~/.pi/agent/settings.json`. Open questions: how the keys
   are shaped (one default plus a tier map, or a role-to-model map), whether the
   workflow publishes its own default with operator overrides, and which roles
   are named at all.
8. **Per-effort spend record, locally and in telemetry.** The record reaches
   both the telemetry store (`pi-telemetry`, where the eval harness already
   keeps a spend ledger) and a local record the workflow writes itself, so the
   spend can be shown in the live view of what the run is doing. Open
   questions: what the live surface shows (per ticket, per level, per role,
   running total), where the local record lives, what identifiers tie a
   telemetry row to an effort, a ticket, and a dispatch, and how the record
   stays out of the archive gate the way the advisory review does.
9. **Loop run journal.** Loop state derives from the artifact tree, which is a
   strength; what the tree cannot say is what was already dispatched, what a
   crash mid-ticket interrupted, or why a level was reconciled twice. A per-run
   journal gives a resumed run that history without becoming workflow state. It
   is also the natural home for the ladder history of 6 and the spend of 8. Open
   questions: whether the journal lives under `.work/` (gitignored) and is
   therefore per-checkout, how it stays clear of "never stores state in
   `docs/tasks/state.yaml`", and what a resumed run reads from it.
10. **Eval coverage for the effort loop.** Proposed at collection and
    **dropped** at triage.

## Constraints and answers recorded at intake

- **Sequencing (decided before intake).** The base effort `effort-loop` is
  archived and landed; this follow-up starts on the tree as it stands now, so
  the gate and git-profile work is already in place. No idea was folded into
  the base effort.
- **Scope (answered at intake).** All eight ideas live in this one effort. The
  loop-side pieces and the planning-side pieces are separated by the ticket
  graph's dependency levels, not by effort boundaries.
- **Coupling noted at collection.** Ideas 6, 8, and 9 share the per-dispatch
  record. Ideas 3, 7, and 8 are a cost cluster. Ideas 1 and 6 share the failure
  path, since a broken gate command is the way a chain starts thrashing.
- **Dropped at triage.** Level concurrency with worktree isolation, and eval
  coverage for the effort loop. `CONTEXT.md` records that level concurrency is
  not implemented; a later effort may reopen it.
- **Related efforts for the map's links.** `effort-loop` (archived, the base),
  `configurable-git-workflow` (archived, the `taskWorkflow.git` seam),
  `gate-skills-by-repo` and `gate-tools-and-injection` (archived, repo gates),
  `workflow-visibility` (archived).
- **Code reach at intake.** `src/core/git-profile.ts` reads the
  `taskWorkflow.git` settings seam; no repository command config exists today.
- **Constraint carried from the collection.** No em-dashes in prose written
  into the repository, per `AGENTS.md`.
- **Ideas were collected before intake in a scratch file**
  (`/tmp/effort-loop-followup-ideas.md`), which is volatile; all eight are
  restated above so the record does not depend on it.

## Notes

## Round 2, one addition before confirmation

The operator added a duty the command must carry: the new `/wayfinder` command
does the whole wayfinder job, not only the delegated tasks. It re-evaluates the
current map, resolves the fog, promotes fog lines into new planning tasks, and
runs the reconcile pass. How that folds into the command's state machine,
including the split between the command and the `/skill:wayfinder` skill, is a
separate decision for a later grilling.

Consequence for dependent tasks: the wayfinder command's planning task covers
the whole loop, so the task that designs its state machine takes the reconcile
and fog-resolution duties as part of its scope, and a second grilling settles
the command-versus-skill split.

## Round 1, the answers in the operator's terms

**Success test (Q1).** The operator accepted one line built from the five
stories, with one clarification: the new `/wayfinder` command runs a grilling
in the session it is already in, on the main thread, never inside a sub-agent,
because a sub-agent cannot run a grilling with the operator.

**The tree stays the only source of workflow state (Q2).** Accepted as
recommended. The local run journal and the local spend record are write-only
for the loop: a resumed operator reads them, the live view reads them, and the
loop's next move never depends on them. Losing them changes nothing about what
the loop does next.

**The bounded-pass rule (Q3).** Accepted as recommended, then sharpened by the
operator into the command's whole working rule:

- One invocation runs at most one grilling. A second grilling waits for the
  next invocation.
- A grilling that is ready runs in the main thread, in the session the command
  runs in. It may run alongside delegated work that is already unblocked.
- The rest of the invocation works the planning tree: research and prototype
  tasks, anything delegatable to a sub-agent, in dependency order, in parallel
  where they do not collide.
- To continue grilling, the operator invokes the command again.
- `/skill:wayfinder` stays as it is; its text gains one sentence naming the
  command as the other entry point and saying which rule applies to which.

**Non-goals (Q4).** The operator accepted the list with two corrections:

- A per-ticket attempt ceiling is **not** a non-goal. It stays, but it is not
  a blind retry loop: the escalation order is explicit and it ends, at least
  implicitly, by escalating to the operator.
- Automatic changesets **are not** a non-goal either. A changeset may be
  created automatically. What stays the operator's is approving it, and
  approval happens through the effort's archive step plus either the merge or
  the pull request, whichever the repository configures.

Accepted as stated: no level concurrency or worktree isolation; no eval
coverage for the effort loop; one provider implemented end to end with the
seam left open; the local record stays per clone; no migration of a repository
that already keeps a command config of its own.

**Opt-in defaults (Q5).** Accepted, with one addition. Every piece keeps
today's behaviour for a repository that configures nothing. The skills stay
usable as they are, without disruption, but where a skill now has a command
successor the skill may tell the operator that the command is the intended
way. The operator's proposal for the mechanism: `tw_open` asks the operator a
yes/no question when a skill with a command successor is opened, so the
deprecated route needs an explicit acknowledgement.

## Alternatives considered and rejected

- Letting the loop read the journal when it resumes (rejected: it would make
  a local, gitignored file part of the loop's state and break the
  derive-from-the-tree property).
- Grilling inside a sub-agent (rejected: a sub-agent cannot hold an interview
  with the operator).
- Auto-continuing a second grilling in the same invocation (rejected: one
  grilling per invocation keeps each pass bounded and puts the operator in
  control of the pace).
- A dumb per-ticket attempt ceiling (rejected in favour of the escalation
  ladder).
- Blocking the old skills outright (rejected: they stay usable; the
  acknowledgement prompt is the nudge).

## Consequences for dependent tasks

- The ladder task must end in a rung that escalates to the operator; it cannot
  close on a silent retry.
- The journal and the spend tasks must state that nothing reads them to decide
  the loop's next move, and the journal must stay per clone.
- The changeset question moves from "never" to "creating is automatic,
  approving is the operator's at archive".
- A new planning decision exists for the acknowledgement prompt in `tw_open`
  on skills that have a command successor.
- The wayfinder command task carries the operator's working rule above as a
  constraint on its state machine.

## Remaining fog

The per-idea details stay open and belong to later planning tasks: the command
config schema, the ladder's rungs and budgets, the model key shape, the spend
record's fields and live surface, provider detection rules, the command's
inject-versus-point rule, and the prompt layout for a warm cache.
