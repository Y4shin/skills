# Git workflows

The task workflow creates branches according to a **git profile**, a named
piece of data that says, for every phase and every implementation sub-agent,
which branch it must be on, and how an effort lands. A repository selects a
profile in settings; nothing in the skills hardcodes a branch name, so a
repository that names its branches differently is configured, not patched.

Three settings decide the behaviour, all under `taskWorkflow.git` in
`.pi/settings.json`, with `~/.pi/agent/settings.json` honoured as well. The
project file overrides the global file key by key, and the built-in defaults
come last.

## The three settings keys

```json
{
  "taskWorkflow": {
    "git": {
      "profile": "default",
      "trunk": { "develop": false, "main": "main" },
      "trunkMerge": "local"
    }
  }
}
```

- **`taskWorkflow.git.profile`** names the profile. The default is `default`.
- **`taskWorkflow.git.trunk`** names the trunk, the branch the effort branch is
  created off and landed into. `trunk.develop` is `false` when the repository
  has no develop branch, and then the trunk is `trunk.main`; a non-empty string
  instead names the develop branch, and then the trunk is that name. The
  defaults are `{ "develop": false, "main": "main" }`.
- **`taskWorkflow.git.trunkMerge`** is `local` or `handoff`, defaulting to
  `local`. `local` means the effort close merges into the trunk on your
  machine. `handoff` means it does not merge and does not delete the effort
  branch; it pushes the branch, opens a pull request on a `github.com` origin
  when `gh` is installed and authenticated, and otherwise prints the pull
  request for you to open.

An unknown value for any key is a **diagnostic**, not a crash. The value falls
back to its default, the diagnostics travel with the phase brief and appear in
the opener's result, and the workflow carries on with the documented behaviour.
The same holds for a profile file that is missing, not valid JSON, or shaped
wrongly: the resolver falls back to `default` and says so.

## The two bundled profiles

Two profiles ship as flat JSON files in the package, `src/profiles/default.json`
and `src/profiles/flat.json`. Each carries, per phase, an optional branch
template, optional opening and closing instructions, and an optional closing
branch gate, plus a merge flag and a push policy of `always` or `never`, and per
implementation sub-agent an optional branch template. Templates use `{effort}`
and `{ticket}`.

**`default`** is the profile a repository that configures nothing gets.

| Phase or agent | Branch required |
| --- | --- |
| `implement-ticket` | `effort/{effort}` |
| `finalize-effort` | `effort/{effort}` |
| `implement-preconditions`, `tdd-worker`, `slice-verifier`, `deviation-reporter`, `land-worker` | `ticket/{ticket}` |
| `intake`, `wayfinder`, `to-spec`, `to-tickets` | none |

Only `implement-ticket` carries a closing gate, because it is the phase that ends
on the branch it opened on. The effort close carries a branch requirement but no
closing gate: its `local` landing merges into the trunk and deletes the effort
branch before it closes, so a gate on that branch could never pass.

It carries the merge flag `--no-ff` and the push policy `always`, so the effort
close merges the effort branch into the trunk with a merge commit and pushes.
The flag is stored with its dashes, so the merge step the profile renders names
a flag `git merge` accepts as it stands. The land task the chain composes also
receives the flag as a pointer, but it never applies to ticket landing, which
is always one squash commit: the flag governs only the landing of the effort
branch into the trunk.

**`flat`** carries nothing anywhere: no branch requirement for any phase or
agent, no instructions, no opening or closing gate, no merge flag, no push
policy. Phases open on whatever checkout they find, no spawn is blocked on a
branch, and the effort close lands nothing, because no landing step is
configured. Choose it to keep the branches and habits a repository already has,
and to run the workflow in a directory that is not a git checkout at all, where
the guards can read no branch.

There are three branch levels in a repository with a develop branch, and two
without one: the trunk, one **effort branch** per effort, and one **ticket
branch** per ticket. There is no ticket landing branch: a finished ticket's
branch is squash-landed onto the effort branch as one semantic commit,
`ticket(<ticket-slug>): <title>`, and deleted only after that commit
succeeded. No merge commit and no WIP commit from the ticket branch enters the
effort branch history. The final landing of the effort branch into the trunk
keeps the profile's merge mode and merge flag.

The loop keeps ticket history linear without touching origin. Before
verification and again before landing it checks the ticket branch out and
rebases it onto the current local effort branch only when the branch is stale;
a current branch is a no-op and no fetch ever runs. A clean stale rebase
re-runs the command gate before verification and before landing; a current
branch does not re-run the gate. Every implementation cycle
also checks the ticket branch out at its top, so a verifier refusal or a
deviation send-back that re-enters the cycle after a failed landing or a
landing-conflict repair dispatches the worker on the ticket branch. When the
land worker's squash merge stops on a conflict, the landing contract reports
the conflicted paths explicitly and the worker leaves the merge in progress.
The loop dispatches the bounded
mechanical repairer on the conflicted paths within the shared recovery
allowance, commits the accepted paths, re-runs the command gate and
verification when source changed, and retries the landing; a retry that finds
the ticket diff already applied treats it as merged and deletes the ticket
branch only on success. A refresh conflict routes through the same repairer,
the in-progress rebase continues after the repair, and an exhausted or
unrepairable conflict aborts cleanly and climbs the escalation ladder with its
failure detail.

## What a branch step means

A phase learns its branch before it opens. `tw_phase_brief` takes a phase (or an
implementation sub-agent) and an effort, plus a ticket slug for ticket-shaped
work, and answers with the resolved branch, the step that creates it, and the
phase's instruction text. The phase performs the step and then opens; `tw_open`
reads the same resolution and refuses any other checkout. The implementation
phase asks it twice: once for itself (the effort branch), and once per ticket,
naming the worker that will run, to learn the ticket branch it creates and
checks out before dispatching the chain.

`/effort-loop` opens no phase, so it performs the effort branch step itself:
once per run, before the first ticket chain, the end-of-effort pass, or the
review loop, it creates a missing effort branch off the profile's trunk without
switching the checkout, because the chain's branch step checks out the ticket
branch right after. An existing effort branch is left untouched, and a profile
that names no branch (`flat`) creates nothing. The loop resolves the branch
through the same profile resolution the chain uses, so the branch it creates
and the branch the chain works on cannot drift. When the creation fails, the
run stops with a reason naming the branch and the base it was created off,
rather than git's own error. The ensure resolves with the next ready ticket's
slug when the round has one and without a ticket on a round that has no open
tickets, so a custom profile that names the effort branch template only on a
ticket-level agent row is covered on ticket rounds and not on a first round
that goes straight to the end-of-effort pass.

## What is refused

The guards block, they do not warn, and nothing latches: perform the step the
refusal names and retry the same call.

- **A phase the profile gives a branch refuses to open from anywhere else.**
  The refusal names the branch the checkout is on, the required branch, and the
  step that creates it. Under `default` that is the implementation phase and the
  effort close; under an operator profile it is whichever phases carry a branch,
  and under `flat` it is none of them.
- **An implementation spawn is blocked off the ticket branch.** Dispatching the
  chain, or launching one of the five implementation agents, from another
  branch fails that step before any worker starts, with a reason naming the
  branch to create and its base.
- **A phase the profile gates on closing refuses to close from anywhere else.**
  The closing gate is the second half of the branch gate: a run that drifted off
  its branch after the open (a worker's checkout, a hand-run `git checkout`)
  cannot release the phase from there. The close names the branch to check out,
  and retrying after it closes. Pass the effort to `tw_close` so the gate can
  resolve the branch its row names; a close that names no effort refuses rather
  than skipping the gate. Under `default` only `implement-ticket` carries one;
  the planning phases, the effort close, and every phase under `flat` carry
  none, so they close as before.
- **A checkout the session cannot read refuses the same way.** When no way to
  run git is available, or git fails, the phase does not open, a gated spawn
  is blocked, and a gated close refuses to release the phase, with a reason
  naming what could not be read, instead of passing with a warning. The
  recovery is making the read work again: the command the guard runs must
  answer the checked-out branch.
- **Raw `bash` git commands are not intercepted.** The phase gate and the spawn
  block are the enforcement points, so a hand-run `git checkout` moves the
  checkout and the next guarded call judges it like any other.

## What is pushed

The phase brief renders the push step from the profile's push policy, so nothing
in the skills carries a push command. With `always` the step names the command
for the branch the phase is on; with `never`, or with a profile that names no
policy at all, the step names no command, so the phase pushes nothing and the
commits stay local. `flat` therefore never pushes.

The trunk merge is the effort close's last step. `local` merges the effort
branch into the trunk with the profile's merge flag, deletes the effort branch,
and pushes the trunk when the brief's push step names a command. `handoff` skips
the merge and the deletion and pushes the effort branch when the brief's push
step names a command. When the host of the normalised origin is exactly
`github.com`, `gh` is installed and authenticated, and the push policy names a
push command (`always`), `tw_land_effort` opens a pull request from the effort
branch into the trunk with `gh pr create` and reports the URL. Every other case
(an unrecognised host, a missing or unauthenticated `gh`, a failed call, or a
push policy that names no push command) ends at the printed pull-request
instruction. Approval and merge stay with you: the landing never merges or
deletes the effort branch. The push step decides whether anything is pushed;
the trunk-merge mode decides which branch a `local` landing pushes.

Before it calls `gh`, the landing asks the `loop-pr-writer` agent for a title and
a body, dispatching it with the `pr` skill attached, given the effort branch's
diff against the trunk and the changeset entries the close wrote. Three files
sit under the effort's `.work/` directory, which is the archived effort's once
the close has archived it: `pr-body.md` holds the body alone, `pr-title.txt`
holds the one-line title, and `pr-diff.patch` holds the diff the writer's request
names (the request points at the file because a prompt pointer is one line). The
body file goes to `gh pr create --body-file` and the title to `--title`, so the
posted body never repeats its title as a heading. A rerun reuses both written
files and dispatches nothing, so a hand-edited `pr-body.md` is what gets posted:
delete it to have the writer run again. A `pr-body.md` that is empty or
whitespace-only is not a body, and a writer that returns one falls back the same
way, so the landing falls back to a short body composed from the effort title
and the landed tickets and posts it inline; the body and title files are then
not written. The same fallback applies when the dispatch fails or the session
offers no delegation bus. A failed dispatch can leave `pr-diff.patch` behind,
because the diff is written before the writer runs; a session with no delegation
bus writes no file at all. No mode dispatches the writer unless the landing is
going to open a pull request.
