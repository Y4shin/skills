---
type: deviation report
title: Deviation report for fact-schema-provider-workspace
status: stable
---

## Deviation report: fact-schema-provider-workspace

Implementation: `ticket/fact-schema-provider-workspace`, five commits from
`1bbaff39` (fact-set-schema passing) to `6657ee40` (no-language-logic
passing), diffed against `effort/architecture-fitting` (`16a80769`). The
change is confined to `src/arch/fact.ts`, `src/arch/workspace.ts`,
`src/arch/providers/index.ts`, the three vitest suites
(`tests/arch-fact.test.ts`, `tests/arch-providers.test.ts`,
`tests/arch-workspace.test.ts`) and the test doubles in
`tests/lib/fact-fakes.ts`. The gate ran clean: typecheck, typecheck:tests,
test and format all pass.

### API surface changes

- **Planned:** exports from `src/arch/fact.ts`, `src/arch/workspace.ts`,
  `src/arch/providers/index.ts`:
  `FactSet { commit, providers, languages, files, declarations, imports, usages, packages, gaps }`,
  `Tier = "E1" | "E2" | "E3"`,
  `Provenance { producer, tier, version, synthetic? }`,
  `Coverage { language, complete, filesSeen, filesAnalyzed, gaps }`,
  `FactAdapter { language, tier, producer, version, extract(workspace) }`,
  `selectProviders(languages, opts)`,
  `withCleanHead(repoRoot, git, fn)`,
  `extractFacts(repoRoot, opts): Promise<FactSet>`.
- **Actual:** every named export exists at the named path with the planned
  names, with these additive differences:
  1. `src/arch/fact.ts` exports the record types the contract left implicit
     (`GapFact`, `FileFact`, `DeclarationFact`, `ImportFact`, `UsageFact`,
     `PackageFact`, `ProviderRecord`, `ImportResolution`,
     `UsageResolution`, `FactSetPart`, `FactPart`, `DependencyClaim`) plus
     three functions the contract list does not name: `emptyFactSet(commit)`,
     `assembleFactSet(commit, parts)` and
     `dependencyClaim(facts, languages?)`. `assembleFactSet` is the one
     assembly seam every adapter feeds; `dependencyClaim` is the only place
     the "absent edge is a claim only where coverage says complete" rule is
     expressed, so the acceptance criterion would otherwise have no carrier.
  2. `Coverage` gains a `provenance` field beyond the four listed fields, so
     a coverage record is a fact record and carries producer, tier and
     version like every other one.
  3. `FactAdapter` gains optional `synthetic?: boolean` and
     `languages?: string[]`, and `extract(workspace: Workspace)` returns
     `Promise<FactSetPart> | FactSetPart`. The fallback is identified by
     `language: "*"` and names the languages it serves in `languages`.
  4. `src/arch/providers/index.ts` also exports `provenanceOf(adapter)`,
     `SelectedProvider`, `SelectProvidersOptions` and
     `ExtractFactsOptions`. `selectProviders` returns
     `SelectedProvider[]` (`{ language, adapter, role: "native" | "fallback", provenance }`).
  5. `Workspace` is `{ root, commit, detached, languages? }`; `detached` is
     true only in the temporary worktree, and `languages` carries the group
     of requested languages when `extractFacts` calls an adapter once for
     several languages.
  6. `extractFacts` requires `git: GitRun` (from `src/core/git-profile.ts`)
     in its options object, matching the architecture's "git and command
     execution go through `ctx.git`" seam, and accepts `languages?`,
     `natives?` and `fallback?` alongside it.
- **Impact:** `typescript-semantic-facts` and `treesitter-facts-adapter`
  (both level 1) implement `FactAdapter` and return a `FactSetPart`; they
  should build against `FactSetPart` (all arrays optional), the `synthetic`
  and `languages` adapter fields, and the `Workspace` (`root`, `commit`,
  `languages`) their `extract` receives. `fit-over-codebase` and
  `update-to-head` call `extractFacts(repoRoot, { git, natives, fallback, languages? })`
  and read `dependencyClaim` before claiming "no dependency". The Go test
  double lives in `tests/lib/fact-fakes.ts` as the architecture requires and
  is not exported from `src/`.

### Specification deviations

1. **Fact assembly normalises coverage toward incomplete.** Planned: coverage
   is recorded per language and per file, and an absent edge is a claim only
   where the coverage says complete. Actual: `assembleFactSet` also enforces
   three rules of its own: a coverage record is forced incomplete when
   `filesAnalyzed < filesSeen` or a `parse-error` gap is present; a language
   is forced incomplete when any file in it is incomplete; and any incomplete
   coverage or file with no gap of its own gains a `partial-analysis` gap.
   The direction is conservative and matches the acceptance criterion, but
   the specific triggers are not written in the architecture or the ticket
   doc. Impact: an adapter that reports `complete: true` with a parse error
   or an unanalyzed file will see its coverage corrected rather than trusted;
   dependent tickets reading `languages[].complete` get the corrected value.
2. **`selectProviders` refuses an unsupported language by throwing.**
   Planned: pick a native adapter where one supports the language and the
   fallback otherwise. Actual: a language no adapter supports (no matching
   native and no fallback) throws `no fact provider supports language '<x>'`,
   which matches the architecture's "unavailable provider is a hard blocker"
   but is not stated in this ticket. Impact: `fit` and `update` will see a
   thrown error rather than a silently uncovered language.
3. **`extractFacts` defaults its language list to the ones the adapters
   declare.** Planned: the contract shows `extractFacts(repoRoot, opts)`
   without saying where the language set comes from. Actual: when
   `opts.languages` is omitted the set is the native adapters' languages plus
   the fallback's declared or named languages; a fallback declaring only
   `"*"` and no `languages` list contributes nothing and no extraction runs.
   Impact: dependent tickets should pass `languages` explicitly or give the
   fallback a `languages` list.
4. **Synthetic labelling is enforced at assembly, not only in the adapter.**
   Planned: a synthetic test double is labelled synthetic in every result it
   contributes. Actual: any part contributed by a provider with
   `synthetic: true` has its records stamped `synthetic: true` even when the
   adapter omitted the mark, and gaps synthesised by the assembly layer
   inherit that mark. Tested with a deliberately sloppy double. Impact: none;
   it strengthens the guarantee.
5. **The worktree lives under the system temp directory.**
   `withCleanHead` creates `mkdtempSync(join(tmpdir(), "arch-head-"))`, adds
   `git -C <repo> worktree add --detach --quiet <tree> <commit>`, and removes
   it with `worktree remove --force`, falling back to `rmSync` plus
   `worktree prune` on failure. The architecture says "a detached worktree at
   HEAD" without naming the location; the temp directory choice keeps the
   original repository clean of artifacts. Impact: none for dependent
   tickets; a caller that needs the tree inside the repo would have to change
   the seam.

### Abstraction usage

- Used/was specified: **yes**.
  - Git goes through the injected `GitRun` seam (`src/core/git-profile.ts`),
    so the workspace tests drive a fake for the clean path and the existing
    `gitRunner` / `runGit` fixtures from `tests/lib/loop-fixtures.ts` for the
    real dirty-worktree path. No production code spawns a process or reads
    an ambient git.
  - Evidence tiers, provenance, coverage and gaps are one schema in
    `src/arch/fact.ts`; `src/arch/providers/index.ts` imports all of them and
    keeps no second fact shape. No language name appears in executable code
    in the three modules (asserted by a source scan in
    `tests/arch-providers.test.ts`), so language variation stays in the
    adapters.
  - The synthetic Go double and the sloppy double sit in `tests/lib/fact-fakes.ts`,
    the fixture-directory pattern the repository already uses; no test
    asserts private helpers, only exported behaviour (selection results,
    assembled fact sets, worktree state and the untouched tree and index).
  - Errors are plain `Error`s with the detail in the message, consistent with
    the rest of the module family; `src/core/err.ts` is not needed for the
    two throw sites.
  - `withCleanHead` uses `node:fs` directly for the temporary directory
    rather than an injected filesystem seam; the architecture names no fs
    seam for this module, and the workspace tests run against real
    directories, so this is consistent rather than a second abstraction.

### Out-of-scope changes

- None in the implementation: the diff from `effort/architecture-fitting`
  touches only `src/arch/fact.ts`, `src/arch/workspace.ts`,
  `src/arch/providers/index.ts`, `tests/arch-fact.test.ts`,
  `tests/arch-providers.test.ts`, `tests/arch-workspace.test.ts` and
  `tests/lib/fact-fakes.ts`, all named by the architecture's module map and
  test plan for this ticket.
- `docs/tasks/state.yaml` is modified in the working tree (`task:
  fact-schema-provider-workspace`); that is the loop's own bookkeeping, not
  the implementation's.

### Deviation categories

- architecture: the exported surface is wider than the per-ticket contract
  lines (the record types and `assembleFactSet`, `dependencyClaim` and
  `emptyFactSet` in `fact.ts`; `provenanceOf` and the option/selected-provider
  types in `providers/index.ts`; `Coverage.provenance`; the optional
  `synthetic` and `languages` adapter fields with the `"*"` fallback
  convention; `Workspace.languages`; `git` in `extractFacts` options).
- product: fact assembly adds normalisation rules the documents did not call
  for (parse-error and uncovered-file incompleteness propagation, generated
  `partial-analysis` gaps); `selectProviders` throws on a language no adapter
  supports; `extractFacts` derives its language list from the adapters when
  none is given.

### Ticket doc update needed?

Yes. Create `## Implementation notes` on the ticket doc and append: the
pipeline landed as `src/arch/fact.ts` (schema, `assembleFactSet`,
`emptyFactSet`, `dependencyClaim`), `src/arch/workspace.ts`
(`withCleanHead`, `Workspace`) and `src/arch/providers/index.ts`
(`FactAdapter`, `selectProviders`, `provenanceOf`, `extractFacts`); adapters
return a `FactSetPart` and assembly stamps every record, including ones from
a forgetful synthetic double, as synthetic; assembly forces a language
incomplete when a file is incomplete, a `parse-error` gap exists, or
`filesAnalyzed < filesSeen`, and inserts a `partial-analysis` gap; the
fallback is declared with `language: "*"` and a `languages` list;
`selectProviders` throws for a language no adapter supports; `extractFacts`
takes `{ git, natives?, fallback?, languages? }` and defaults languages from
the adapters; the clean-HEAD worktree is a temporary directory under
`tmpdir()` removed after the callback, including on throw; the synthetic Go
double and its sloppy variant live in `tests/lib/fact-fakes.ts`.

### User attention needed?

Yes. The exported surface is wider than the contract lines dependents were
pointed at: dependents should code against `FactSetPart`, the `"*"` fallback
convention with its `languages` list, `Coverage.provenance`,
`dependencyClaim`, and `extractFacts(repoRoot, { git, ... })`. No code repair
is warranted: the differences are additive or conservative, the ticket's
acceptance criteria are all met, and the assembly normalisation only ever
turns a claim of completeness into a gap.
