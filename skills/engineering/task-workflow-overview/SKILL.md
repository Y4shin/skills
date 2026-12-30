---
name: task-workflow-overview
description: Entry point. Ask which skill or flow fits your situation, or which move comes next. A layered explainer of the v5 workflow with a fast track to tw_next.
---

# Working with Tasks

Every message to the operator follows the `operator-communication`
skill: load it before your first message.

If a `tw_*` tool or the workflow misbehaves, refuses you, or otherwise surprises you, invoke the `workflow-failure` skill before improvising.

**Fast track.** Ask `tw_next` for the live answer. Outside a workflow skill
it names the next phase to open through `tw_open`; inside one it tells you to
finish the current work first and ask again after `tw_close`. The live answer
is short on purpose; stop here when it is all you need.

## The short version

Every request, bugs included, enters as an effort through `/skill:intake`,
the single front door. `/wayfinder` settles the planning decisions (or
`/skill:wayfinder` on the manual route), `/skill:to-spec` writes the
specification, `/skill:to-tickets` produces the
architecture document and the ticket graph, and `/effort-loop` is the
preferred implementation and close path: it works the ticket frontier, runs
the effort review and triage, and hands the effort back for the operator's
yes. `/skill:implement-ticket` and `/skill:finalize-effort` stay reachable as
the deprecated fallback. `/skill:setup-workflow` initializes or migrates a
repo once.
`docs/tasks/` is an OKF bundle: one directory per effort holding `map.md`,
an optional `spec.md`, a `tasks/` subdirectory of planning tasks, and a
`tickets/` subdirectory of implementation tickets. The `tw_*` tools make
that graph queryable. No external issue tracker, everything in git.

## The main flow: idea to ship

The route most work travels, one phase at a time. The `/effort-loop`
command is the one step that is not a phase: it opens no phase, derives its
state from the artifact tree, and activates its own tools. Every phase opens
with `tw_open` (the gate that checks the tree before disclosing the phase
tools) and closes with `tw_close`; each phase's own `SKILL.md` carries the
detail.
When a step needs a tool the phase does not disclose, the phase asks for it
with `tw_request_tool`, which puts the decision to the operator; approval
lasts until the next `tw_close`, and the outcome is recorded as feedback.
Read [WORKFLOW-INTERNALS.md](WORKFLOW-INTERNALS.md) for the mechanical
detail behind this flow: the artifact tree and its types, the gates, the
`tw_*` tools by phase, and the refusal shapes with their legal routes.

1. **`/skill:intake`** is the front door. It records the request verbatim,
   classifies it (feature or bug), and creates the effort: a map with its
   non-goals and non-negotiable facts, plus exactly one non-negotiables
   grilling task. A bug report becomes the effort's `subtype: bug`
   implementation ticket. There is no triage queue and no rejection path.

2. **`/wayfinder`** (or **`/skill:wayfinder`** on the manual route) is the
   planning phase. The command drives the pass automatically: ready research
   and prototype tasks go to background children in parallel, at most one
   grilling or manual task runs on the main thread, and the reconciliation
   pass ends the invocation. The skill works the same frontier by hand. When
   the reconcile sets the effort ready for the spec, wayfinder hands off; it
   does not build.

3. **`/skill:to-spec`** collapses the settled record into the specification
   at the effort root. It asks nothing planning already settled.

4. **`/skill:to-tickets`** turns the spec into the living architecture
   document plus a tracer-bullet ticket graph. Each ticket declares its
   blocking edges at creation.

5. **`/effort-loop`** is the preferred implementation and close path. It
   works the ready ticket frontier in dependency levels (each ready ticket
   through its own chain and inlined close-out), runs the end-of-effort pass
   (advisory review, architecture reconcile, coherence refactor, suite gate),
   then the holistic effort review and triage. Findings above a nitpick become
   implementation tickets the loop picks up, nitpicks are recorded, and the
   loop repeats until nothing above a nitpick remains. It then marks the
   review artifact accepted for archival and hands the effort back: the
   changesets, archive, landing, and the reconciliation of the recorded
   deviations stay with the operator's yes. A human-owned ticket, discovered
   planning work, an uncertainty stop, a red CI gate, an out-of-scope or large
   coherence refactor, a follow-up candidate, triage proposals beyond the
   remaining ticket budget, or a failed step stops the loop and hands the
   effort back.

6. **`/skill:implement-ticket`** and **`/skill:finalize-effort`** stay
   reachable as the deprecated fallback. `implement-ticket` implements the
   ready frontier in dependency levels: a per-ticket agent chain (a tdd-worker
   in the red-green loop, then verification and landing), followed by the
   inlined per-ticket close-out (the CI gate, the changelog, the done-marking,
   the merge). `finalize-effort` runs the holistic review, triages every
   finding, and archives the effort through the archive tool.

### Context hygiene

Keep the planning phases (intake through to-tickets) in **one unbroken
context window** so the grilling, specification, and tickets build on the
same thinking. Each `/effort-loop` ticket then starts fresh from the ticket.
Read [PHASE-BOUNDARIES.md](PHASE-BOUNDARIES.md) for the ordered tree of
context-management decisions at each phase boundary; that reference is the
deep layer behind this section.

## On-ramps

A starting situation that generates work, then merges onto the main flow.

- **A new request: idea, feature, or bug** to **`/skill:intake`**. It is the
  single front door and always creates an effort, then hands off to
  **`/wayfinder`** (or `/skill:wayfinder` on the manual route) for the
  grilling.

- **Something's broken** to **`/skill:diagnosing-bugs`**. For the hard ones:
  the bug that resists a first glance, the intermittent flake, the regression
  that crept in between two known-good states. It refuses to theorize until
  it has a **tight feedback loop** (one command that already goes red on this
  bug), then fixes with a regression test.

- **A foggy area of the codebase** to **`/skill:improve-codebase-architecture`**.
  It surveys for deepening opportunities; picking one generates a request you
  take to `/skill:intake`.

- **A repo that is not set up yet, or is on an older schema** to
  **`/skill:setup-workflow`**. It detects fresh, behind, or current from
  `docs/tasks/state.yaml` and runs the onboard or migrate branch. A fresh repo
  finishes onboarding by offering the bootstrapping effort, because the
  project's own documents are written by work rather than by a template:
  `/skill:intake` names what the project will be and points at any plans the
  operator placed under `docs/`.

## References underneath

Seven model-invoked references that run *beneath* the other skills, each the
single source of truth for its vocabulary or its discipline.

- **`/skill:domain-modeling`**: sharpen the project's *domain* language:
  challenge a fuzzy term, resolve an overloaded word, record a hard-to-reverse
  decision as an ADR.
- **`/skill:architecture-core`** is the architecture description procedure,
  schema rules, and vocabulary. `/skill:architecture` and any other workflow
  wrap it without a second parser or schema.
- **`/skill:codebase-design`** is the deep-module vocabulary (module,
  interface, depth, seam, adapter, leverage, locality) for designing a
  module's *shape*.
- **`/skill:tdd`** is the red-green-refactor discipline and the seams worth
  testing at: the loop the implementation chain runs, and the reference to
  reach for when test quality or a seam is in question.
- **`/skill:code-review`** reviews changes since a fixed point along two axes,
  Standards and Spec, and reports what it finds rather than fixing it.
- **`/skill:operator-communication`** is the discipline of the *message*: what
  every reply to the operator must define, lead with, and leave out. It is the
  one reference that applies to every other skill, not only to code work.
- **`/skill:status-notes`** is the discipline of the *line*: the one short note
  a model may write onto the live status line, when it is worth writing, how to
  phrase it, and what it must not be used for (restating what the line already
  derives, narrating routine steps).

## Architecture

- **`/skill:architecture`** fits or updates a recorded architecture
  description and runs its review loop, with the `fit` and `update` modes.
  **`/skill:architecture-core`** carries the procedure, schema rules, and
  vocabulary it delegates to. The pair sits beside `/skill:codebase-design`,
  the deep-module vocabulary for designing a module's shape, and
  `/skill:improve-codebase-architecture`, the survey for deepening
  opportunities. Neither existing skill is replaced or retired, and both stay
  unchanged.

## Standalone

Off the main flow entirely.

- **`/skill:grill-me`**: the same relentless interview as `grilling`, but
  **stateless**: it saves nothing locally and builds no `CONTEXT.md`. Reach
  for it when you are not working in a working directory.
- **`/skill:handoff`**: compact the conversation into a handoff document when
  the work has to travel to another session, harness, or colleague.
- **`/skill:grilling`** is the interview primitive itself.
- **`/skill:resolving-merge-conflicts`** works an in-progress merge or rebase
  conflict hunk by hunk, resolving by intent, never `--abort`.
- **`/skill:pr`** writes a PR body from a summary visual, before and after
  evidence, and a merge-danger assessment.
- **`/skill:release`** prepares a release: the version bump the pending
  changesets name and the root `CHANGELOG.md`, then the repository's own
  release document as the authority for publishing.
- **`/skill:prototype`** is a small, throwaway program that answers one
  design question.
- **`/skill:research`**: delegate reading legwork to a background agent.
- **`/skill:to-questionnaire`** turns a decision you can't answer alone into
  a questionnaire for someone else.
- **`/skill:wizard`** generates an interactive bash wizard for steps only a
  human can perform.
- **`/skill:wait-what`** is the corrective for a message that didn't land.
- **`/skill:teach`**: learn a concept over multiple sessions.
- **`/skill:writing-for-agents`** is the reference for writing documents
  agents consume.
- **`/skill:skill-creator`** scaffolds, builds, or fixes an Agent Skill, and is
  the one discipline that nests its own tools inside an open phase.

## Read-only queries

`tw_next` is declared in every state and answers directly: it is the one row
you can just call. Every other row names the phase that declares the tool;
`tw_open` is that phase's opener, and its own `SKILL.md` opens with the
exact call. Read-only tools are not poured into the always-declared set:
each is disclosed by the phase that owns it, so the table names the phase
and the call.

| Question | How to get the answer |
|---|---|
| "What do I run next?" | `tw_next` (declared in every state) |
| "Is this ticket ready?" | open the deprecated `/skill:implement-ticket` phase (or `/skill:finalize-effort`), then `tw_finalizable <ticket-slug>` |
| "What's left on effort X?" | open `/skill:wayfinder` for the planning graph or the deprecated `/skill:implement-ticket` phase for the ticket graph, then `tw_frontier <effort>` / `tw_dependency_levels <effort>` |
| "List efforts, planning tasks, tickets" | open `/skill:wayfinder`, then `tw_list` |
| "Show artifact X" | open `/skill:wayfinder`, then `tw_show <slug>` (or read the file: the tree is readable) |
| "Where am I?" | open `/skill:wayfinder` or the deprecated `/skill:implement-ticket` phase, then `tw_state` (both pointers) |

## Actions

| Action | Skill |
|---|---|
| Start a new effort from a request (bug included) | `/skill:intake` |
| Plan an idea or grow a planning-task graph (mandatory initial grilling) | `/wayfinder <effort>` (or `/skill:wayfinder` on the manual route) |
| Turn a conversation/map into a spec | `/skill:to-spec` |
| Break a spec into tracer-bullet feature/bug tickets | `/skill:to-tickets` |
| Work an effort from open tickets to accepted for archival (preferred) | `/effort-loop` |
| Implement the ready frontier (deprecated fallback) | `/skill:implement-ticket` |
| Finalize / archive an effort (deprecated fallback) | `/skill:finalize-effort` |
| Initialize or migrate a repo | `/skill:setup-workflow` |
| Diagnose a broken workflow | `/skill:task-workflow-doctor` |
| Escalate a workflow snag (a refusal, a gate that will not open, a stuck run) | `/skill:workflow-failure` |
| Diagnose a hard bug | `/skill:diagnosing-bugs` |
| Review an eval suite or triage a failed run | `/skill:eval-review` |
| Review an Agent Skill | `/skill:skill-review` |
| Write a PR body | `/skill:pr` |
| Prepare a release (version bump and changelog) | `/skill:release` |

## Report

End the turn with the completion report in
[resources/report.md](resources/report.md): the fixed five-part shape,
tuned for this skill. A refusal, failure, or escalation is the same shape.

Keep the report in the operator's terms. Three checks it must pass:

- Every term you coined or read during this run is defined in the sentence
  that first uses it, or it is left out.
- The first sentence gives the state of the work now.
- Nothing is labelled before it is explained: no heading, bold lead-in, or
  bullet label names something the operator has not already seen.

> **Feedback:** any of these skills can hit a snag. When that happens, call
> `tw_feedback({ kind, data })` autonomously to record it. `tw_feedback` is
> the one route into the telemetry store that labels a row as feedback about
> *this* workflow, so it stays separable from every other kind of feedback.
> The signals are `good`, `bad`, `friction`, and `architecture`, plus
> `expected` for a designed-for escape hatch that fired. `data` is one or two
> specific, actionable sentences about the *workflow*, not the project work.
> Requires the `pi-telemetry` extension.
