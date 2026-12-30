---
type: deviation report
title: Deviation report for update-to-head
status: stable
---

## Deviation report: update-to-head

Implementation: `ticket/update-to-head`, two commits from `da152786`
(`58d92259`, `cbb57030`), diffed against `effort/architecture-fitting`. It adds
`src/arch/update.ts` (2081 lines), `src/arch/aids.ts` (607 lines),
`src/arch/observe.ts` (747 lines), the `arch_update` tool in `src/tools/arch.ts`,
the `arch_update` entry in the `architecture` registry toolset in
`src/disclosure.ts`, the `±` glyph in `src/arch/diagram.ts` and its parser-gate
row, `tests/arch-update.test.ts` (1234 lines), and the four tool-surface pins
(46 to 47 tools). The gate ran clean: typecheck, typecheck:tests, test and
format.

Every acceptance criterion is exercised by the suite: a source with an empty or
unresolvable `described_commit` is refused; the candidate validates clean and
records `described_commit`, `base_commit`, refreshed providers and coverage
while the committed source is byte-identical; assignments survive and a second
update at unchanged HEAD reports `noChanges` with no recheck; a new root unit
and a new sub-unit appear for new code; a new edge is drafted open with its
evidence, an accepted edge is written into `declared_relationships`, and a
rejected edge stays rejected while its evidence is unchanged; a content-only
change marks its unit and a renamed export, new external dependency, removed
edge and removed unit are reported; `prose_basis` is copied verbatim and a
moved one fails `validateArchitecture(dir, { sourceDir })`; the review-aid
layer carries every badge, pill, note and the extended legend and every
produced diagram parses in real mermaid; the strip pass round-trips a plain
description byte for byte; and the candidate with its report drives
`arch_review` with two seeded comments per assumption.

### API surface changes

- **Planned:** the tool `arch_update { source_dir, tier_raises? }` (a raise is
  `{ unit, tier, why }` with its file or symbol reference), writing the
  candidate over the source path in the working tree, returning the change
  summary plus `{ candidateFiles, openItems }`; the report at
  `dirname(source_dir)/report.md` obeying the `## Assumptions` and
  `path.md:line` convention; the review-aid glyphs through `pill`, adding `±`
  to `src/arch/diagram.ts` with the mermaid parser gate; the architecture also
  directed that the unit derivation living private in `src/arch/fit.ts` be
  exported or moved to a shared module.
- **Actual:** all of that landed, with five surface differences:
  1. `src/arch/workspace.ts` now exports `withCleanCommit(repoRoot, git, ref,
     fn)` beside `withCleanHead`, which delegates to it. A named commit equal
     to HEAD analyzes in place when the tree is clean, and any other commit
     always analyzes through a temporary detached worktree removed after the
     callback.
  2. `ExtractFactsOptions` in `src/arch/providers/index.ts` gained `commit?:
     string`; `extractFacts` runs through `withCleanCommit` with it, so HEAD
     stays the default and the base commit is analyzed through the same one
     entry point.
  3. `src/arch/observe.ts` is a new shared module, outside the architecture's
     module map. The unit derivation, observation model, edges and evidence
     helpers, `proseBasisFor`, `buildProviderRecords` and `coverageSummary`
     moved out of `src/arch/fit.ts` into it; `fit.ts` re-exports `deriveUnits`,
     `FitCoverageSummary` and `FitProviderRecord`, so the `fit-over-codebase`
     contract holds. `update.ts` imports all of it from `observe.ts`.
  4. `src/arch/aids.ts` exports the render and strip layer publicly:
     `CHANGE_TIERS`, `ChangeTier`, `tierRank`, `TIER_GLYPH`, `TIER_LABEL`,
     `tierBadge`, `proseRecheckBadge`, `newEdgeBadge`, `renderReviewAids`
     (alias `applyReviewAids`), `stripReviewAids` and `stripReviewAidsInDir`.
     The architecture names `aids.ts` as the `update-to-head` render module and
     `promote-candidate` as the strip pass, so the strip exports landed one
     ticket early and `promote-candidate` can reuse them.
  5. `src/arch/update.ts` exports `updateArchitecture` (alias `updateToHead`),
     `resolveBaseCommit`, `markdownRelativePaths` and the types `TierRaise`,
     `UnitChange`, `ChangeSummary`, `OpenItems`, `UpdateAssumption`,
     `UpdateOptions`, `UpdateResult` and `ChangeTier`. The tool details carry
     `candidateFiles` and `openItems` plus the change summary, commits,
     providers, coverage, tiers, units, assumptions, `ok` and `refusals`.
- **Impact:** dependents read `arch_update` with the contracted arguments and
  read `candidateFiles` and `openItems` as contracted. `promote-candidate`
  finds its strip pass (`stripReviewAids`, `stripReviewAidsInDir`) already
  exported and proved against a byte-for-byte round trip. Any other caller of
  `extractFacts` is unaffected because `commit` is optional, and `withCleanHead`
  keeps its previous behavior. The one surface that moved without an explicit
  contract row is `src/arch/observe.ts`, which is now the place to look for the
  fitting and updating observation seam instead of `src/arch/fit.ts`.

### Specification deviations

1. **`unknown-symbol-reference` is still not widened to real exports.** Planned:
   the architecture hands this ticket the recorded follow-up, "the
   `unknown-symbol-reference` widening to real exports is still owed and is
   meaningful here, where `intended_api` becomes authored and a renamed export
   is only caught if the check reads the facts". Actual: `src/arch/validate.ts`
   is untouched. `Provides` is checked only against the preserved authored
   `intended_api`, and neither `intended_api` nor `Provides` is compared with
   the head fact set's exports. In the removed and renamed export case the
   candidate keeps `intended_api: ["alpha"]` and validates clean while `alpha`
   no longer exists. Impact: the rename is still reported, because the update
   compares base and head declarations and records `renamedExports` and
   `exportsRemoved`, and prose naming a removed symbol does open a prose
   recheck. What is missing is the model's own refusal: a candidate whose
   authored `intended_api` or `Provides` names a symbol the code no longer
   exports passes validation, and `promote-candidate` inherits that gap.

2. **A declaration whose observed edge vanished is deleted, not kept as an
   unobserved declaration.** Planned: "It preserves the fitted architecture and
   its assignments (authored by a human or an agent alike)" and the model's own
   diagram legend explains a dashed amber arrow with the `∅` pill as "a declared
   relationship the code does not show", with `renderDiagram` in
   `src/arch/diagram.ts` carrying that `unobserved` edge state. The ticket also
   asks the update to record "retired declarations" without defining the term.
   Actual: `updateArchitecture` drops every `declared_relationships` entry whose
   target no observed edge in the unit's subtree covers, and drops the matching
   authored `## Relationship: <target> (<kind>)` prose section with it; the
   retirement is reported in the change summary, the report and the diagram
   change note, but no assumption thread is seeded for it. Impact: an authored
   assignment and its prose are removed by the update rather than shown to the
   reviewer as an unobserved declaration, and the `∅` diagram state can now only
   be reached by hand editing, since both `fit` (which declares every observed
   edge) and `update` never leave a declaration unobserved. On this repository
   an edge that disappears between base and HEAD silently loses the declaration
   that named its intent.

3. **The prose recheck compares base facts to head facts, not the recorded
   `prose_basis` to head facts.** Planned: "When the facts the tool extracts at
   HEAD differ from the basis, or when the prose names a unit, path, or symbol
   that no longer exists, the unit is flagged `prose_recheck: {status: open,
   ...}`". Actual: the update recomputes `proseBasisFor` over the base
   observation and over the head observation and opens the recheck when those
   two fingerprints differ; the stored `prose_basis` string is never compared
   with either. Impact: for a tool-produced architecture the two readings
   coincide, because `fit` writes its basis with the same function at its own
   described commit. For a hand-edited or stale recorded basis they do not: a
   source whose `prose_basis` does not match the facts at its own recorded
   commit is carried forward without a recheck, which is the one case the
   mechanical gate exists to catch.

4. **The tier floor never reads `derivedFrom` or `provenance.tier`.** Planned:
   the per-ticket contract says "its fact comparison and tier floor read
   `derivedFrom` as well as `provenance.tier`, so a `derivedFrom: "path"` import
   resolution is `E3`-grade". Actual: the fact comparison does honor the
   convention through `effectiveTier` in `src/arch/observe.ts`, which
   `evidenceSummary` and the Observed lines use, so a path-derived edge is
   reported `E3` with `, path-derived`. `tierFloor` reads only the change
   categories (children, edges, declarations, ownership, externals, exports,
   content, recheck and undeclared-listing changes) and never consults the
   evidence tier of any fact. Impact: a floor raised by a path-derived edge is
   the same `structural-import` as one raised by an exact native edge; no
   tier is claimed that the evidence does not support, since the categories
   themselves are tier-independent, but the sentence in the contract is not
   what the code does.

5. **A tier raise's `why` is only checked for non-emptiness.** Planned: "the
   agent may raise it with a file or symbol reference", and the tool schema
   describes `why` as "naming a file or symbol reference as evidence". Actual:
   `updateArchitecture` refuses an unknown tier, an unknown unit and a blank
   `why`, and accepts any non-blank text; nothing checks that a path or symbol
   in `why` exists in the repository or the fact set. Impact: a raise is
   recorded verbatim in the change summary, the report, an assumption note and
   a seeded review thread, so the reviewer sees the claim, but a fabricated
   reference is not refused by the tool.

### Abstraction usage

- Used/was specified: **yes**.
  - Facts come from the one seam. `update.ts` calls `extractFacts` twice, once
    with the resolved base commit and once with no commit (HEAD), using
    `typescriptAdapter` from `src/arch/providers/index.js` and
    `treesitterAdapter` from the deep `src/arch/providers/treesitter/index.js`
    path. Base-commit extraction goes through `withCleanCommit`, so a dirty
    checkout is isolated through a detached worktree and removed after the
    callback.
  - The description is read with `readArchitecture` and written with
    `writeArchitecture`; ownership and tiling go through `resolveOwner` and
    `observeUnits` (built on the shared `resolveOwner`), and the check is
    `validateArchitecture(sourceDir)` with no second validator. The removed
    unit's file is deleted by the writer's own prune walk, not by a second
    deletion path.
  - Diagrams and the legend come from `renderDiagram` and `renderLegend`
    (`regular` in the plain candidate, swapped to `extended` by the review-aid
    render, and every glyph from `pill`, including the newly added `±`). Every
    marked diagram is parsed through real mermaid in the suite.
  - The report obeys the `arch_review` input contract: a `## Assumptions`
    numbered list whose entries carry `path.md:line`, with each landing being a
    real `<div data-arch-note="assumption N">` line written into the candidate
    and stripped on read by `src/arch/model.ts`. The suite drives
    `request_review` over the update candidate and asserts
    `seededComments === assumptions.length * 2`.
  - The tool is assembled with `defStructured`, `fail`, `outcome`,
    `resolveInputPath` and `findRoot`, goes through `ctx.git` for every git
    call, is disclosed only by the registry row in `src/disclosure.ts`, and
    writes only inside the description directory and
    `dirname(source_dir)/report.md`.
  - No second fact model, no second document parser or emitter, no crit call of
    its own, no `arch_diff` tool and no `update` mode outside `arch_update`.
  - One inherited property worth restating, not a deviation of this ticket: the
    update copies the source front matter's provider records shape, so the
    refreshed `providers` records still carry the fit's full gap list with
    host-absolute `node_modules` details.

### Out-of-scope changes

- None in the sense of unrelated work. Three edits touch earlier tickets' files
  in service of this one: `src/arch/workspace.ts` and
  `src/arch/providers/index.ts` to reach a named commit through the one
  extraction entry point, and `src/arch/fit.ts` to move the shared observation
  code out. `src/arch/diagram.ts` changes only by the `±` palette row and its
  comment, with the matching parser-gate row.
- One side effect of sharing the observation code: `evidenceSummary` and
  `strongestTier` in `src/arch/observe.ts` now apply the `derivedFrom: "path"`
  to `E3` convention, so a fit of a repository with path-derived edges prints
  `E3, path-derived` where the landed fit printed `E2, path-derived`. The
  existing fit suite still passes and `proseBasis` is unaffected (it hashes edge
  targets and site counts, not evidence text).
- `docs/tasks/state.yaml` is modified in the working tree; that is the loop's
  own bookkeeping, not the implementation's.

### Deviation categories

- architecture: `src/arch/observe.ts` is a new shared module outside the
  module map, holding the unit derivation, observation model, prose basis,
  provider records and coverage summary moved out of `src/arch/fit.ts`.
- architecture: `withCleanCommit` is a new export of `src/arch/workspace.ts`
  and `commit?` a new field of `ExtractFactsOptions` in
  `src/arch/providers/index.ts`, both beyond those tickets' documented
  contracts.
- architecture: `src/arch/aids.ts` exports the strip pass
  (`stripReviewAids`, `stripReviewAidsInDir`) one ticket before
  `promote-candidate` was to own it.
- spec: the `unknown-symbol-reference` widening to real exports, handed to this
  ticket by the architecture, is not implemented; `Provides` is still checked
  only against the preserved authored `intended_api`.
- spec: a declared relationship whose observed edge vanished is deleted with
  its authored prose instead of being kept and rendered as an unobserved `∅`
  declaration.
- spec: the prose recheck compares recomputed base and head fingerprints rather
  than the recorded `prose_basis` against the head facts.
- spec: the tier floor never reads `derivedFrom` or `provenance.tier`, and a
  tier raise's `why` is not checked for a real file or symbol reference.
- product: the update writes the hard-coded Observed line "external rules: all
  observed packages allowed" while preserving authored allow and forbid rules,
  so a forbid rule violated by a newly imported external package is reported
  nowhere and the candidate asserts the opposite.
- product: rename detection pairs removed and added exports by sorted index, so
  a unit that removes one export and adds an unrelated one is reported as a
  rename.
- product: a `git diff --name-only` failure is swallowed into an empty change
  set, so content-only changes would be missed silently on that seam.
- product: the diagram change note is inserted only under the root index
  diagram; a subdivided unit's diagram receives node pills but no change note.

### Ticket doc update needed?

Yes. Append to the ticket a `## Implementation notes` section recording: the
update landed in `src/arch/update.ts` as `updateArchitecture(options)` behind
the `arch_update` tool, registered in the `architecture` toolset; the shared
observation code (unit derivation, observation, prose basis, provider records,
coverage summary) now lives in `src/arch/observe.ts` and `src/arch/fit.ts`
re-exports `deriveUnits` from it; base-commit extraction goes through
`withCleanCommit` in `src/arch/workspace.ts` and the new optional
`ExtractFactsOptions.commit`; the review-aid render and strip layer live in
`src/arch/aids.ts` with `±` added to the `pill` palette; the report sits at
`dirname(source_dir)/report.md` with `## Assumptions` entries carrying
`path.md:line` landings on `<div data-arch-note="assumption N">` lines; the
prose recheck opens on a base-to-head fingerprint change or stale prose names;
and declarations whose observed edge disappeared are retired (deleted) and
reported.

### User attention needed?

Yes, for three bounded repairs and one question of intent.

The first repair is the owed `unknown-symbol-reference` widening, which the
architecture handed to this ticket. It is additive in `src/arch/validate.ts`
(accept the real exports for the description, or the fact set, as a new option
on `validateArchitecture` and have `arch_update` pass the head exports) and is
where a renamed or removed export stops passing validation. One test asserts a
candidate whose `Provides` or `intended_api` names a symbol absent from the
head exports is refused.

The second is the retired-declaration behaviour: the ticket asks for retired
declarations to be "recorded" and also for assignments to survive, and the
diagram's own legend already explains the `∅` unobserved declaration. Either
the update should keep the declaration and let it render as unobserved, with
the retirement recorded and seeded as an assumption thread, or the architecture
should say that a vanished edge deletes the declaration. The behaviour that
landed is the more destructive reading.

The third is the prose recheck trigger. Comparing the recorded `prose_basis`
with the head fingerprint matches the architecture sentence and catches a
stale or hand-edited basis; the landed base-to-head comparison does not. It is
a small change in `src/arch/update.ts`, with the hand-written test fixtures
needing real basis strings instead of placeholders.

The remaining points are wording and heuristic: the hard-coded "external rules:
all observed packages allowed" line should reflect the unit's preserved allow
and forbid rules (a forbid violation on a newly imported package is currently
claimed to be allowed), rename pairing should require a plausible signal rather
than an index coincidence, the swallowed `git diff` failure should surface
instead of silently emptying the content-change set, and the change note could
sit under each changed unit diagram. None of these blocks promotion, and none
of them contradicts the spirit of the ticket: the candidate is one ordinary
description in the fit shape, the prose basis is never recomputed, every newly
observed edge is drafted open, and the committed source is untouched.
