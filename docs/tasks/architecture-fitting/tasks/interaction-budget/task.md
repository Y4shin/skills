---
type: task
subtype: grilling
title: Spend the operator's attention only where the code cannot answer
status: stable
workflow_state: done
blocked_by: []
---

## Decision to settle

How the architecture capability keeps operator interaction to a minimum while keeping the operator's authority over the decisions that are genuinely theirs. The operator's position, recorded during the `skill-surface` grilling: if the agent has to keep asking at many points, it stops earning its keep, because the operator could do the work manually for the same cost. The `skill-surface` answer that asks only what an operation cannot derive is right but not enough on its own; this task settles the mechanisms that take the asks out of the loop.

## Parent decisions it depends on

`non-negotiables` fixed guided fitting, explicit authority handoff and update as markup removal. `schema-amendments` fixed the statuses (`open`, `accepted`, `rejected`), the exception list, prose recheck flags, and the tier floor with a raise. `real-repo-fit` exercised all of them on real data and showed how many rulings the first diff carried: three undeclared edges, four unit proposals, two unowned files, four prose recheck flags, one retired declaration and one cycle.

## What this session must pin down

- An interaction budget: how many operator rounds per operation are acceptable, and whether the budget can be spent in one place.
- Which decisions are never asked because they can be derived from the architecture files, git, or repository configuration, and which are always asked.
- The mechanisms that turn a pile of individual rulings into one round, and the approval rule for each (accept unless vetoed, veto unless accepted, or explicit).
- Where defaults and policies live, so that one repository can be strict and another autonomous without editing skill prose.
- What the capability records so that no question is asked twice, and how a defaulted decision is surfaced later for revision.

## Choices already known

- Derivable answers should never be asked: the destination, described commit and source architecture are already recorded in the architecture files, so they can be read back instead of put to the operator. Fit asks once, at creation; later operations read.
- One review round per operation is possible: the diff already carries a single set of open items (undeclared edges, proposals, prose recheck flags, retired declarations), so a single review sheet can settle them all at once.
- Undeclared edges that match an authored rule need no ask: a rule that allows or forbids the external package, or a declared relationship covering the direction, answers the question mechanically. Only the edges no rule speaks to need a ruling.
- Unattended files need no ask when a directory convention resolves them, as the review did with `src/profiles` assigned to `core` by selector.
- A repository-level policy could choose strict versus autonomous behaviour, the way `taskWorkflow.commands` and `taskWorkflow.git` already configure other behaviour.
- A defaulted decision still has to be readable later, so a default is not the same as silence.

## Recommended starting answers (to select from and refine with the operator)

- **Derive before asking.** Every operation reads the architecture's own front matter (destination, described commit, source path) and asks only when it is absent or conflicts with what the operator passes.
- **One review sheet per operation.** All open items are collected into a single review artifact with a proposed ruling for each, so the operator answers once: accept the sheet, or change listed items. The sheet is the only operator round in a fit, a diff, and (for flags only) an update.
- **Propose and proceed for low-stakes items.** A default ruling is applied and recorded when the item is recoverable from rules, directory conventions or the previous decision: an undeclared edge covered by an allow rule is accepted, an unowned file under a known unit's directory is assigned by selector. The operator sees the applied rulings listed in the report, and any of them can be reversed later without redoing the work.
- **Always ask for the high-stakes items.** Authoritative replacement, a broader redesign, and anything that would delete or retire a declaration or an exception the operator authored. These are decisions per unit and per effort, not per file.
- **A policy setting.** One repository config value (strict, balanced, autonomous) that fixes how each category is answered, so an operating team can pick how much attention this costs.
- **Never ask twice.** A ruling is persisted in the architecture file that carries the item (as it already is for undeclared edges), so a later diff sees the decision and moves on.

## Downstream work this may create

It settles the mechanisms that the `skill-surface` answer depends on (the modes' review interactions and the tool surface that presents them). Together they finish the effort's planning and unblock the specification.

## Notes

## Settled, 2026-12-30

### How the capability treats operator attention

The agent carries every run through to completion on its own. There is no interaction budget and no policy setting: one behaviour everywhere. Where it would once have asked, it decides, records the assumption in the artifact, and leaves the assumption to review. The operator's review is the interaction point. A run stops mid-way only for a hard blocker, a case where no assumption is possible: the source architecture is missing or unreadable, the base commit cannot be resolved, the destination already holds conflicting files, or a required tool or provider is unavailable.

### The line between a correction and an assumption

Self-evident mismatches are corrected without ceremony. If a unit's boundary prose says the code does no file I/O while the code imports `node:fs`, the prose is simply wrong: the skill describes what the architecture actually is, so the text is corrected to match the code. The skill makes no judgments about whether an architecture is good and does not try to improve it; a skill that builds on the description may do that.

Changes that hinge on intent are assumed and put in front of the operator at review. An undeclared edge that appears because the code's structure really changed, a new cycle, a wider redesign that looks tempting: the agent assumes an answer, states what it assumed and why, and the operator corrects it at review if it was wrong. Acting on a corrected assumption happens then, retroactively if needed. Restated: not "which decisions need a question", but "which decisions are self-evident (do it) and which touch user intent (assume, present, correct at review)".

### How the assumptions are shown

A numbered list of assumptions in the report: what was assumed, the evidence, and the place in the artifact where it landed. Plus a short review note at that place in the artifact naming the assumption number, so a reader looking at a unit sees why its text changed.

### The review itself

The review is a review-and-revise loop on the produced artifact until the operator is satisfied. The mechanism for that loop is the open question: the operator wants the review done in `crit` (https://github.com/tomasz-tomczyk/crit), so it is split into a research task (`crit-review-tool`, install it locally and inspect what it can do) and a grilling task that follows it (`review-process`, how the review loop is run through it, first for architecture fitting only).

Rejected in this round: named profiles or a repository policy setting for strict versus balanced versus autonomous behaviour; a question-per-item sheet with stable ids and override pairs (replaced by the numbered assumption list and the review-and-revise loop); mid-run stops for intent-dependent decisions.

## Settled, 2026-12-30

### How the capability treats operator attention

The agent carries every run through to completion on its own. There is no interaction budget and no policy setting: one behaviour everywhere. Where it would once have asked, it decides, records the assumption in the artifact, and leaves the assumption to review. The operator's review is the interaction point. A run stops mid-way only for a hard blocker, a case where no assumption is possible: the source architecture is missing or unreadable, the base commit cannot be resolved, the destination already holds conflicting files, or a required tool or provider is unavailable.

### The line between a correction and an assumption

Self-mend evident mismatches are corrected without ceremony. If a unit's boundary prose says the code does no file I/O while the code imports `node:fs`, the prose is simply wrong: the skill describes what the architecture actually is, so the text is corrected to match the code. The skill makes no judgments about whether an architecture is good and does not try to improve it; a skill that builds on the description may do that.

Changes that hinge on intent are assumed and put in front of the operator at review. An undeclared edge that appears because the code's structure really changed, a new cycle, a wider redesign that looks tempting: the agent assumes an answer, states what it assumed and why, and the operator corrects it at review if it was wrong. Acting on a corrected assumption happens then, retroactively if needed. Restated: not "which decisions need a question", but "which decisions are self-evident (do it) and which touch user intent (assume, present, correct at review)".

### How the assumptions are shown

A numbered list of assumptions in the report: what was assumed, the evidence, and the place in the artifact where it landed. Plus a short review note at that place in the artifact naming the assumption number, so a reader looking at a unit sees why its text changed.

### The review itself

The review is a review-and-revise loop on the produced artifact until the operator is satisfied. The mechanism for that loop is the open question: the operator wants the review done in `crit` (https://github.com/tomasz-tomczyk/crit), so it is split into a research task (`crit-review-tool`, install it locally and inspect what it can do) and a grilling task that follows it (`review-process`, how the review loop is run through it, first for architecture fitting only).

Rejected in this round: named profiles or a repository policy setting for strict versus balanced versus autonomous behaviour; a question-per-item sheet with stable ids and override pairs (replaced by the numbered assumption list and the review-and-revise loop); mid-run stops for intent-dependent decisions.
