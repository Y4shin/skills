---
type: ticket
subtype: feature
title: "Fit: a reviewed architecture fitted over a codebase at clean HEAD"
status: stable
workflow_state: done
blocked_by:
- architecture-model-validator
- fact-schema-provider-workspace
- typescript-semantic-facts
- treesitter-facts-adapter
- architecture-diagrams
size: l
---

## What to build

`/skill:architecture fit`: fit a complete architecture over a codebase that has none, at clean `HEAD`, and write it to the destination the operator chose.

The run asks once for the destination, suggesting `${REPO_ROOT}/docs/architecture/` and allowing any path including one outside the repository, and records the code commit the description describes. It analyzes clean `HEAD` through the facts pipeline (the native TypeScript adapter where it applies, the Tree-sitter fallback elsewhere), proposes units and sub-units, source ownership, relationships and evidence, drafts the authored intent, and writes the root index with provider provenance and coverage, the legend, the root diagram and the unit list, one file or directory per unit with its fixed prose headers, its diagram when it has sub-units, and a report beside the architecture carrying the numbered assumptions.

The write goes only inside the chosen architecture directory and the report beside it, and never overwrites an existing architecture.

## Acceptance criteria

- [ ] A fit over this repository produces a description that validates clean and names its provider, tier, version and described commit.
- [ ] The destination question has the suggested default and accepts a path outside the repository.
- [ ] A dirty working tree yields the same result as the clean run at the same commit and leaves the original tree and index untouched.
- [ ] A unit's ownership, sub-units and tiling come from the selectors and facts, and files matching no child are named with the instruction to create a sub-unit rather than swallowed.
- [ ] Every assumption the agent made appears in the report's numbered list and as a review note at the place where it landed.
- [ ] An existing architecture at the destination is never overwritten.
- [ ] A partial analysis is reported with its coverage and gaps instead of being rendered as a complete one.

## Blocked by

- `architecture-model-validator`
- `fact-schema-provider-workspace`
- `typescript-semantic-facts`
- `treesitter-facts-adapter`
- `architecture-diagrams`

## Implementation notes

Fit landed as `fitArchitecture(options)` in `src/arch/fit.ts` behind `arch_fit` in the `architecture` toolset, writing into the chosen destination and `report.md` at `dirname(destination)/report.md`. Units derive from the deepest common directory of the analyzed files with `path-prefix` selectors; a loose file under a subdivided directory becomes a leaf sub-unit with a `path` selector unless its slug collides with a sibling sub-unit, which is the case that raises `unmapped-files`. `intended_api` is seeded from observed top-level exports and `Provides` is written from that list, so `unknown-symbol-reference` was not widened yet, and `dependencyClaim` over every gap kind makes a repository run report partial analysis whenever any gap is recorded. The destination guard refuses a file, an existing `index.md`, any non-empty directory and an existing report; `describe_commit` is normalised through `rev-parse --verify <ref>^{commit}` and a mismatch with analyzed HEAD adds a numbered assumption. Assumptions are `<div data-arch-note="assumption N">` lines in the artifact plus `## Assumptions` landings in the report, and the fit rescans the written files and throws when a note is missing; `deriveUnits` and `buildFitModel` stay private, so `update-to-head` must export them to honour one fitting implementation.
