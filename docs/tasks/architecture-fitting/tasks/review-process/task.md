---
type: task
subtype: grilling
title: Settle how crit carries the review loop for architecture fitting
status: stable
workflow_state: ready
blocked_by:
- crit-review-tool
---

## Decision to settle

How the review of an architecture artifact is run through `crit` (https://github.com/tomasz-tomczyk/crit), given what `crit-review-tool` establishes about the tool. The operator settled in `interaction-budget` that a run completes on its own, records its assumptions, and hands the artifact to the operator, who reviews and asks for revisions until satisfied. This task fixes how that loop actually works when the review surface is `crit`.

## Parent decisions it depends on

`interaction-budget` set the shape: one behaviour, no profiles; complete the run, record assumptions in a numbered list with inline notes where they landed, correct self-evident mismatches without ceremony, and treat intent-dependent decisions as assumptions to be corrected at review. `crit-review-tool` establishes what `crit` can do and how a review comes back out. `skill-surface` settled the skill shape (one user-invoked `architecture` skill with fit, diff and update modes plus a model-invoked `architecture-core`) and its remaining contract items wait on this one.

## What this session must pin down

- What the operator does in `crit` (comments, threads, resolutions) and what the agent does with the result: how comments attach to specific units, lines, assumptions, and open items, and how the agent turns them into changes.
- How a revise-and-re-review round is opened and closed: who declares the loop finished, and what state in `crit` (unresolved comments, a status) marks a round as still open.
- What survives the loop into the clean architecture: whether review comments and inline notes are stripped, and where a corrected assumption's decision persists so the next diff sees it.
- Whether `crit` is the required review surface for the architecture skill, an option, or the only supported one.
- What this means for the skill prose, the core skill's contract, and the tool surface.

Out of scope: using `crit` for other workflow parts (tickets, reviews of code changes and so on).

## Recommended starting answer

Deferred until `crit-review-tool` reports. The shape to fill in: the architecture skill writes the artifact plus a numbered assumption list, the operator reviews in `crit`, the agent reads the comments back, revises, and repeats, and the review layer is stripped on the final pass into the clean architecture.

## Downstream work this may create

It completes the review side of `skill-surface`, after which the planning frontier is empty and the map can be reconciled for the specification.
