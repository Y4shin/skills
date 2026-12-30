# task-workflow

A Pi package for planned, checked, long-running work. It turns one request into
one effort in your repository. It writes the plan, orders the work by
dependency, builds each part, and closes the effort with a review.

An effort is one directory under `docs/tasks/`. It holds the map, the
specification, the tickets, and the review for one piece of work.

The skills come from Matt Pocock's skills repository. This package adapts them
to the Pi agent, and adds a stronger workflow enforcement. The phase gates and
the file writers are tools, not instructions. See
[ADR 0001](./docs/adr/0001-largely-adopt-mp-skills.md) for the decision record.

## Install

```bash
pi install npm:@y4shin/pi-task-workflow
pi install npm:@y4shin/pi-telemetry
```

For a local checkout, use `pi install /path/to/this/repo`.

Both packages are necessary. The ticket chains use pi-subagents. Each shipped
subagent lists `tw_feedback` and `submit_feedback` in its tool allowlist: the
wrapper labels the row and then calls the store, and a nested call reaches only
a tool the child has active. On pi-subagents 0.84.0 every plain name in that
allowlist is a required child tool, and a child whose allowlisted tool never
registers fails its run at agent start with "requested unavailable child
tools": without pi-telemetry the shipped chains do not run, because every
chain child fails at agent start instead of recording workflow feedback.
Install pi-telemetry before dispatching the shipped chains. The session start
shows a warning when a package is missing.

Run this command one time in each repo:

```
/skill:setup-workflow
```

This command writes `docs/tasks/` at schema 5. It can also migrate an older
tree.

## How a request moves

Seven skills move a request to a closed effort, in this order. From the
ticket graph onward, the preferred path is the `/effort-loop` command
([below](#the-effort-loop)); `implement-ticket` and `finalize-effort` stay as
the deprecated fallback.

1. `/skill:intake` makes the effort. It records the request, writes the map,
   and adds one grilling task about the non-negotiables.
2. `/wayfinder` (or `/skill:wayfinder` for the manual route) asks the
   questions and writes each decision into the map. It stops when the
   planning frontier is empty. The frontier is the set of planning tasks that
   no other task blocks.
3. `/skill:to-spec` writes `spec.md` from the settled decisions.
4. `/skill:to-tickets` writes `architecture.md` and the ticket graph.
5. `/effort-loop` is the implementation and close path. It works the ready
   tickets in dependency levels, closing each in the same run (CI gate,
   changelog, done mark, merge), then runs the end-of-effort pass, the effort
   review, and the triage until nothing above a nitpick remains. It hands the
   effort back for your yes on the archive.
6. `/skill:implement-ticket` and `/skill:finalize-effort` stay as the
   deprecated fallback: `implement-ticket` builds the tickets in dependency
   levels and closes each in the same run; `finalize-effort` reviews the full
   effort, gives each finding one disposition, and archives the effort.

Each phase opens with `tw_open` and closes with `tw_close`. The tool refuses a
phase that opens out of order, and it names the correct next phase. Run
`tw_next` when you are not sure what comes next.

When a phase needs a tool its own toolset does not disclose, it calls
`tw_request_tool` with the tool and a reason. That puts a confirmation in
front of you: approval adds the tool for the rest of the phase, and the next
`tw_close` takes it back. Denials and grants are both recorded as workflow
feedback, so a phase that keeps asking for the same tool shows up in the store
instead of quietly working around the toolset.

Keep the planning phases (intake to to-tickets) in one session. Each
`/effort-loop` ticket starts with a new context.

To reorient without spending a model turn, type `/effort-status <effort>`.
It draws the effort's timeline in the transcript: every phase in order,
marked through, current or not started, with the current phase expanded into
its artifacts (done, in progress, next). The block is a custom entry, so it
never enters the model's context and stays in the transcript when you scroll.
An archived effort still renders. A name that matches nothing, or several
efforts, is refused with the candidates named, never guessed.

Inside an answer, the model reaches the same view through `tw_effort_state`.
It returns one line naming the effort, its current phase and the position
inside it, and draws the block the command draws in the transcript. One line
is the model's whole cost, and both surfaces read the same phase state through
the same renderer, so they cannot disagree.

While a phase runs, the line under your prompt shows it: the phase and the
position inside it, read from the artifact tree on every workflow tool call,
phase open, phase close, and session start. The detail level is
`taskWorkflow.status.live` in the Pi settings (`off`, `phase`, `position`,
`detail`; default `position`), and the project file wins over yours.

The last segment of that line is the one a model may write, through
`tw_status_note`: one short note about the work in flight, bounded to a single
line of 120 characters. It sits after everything the extension derived, so it
can never hide the phase or the counts, and it is cleared whenever a phase
opens or closes. Outside a workflow skill the note is the whole line, so a
session in a repository that never ran `/skill:setup-workflow` still has a
status surface. It is held in memory only and never written to disk, so two
agents in one directory cannot collide over it. The tool is not declared to
the model: `tw_open` grants it to every phase, and the `status-notes` skill
teaches when and how to write one. That skill is the shipped skill page for
the discipline.

## The effort loop

The `/effort-loop` command is the preferred path from the ticket graph to an
effort accepted for archival. Use it instead of the deprecated
`/skill:implement-ticket` and `/skill:finalize-effort` skills, which stay
reachable as the fallback.

Run `/effort-loop` in a live session once `/skill:to-tickets` has produced the
architecture document and the ticket graph:

```text
/effort-loop
```

It reads the artifact tree and derives which of the loop's three states the
effort is in: open implementation tickets remain, ready for review, or
reviewed and accepted for archival. Nothing about the three states is stored
in `docs/tasks/state.yaml`, so a later invocation reads the tree again and
continues from the state it finds.

While implementation tickets remain, the loop works each ready ticket through
its own chain and inlined close-out, one ticket at a time in dependency level
order, with no operator turn between tickets. When no ticket remains, it runs
the end-of-effort pass, the holistic effort review, and the triage: findings
above a nitpick become implementation tickets the loop then works, nitpicks
are recorded and never ticketed, and the loop repeats until nothing above a
nitpick remains. The ticket budget, `taskWorkflow.loop.ticketBudget` in the
project settings (default 5), caps the tickets the loop may create after the
first review: a review round creates at most the remaining allowance and the
loop stops for budget only when triage proposes more tickets than that
allowance permits, so a spent budget with no new proposals still reaches
acceptance.

The loop's settings live in
[`docs/workflow-settings.md`](docs/workflow-settings.md): the command gate
(`taskWorkflow.commands`), the per-role model map (`taskWorkflow.models`),
the ticket budget and the ticket escalation ladder
(`taskWorkflow.loop.ladder`). A ticket that outruns its wall-clock budget
climbs the ladder: a second run at half again the budget, then the diagnostic
agent, then a clamped redeploy. Architecture, specification, scope, and
product deviations are recorded in a deviation ledger, carried to later
tickets and the reviewing briefs, and rendered in one end-of-effort
reconciliation view across the report, the hand-back, and the finalize review
body; a spirit contradiction with a feasible in-scope
fix is sent back to the implementation worker with guidance, and only an
infeasible or unjustified one climbs. A failing command gate, a refresh conflict, and a landing conflict go to a
bounded mechanical repairer within the same recovery allowance, which commits
the accepted paths, continues a conflicted rebase, re-runs the gate and
verification when source changed, retries landing, and records a repair journal
row; closeout CI fix-forward writes the same repair row, the loop report shows
repair counts and outcomes, and a needed contract change is recorded as a
deviation instead of applied.
The final hand-back offers redeploy, split, or return to planning.

The loop stops and hands the effort back to you at a ready human-owned ticket,
planning work discovered mid-implementation (which points you at `/wayfinder`),
an uncertainty stop (where it reads the uncertainty file
your TDD worker left, puts its contents to you, records your resolution
through `tw_resolve_uncertainty`, and resumes the chain with the resolution as
extra context; when no live session can answer, the report carries the
contents and the stop stands), a red CI gate, a deviation from a ticket's
spirit whose in-scope fix is infeasible or unjustified, an out-of-scope or
large coherence refactor, a candidate follow-up effort, a
missing command config (the gate stops with recommended commands and writes
nothing), triage proposals beyond the remaining ticket budget, or a failed or
malformed step.

The loop never archives the effort, writes the changesets, or lands the effort
branch. When the review leaves nothing above a nitpick, it marks the review
artifact accepted for archival, enables the close tools, and hands back with a
timeline entry and a compact summary: the archive, the changesets, the
landing, and the reconciliation of the recorded deviations stay with your yes
on the main thread.

No ending leaves you to paste a warning by hand. Only that accepted hand-back
sends the compact summary; every other ending (a refusal the loop derived
before it drove anything, a preflight hold, a chain failure, an operator stop,
or an end state that is not accepted-for-archival) also puts the rendered
report into the main-thread agent's context and triggers a turn on it. The
report names the refusal reason, and a verification refusal that climbs the
ladder carries the verifier's findings in the escalated failure detail. The
message adds one instruction: investigate the cause and propose a fix, and
change nothing (no code, no branch, no loop rerun) until you give explicit
permission. Print mode sends no message, so there the
report text stays the command's output.

## What the repo holds

```
docs/tasks/
  state.yaml          schema version, and the state pointers
  <effort>/
    map.md            destination, constraints, decisions, fog, non-goals
    spec.md           the settled statement of the work
    architecture.md   interface contracts, when the tickets need them
    tasks/<slug>/     planning tasks
    tickets/<slug>/   implementation tickets
    review.md         the effort review, and each finding's disposition
  archive/<effort>/   the closed effort, still readable
```

The `tw_*` tools are the only writers of this tree. The extension refuses
`write` and `edit` on `docs/tasks/**`. The plan is part of your diff, so a
reviewer can read it.

## When to skip it

This workflow has a cost. A small change takes less time without it. Use it
when the work continues across sessions, needs a review, or passes between
people. For small work, use only the disciplines: `/skill:tdd`,
`/skill:code-review`, `/skill:diagnosing-bugs`.

## Work repos

The package installs for all repos. It disables its workflow in a work repo,
based on the git origin: the planning skills are stripped, the `tw_*` writers
never register, and a gated name is refused by `tw_open`. A small passive
surface stays (the opener, the closer, the feedback wrapper, the status note,
`notify_user`, and skill-creator with its bundled tools), so `skill-creator`
still works there and the status line still has a manual note: the note is
held in memory for the session and never written to disk. You do not configure
per repo. Read [`docs/repo-gating.md`](docs/repo-gating.md).

One known limitation: the eleven gated workflow skills still show in `/help` in
a work repo (`skill-creator` is not stripped). Explicit `/skill:<name>` calls
for those eleven are blocked.

## Skills

`package.json`'s `pi.skills` is the set that ships. A user-invoked skill runs
only when you type `/skill:<name>`. A model-invoked skill runs on a model
decision, or when you type it.

Both lists are grouped by bucket (engineering first, then productivity) and
alphabetical by name inside a bucket, and the suite holds them to that order.
Put a new skill where the rule puts it. The two bucket READMEs are the one
exception: they keep their authored order, because the engineering list follows
the phases a request walks.

### User-invoked

- [architecture](./skills/engineering/architecture/SKILL.md)
- [improve-codebase-architecture](./skills/engineering/improve-codebase-architecture/SKILL.md)
- [intake](./skills/engineering/intake/SKILL.md)
- [release](./skills/engineering/release/SKILL.md)
- [setup-workflow](./skills/engineering/setup-workflow/SKILL.md)
- [to-spec](./skills/engineering/to-spec/SKILL.md)
- [to-tickets](./skills/engineering/to-tickets/SKILL.md)
- [wayfinder](./skills/engineering/wayfinder/SKILL.md)
- [grill-me](./skills/productivity/grill-me/SKILL.md)
- [handoff](./skills/productivity/handoff/SKILL.md)
- [teach](./skills/productivity/teach/SKILL.md)
- [wait-what](./skills/productivity/wait-what/SKILL.md)

### Model-invoked

- [architecture-core](./skills/engineering/architecture-core/SKILL.md)
- [codebase-design](./skills/engineering/codebase-design/SKILL.md)
- [code-review](./skills/engineering/code-review/SKILL.md)
- [diagnosing-bugs](./skills/engineering/diagnosing-bugs/SKILL.md)
- [domain-modeling](./skills/engineering/domain-modeling/SKILL.md)
- [eval-review](./skills/engineering/eval-review/SKILL.md)
- [finalize-effort](./skills/engineering/finalize-effort/SKILL.md): deprecated, the non-preferred fallback; prefer `/effort-loop`.
- [grilling](./skills/engineering/grilling/SKILL.md)
- [implement-ticket](./skills/engineering/implement-ticket/SKILL.md): deprecated, the non-preferred fallback; prefer `/effort-loop`.
- [pr](./skills/engineering/pr/SKILL.md)
- [prototype](./skills/engineering/prototype/SKILL.md)
- [research](./skills/engineering/research/SKILL.md)
- [resolving-merge-conflicts](./skills/engineering/resolving-merge-conflicts/SKILL.md)
- [skill-creator](./skills/engineering/skill-creator/SKILL.md)
- [skill-review](./skills/engineering/skill-review/SKILL.md)
- [status-notes](./skills/engineering/status-notes/SKILL.md)
- [task-workflow-doctor](./skills/engineering/task-workflow-doctor/SKILL.md)
- [task-workflow-overview](./skills/engineering/task-workflow-overview/SKILL.md)
- [tdd](./skills/engineering/tdd/SKILL.md)
- [wizard](./skills/engineering/wizard/SKILL.md)
- [workflow-failure](./skills/engineering/workflow-failure/SKILL.md)
- [operator-communication](./skills/productivity/operator-communication/SKILL.md)
- [to-questionnaire](./skills/productivity/to-questionnaire/SKILL.md)
- [writing-for-agents](./skills/productivity/writing-for-agents/SKILL.md)

## Where to read next

- [task-workflow-overview](./skills/engineering/task-workflow-overview/SKILL.md)
  is the router. It names the skill for your situation.
- [`CONTEXT.md`](./CONTEXT.md) is the vocabulary: effort, map, frontier,
  planning task, implementation ticket.
- [`docs/repo-gating.md`](docs/repo-gating.md) is the gate in full.
- [`docs/git-workflows.md`](docs/git-workflows.md) is the branch model in full:
  the two bundled profiles and the three `taskWorkflow.git` keys.
- [`docs/workflow-settings.md`](docs/workflow-settings.md) is the loop's
  settings in full: `taskWorkflow.commands`, `taskWorkflow.models`, the ticket
  budget and the escalation ladder.
- [`docs/releasing.md`](docs/releasing.md) is the release flow in full.

## Development

```bash
npm install
npm test
npm run typecheck
npm run typecheck:tests
```

## Releasing

Push a `vX.Y.Z` tag to start a release. A merge to `main` releases nothing.
[`docs/releasing.md`](docs/releasing.md) explains the flow in full: what a
changeset is, what each half refuses, the two-job workflow, and the 2FA
approval that is what puts a version live.

```bash
/skill:release           # version bump, CHANGELOG.md, consumes the entries
./scripts/release.sh     # checks, commit, tag, push
```

Those two steps in that order are the release, and there is no other way to
finish one. The changeset is not something a release writes: the effort close
authors it (`/skill:finalize-effort`), and `/skill:release` reports the pending
entries and applies the version bump and the root `CHANGELOG.md` from them. The
script finishes that release and refuses a worktree with no applied bump, so
the skill is the only thing that versions.

Cut the release from `main`. The script refuses any other branch, so merge
your work first, and it refuses a `main` that is behind `origin/main`.

The tag starts `.github/workflows/release.yml`. That workflow tests the code
and stages the version through npm Trusted Publishing (OIDC, no token). A
maintainer approves the staged version with 2FA. The version goes live only
after the approval.

Two steps are manual, and they run one time:

1. Publish the first version by hand, because npm accepts a Trusted Publisher
   only for an existing package:

   ```bash
   npm login
   npm publish --access public
   ```

2. On npmjs.com, open the package settings and add a GitHub Actions trusted
   publisher. Use owner `Y4shin`, repository `skills`, workflow `release.yml`,
   and no environment. Leave both allowed-action boxes empty. The connection
   expires after two days when its first publish fails, and you cannot edit it
   later.

## License

MIT. See [`LICENSE`](./LICENSE).
