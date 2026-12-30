---
type: ticket
subtype: feature
title: Architecture description model, validator, and skill surface
status: stable
workflow_state: done
blocked_by: []
size: l
---

## What to build

The architecture description and its validator, plus the skill surface that exposes it. A hand-written description (root index, unit files and unit directories, authored front matter, fixed prose headers) round-trips through read and write and is checked against the settled rules, and `arch_validate` answers accept or the exact refusals.

Refusals to deliver: unmapped files in a subdivided unit (named, telling the model to create a sub-unit), more than one owner for a source element, an exception naming no forbid rule, a `does not own` entry or a `provides` symbol naming something that does not exist, a duplicate section heading, a declared relationship without its prose section, and a candidate whose `prose_basis` differs from the source architecture's value for the same unit.

The surface: `architecture` and `architecture-core` exist as skills, are registered in the package skill list, listed in the top-level and engineering READMEs under User-invoked and Model-invoked, each with a docs page carrying the four sections, `architecture` sits in the gated skill names and the skill registry with the `none` gate, and its toolset discloses the architecture tool family as the tools land. `architecture-core` carries the schema rules and the vocabulary; `architecture` carries the modes and the review loop.

## Acceptance criteria

- [ ] A description with a root index, leaf units and subdivided units reads and writes back byte-identically, with fixed prose headers in fixed order and no duplicated heading.
- [ ] Each refusal above is reported with its rule and the offending unit or file; a valid description validates clean.
- [ ] Ownership resolves by the single most-specific form-tagged selector, and a parent's declared relationship covers observed edges from its subtree.
- [ ] `arch_validate` is disclosed by opening the `architecture` skill and unavailable otherwise, and works without an effort tree.
- [ ] The suites that pin the skill registry, the package skill list, README entries and docs pages pass.
- [ ] No em-dashes in the new prose.

## Blocked by

None (can start immediately)

## Implementation notes

Landed the architecture description model (`src/arch/model.ts`: read, write, and the ownership and subtree-coverage helpers), the validator with its nine stable refusal rules (`src/arch/validate.ts`), the `arch_validate` tool, and the `architecture` / `architecture-core` skill surface (registry row with gate `none`, gated manifest membership, READMEs, docs pages, router).
The model round-trips byte-identically and ignores review-aid marks; ownership resolves by the single most-specific form-tagged selector and a parent's declaration covers observed edges from its whole subtree.
`tw_open`'s `effort` is now optional and required only for registry entries whose gate is not `none`, so `architecture`, `intake`, `setup-workflow` and `skill-creator` open with a skill name alone; `arch_validate` registers in the ungated surface and is disclosed only through the `architecture` toolset, so each later `arch_*` tool lands with its row entry in the same change.
Later tickets should keep `report.md` outside the description directory, because every root-level markdown file there is read as a unit and the writer prunes non-model markdown, and should know two provisional validator limits: `unknown-symbol-reference` checks `intended_api` only, and `unmapped-files` is read from the parent's `Observed` gaps line until a provider exists.
