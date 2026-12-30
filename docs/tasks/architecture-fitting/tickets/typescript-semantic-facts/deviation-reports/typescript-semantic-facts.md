---
type: deviation report
title: Deviation report for typescript-semantic-facts
status: stable
---

## Deviation report: typescript-semantic-facts

Implementation: `ticket/typescript-semantic-facts`, six commits from `ea498512`
(known-answer fixture set passing) to `835b0dec` (cleanup passing), diffed
against `effort/architecture-fitting` (`d5a81a82`). The change adds
`src/arch/providers/typescript/` (`index.ts` the adapter, `extract.ts`
per-file semantic extraction, `runtime.ts` the pinned TypeScript handle),
re-exports `typescriptAdapter` from `src/arch/providers/index.ts`, pins
`typescript5: npm:typescript@5.9.3` in `dependencies` (recorded in
`package-lock.json`), and adds `tests/arch-typescript.test.ts` with the
`tests/fixtures/arch-typescript/` fixture set (15 files). The gate ran clean:
typecheck, typecheck:tests, test (89 files, 2906 tests) and format all pass.

The ticket's acceptance criteria are met. A run over this repository analyzes 85
target files, 85 complete, 473 imports (80 builtin, 38 external, 0 unresolved),
7665 declarations and 12783 aggregated usages, with 79 `external-source` gaps
and no `unresolved-import`, `parse-error` or `type-error` gap. The deviations
below are one genuine misclassification (an unresolvable bare specifier) and a
set of reporting and surface widenings.

### API surface changes

- **Planned:** the per-ticket contract is one line: exports
  `typescriptAdapter(): FactAdapter` under the native tier (`E1`), adds its own
  pinned TypeScript 5.x runtime dependency separate from the TypeScript the
  package builds with, and reports its coverage and gaps through the shared
  `Coverage` record. The module map names `src/arch/providers/index.ts` as the
  provider seam for this ticket and `treesitter-facts-adapter`.
- **Actual:** `typescriptAdapter(options?: TypeScriptAdapterOptions)` where
  `TypeScriptAdapterOptions = { maxUsagesPerFile?: number }` (default 1000), is
  exported from `src/arch/providers/typescript/index.ts` and re-exported from
  `src/arch/providers/index.ts` together with the `TypeScriptAdapterOptions`
  type. `src/arch/providers/typescript/index.ts` also exports
  `TYPESCRIPT_LANGUAGE` (`"typescript"`), `TYPESCRIPT_RUNTIME`
  (`{ producer: "typescript", package: "typescript", alias: "typescript5",
  version: "5.9.3", license: "Apache-2.0" }`) and `typescriptProvenance()`
  (`E1`, `producer: "typescript"`, `version: <pinned ts.version>`). The runtime
  dependency is `typescript5: npm:typescript@5.9.3` in `dependencies`, an exact
  pin distinct from the `typescript@^7.0.2` the package builds with. Three
  differences from the contract line:
  1. **The factory takes an options object.** The no-arg call is unchanged and
     the shape matches the sibling `treesitterAdapter({ maxUsagesPerFile? })`.
  2. **Four symbols beyond `typescriptAdapter` are exported**, and the adapter
     is reachable from the `src/arch/providers/index.ts` seam. Being at the
     seam matches the module map; it is now asymmetric with `treesitterAdapter`,
     which `treesitter-facts-adapter` left exported only from
     `src/arch/providers/treesitter/index.ts` (recorded in that ticket's
     report). `src/arch/providers/index.ts` therefore re-exports one of the two
     adapters.
  3. **`src/arch/fact.ts` was not touched.** The adapter uses the fields
     `treesitter-facts-adapter` added (`DeclarationFact.endLine`,
     `ImportFact.aliases` / `kind` / `reason`, `UsageFact.count`) and adds no
     field of its own. `Provenance.grammar` stays unused here, correctly: there
     is no grammar artifact. `DeclarationFact.exported` / `visibility`,
     `ImportFact.resolved`, `UsageFact.containing` / `resolved` / `reason` and
     `FileFact.generated` all come from the schema as landed.
- **Impact:** `fit-over-codebase` and `update-to-head` import
  `typescriptAdapter` from `src/arch/providers/index.js` and `treesitterAdapter`
  from the deep path, and register the native provider as
  `natives: [typescriptAdapter()]` (optionally `{ maxUsagesPerFile }`). A
  consumer that imports facts from the seam gets the TypeScript adapter and not
  the fallback, so the asymmetry is worth settling in the fit ticket's import
  list or by re-exporting the fallback too.

### Specification deviations

1. **A bare specifier that resolves nowhere is reported as `external`, never
   `unresolved`, with a synthesised package path and no gap.** Planned:
   "External package sources are coverage-reported and not extracted as target
   declarations", non-literal dynamic imports stay unresolved, and coverage says
   what stayed unresolved. Actual: `classifySpecifier` in
   `src/arch/providers/typescript/index.ts` returns `external` with
   `packageNameOf(specifier)` for every non-relative specifier whose
   `ts.resolveModuleName` yields no resolved file; semantic diagnostics
   `2307`, `2792` and `7016` are skipped, so nothing gaps the miss. Verified
   with a probe workspace containing only
   `import { thing } from "totally-not-installed-xyz"`: the import record reads
   `resolution: "external"`, `packages` contains
   `{ name: "totally-not-installed-xyz", path: "node_modules/totally-not-installed-xyz",
   external: true }`, `facts.gaps` is empty, the file record is
   `complete: true`, and the language coverage reads
   `{ filesSeen: 1, filesAnalyzed: 1, complete: true, gaps: [] }`. The
   package `path` is invented from the specifier rather than read from a
   resolved file (`packagePaths` seeds `node_modules/<name>` for every external
   import). Impact: a typo'd or uninstalled dependency is presented as a
   certain external package at a path that does not exist, and the "zero
   unresolved imports" criterion is reached partly because such specifiers are
   not counted unresolved. On this repository the criterion is met honestly:
   all 15 bare specifiers in the run (`@changesets/*`, `@earendil-works/pi-ai`,
   `@earendil-works/pi-coding-agent`, `@manypkg/get-packages`, `typebox`,
   `typescript5`, `web-tree-sitter`, `yaml`) are installed and resolve in
   `node_modules`. Downstream, `fit-over-codebase` and `update-to-head` will
   read `PackageFact`s and external-rule allow lists that include dependencies
   the analysis never proved exist.
2. **The usage-evidence bound is per file, and the whole usage set is still one
   in-memory array.** Planned and accepted: "Raw usage evidence is aggregated
   with sampled or paged detail, never one mandatory in-memory document."
   Actual: `UsageAggregator` in `extract.ts` folds identical usages on
   `(symbol, containing, resolution, resolved, reason)` with a `count` and the
   earliest line, then sorts by line and slices to `maxUsagesPerFile`
   (default 1000) per file, emitting a `usage-sampled` gap. There is no paging
   and no global bound: the repository run produced 12783 usage records across
   85 files in the single `FactSet.usages` array. The `usage-sampled` gap is
   attached to the file record and to `facts.gaps` only, and the file and
   language coverage records stay `complete: true` (the same pattern as the
   `usage-sampled` gap `treesitter-facts-adapter` recorded). Impact: total
   memory scales with file count times the cap, and a consumer reading
   `coverage.gaps` or `file.complete` alone cannot see truncated usage
   evidence; `facts.gaps` (or `file.gaps`) is where it must look.
3. **External package sources are reported as top-level gaps, not through the
   `Coverage` record.** Planned: "External package sources are coverage-reported
   and not extracted as target declarations", and coverage is recorded per
   language and per file through `Coverage { ..., gaps }`. Actual: the 79
   `external-source` gaps of the repository run carry no `path`, are added to
   `facts.gaps` only, and leave the language coverage record reading
   `{ filesSeen: 85, filesAnalyzed: 85, complete: true, gaps: [] }`. The package
   name appears only inside the gap's `detail` prose
   (`skipped 147 external source files from package '@earendil-works/pi-ai'
   (e.g. ...); not extracted as target declarations`), not as a structured
   field. Impact: a consumer that reads `coverage.gaps` sees no gaps for a run
   with 79 of them, and one that wants the skipped package per gap has to
   parse the detail string. The gap still carries provenance
   (`typescript` / `E1` / `5.9.3`), and external sources are genuinely absent
   from `files`, `declarations` and `usages`.
4. **A non-typescript `Workspace.languages` entry throws.** The adapter refuses
   a workspace that names any language other than `typescript` with
   `typescript adapter cannot extract language '<x>'`. This matches
   `selectProviders`' hard failure for an unsupported language and is the safe
   direction; it is not written in the ticket or the architecture and matters
   only if `extractFacts` is ever called with a language list that includes a
   fallback-only language and this adapter is passed as a native provider.

No specification deviation overturns an acceptance criterion: the known-answer
fixtures cover barrels and two-level renamed re-exports, export visibility
(`export default`, `export keyword`, `export list`, unexported, and the class
member rules `private (keyword)`, `private (hash)`, `protected (keyword)`,
`public (keyword)`, `public (default)`), nested containing methods and arrow
functions, unresolved relative imports with a reason and a coverage gap, literal
versus non-literal dynamic imports, same-name isolation (the `same-a`/`same-b`
pair, a local shadow, a property access, and an orphan call that stays
unresolved), builtin normalization, external packages, the real-repository run,
the pinned-runtime check, provider selection through `extractFacts`, a parse
failure as a gap, and usage aggregation and sampling.

### Abstraction usage

- Used/was specified: **yes**.
  - The adapter implements `FactAdapter` from `src/arch/providers/index.ts` and
    returns a `FactSetPart`; every record is built from the types in
    `src/arch/fact.ts` and assembled through `assembleFactSet` in the tests.
    There is no second fact model, and `Tier` / `Provenance` come from the
    schema (`typescriptProvenance()` returns `{ producer, tier: "E1", version }`
    only).
  - The pinned runtime is an npm alias (`typescript5`) in `dependencies`, so
    the build compiler (`typescript@^7.0.2`) and the target repository's own
    compiler are both untouched; the test asserts the alias specifier, the
    build compiler's major being non-5, and `adapter.version` matching the
    installed package. The adapter reads the target's `tsconfig.json` only for
    its parsed *options* (`paths`, `moduleResolution`, and so on), falling back
    to a file walk with its own defaults when the config is unreadable; the
    compiler is always the pinned 5.9.3.
  - Reference resolution goes through one pass of
    `checker.getSymbolAtLocation` per identifier with a `Map<ts.Symbol,
    ts.Symbol>` alias cache and one `getExportsOfModule` per file; there is no
    `findReferences` call and no per-symbol query loop, matching "reference
    queries need caching or batching". The real-repository analysis runs in a
    few seconds inside the suite.
  - Builtins are normalized from `node:module`'s `builtinModules` (bare and
    `node:`-prefixed forms, so `fs/promises` and `path` both normalize to
    `node:*`), not from a hand-written list.
  - Errors are plain `Error`s with the detail in the message, consistent with
    the rest of the module family; `src/core/err.ts`, `src/core/frontmatter.ts`
    and the tool plumbing are not needed and not used.
  - Tests assert exported behaviour only (assembled fact sets, gaps,
    provenance, selection through `extractFacts`) and build ad-hoc workspaces
    with `mkdtempSync` where a fixture tree would not isolate the case (a parse
    failure, sampling, an external package under `node_modules`). Two tests
    read `package.json` and `node_modules/typescript5/package.json` directly to
    pin the runtime; that is the one place a test depends on the installed
    dependency tree rather than a fixture.
  - Language-specific code is confined to one language by nature; no generic
    seam was duplicated. `src/arch/providers/typescript/index.ts` hard-codes
    `"typescript"` as the language, and no other module names a language.

### Out-of-scope changes

- None outside the module and its tests. The diff touches
  `src/arch/providers/typescript/{index,extract,runtime}.ts`,
  `src/arch/providers/index.ts` (the re-export, in the file the module map
  names for this ticket), `package.json` and `package-lock.json` (the pinned
  `typescript5` dependency the contract calls for), `tests/arch-typescript.test.ts`
  and `tests/fixtures/arch-typescript/*`.
- No changeset entry was added for the new `typescript5` runtime dependency,
  consistent with the other tickets in this effort; the release step will see
  a new dependency in a published package.
- The 15 new fixture `.ts` files inherit the previous ticket's configuration:
  `tests/fixtures/` is ignored by Prettier and excluded from
  `tsconfig.test.json`, so they are neither formatted nor typechecked. Two of
  them need that exclusion (`same-orphan.ts` calls an undefined `shared()`,
  `barrel.ts` imports `./mid` without an extension under `NodeNext`), so the
  inheritance is required rather than an oversight, but this ticket added no
  config change of its own.
- `docs/tasks/state.yaml` is modified in the working tree (`task:
  typescript-semantic-facts`); that is the loop's own bookkeeping, not the
  implementation's.

### Deviation categories

- spec: an unresolvable bare specifier is classified `external` with a
  synthesised `node_modules/<name>` package path, no gap, and `complete: true`
  coverage, so a missing or typo'd dependency is never counted unresolved; this
  is the one deviation worth repairing.
- architecture: the exported surface is wider than the per-ticket contract line
  (`typescriptAdapter(options?)` plus `TYPESCRIPT_RUNTIME`,
  `TYPESCRIPT_LANGUAGE`, `typescriptProvenance` and `TypeScriptAdapterOptions`),
  and `src/arch/providers/index.ts` now re-exports the TypeScript adapter while
  the sibling Tree-sitter adapter is only reachable from its deep path.
- spec: the usage-evidence bound is per file (1000) with the whole usage set
  still held in one in-memory array, and the `usage-sampled` and
  `external-source` gaps do not appear in the language `Coverage` record or
  mark anything incomplete; the skipped package name lives only in gap prose.
- product: behaviours the documents did not call for, all harmless here:
  `type-error` gaps from capped-nowhere semantic diagnostics (skipping
  `2307`/`2792`/`7016`), `FileFact.generated` detection by filename or a
  `@generated` / `DO NOT EDIT` header, `DeclarationFact` entries for parameters
  and class fields (`kind: "parameter"` / `"field"`, 7665 declarations for this
  repository), and a thrown error for a non-typescript `Workspace.languages`
  entry.

### Ticket doc update needed?

Yes. Create `## Implementation notes` on the ticket doc and append: the native
adapter landed at `src/arch/providers/typescript/` (`index.ts` adapter,
`extract.ts` per-file extraction, `runtime.ts` the pinned TypeScript handle
and provenance) and is exported from `src/arch/providers/index.ts` as
`typescriptAdapter(options?: { maxUsagesPerFile? })` together with
`TYPESCRIPT_LANGUAGE`, `TYPESCRIPT_RUNTIME`, `typescriptProvenance` and the
`TypeScriptAdapterOptions` type; the runtime is the alias
`typescript5: npm:typescript@5.9.3` in `dependencies`, distinct from the build
compiler (`typescript@^7.0.2`); the adapter declares `language: "typescript"`,
`tier: "E1"`, `producer: "typescript"`, `version: "5.9.3"`; it builds one
in-process program per workspace from the target's `tsconfig.json` options
(file walk fallback), reads builtins from `builtinModules` and normalizes them
to `node:*`, records external imports as `external` plus a `PackageFact` and
external package sources as `external-source` gaps (not target declarations),
keeps non-literal dynamic imports unresolved, resolves usages in one cached
pass with `containing` scopes and `file#Scope.name` identities, aggregates
identical usages with `count` and samples per file at 1000 with a
`usage-sampled` gap; `src/arch/fact.ts` was not touched; and a bare specifier
that resolves nowhere is still classified `external` with a synthesised
`node_modules/<name>` path and no gap, which a later ticket or follow-up should
tighten.

### User attention needed?

Yes, on two points, one of which is worth a bounded send-back.

The first is the bare-specifier classification: any non-relative specifier that
`resolveModuleName` cannot resolve is recorded as a certain external package
(`resolution: "external"`, `PackageFact.external: true`, path
`node_modules/<name>`) with no gap, so a missing or typo'd dependency is
invisible and the "zero unresolved imports" criterion is met partly by not
counting such specifiers. It is met honestly on this repository (all 15 bare
specifiers resolve), and the remedy is small and contained in
`classifySpecifier`: classify a bare specifier as `external` only when the
pinned TypeScript resolved a real module for it, otherwise return `unresolved`
with a reason so it reaches the existing `unresolved-import` gap path and
counts against `filesAnalyzed`; take a `PackageFact`'s path from the resolved
module's `node_modules` location or leave it unset instead of synthesising
one; add one known-answer case for a package that is not installed. Nothing
else in the ticket needs rework.

The second is the provider-seam asymmetry: `src/arch/providers/index.ts` now
re-exports `typescriptAdapter` and still does not re-export
`treesitterAdapter`, so `fit-over-codebase` has to import the two adapters from
different paths unless the fallback is re-exported too. That is a one-line
addition in the sibling's file if the operator wants symmetry; this ticket's
own placement matches the module map.
