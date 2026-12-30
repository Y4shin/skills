---
name: architecture
description: "Fit a reviewed architecture description over a codebase, or update an existing description to current HEAD, then review the candidate and promote it on approval. User-invoked, with the fit and update modes and the review loop."
disable-model-invocation: true
---

# Architecture

Every message to the operator follows the `operator-communication`
skill: load it before your first message.

If a `tw_*` tool or the workflow misbehaves, refuses you, or otherwise surprises you, invoke the `workflow-failure` skill before improvising.

This skill is the standalone architecture capability. It has two modes,
`fit` and `update`, and one review loop. It describes a codebase's
architecture as a reviewable document and keeps that document current; it
makes no judgement about whether the architecture is good.

For the description shape, selectors, vocabulary, and refusal rules, delegate
to the `architecture-core` skill. Do not restate or duplicate its schema here.

## Open first

Every run starts by opening the skill: call `tw_open` with
`{ skill: "architecture" }`. The opener discloses the architecture tools and
`tw_close` takes them back. There is no effort tree required, so the skill
opens in any repository.

The tool surface it discloses:

- `arch_fit { destination, describe_commit? }` fits and writes a new
  description, with its report beside it.
- `arch_update { source_dir, tier_raises? }` compares the source
  architecture's base commit to `HEAD` and writes the candidate plus its
  review-aid layer over the source path in the working tree.
- `arch_validate { architecture_dir, source_dir? }` checks a description
  directory against the schema rules; passing `source_dir` also checks that a
  candidate's prose basis did not move.
- `arch_review { action, architecture_dir, ... }` runs the crit review round
  with `request_review`, `collect`, and `reply`.
- `arch_promote { source_dir, confirm? }` validates the closed state, strips
  the review aids, swaps the legend, writes the prose basis, updates the
  described commit and replacement history, and commits the promoted copy.
- `tw_feedback` rides along so an open phase can always report friction.

The architecture tools write only inside the chosen architecture directory and
the report beside it. They never write source files, skills, or configuration,
and a clean architecture is written only by `arch_promote`.

## Mode: fit

`/skill:architecture fit` fits a new architecture over a codebase at clean
`HEAD`. Ask once where to write the result, suggesting
`${REPO_ROOT}/docs/architecture/` to the operator and accepting any path,
including one outside the repository, and pass it as `destination` to
`arch_fit`. The described commit defaults to the analyzed `HEAD`; pass
`describe_commit` to record another ref, which the tool resolves through
`git rev-parse --verify <ref>^{commit}` and records as a numbered assumption
when it differs from the analyzed commit.

Analyze the committed state only: when the working tree is dirty, the tool
uses a detached worktree at `HEAD` so uncommitted work is neither analyzed nor
touched. `arch_fit` grounds the description in the facts (units, sub-units,
source ownership, relationships, and coverage), drafts the authored intent
(prose, declared relationships, intended APIs, external rules, exceptions),
writes the whole description and its report at `dirname(destination)/report.md`,
and validates what it wrote. The generated Observed section records the external
packages each unit imports and states what the authored allow and forbid rules
established; a fitted unit starts with empty rules rather than treating every
observed package as allowed. It refuses a destination that already holds an
architecture or any other entry, so never overwrite an existing architecture.
Correct whatever the returned validation refusals name in the written
description, re-check it with `arch_validate`, and hand the destination to the
operator as one reviewable document.

The report carries an `## Assumptions` numbered list, and each entry names
where the assumption landed as `path.md:line` so the review can seed one
comment on the landing and one on its report entry.

## Mode: update

`/skill:architecture update` carries an existing architecture forward to
current `HEAD`. Always ask the operator where the source architecture is and
pass it as `source_dir` to `arch_update`. Refuse when the source records no
valid base commit rather than guessing one.

Compare the facts extracted at the base commit with those at `HEAD`. Write the
candidate into the working tree beside the committed source as one ordinary
description, with the review-aid layer and the extended legend: tier badges,
highlighted changed lines and prose, `+ NEW EDGE` on newly declared
relationships, the prose recheck badge, and the changed diagram labels and
notes. Preserve the fitted assignments, refresh the tool-derived facts, add a
unit or sub-unit where new code fits nothing existing, draft every newly
observed edge as undeclared and `open`, and flag prose whose facts moved. The
refreshed Observed section re-checks each unit's preserved allow and forbid
rules against its observed packages and names any violation; an unpermitted
violation refuses validation with `external-rule-violation`. Prose basis is
copied verbatim from the source architecture and never recomputed by the model.

Raise a unit's change tier above the fact-implied floor through `tier_raises`,
each entry naming the unit, the tier, and a `why` with a file or symbol
reference. Write the report beside the source directory at
`dirname(source_dir)/report.md` with the same `## Assumptions` numbered list
and `path.md:line` landings. The committed source architecture is never
replaced by an update.

## Hard blockers

Stop the run mid-way only for a hard blocker and report it:

- the source architecture is missing or unreadable;
- the source records no valid base commit;
- the destination already holds an architecture or conflicting files;
- a required tool or fact provider is unavailable.

Everything else the code, the files, or git can supply: decide it, record the
assumption in the numbered list in the report and as a thread in the review,
and let the review correct it.

## The review loop

The review is the one interaction point. Run it with `arch_review` in
working-tree mode over the root index, every unit file, and the report:

1. `request_review` verifies the description and the prose basis, starts the
   crit session, seeds each assumption as a comment on the line where it
   landed and on its entry in the report, and returns at once. Tell the
   reviewer to open the Unstaged diff scope for the rendered before-and-after
   view. The agent is notified when a round finishes; do not call `collect`
   while a round is in progress.
2. After a finished round, call `collect` to read the stored state and
   comments. A resolved thread keeps the candidate; a correction applies the
   correction retroactively to the candidate. Post clarification or replies
   with `reply`, and never resolve a thread: the reviewer's own resolution
   and approve click are the record of agreement.
3. Revise the candidate and continue the round with another `request_review`
   call, which resumes the stored session and re-reads the edited candidate at
   each round boundary. Repeat until the reviewer approves.

A fresh review (`fresh: true` or `resume: false`) discards the stored session
only after the operator confirms once, and a declined confirmation fails the
call. The review state lives at `<architecture_dir>/review-state.json` so a
review survives a commit, a push, and a resumed session.

## Promotion on approval

The reviewer's approve click is the authoritative handoff. Promotion runs only
after it, through `arch_promote { source_dir, confirm? }`.

Promotion is mechanical. It refuses while any undeclared edge is open, any
prose recheck is open, or the stored review state shows a round in progress,
unresolved comments, or a finished round that was not approved. On approval it
strips the review-aid layer byte for byte, swaps the extended legend back to
the regular legend while the model's own pictograms stay, recomputes and
writes each unit's prose basis from the facts at the described commit,
normalizes the unit form, sets the new described commit, drops `base_commit`,
and appends the `replacement_history` entry to the root index. It then commits
the promoted copy with a pathspec scoped to the description directory and
excluding `.crit`.

Ask the operator once for explicit confirmation before replacing an existing
source architecture. Leave `confirm` omitted so the tool asks in its
confirmation dialog once; pass `confirm: true` only after the operator has
confirmed in conversation, and pass `confirm: false` to decline. A declined
confirmation leaves the description files and `HEAD` untouched.

## Refusals and errors

When a tool refuses, report its exact refusal and the rule or field it names;
fix the description or the argument rather than working around the rule. A
validation refusal from `arch_validate` names the offending unit or file and
the fix; correct the description and validate again.

Crit is resolved and managed by the review tool. When the operator rejects the
crit download, the call fails with the message that the user rejected the
download, that the run must abort and report it cannot continue without crit,
and that the user can install crit or retry and approve. Report that the run
cannot continue without crit, and tell the operator they can install crit
themselves or ask you to retry and approve the download. Do not install crit
on `PATH` and do not improvise a second review tool.

## Validation

Run `arch_validate` on a description directory before presenting it and again
before promotion. It checks the settled rules and returns accept or the exact
refusals, each with its rule and the offending unit or file. Pass `source_dir`
when validating a candidate so a moved prose basis is refused.
