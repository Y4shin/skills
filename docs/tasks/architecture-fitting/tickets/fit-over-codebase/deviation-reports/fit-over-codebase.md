---
type: deviation report
title: Deviation report for fit-over-codebase
status: stable
---

## Deviation report: fit-over-codebase

Implementation: `ticket/fit-over-codebase`, seven commits from `34b39c89`
(clean fit names its provider) to `3405f79e` (partial analysis reported),
diffed against `effort/architecture-fitting` (`1b921c65`). It adds
`src/arch/fit.ts` (1391 lines), the `arch_fit` tool in `src/tools/arch.ts`,
the `arch_fit` entry in the `architecture` registry toolset in
`src/disclosure.ts`, `tests/arch-fit.test.ts` (907 lines) and the four
tool-surface pins (`tests/gate-factory.test.ts`, `tests/opener-gate.test.ts`,
`tests/plugin.test.ts`, `tests/skills.test.ts`, 45 to 46 tools). The gate ran
clean: typecheck, typecheck:tests, test and format.

A run of the fit over this repository at `3405f79e` derives 46 units from 107
analyzed files (86 TypeScript through the native adapter, 10 Go and 11 Python
through the Tree-sitter fallback), writes 47 markdown files plus
`report.md`, records 70 numbered assumptions, and validates clean
(`{ ok: true, refusals: [] }`). Every acceptance criterion is met; the
deviations below are one design interpretation, one inherited rather than
introduced behaviour, and a set of surface and artifact-quality differences.

### API surface changes

- **Planned:** the tool `arch_fit { destination, describe_commit? }`, refusing
  a destination that already holds an architecture, writing only inside the
  destination directory and `dirname(destination)/report.md`, returning
  `{ written, units, assumptions }`; the report carries the `## Assumptions`
  numbered list with `path.md:line` landings that `arch_review` requires; the
  `architecture` registry row gains `arch_fit` in its toolset; facts are read
  through `extractFacts(repoRoot, { git, natives: [typescriptAdapter()],
  fallback: treesitterAdapter() })`.
- **Actual:** all of that landed as written, with five differences:
  1. `src/arch/fit.ts` exports the pipeline function `fitArchitecture(options:
     FitOptions): Promise<FitResult>` plus the types `FitOptions`, `FitResult`,
     `FitCoverageSummary`, `FitProviderRecord` and `FitAssumption`. The
     per-ticket contract names only the tool. `FitOptions.adapters` is a
     test-only seam (`{ natives?: FactAdapter[]; fallback?: FactAdapter }`)
     analogous to `critDeps` on `archTools`, defaulting to
     `[typescriptAdapter()]` and `treesitterAdapter()`.
  2. `buildFitModel`, `deriveUnits` and `buildProviderRecords` are private to
     `src/arch/fit.ts`. `update-to-head` cannot reuse the unit derivation or
     the fit model builder without exporting them or moving them to a shared
     module, and the provider records are not shared either.
  3. `arch_fit`'s details carry more than the three contracted fields:
     `destination`, `report`, `describedCommit`, `providers`, `coverage`, `ok`
     and `refusals` alongside `written`, `units` and `assumptions`. `written`
     holds absolute paths (the markdown files inside the destination plus the
     report path). The text result names the destination, described commit,
     providers, unit count, assumption count and coverage, and lists the
     validation refusals when the written description does not validate clean.
  4. The destination guard is stricter than "never overwrites an existing
     architecture": it also refuses a destination that is a plain file, a
     destination directory holding any entry at all (conflicting files), and
     an existing `report.md` at `dirname(destination)/report.md`. The last two
     are not in the ticket's text; they follow the architecture's "destination
     holding conflicting files" hard blocker and protect
     `writeArchitecture`'s prune walk, which deletes markdown inside the
     description directory that is not part of the model.
  5. `describe_commit` is resolved through
     `git rev-parse --verify <ref>^{commit}`, so a short SHA or a branch name
     is accepted and normalised to the full commit id, an unresolvable ref
     fails the call, and a resolved commit that differs from the analyzed
     `HEAD` adds a numbered assumption recording both commits.
- **Impact:** `update-to-head` and `promote-candidate` can call `arch_fit`
  with the contracted arguments and read `written`, `units` and `assumptions`
  as contracted; the report it writes obeys the `arch_review` report contract
  and was driven through `request_review` in the suite (two seeded comments
  per assumption, the report in the review file set). The tool is registered
  in the `architecture` toolset only, so disclosure is unchanged. The private
  unit derivation is the one thing `update-to-head` needs that is not
  reachable from outside `src/arch/fit.ts`.

### Specification deviations

1. **A loose file under a subdivided directory becomes its own leaf sub-unit
   rather than an unmapped file.** Planned: "Files matching no child are not
   given an implicit child: every operation that checks the unit refuses and
   names the unmapped files, telling the agent to create a sub-unit for them."
   Actual: `deriveUnits` gives every file sitting directly under a directory
   that has sub-directories its own leaf sub-unit with a `{ form: "path" }`
   selector (slug from the file stem, `index` reserved and suffixed
   `index-module`). A file reaches the parent's `gaps` list only when its
   slug collides with a sibling sub-unit's slug, so `src/core/model.ts` beside
   `src/core/model/` is unmapped while `src/arch/fit.ts` beside
   `src/arch/providers/` becomes the unit `src/arch/fit`. On this repository
   the run therefore yields 46 units, including 13 leaf sub-units directly
   under `src`, 6 leaf sub-units directly under `src/arch`, the fixture
   directories under `tests/fixtures/arch-treesitter/...`, and no gaps
   anywhere, so `unmapped-files` never fires; the refusal is exercised only by
   the colliding-name fixture in `tests/arch-fit.test.ts`. Impact: the two
   acceptance criteria pull against each other here, because leaving the loose
   files under `src/arch` and `src/arch/providers` unmapped would make the
   fit of this repository fail `unmapped-files` and break "validates clean".
   The behaviour is defensible and the refusal path still names rather than
   swallows, but the architecture sentence, read literally, is not what the
   derivation does. `update-to-head` will inherit whichever rule it reuses.

2. **`unknown-symbol-reference` was not widened to real exports; `intended_api`
   is seeded from observed exports instead.** Planned: the landed
   `architecture-model-validator` contract records that
   `unknown-symbol-reference` checks `Provides` symbols against `intended_api`
   only, and that "`fit-over-codebase` and `update-to-head` widen or relax the
   rule once a provider yields exports". Actual: `src/arch/validate.ts` is
   untouched, and `buildFitModel` fills each unit's `intended_api` with the
   unit's exported top-level declarations from the fact set and writes
   `Provides` bullets from that same list (`exported symbols (a, b, ...)`
   chunked 20 per bullet). The `Provides` check is therefore tautological with
   the facts in a fit, and nothing checks a hand-edited `Provides` sentence
   against real exports. Impact: harmless for this ticket (criterion 1 is met
   with no relaxation), but the recorded widening is still owed, and the
   update path is where it bites, since `intended_api` becomes authored there
   and a renamed export would only be caught if the check reads real exports.

3. **Unit slugs drop the common directory prefix of the analyzed files.**
   Planned: unit identity is a free-form slug taken from the directory or file
   name, children referencing their parent by slug. Actual: `commonDir` narrows
   the scope to the deepest directory shared by every analyzed file and the
   root units are its children. A repository whose sources all sit under `src/`
   therefore gets root units `core` and `loop` (selectors `path-prefix
   src/core` and `src/loop`) while this repository, whose analyzed files span
   `src/` and `tests/`, gets `src/core`, `src/arch` and so on. Impact: unit
   names are durable once fitted and are what an update preserves, so the same
   layout can produce differently shaped names depending on whether one file
   sits outside the source tree; the selectors always carry the full
   repository-relative path, so ownership and tiling stay correct.

4. **The whole gap list, including host-absolute paths, is written into the
   committed description and the report.** Planned: the root index records
   "per-language provider, tier, and version, the described code commit, plus
   inventory and dependency coverage and provider counts", and a fit tells the
   operator what the analysis could not resolve. Actual: `buildProviderRecords`
   copies every gap record into the root index front matter and
   `renderReport` prints the whole list again. On this repository that is 116
   gaps, of which 45 `external-source` entries carry the fitting machine's
   absolute `node_modules` paths inside their `detail` prose (for example
   `/home/patric/Projects/skills/node_modules/@types/chai/index.d.ts`). The
   front matter is 364 of the 442 lines of `index.md`, and the same 45 paths
   appear in `report.md`. The absolute path comes from the TypeScript adapter's
   gap detail (recorded in that ticket's report); the fit is what writes it
   into the artifact. Impact: a description meant to be committed and shared
   leaks the fitting host's filesystem layout and grows a 27 KB root index
   dominated by gap records; the review sees the same noise in the report.

### Abstraction usage

- Used/was specified: **yes**.
  - Facts come from the one seam: `extractFacts(repoRoot, { git, natives:
    [typescriptAdapter()], fallback: treesitterAdapter() })`, with
    `typescriptAdapter` imported from `src/arch/providers/index.js` and
    `treesitterAdapter` from the deep `src/arch/providers/treesitter/index.js`
    path exactly as the contract states. There is no second extractor, no
    direct provider call and no re-analysis of the working tree:
    `withCleanHead` in `src/arch/workspace.ts` isolates a dirty checkout, and
    the dirty-tree test compares every written byte against the clean run and
    asserts the tree, the index and the worktree list are unchanged.
  - The description is written through `writeArchitecture` and read back with
    `readArchitecture`; ownership goes through `resolveOwner` on the
    provisional model so the fit's own ownership is the validator's rule and
    not a parallel implementation. The check is `validateArchitecture(dir)`
    with no second validator.
  - Coverage and the absent-edge rule go through `dependencyClaim`, both for
    the root summary and per unit (with the unit's own languages). Diagrams and
    the legend come from `renderDiagram` and `renderLegend("regular")` in
    `src/arch/diagram.ts`, including the root diagram and one diagram per
    subdivided unit; the produced diagrams are parsed through real mermaid in
    the suite.
  - The tool is assembled with `defStructured`, `fail`, `outcome`,
    `resolveInputPath` and `findRoot` from `src/tools/support.ts`, goes through
    `ctx.git` for every git call, and is disclosed only by the registry row in
    `src/disclosure.ts`. No second activation path, no write outside the
    destination and the report path, and no write into the installed package
    tree.
  - The review note at the landing line uses the `<div data-arch-note="...">`
    convention `src/arch/model.ts` already strips on read, so the notes never
    leak into the model the validator checks and the landing line `arch_review`
    anchors a comment on is a real line of the written file. The report's
    `## Assumptions` heading and `path.md:line` landings satisfy the
    `arch_review` input contract.
  - One inherited property worth recording, not a deviation of this ticket:
    `dependencyClaim` counts every gap for the chosen languages, so the 45
    `external-source` and 68 `type-error` gaps of a repository run are enough
    to make the claim a gap even where language coverage is complete (TypeScript
    reads 86 of 86 complete here). The fit therefore prints "Partial analysis"
    and never lets a unit say "no outgoing dependency on another unit" on any
    repository with external packages or a type error, which is faithful to the
    seam but blurs "analysis incomplete" with "gaps recorded".

### Out-of-scope changes

- None. The diff touches the planned `src/arch/fit.ts`, the planned `arch_fit`
  entry in `src/tools/arch.ts`, the `architecture` toolset row in
  `src/disclosure.ts`, the new `tests/arch-fit.test.ts`, and the four
  tool-surface pins the disclosure suite requires. No skill file, docs page,
  README, package manifest or changeset entry changed: the `architecture`
  skill file landed earlier and already carries the destination question and
  the `${REPO_ROOT}/docs/architecture/` default the ticket asks for.
- The suite reads the existing `skills/engineering/architecture/SKILL.md` to
  pin that the destination question and the suggested default are still there.
  That is a pin on another ticket's file, not a change to it.
- `docs/tasks/state.yaml` is modified in the working tree; that is the loop's
  own bookkeeping, not the implementation's.

### Deviation categories

- architecture: a loose file under a subdivided directory is given an implicit
  leaf sub-unit with a `path` selector instead of being left unmapped, so
  `unmapped-files` fires only on a slug collision with a sibling sub-unit.
- architecture: `src/arch/fit.ts` exports `fitArchitecture` and five `Fit*`
  types beyond the contracted tool, with a test-only `adapters` seam, while
  the unit derivation, fit model builder and provider records stay private and
  unreachable for `update-to-head`.
- spec: `unknown-symbol-reference` was not widened to real exports; the fit
  seeds `intended_api` from observed exports so the `Provides` check is
  tautological with the facts.
- product: every gap record, including 45 `external-source` entries carrying
  host-absolute `node_modules` paths, is written into the root index front
  matter (364 of 442 lines) and repeated in the report.
- product: unit slugs drop the common directory prefix of the analyzed files,
  so the same layout names root units differently depending on whether a file
  sits outside the source tree.

### Ticket doc update needed?

Yes. Add `## Implementation notes` to the ticket and record: the fit landed in
`src/arch/fit.ts` as `fitArchitecture(options)` behind the `arch_fit` tool,
registered in the `architecture` toolset; the report sits at
`dirname(destination)/report.md` and carries the `## Assumptions` numbered list
with `path.md:line` landings; assumption review notes are
`<div data-arch-note="assumption N">` lines in the destination markdown and the
report's landings point at them; units are derived from the directory layout
with `path-prefix` selectors and loose files become leaf sub-units with `path`
selectors except on a slug collision with a sibling sub-unit, which is the
case that raises `unmapped-files`; `intended_api` is seeded from observed
exported declarations and `Provides` is written from that list;
`dependencyClaim` over every gap kind means a repository run reports partial
analysis whenever any gap is recorded; and the fit refuses a non-empty
destination directory and an existing `report.md`.

### User attention needed?

Yes, for three reasons, one of which is worth a bounded send-back.

The one worth repairing is the artifact leak: the root index front matter
carries all 116 gap records verbatim and 45 of them embed the fitting
machine's absolute `node_modules` paths, making 364 of the 442 lines of
`index.md` a gap dump and putting host paths into a file meant to be
committed. The remedy is small and inside `src/arch/fit.ts`: record gap counts
and kinds per language in the root index front matter and keep the detailed
list for the report, and strip absolute prefixes from gap details (a
repo-relative path, or the package name alone for `external-source`, which has
no `path` field) before writing either. One test asserts no absolute path of
the fitting machine appears in the written description or the report. Nothing
else in this ticket needs rework.

The second is the loose-file interpretation: if the operator wants the
architecture sentence ("files matching no child are not given an implicit
child") taken literally, the fit of this repository would have to report
unmapped files under `src/arch` and `src/arch/providers` and fail its own
validation, which contradicts the first acceptance criterion. The behaviour
that landed is the one that keeps both criteria satisfiable; it should be
written into the architecture rather than changed in code, and
`update-to-head` needs to know which rule to reuse.

The third is for the next ticket: the unit derivation and the fit model
builder are private, so `update-to-head` will have to export them or move them
to a shared module to honour "one fitting and updating implementation". And
the `Provides` widening recorded against `unknown-symbol-reference` is still
owed; it is additive in `src/arch/validate.ts` and is best done where the
authored `intended_api` of an update makes it meaningful. Separately, the fit
of this repository seeds 70 assumptions, so a review opens with 140 comment
threads; that is the specified behaviour, but the operator may want a coarser
assumption granularity for unit-wide boundary and relationship assumptions.
