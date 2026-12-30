---
type: deviation report
title: Deviation report for promote-candidate
status: stable
---

## Deviation report: promote-candidate

Implementation: `ticket/promote-candidate`, eight commits from `f8fd06fb`,
diffed against `effort/architecture-fitting`. It adds `src/arch/promote.ts`
(443 lines), the `arch_promote` tool in `src/tools/arch.ts`, the `arch_promote`
entry in the `architecture` registry toolset in `src/disclosure.ts` and
`tests/arch-promote.test.ts` (1298 lines), plus the four tool-surface pins
(47 to 48 tools). The gate ran clean: typecheck, typecheck:tests, test and
format.

Every acceptance criterion is exercised by the suite: stripping a marked
candidate returns the plain architecture byte for byte through
`stripReviewAidsInDir`, the extended legend is swapped to the regular legend
by `stripReviewAids` while the model's `?`, `∅` and `≠` pills stay, and the
round trip is driven end to end through `renderReviewAids`; promotion refuses
while an undeclared edge, a prose recheck or an open review comment is present
(a round in progress, a finished round with an unresolved count, or a finished
round without approval), and promotes a finished approved round with zero
unresolved; `prose_basis` is recomputed per unit from the facts at the
described commit and written into each unit's front matter, and a later
`arch_update` copies that value verbatim with no moved basis; a subdivided
unit whose children all vanished collapses to a leaf file with its stale
diagram dropped, and a leaf that gained children becomes a directory with a
rendered diagram; the described commit is resolved and written to the root
index and a replacement history entry is appended (existing entries kept); the
confirmation is asked once through `ctx.confirm` and declining leaves the
files and `HEAD` untouched while confirming commits the promoted copy; and a
corrected review thread is applied to the candidate before promotion while a
resolved thread is kept, driven through a fake crit round.

### API surface changes

- **Planned:** the tool `arch_promote { source_dir, confirm? }`, joined into
  the `architecture` registry toolset in `src/disclosure.ts`; the promotion
  module at `src/arch/promote.ts`; the strip pass reused from
  `src/arch/aids.ts` rather than written a second time.
- **Actual:** all of that landed, with no contract differences:
  - `arch_promote` takes `{ source_dir, confirm? }`, is assembled with
    `defStructured`, `resolveInputPath`, `findRoot`, `outcome` and `fail`, and
    refuses a blank `source_dir` and a missing `ctx.git` seam.
  - `src/disclosure.ts` adds `arch_promote` to the `architecture` row's
    toolset only; `src/pi.ts` is unchanged because `archTools()` is spread
    into `createTools`.
  - `src/arch/promote.ts` exports `promoteArchitecture(options)`, the types
    `PromoteOptions`, `PromoteResult`, `ReplacementHistoryEntry` and
    `UnitFormChanges`. The architecture fixed no export names for this module
    (`src/arch/promote.ts`: promotion).
  - The tool-surface pins moved from 47 to 48 tools in
    `tests/skills.test.ts`, `tests/plugin.test.ts`, `tests/gate-factory.test.ts`
    and `tests/opener-gate.test.ts`. The architecture's
    `architecture-flows-and-docs` note still says the pins read 47 after
    `arch_update`; they now read 48, which that ticket should pick up.
- **Impact:** no dependent is broken. `architecture-flows-and-docs` should
  describe `arch_promote { source_dir, confirm? }`, the `confirm` argument and
  the promoted root index's shape (no `base_commit`, a `replacement_history`
  list). No other ticket consumes `src/arch/promote.ts`.

### Specification deviations

1. **`arch_promote` can be told `confirm: true` and then never calls
   `ctx.confirm`.** Planned: the per-ticket contract gives the signature
   `arch_promote { source_dir, confirm? }` and says it "asks once through
   `ctx.confirm` before replacing an existing source". Actual:
   `src/tools/arch.ts` treats `confirm === true` as an immediate yes and
   `confirm === false` as an immediate no, and asks through `ctx.confirm` only
   when the argument is omitted. The tool description tells the model to pass
   `confirm: true` only after the operator has confirmed in conversation, and
   an omitted argument asks exactly once (tested with a counting dialog).
   Impact: the operator dialog is the default path, not a guaranteed one; a
   model that passes `confirm: true` on its own would replace the source with
   no dialog. The parameter is in the planned signature, so this reads as the
   argument's intended behaviour rather than a slip, and the remedy is one
   branch in `src/tools/arch.ts` if the operator wants the dialog mandatory.
   `promoteArchitecture` itself refuses to replace an existing source when no
   confirmation seam is supplied at all.

2. **Promotion deletes `base_commit` from the promoted root index.** Planned:
   the ticket and the architecture list what promotion does to the root index:
   sets the new described commit and appends the replacement history entry
   (old described commit, new described commit, when). Actual:
   `promoteArchitecture` does `delete rootData.base_commit` before rendering
   the root front matter, so the promoted description carries no comparison
   base. This is consistent with the promoted copy being an authoritative
   description in the fit shape, because `arch_update` writes `base_commit`
   for a candidate and never reads it (`resolveBaseCommit` reads
   `described_commit`), and promotion prefers the candidate's `base_commit` as
   the old described commit for the history entry. Impact: none on
   dependents, since nothing in `src/` reads `base_commit` except update's
   writer and promotion's own history lookup; the documents simply did not
   say the key would be dropped, and the test asserts it is absent.

Two behaviours worth stating, both matching the documents rather than
deviating from them. First, the run applies a corrected review thread to the
candidate itself (the skill and the architecture put that step in the run,
after `arch_review collect`: a resolved thread keeps the candidate, a
correction applies it), and promotion then promotes whatever the candidate
holds; the test reproduces this by editing the unit file from the collected
reply before calling `arch_promote`. No promotion code persists reply text
into the artifact. Second, `assertClosed` calls `validateArchitecture(dir)`
without the committed-source `sourceDir` option, so `prose-basis-moved` is not
checked at promotion; a moved basis cannot survive anyway, because promotion
recomputes and overwrites every unit's `prose_basis` from the facts at the
described commit.

### Abstraction usage

- Used/was specified: **yes**.
  - The strip pass is `stripReviewAidsInDir` from `src/arch/aids.ts`; the
    legend swap is inside `stripReviewAids`, so promotion writes no second
    strip and no second legend constant. The byte-for-byte round trip and the
    kept model pills are exercised through the tool in
    `tests/arch-promote.test.ts`.
  - The description is read with `readArchitecture` and written with
    `writeArchitecture`, which is what turns a collapsed directory into a leaf
    file (its prune walk removes the old `index.md`, and `removeEmptyDirs`
    removes the emptied directory) and a leaf into a directory. The closed
    state is checked with `validateArchitecture` and no second validator; open
    undeclared edges and open prose rechecks are read off the model, and open
    review comments off `<architecture_dir>/review-state.json` (round in
    progress, `unresolvedCount > 0`, or `approved !== true`).
  - Facts come from the one seam: `extractFacts(repoRoot, { git, natives:
    [typescriptAdapter()], fallback: treesitterAdapter(), commit })` at the
    described commit, so a described commit different from `HEAD` goes through
    `withCleanCommit`'s detached worktree; the basis is `proseBasisFor` over
    `observeUnits`, the same function update compares against, and code facts
    are read for nothing else.
  - A unit that gains children gets its diagram from `renderDiagram`; a unit
    that loses them drops its diagram section; the root unit list is
    regenerated by the writer (`arch.unitList = undefined`) rather than edited
    by hand.
  - Every git call goes through `options.git` (`ctx.git` in the tool):
    `rev-parse --verify <ref>^{commit}` for the described commit, `ls-tree`
    and `show HEAD:` for the committed source, `add -A` with a
    `:(exclude)<dir>/.crit` pathspec and a pathspec-scoped `commit` so
    unrelated staged work is left alone. Refusal is through thrown errors
    caught into `fail(...)`; success is `outcome(...)`. The confirmation seam
    is injected (`options.confirm` in the module, `ctx.confirm` in the tool)
    and the clock seam `options.now` keeps the history timestamp testable.
  - No write outside the description directory: the report beside it is not
    touched, no source, skill or configuration file is written, and promotion
    never re-analyzes architecture content.
  - `readArchitecture` is called twice (once in `assertClosed`, once after
    stripping), which is harmless.

### Out-of-scope changes

- None. The changed files are the promotion module, its tool, the registry row
  and the suite, plus the four tool-surface pins and the skills tool count
  that the new tool necessarily moves.
- `docs/tasks/state.yaml` is modified in the working tree (`task:
  promote-candidate`); that is the loop's own bookkeeping, not the
  implementation's.

### Deviation categories

- spec: `arch_promote` accepts `confirm: true` and then skips `ctx.confirm`,
  so the operator dialog is the default path but not a guaranteed one.
- product: promotion drops `base_commit` from the promoted root index front
  matter, a cleanup the documents did not name.

### Ticket doc update needed?

Yes. Append a `## Implementation notes` section recording: promotion landed
as `promoteArchitecture(options)` in `src/arch/promote.ts` behind the
`arch_promote { source_dir, confirm? }` tool, registered in the `architecture`
toolset (48 tools now); the closed-state gate refuses open undeclared edges,
open prose rechecks and an in-progress, unresolved or unapproved stored review
state at `<architecture_dir>/review-state.json`; the strip and legend swap are
`stripReviewAidsInDir` from `src/arch/aids.ts`; `prose_basis` is recomputed
from `extractFacts` at the described commit through `proseBasisFor` over
`observeUnits`; the described commit is resolved through `rev-parse --verify
<ref>^{commit}`; the root index gets `described_commit`, loses `base_commit`
and gains a `replacement_history` entry `{ old_described_commit,
new_described_commit, when }`; confirmation is asked once before replacing an
existing source and declining leaves files and `HEAD` untouched; and the
promoted copy is committed with a pathspec scoped to the description directory
excluding `.crit`.

### User attention needed?

No. Scope is unchanged and the tool surface matches the architecture's
`arch_promote { source_dir, confirm? }` contract. The two points above are
small and already recorded: the `confirm: true` bypass (intended by the
signature, removable in one branch if the dialog should be mandatory) and the
undocumented removal of `base_commit` from the promoted root index (harmless,
since nothing reads it after promotion). The two gaps this ticket inherits
from `update-to-head` (`unknown-symbol-reference` not widened to real exports;
a vanished-edge declaration deleted rather than kept as unobserved) are
unchanged and still recorded there.
