---
type: task
subtype: grilling
title: Settle the four schema edge rules carried forward from the roundtrip prototype
status: stable
workflow_state: done
blocked_by: []
---

## Decision to settle

Four schema questions were carried forward as "Open spec questions" from the `diff-update-roundtrip` review and were never ruled on. The reconcile pass found them inside a Decisions bullet, where the spec would have had to settle them, which its boundary forbids. This task gives them a proper grilling record with rulings that name their source.

## Parent decisions it depends on

`architecture-schema` fixed the document format and the strict hierarchy of change tiers. `diff-update-roundtrip` introduced strict partitioning (a subdivided unit owns nothing directly; its children tile its scope as disjoint sets), the proposal mechanism, and carried these four questions forward. `schema-amendments` added undeclared-edge statuses, exceptions, external rules, prose recheck flags and the tier floor with a raise. `real-repo-fit` exercised those on this repository with flat units (no subdivision), so these four were not touched.

## What this session must pin down

1. **Naming the leftover sub-unit.** Strict partitioning requires leftover files that match no child to belong somewhere. What is that sub-unit called, and who creates it?
   - Recommended: a fixed child named `<parent>/rest`, created by the tool when leftover files exist, never left to the agent to name. Fixed so two runs produce the same name and diff can compare.
2. **Whether a declared relationship covers the subtree.** If a parent unit declares a relationship to target X, do observed edges from its children to X count as covered by that declaration, or must each child declare its own edge?
   - Recommended: the parent's declaration covers its whole subtree, so a declaration at the highest unit suffices; a child's observed edge to X is not an undeclared side channel.
3. **All children removed, then update.** If a diff removes every child of a subdivided unit, what does update write?
   - Recommended: the parent collapses into a leaf unit (its selectors already cover the scope), rather than staying a subdivided unit with no children.
4. **Root provider counts during review.** The root index records provider counts from the last extraction. Review may re-render diagrams and rewrite prose. Does review refresh those counts?
   - Recommended: the counts are tool-derived and refreshed only by a fit or diff run; review never edits them.

## Downstream work this may create

Rulings here complete the schema rules the specification must restate, after which the map is reconciled and the ready flag set.

## Notes

### Settled, 2026-12-30

#### Q1 Leftover files in a subdivided unit: refuse, do not invent a `rest` child

There is no implicit sub-unit. Strict partitioning is enforced by refusal: when a subdivided unit has files that match no child, any operation that checks the unit (fit, diff, validate) refuses and names the unmapped files, telling the model to create a sub-unit for them. The operator's reason: an implicit `<parent>/rest` child would let the model take the easy way out every time; a refusal forces it to think about what the leftover files actually are. Rejected: an automatic `<parent>/rest` child created by the tool; the parent keeping the leftovers; a freely named leftover child.

#### Q2 Declared relationships cover the subtree

A parent's declared relationship to X covers observed edges from every descendant in its subtree, so a declaration at the highest unit suffices and a child's observed edge to X is covered, not an undeclared side channel. Observed child edges still appear in the diagrams and Observed sections. Rejected: per-unit only, where a subdivided parent's declaration would cover nothing; subtree coverage only when the child declares nothing of its own.

#### Q3 All children removed: update collapses the parent to a leaf

When a diff removes every child of a subdivided unit, update writes the parent as a leaf unit: its selectors already cover the whole scope, and the change record notes the collapse. Rejected: refusing update while the parent is left subdivided with no children; removing the parent with its children.

#### Q4 Root provider counts: tool-derived, never edited in review

The provider and count records in the root index are refreshed only by a fit or diff run; review may rewrite prose and re-render diagrams but never edits the counts. Rejected: review recomputing the counts; removing the counts from the root index.

#### Consequence

These four were the "Open spec questions carried forward" in the `diff-update-roundtrip` decision. With them settled, the planning frontier is empty and the map goes to its reconcile pass before the ready flag is set.
