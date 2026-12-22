---
type: ticket
subtype: feature
title: Extract the wayfinder reconcile step into a shared resource
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

## What to build

The wayfinder skill's reconcile step moves out of the skill text into
`skills/engineering/wayfinder/resources/reconcile.md`, so the skill and the
`/wayfinder` command read one copy of the instructions. The skill text keeps its
behaviour, points at the resource for the reconcile step, and gains the sentence
naming `/wayfinder` as the other entry point.

## Acceptance criteria

- [ ] The reconcile instructions live in the resource file, with the same content the skill carried.
- [ ] The wayfinder skill points at the resource for that step and otherwise behaves as before.
- [ ] The skill text names the `/wayfinder` command as the other entry point.
- [ ] The resource directory's docs and references stay consistent (no broken pointer).

## Blocked by

- None (can start immediately)

## Implementation notes

Moved the wayfinder reconcile instructions verbatim into skills/engineering/wayfinder/resources/reconcile.md (heading `# Wayfinder Planning Resource, Reconcile`, no frontmatter), so the skill and the /wayfinder command will read one copy. The skill's `## The reconcile pass` is now a condensed summary plus a relative link, and its entry-point paragraph names `/wayfinder` as the other route (drives the pass automatically) beside the manual `/skill:wayfinder` route. tests/wayfinder-reconcile-resource.test.ts pins the four criteria, including the directory sweeps (relative links resolve, non-subtype resources are linked from the skill, heading shape, docs-page resource paths exist); docs/engineering/wayfinder.md was left for the documentation sync ticket. A later ticket that adds a wayfinder resource must give it the heading and link it from SKILL.md, or the orphan sweep fails; the /wayfinder command injects resources/reconcile.md by that path.
