---
name: architecture-core
description: "The architecture description procedure, schema rules, and vocabulary. Use when producing, reading, or checking an architecture description: unit hierarchy, selectors, authored front matter, fixed prose headers, refusal rules, and the mechanical prose recheck gate."
---

# Architecture core

Every message to the operator follows the `operator-communication`
skill: load it before your first message.

If a `tw_*` tool or the workflow misbehaves, refuses you, or otherwise surprises you, invoke the `workflow-failure` skill before improvising.

This skill owns the architecture description itself: the document shape, the
schema rules, the vocabulary, and the refusals that keep a description honest.
It carries no review responsibility and no operator-facing mode.
`/skill:architecture` puts the `fit` and `update` modes and the review loop on
top of it, and another workflow may wrap the same procedure by instructing
its agent to use this skill.

When a request needs the operator-facing `fit` or `update` flow or the review
loop, tell the user to run `/skill:architecture`; do not reproduce those steps
here.

## Procedure

Producing a description:

1. Ground the model in facts. Every unit, selector, relationship, and coverage
   line traces to provider facts with their producer, evidence tier, and
   commit. Report coverage gaps instead of claiming an absent edge where
   coverage is incomplete.
2. Shape the unit tree. Give each directory unit a `path-prefix` selector and
   each loose leaf a `path` selector, keep slugs unique among siblings, and
   keep a subdivided unit owning nothing directly.
3. Draft the authored intent. Write the front matter, the fixed prose headers
   in order, the declared relationships with their prose, the allow and forbid
   rules, and the exceptions, then let the generated `Observed` and `Diagram`
   sections carry only what the tools derived.
4. Validate. Run `arch_validate` when the architecture toolset is open, and fix
   every refusal it names before handing the description on.

Consuming a description:

1. Read the root index first for provenance, coverage, the described commit,
   and the replacement history, then each unit's authored front matter and
   prose, and treat `Observed` and `Diagram` as derived.
2. Ignore review-aid marks while reading; a candidate reads as the model it is.
3. Check with `arch_validate`, passing `source_dir` when comparing a candidate
   against its source architecture so a moved prose basis is refused.

## Description shape

A description is a root index plus one node per architectural unit,
recursively. Every unit reference uses the fully qualified name built from the
root down, for example `core/model`. A unit with sub-units is a directory whose
`index.md` describes it and whose children sit beside it. A leaf unit is a
plain file named for its slug. A childless root unit may also be a plain file
next to the root index.

The root index (`index.md`) records the provenance and coverage: `type:
architecture`, `version: 1`, `described_commit`, and in an update optionally
`base_commit`, plus the provider, coverage, and replacement history records.
Its body carries the authored `## Overview`, the diagram legend between its
fixed comment markers, and the generated `## Diagram` and `## Units` sections.

A unit's authored front matter carries, in this stable order:

```yaml
type: unit
id: <slug>
parent: <fully qualified parent, or "">
selectors: [{ form: <form>, value: <value> }]
declared_relationships: [{ target: <unit>, kind: <kind>, label: <short label> }]
intended_api: [<exported symbol name>]
external_rules: { allow: [<package>], forbid: [<rule>] }
exceptions: [{ target: <unit or package>, rule: <forbid rule>, reason: <why> }]
undeclared_edges: [{ target: <unit>, status: open|accepted|rejected, reason: <evidence> }]
prose_basis: <short fingerprint>
prose_recheck: { status: <open|cleared>, how: <how>, source_basis: <basis> }
```

The unit body has fixed authored headers in fixed order: `## Responsibility`,
`## Boundary`, `## Rationale`, `## Owns`, `## Does not own`, `## Provides`,
one `## Relationship: <target> (<kind>)` per declared relationship, then the
generated `## Observed` and, only when the unit has sub-units, `## Diagram`.
No section heading may appear twice in one file.

## Vocabulary and rules

- **Selectors** are form-tagged, for example `path-prefix`, `path`,
  `go-import-prefix`, or `python-module`. Ownership resolves by the single
  most-specific matching selector: an exact form beats a prefix, and a longer
  value beats a shorter one. Two units may never claim the same source element
  at the same specificity.
- **Strict partitioning.** A subdivided unit owns nothing directly. Its
  children tile its scope as disjoint sets and together cover the whole parent
  scope. When files match no child, refuse with `unmapped-files`, name every
  unmapped file, and tell the model to create a sub-unit for them; never invent
  an implicit child.
- **Declared relationships** are authored intent. A parent's declaration to a
  target covers observed edges from its whole subtree, while child edges still
  appear in diagrams and Observed sections. Every declared relationship needs
  its own prose section.
- **`intended_api`** is the authored symbol list. **`Provides`** is authored
  prose about what the unit offers; any symbol it names must exist in
  `intended_api` or in real exports. A name that does not exist is refused with
  `unknown-symbol-reference`.
- **`Does not own`** entries name the owning unit as a checkable unit
  reference. A reference that names no unit is refused with
  `unknown-unit-reference`.
- **Exceptions** record a knowingly permitted violation: the target, the
  forbid rule it breaks, and the reason. An exception no forbid rule supports
  is refused with `exception-without-rule`.
- **External rules** carry the authored `allow` and `forbid` lists checked
  against the full set of external packages each unit imports, as recorded in
  its Observed section. A forbid entry naming an observed package is a
  violation, and so is an observed package outside a non-empty allow list; an
  empty allow list restricts nothing. An unpermitted violation is refused with
  `external-rule-violation`. A matching exception, naming the package as its
  target and carrying the forbid rule and a reason, permits the violation. A
  fitted unit starts with empty allow and forbid lists rather than copying its
  observed packages into allow, and its generated Observed `external rules` line
  states what the check established, never more.
- **Undeclared edges** record an observed dependency nobody declared, with
  status `open`, `accepted`, or `rejected` and a reason. Only `accepted` writes
  the edge into `declared_relationships`; `rejected` stays remembered while
  its evidence is unchanged; `open` blocks promotion.
- **Prose basis.** Every unit carries `prose_basis`, a short fingerprint of the
  observed facts its prose was last reviewed against. A candidate copies the
  source value verbatim and never recomputes it. A missing basis is refused
  with `missing-prose-basis`; when validating against the source architecture,
  a basis that moved is refused with `prose-basis-moved`. Clearing an open
  `prose_recheck` records either a prose edit or an acknowledged reason against
  `source_basis`; promotion is the only writer of a new basis.

## Refusal rules

The validator answers accept or the exact refusals. The stable rule names are:
`unmapped-files`, `multiple-owners`, `exception-without-rule`,
`external-rule-violation`, `unknown-unit-reference`,
`unknown-symbol-reference`, `duplicate-heading`,
`declared-relationship-without-prose`, `missing-prose-basis`, and
`prose-basis-moved`. Each refusal names the offending unit or file and a
detail that says what to fix.

Reading a description ignores review-aid marks (tier badges, highlights,
change notes), so a review candidate reads as the model it is.
