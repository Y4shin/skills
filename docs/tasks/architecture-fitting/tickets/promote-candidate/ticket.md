---
type: ticket
subtype: feature
title: "Promotion: turn the approved candidate into the clean architecture"
status: stable
workflow_state: done
blocked_by:
- architecture-model-validator
- architecture-diagrams
- update-to-head
- architecture-review-tool
size: m
---

## What to build

`arch_promote`, the mechanical pass that turns an approved candidate into the authoritative architecture, with no code analysis and no reinterpretation of the content.

It validates that nothing is open (no undeclared edge, no prose recheck, no unresolved review comment), strips the review-aid layer and returns the plain architecture byte for byte, swaps the extended legend back to the regular one, recomputes and writes each unit's `prose_basis` from the approved facts, collapses a subdivided unit whose every child was removed into a leaf, normalizes a unit between directory and file form when it gained or lost children, sets the new described commit, appends the replacement history entry (old described commit, new described commit, when) to the root index, asks once for the operator's explicit confirmation before replacing the source, and commits the promoted copy.

After approval the run also reads the resolved and replied threads, persists the decision into the artifact (resolved keeps, corrected applies the correction), and proceeds to promotion in the same run. Promotion is the only writer of a new prose basis and the only writer that replaces an existing clean architecture.

## Acceptance criteria

- [ ] Stripping a marked candidate reproduces the plain architecture byte for byte, and the extended legend becomes the regular legend while the model's own pills stay.
- [ ] Promotion refuses while an undeclared edge, a prose recheck or a review comment is open.
- [ ] The recomputed `prose_basis` is written per unit and is the only value a later update compares against.
- [ ] A unit whose every child was removed collapses to a leaf; a unit that gained or lost children becomes a directory or a file as needed.
- [ ] The described commit and the replacement history entry are recorded in the root index.
- [ ] The source is replaced only after the operator's explicit confirmation, asked once; declining leaves it untouched.
- [ ] A corrected review thread is applied before promotion, and a resolved one is kept.

## Blocked by

- `architecture-model-validator`
- `architecture-diagrams`
- `update-to-head`
- `architecture-review-tool`

## Implementation notes

Promotion landed as `promoteArchitecture(options)` in `src/arch/promote.ts` behind the `arch_promote { source_dir, confirm? }` tool, added to the `architecture` registry toolset (48 tools now). It refuses any open undeclared edge, open prose recheck, or a stored `review-state.json` showing a round in progress, unresolved comments or an unapproved finish; then it reuses `stripReviewAidsInDir` from `src/arch/aids.ts`, recomputes each unit's `prose_basis` from `extractFacts` at the described commit through `proseBasisFor` over `observeUnits`, normalizes directory/file unit form, sets the resolved `described_commit`, drops `base_commit`, appends a `replacement_history` entry, asks once through `ctx.confirm`, and commits with a pathspec scoped to the description directory excluding `.crit`. Two decisions a later ticket should know: `confirm: true` bypasses the dialog (the signature's intent, one branch to make the dialog mandatory), and a corrected review thread is applied to the candidate by the run before `arch_promote`, never by promotion itself. `architecture-flows-and-docs` should describe `arch_promote`, the `confirm` argument, the promoted root index shape and the 48-tool surface pins.
