---
type: deviation report
title: Deviation report for treesitter-facts-adapter
status: stable
---

## Deviation report: treesitter-facts-adapter

Implementation: `ticket/treesitter-facts-adapter`, ten commits from `50fbd449`
(typescript known-answers passing) to `80af5151` (cleanup passing), diffed
against `effort/architecture-fitting` (`682442eb`). The change adds
`src/arch/providers/treesitter/` (`index.ts`, `grammars.ts`, `runtime.ts`,
`shared.ts`, `typescript.ts`, `go.ts`, `python.ts`, the three pinned WASM
grammars with their four licence files), extends `src/arch/fact.ts`, adds
`tests/arch-treesitter.test.ts` and the `tests/fixtures/arch-treesitter/`
fixture tree, and pins `web-tree-sitter` at `0.27.2`. Four files outside the
module touch configuration or an existing repo-wide test:
`.gitattributes` (`*.wasm binary`), `.prettierignore` (`tests/fixtures/`),
`tsconfig.test.json` (`tests/fixtures/**` excluded) and
`tests/platform-compat.test.ts` (see Out-of-scope changes). The gate ran
clean: typecheck, typecheck:tests, test and format all pass.

### API surface changes

- **Planned:** the per-ticket contract is one line: exports
  `treesitterAdapter(): FactAdapter` under the fallback tier, `E2` for exact
  syntax, `E3` for path-derived package and `internal/` claims; the three
  grammar WASM artifacts ship pinned with versions, licences and checksums;
  every cross-file binding stays unresolved unless a labelled path rule
  proves it. No change to `src/arch/fact.ts` is named for this ticket.
- **Actual:** `treesitterAdapter(options?: { maxUsagesPerFile?: number })` is
  exported from `src/arch/providers/treesitter/index.ts`, alongside
  `TREE_SITTER_GRAMMARS`, `TREE_SITTER_LANGUAGES`, `TREE_SITTER_RUNTIME`,
  `grammarProvenance(language)`, `provenanceFor(language, tier)` and the
  `GrammarSpec` type. Three differences from the contract:
  1. **The shared fact schema in `src/arch/fact.ts` grew six optional fields.**
     `Provenance.grammar?: string` (e.g. `"tree-sitter-go@0.25.0"`),
     `DeclarationFact.endLine?: number`, `ImportFact.aliases?: Record<string, string>`
     with `kind?: string`, `reason?: string` and `derivedFrom?: "path"`, and
     `UsageFact.reason?: string` with `count?: number`, plus
     `PackageFact.derivedFrom?: "path"`. `src/arch/fact.ts` belongs to
     `fact-schema-provider-workspace` and that ticket's recorded contract
     listed `Provenance { producer, tier, version, synthetic? }` with no
     `grammar` field. The additions are the carriers the ticket's own
     acceptance criteria require ("grammar provenance", "path-derived claims
     are labelled as such", "ranges", "raw imports and aliases", "aggregated"
     usage evidence), so the schema had to widen, but the widening happened
     in another ticket's module and is not recorded in either ticket doc.
  2. **`treesitterAdapter` is not reachable from `src/arch/providers/index.ts`.**
     The module map names `src/arch/providers/index.ts` as the provider seam
     for `fact-schema-provider-workspace`, `typescript-semantic-facts` and
     `treesitter-facts-adapter`, and that file was not touched. The adapter
     lives one level down and dependents import the deep path
     `../arch/providers/treesitter/index.js`.
  3. **`treesitterAdapter` accepts an options object.** The contract shows a
     no-arg factory. `maxUsagesPerFile` (default 1000) is the sampling bound;
     the no-arg call is unchanged.
- **Impact:** `fit-over-codebase`, `update-to-head` and any later provider
  consumer read `provenance.grammar`, `import.derivedFrom`, `import.reason`,
  `usage.reason`, `usage.count`, `declaration.endLine` and
  `package.derivedFrom`, all additive and optional, so nothing that ignores
  them breaks. `typescript-semantic-facts` is the one ticket that should align
  with this surface: it lands in the same effort and must decide whether to
  reuse `Provenance.grammar` and `derivedFrom`, and whether it also lives in
  a per-adapter subdirectory or is exported from `src/arch/providers/index.ts`.
  `fit-over-codebase` must import the fallback from the deep path and pass it
  as `extractFacts(repoRoot, { git, natives, fallback: treesitterAdapter() })`.

### Specification deviations

1. **A path-derived import resolution is stamped `E2` except for Go
   `internal/`.** Planned: "Package paths and Go `internal/` reachability are
   path-derived inference and carry the lowest evidence tier", and path-derived
   claims are labelled as such. Actual: `ImportFact.provenance.tier` is `E2`
   for every resolved import, including the ones resolved only by a path rule
   (TypeScript relative candidate probing in `resolveSpecifier`, Python
   relative and absolute module lookup in `resolveModule`, Go `go.mod` module
   path resolution in `resolveImport`), with `derivedFrom: "path"` carrying the
   inference label; only a Go import under `internal/` (allowed or refused) is
   stamped `E3` (`tests/arch-treesitter.test.ts` test 15 asserts `E2`, tests
   16 and 17 assert `E3`). The `PackageFact` for the same go.mod-derived path
   is `E3`. The test invariant checks only one direction: every `E3` record has
   `derivedFrom: "path"`, not the converse. The reading is defensible (the
   import statement is exact syntax, so the record's tier describes the
   statement while `derivedFrom` marks the resolution), but a consumer that
   filters on tier alone cannot tell a path-derived target from an exact one.
   Impact: `fit-over-codebase` and `update-to-head` must read `derivedFrom`,
   not only `provenance.tier`, before treating a resolved import as exact
   syntax evidence; and the tier floor the update derives from facts should
   treat a `derivedFrom: "path"` import resolution as E3-grade.
2. **A file whose parse failed still contributes facts.** Planned: "Parse
   failures are reported as coverage gaps", and the ticket says a parse
   failure is "a coverage gap with its file and grammar version, never as an
   empty result". Actual: the extractor runs on the error tree anyway, so
   declarations, imports, usages and packages are emitted from a file that
   failed to parse, while the file records `complete: false`, the language
   record drops `filesAnalyzed` and `assembleFactSet` forces the language
   incomplete. Impact: partial facts from a broken file reach the fact set;
   the coverage record flags them, so `dependencyClaim` still refuses to call
   an absent edge a claim, but the facts are present rather than suppressed.
   No repair is warranted by the ticket text; dependents should note that a
   record's file may be incomplete.
3. **Usage sampling leaves the file record `complete: true`.** Actual: when a
   file's aggregated usages exceed `maxUsagesPerFile`, the adapter emits a
   `usage-sampled` gap on the file and on `FactSet.gaps`, but does not add it
   to the language's `gaps` and does not mark the file incomplete (only
   `parse-error` gaps do that in `assembleFactSet`). The gap text states
   `kept N of M`. Impact: a consumer that reads `file.complete` alone sees
   complete coverage for a file whose usage evidence was truncated; the
   truncation is only visible in `file.gaps` and `facts.gaps`. Dependent
   tickets should surface `usage-sampled` gaps in the report's coverage
   section.
4. **Files in languages no pinned grammar claims are neither analyzed nor
   reported.** Actual: the adapter walks the workspace root, matches files by
   the three grammars' extensions (`.ts`, `.go`, `.py`) and creates a coverage
   record per requested language from the matched set. A `.rs`, `.tsx` or
   `.mts` file in the workspace produces no record and no gap, and the
   language records still read complete. The walk also skips only `.git`, not
   `node_modules` or dotted directories; in production the clean-HEAD worktree
   `withCleanHead` provides keeps ignored trees out of the walk, but a tracked
   vendored tree would be parsed. Impact: `fit-over-codebase` must not read a
   complete fallback coverage record as "every file in the repository was
   analyzed"; the prototype's known limit (root inventory counted one language
   while ownership counted all files) reappears here and has to be handled at
   the inventory step.

No specification deviation affects the acceptance criteria: the 28 numbered
known-answer checks across TypeScript, Go and Python are all present and
passing (including Go `internal/` reachability at E3 and its refusal), the
name-matching refusal block covers the same-name traps in all three languages
and asserts that every resolved usage points inside its own file, parse
failures record file plus grammar version as gaps, every fact carries producer,
grammar provenance and tier, the pinned manifest is checked against the bytes
and SHA-256 of the shipped WASM, and the runtime and grammar footprint are
asserted against fixed byte ceilings.

### Abstraction usage

- Used/was specified: **yes**.
  - The adapter implements `FactAdapter` from `src/arch/providers/index.ts` and
    returns a `FactSetPart`; all records use the record types, `Tier` and
    `Provenance` from `src/arch/fact.ts`, assembled through `assembleFactSet`.
    There is no second fact model, and `extractFacts` in the provider seam is
    what the tests drive for provider selection and role labelling.
  - Language variation lives only in `go.ts`, `python.ts` and
    `typescript.ts`; `shared.ts` (scopes, `UsageCollector`, node helpers) and
    `index.ts` (file walk, parse, coverage, gap, sampling) name no language,
    and `grammars.ts` names the three only as pinned manifest entries.
  - The fallback identifies itself by `language: "*"` and names
    `["go", "python", "typescript"]` in `languages`, matching the `"*"`
    convention `fact-schema-provider-workspace` recorded, so the default
    language set of `extractFacts` picks it up.
  - Extraction is a node-kind map over the parsed syntax tree (`node.type`
    switches and `childForFieldName`) rather than the Tree-sitter `Query` API.
    That is the "node-kind map" the specification sanctions as the alternative
    to a "versioned syntax query"; no S-expression query is compiled.
  - The runtime is the pinned `web-tree-sitter` npm dependency, no compiler or
    native toolchain, and the test asserts the installed package carries no
    `.node`, `.gyp` or install script.
  - Tests follow the existing fixture-directory pattern
    (`tests/fixtures/arch-treesitter/{typescript,go,python}`) and assert
    exported behaviour only (assembled fact sets, gaps, provenance, selection
    through `extractFacts`). Two tests read `node_modules/web-tree-sitter`
    directly to measure runtime footprint, which is the one place a test
    depends on an installed dependency rather than a fixture; the byte ceiling
    could break on an unrelated `npm install` that adds files under that
    directory.
  - `src/core/err.ts` and `src/core/frontmatter.ts` are not used; the module
    needs no front matter and raises plain `Error`s with the detail in the
    message, matching the rest of the module family.

### Out-of-scope changes

- `.gitattributes` gains `*.wasm binary` (artifact protection for the pinned
  grammar assets, in the file's existing list of binary patterns).
- `.prettierignore` gains `tests/fixtures/`, which ignores the whole fixture
  root rather than the new `tests/fixtures/arch-treesitter/`. No other tracked
  file lives under `tests/fixtures/` today, so the current effect is the same,
  but a future fixture set will silently skip the format gate.
- `tsconfig.test.json` excludes `tests/fixtures/**`, so `typecheck:tests` no
  longer typechecks fixture `.ts` files (required here: the fixture set
  contains a deliberately unparseable `typescript/bad.ts` and Python and Go
  files under a `tests/**/*.ts` include glob).
- `tests/platform-compat.test.ts` now parses `.gitattributes` for
  `^*.ext binary$` patterns and skips those extensions in the
  "every tracked file is LF" invariant. Adding the WASM assets required it (a
  parseable binary can contain a CRLF byte pair), but the change also skips
  the check for the pre-existing `*.png`, `*.ico`, `*.woff` and `*.woff2`
  patterns, a small loosening of a repo-wide invariant in a file no ticket
  named.
- No changeset entry was added for the new `web-tree-sitter` runtime
  dependency, consistent with the other tickets in this effort; the release
  step will see a new dependency in a published package.
- `docs/tasks/state.yaml` is modified in the working tree; that is the loop's
  own bookkeeping, not the implementation's.

### Deviation categories

- architecture: the shared fact schema in `src/arch/fact.ts`, owned by
  `fact-schema-provider-workspace`, was widened with `Provenance.grammar`,
  `DeclarationFact.endLine`, `ImportFact.aliases` / `kind` / `reason` /
  `derivedFrom`, `UsageFact.reason` / `count` and `PackageFact.derivedFrom`.
- architecture: `treesitterAdapter` is exported from
  `src/arch/providers/treesitter/index.ts` and not re-exported from the
  `src/arch/providers/index.ts` seam the module map names for the three
  provider tickets; the factory also takes an optional `TreesitterAdapterOptions`
  beyond the no-arg contract line.
- spec: a path-derived import resolution carries tier `E2` with
  `derivedFrom: "path"`, while only Go `internal/` reachability carries `E3`;
  the `PackageFact` for the same go.mod-derived path is `E3`.
- spec: files in languages no pinned grammar claims are neither analyzed nor
  reported, so the fallback coverage records can read complete for a workspace
  containing them.
- scope: `.prettierignore` ignores the whole `tests/fixtures/` root,
  `tsconfig.test.json` excludes all of `tests/fixtures/**`, and
  `.gitattributes` plus the `tests/platform-compat.test.ts` line-ending
  invariant were edited, all outside the ticket's module and the last one
  loosening a repo-wide check for pre-existing binary patterns.
- product: facts are still extracted from a file whose parse failed while the
  file and language are marked incomplete; usage sampling emits a
  `usage-sampled` gap but leaves the file record complete.

### Ticket doc update needed?

Yes. Create `## Implementation notes` on the ticket doc and append: the
fallback landed as `src/arch/providers/treesitter/` (`index.ts` adapter,
`grammars.ts` pinned manifest, `runtime.ts` parser and grammar cache,
`shared.ts` scopes and `UsageCollector`, one extractor per language), exporting
`treesitterAdapter`, `TREE_SITTER_GRAMMARS`, `TREE_SITTER_LANGUAGES`,
`TREE_SITTER_RUNTIME`, `grammarProvenance` and `provenanceFor` from the
subdirectory, not from `src/arch/providers/index.ts`; the adapter declares
`language: "*"`, `languages: ["go", "python", "typescript"]`, `producer:
"tree-sitter-wasm"` and `version: "0.27.2"`, and accepts
`{ maxUsagesPerFile? }` (default 1000); the grammars are
`tree-sitter-typescript@0.23.2`, `tree-sitter-go@0.25.0` and
`tree-sitter-python@0.25.0`, each shipped under `grammars/` with its byte size,
SHA-256, release URL and MIT licence file beside `web-tree-sitter`'s;
`src/arch/fact.ts` gained optional `Provenance.grammar`,
`DeclarationFact.endLine`, `ImportFact.aliases` / `kind` / `reason` /
`derivedFrom`, `UsageFact.reason` / `count` and `PackageFact.derivedFrom`; a
path-derived import resolution carries `derivedFrom: "path"` at `E2` and only
Go `internal/` reachability is stamped `E3`; a file with a parse problem keeps
its partial facts, records `complete: false` and a `parse-error` gap naming the
grammar version; usage sampling records a `usage-sampled` gap without marking
the file incomplete; `tests/fixtures/` is excluded from Prettier and from
`tsconfig.test.json`, and `*.wasm` is declared binary in `.gitattributes`.

### User attention needed?

Yes, for three reasons. The shared fact schema changed under another ticket
(`src/arch/fact.ts` gained six optional fields, `Provenance.grammar` among
them), so `typescript-semantic-facts` and the fit and update tickets should
agree on those fields as the shared surface rather than add their own. The
export location (`src/arch/providers/treesitter/index.ts`, not re-exported from
`src/arch/providers/index.ts`) is a convention `typescript-semantic-facts` will
either match or contradict. And the tier choice for path-derived import
resolutions (`E2` with a `derivedFrom` label, `E3` only for Go `internal/`, in
contrast with the `E3` package fact for the same path) should be settled before
the update ticket builds a tier floor on top of it. None of the three requires
rework of this ticket's code: every acceptance criterion is met and the
deviations are additive or conservative, so the scope edits
(`.prettierignore`, `tsconfig.test.json`, `.gitattributes`,
`tests/platform-compat.test.ts`) are recorded for the record rather than for
repair.
