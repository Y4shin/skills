# architecture-core

## What it does

`architecture-core` is the model-invoked reference for the architecture
description and its rules. It owns the schema, the vocabulary, and the
refusals, and no review flow.

It defines the description shape: a root index with provenance and coverage,
one node per architectural unit recursively, fully qualified unit names, a
directory index for a unit with sub-units, and a plain file for a leaf. It
defines the authored front matter fields and their stable order, the fixed
prose headers and their order, and the generated Observed and Diagram
sections.

It states the procedure for producing and consuming a description, the
vocabulary, and the rules that keep a description honest: form-tagged selectors
resolved by the single most-specific match, strict partitioning with a refusal
naming unmapped files, declared relationships covering a whole subtree,
supported exceptions, checked unit and symbol references, external package
allow and forbid rules checked against the recorded imports, the mechanical
prose recheck gate, and the undeclared edge statuses. When the architecture
toolset is open, `arch_validate` checks a description against these rules.

## When to reach for it

The model reaches for it whenever it produces, reads, or validates an
architecture description, whether inside `/skill:architecture` or under another
workflow that wraps the same procedure. Another skill reuses the capability by
instructing its agent to use `architecture-core`; the core has no
operator-facing mode of its own.

## Common questions

**Does it run a review or ask the operator for a destination?**
No. The review loop and the `fit` and `update` modes belong to
`/skill:architecture`. `architecture-core` owns the description and its rules
only, so a different entry point can reuse it without the user-facing flow.
When a request needs the review or an operator-facing mode, point the user at
`/skill:architecture` rather than reproducing its steps.

**What makes an unmapped file a refusal instead of a new child?**
Strict partitioning. When files in a subdivided unit match no child, the
validator refuses with `unmapped-files`, names the files, and tells the model
to create a sub-unit. There is no implicit child.

**When does a parent's declared relationship cover a child's observed edge?**
Always, for the whole subtree. A declaration at the highest unit suffices, and
the child edge still appears in diagrams and Observed sections.

**Can an exception break any rule?**
No. An exception names the target, the forbid rule it breaks, and the reason.
An exception no forbid rule supports is refused with
`exception-without-rule`.

**How are external package allow and forbid rules checked?**
The unit's Observed section records every external package it imports, and a
forbid entry naming an observed package is a violation, as is an observed
package outside a non-empty allow list. Validation refuses each unpermitted
violation with `external-rule-violation`. A matching authored exception naming
the package and the forbid rule, with its reason, permits the violation, and
the generated Observed line keeps that reason. A unit whose rules are empty
reports `no rules authored` instead of claiming its packages are allowed, and a
fitted unit starts with empty allow and forbid lists for the review to author.

**How does a description treat partial analysis?**
Every fact carries its producer, evidence tier, and version, and coverage is
recorded per language and per file. An absent edge is a claim only where
coverage says complete: when coverage is incomplete, the Observed section and
the root index report a gap instead of presenting the absence as no
dependency. A resolution proved only by a path rule is labelled path-derived
rather than presented as exact syntax, and package paths and Go `internal/`
reachability carry the lowest evidence tier.

**Can a candidate rewrite its prose basis?**
No. The candidate copies the source value verbatim; validation refuses a moved
basis with `prose-basis-moved`, and promotion is the only writer of a new
basis.

## It's working if

- A description read and written back keeps its exact bytes, fixed headers in
  fixed order, and no duplicated heading.
- Every malformed description is refused with its stable rule name and the
  offending unit or file.
- Ownership resolves to one unit by the single most-specific selector, and a
  parent's declaration covers its subtree.
- Reusing the core from another workflow needs only an instruction to use
  `architecture-core`, with no second parser or schema.
