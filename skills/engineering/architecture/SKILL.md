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
makes no judgement about whether the architecture is good. Use the
`architecture-core` skill for the description schema, vocabulary, and refusal
rules.

## Open first

Every run starts by opening the skill: call `tw_open` with
`{ skill: "architecture" }`. The opener discloses the architecture tools and
`tw_close` takes them back. There is no effort tree required, so the skill
opens in any repository.

The architecture tools write only inside the chosen architecture directory and
the report beside it. They never write source files, skills, or configuration,
and a clean architecture is written only on promotion.

## Mode: fit

`/skill:architecture fit` fits a new architecture over a codebase at clean
`HEAD`. Ask once where to write the result, suggesting
`${REPO_ROOT}/docs/architecture/` and accepting any path, including one
outside the repository. Record the described commit in the root index.

Analyze the committed state only: when the working tree is dirty, use a
detached worktree at `HEAD` so uncommitted work is neither analyzed nor
touched. Static analysis grounds the facts: units, sub-units, source
ownership, relationships, and coverage. Draft the authored intent (prose,
declared relationships, intended APIs, external rules, exceptions), validate
the description, and hand it to the operator as one reviewable document with a
report beside it carrying the numbered assumptions. Never overwrite an
existing architecture.

## Mode: update

`/skill:architecture update` carries an existing architecture forward to
current `HEAD`. Always ask where the source architecture is. Refuse when the
source records no valid base commit rather than guessing one.

Compare the facts extracted at the base commit with those at `HEAD`. Write the
candidate into the working tree beside the committed source as one ordinary
description, with the review-aid layer and the extended legend: tier badges,
highlighted changed lines and prose, `+ NEW EDGE` on newly declared
relationships, the prose recheck badge, and the changed diagram labels and
notes. Preserve the fitted assignments, refresh the tool-derived facts, add a
unit or sub-unit where new code fits nothing existing, draft every newly
observed edge as undeclared and `open`, and flag prose whose facts moved.
Prose basis is copied verbatim from the source architecture and never
recomputed by the model.

## The review loop

The review is the one interaction point. Run the crit review over the root
index, every unit file, and the report. Present the working-tree diff of the
source architecture against the candidate, with the rendered before-and-after
view. Seed each assumption as a comment thread on the line where it landed and
on its entry in the report. Reply to comments and never resolve them: the
reviewer's own resolution and approve click are the record of agreement.

When the reviewer finishes a round, read the resolved and replied threads and
persist the decisions into the artifact. A resolved thread keeps the
candidate; a correction applies the correction retroactively. Then continue
the round on the revised candidate.

## Promotion on approval

Promotion is mechanical and runs only after the reviewer approves. Refuse
while any undeclared edge is open, any prose recheck is open, or any review
comment is unresolved. Strip the review-aid layer, swap the extended legend
back to the regular legend, recompute and write each unit's prose basis from
the approved facts, normalize the unit form, set the new described commit,
and append a replacement history entry to the root index. Ask once for the
operator's explicit confirmation before replacing the source architecture;
otherwise leave the source untouched.

## Validation

Run `arch_validate` on a description directory before presenting it and again
before promotion. It checks the settled rules and returns accept or the exact
refusals, each with its rule and the offending unit or file. Pass the source
directory when validating a candidate so a moved prose basis is refused.
