---
type: changelog
title: Task Changelog
---
# Task Changelog

# task-workflow

## 4.0.0

### Major Changes

- 5816b6b: The v4 tool-surface overhaul: the tool family is renamed to the `tw_` prefix
  (`tw_show`, `tw_get`, `tw_set`, `tw_list`, `tw_frontier`,
  `tw_dependency_levels`, `tw_finalizable`, `tw_map_finalizable`, `tw_state`,
  `tw_state_set`, `tw_context`) and the registered surface shrinks to exactly
  those 11 tools plus `notify_user`. Removed: `tw_resolve`, `tw_assert_kind`,
  `tw_map_tasks`, `tw_map_tick`, `tw_slices`, `tw_set_slices`, the guidelines
  feature (`get_guidelines`/`list_guidelines` and the system-prompt injection;
  standards are read directly from repo files), and the slice machinery (skills
  read standards files directly; chains are per-ticket over the effort
  frontier). The schema reference (`tw_context`) now tells the v4 truth: the
  effort-grouped `docs/tasks/` tree with decision tasks and implementation
  tickets, OKF frontmatter, `workflow_state` alongside `status`, and the
  state file with lossless round-trips. `setup-workflow` migrates any vintage
  to `schema_version: 4` in one idempotent, resumable hop. All 29 promoted
  skills now have human-facing docs pages under `docs/<bucket>/`.

### Minor Changes

- 7b55637: New `eval-review` skill: multi-criterion review of Inspect-based eval suites
  for the pi harness (contract validity, outcome grading, isolation and
  baseline-vs-treatment soundness, scorer integrity, with optional
  simulated-user integrity and trial/saturation axes), plus a single-pass
  run-triage mode classifying failures as scorer bug, skill defect, or spec
  mismatch. Companion to the planned `eval-creator`.

### Patch Changes

- f00215d: Migration fix: the schema 3 to 4 migration collapsed every ticket of a live `maps/<map>/tickets/<slug>/` subtree onto one `tickets/null/ticket.md` destination (a downstream repo lost 11 of 12 tickets, recovered from git). Map-subtree slugs are now derived from the directory after the `tickets/`/`tasks/` container (live and archived map subtrees alike), a slugless task or ticket is reported as a `no-slug` needs-human item and left in place instead of interpolated, and every staging site claims its destination first so a second source becomes a `destination-collision` needs-human item rather than a silent overwrite. Red-first regressions cover the two-ticket fixture, aux anchoring, the archived-map subtree, the slugless ticket, the deliberate two-source collision, and re-run idempotence.

## 3.0.0

### Major Changes

- a4db0a0: Largely adopt Matt Pocock's skills repo way (v2.10.0 to v3.0.0).

  Reorganized skills into engineering/productivity/misc/in-progress/deprecated
  buckets with promotion rules. Retired report-bug (into deprecated/) and
  dropped grilling-with-ui (+ its CLI/UI scripts and eval harness). Added 12
  skills adapted from Matt: prototype, research, resolving-merge-conflicts,
  wizard, handoff, to-questionnaire, teach, writing-for-agents, triage,
  grill-me, to-spec, to-tickets. Rewired implement-task to dispatch to utility
  skills and borrowed implement-spec graph/concurrency language. Scaffolded
  repo-root CONTEXT.md, docs/adr/, AGENTS.md, docs/agents/, and
  docs/tasks/out-of-scope/. Reshaped wayfinder to decisions-only (strict
  two-phase: wayfinder produces planning decisions, to-spec/to-tickets create
  implementation tasks). Rewrote task-overview to ask-matt-style intent router
  with phase-boundary guidance. Re-aligned grilling, code-review, tdd, and
  domain-modeling to Matt's current text. Adopted changesets versioning
  (integrated into release.sh). Enforced no-em-dashes prose rule repo-wide.
  Bumped schema_version to 3.

### Minor Changes

- 6454ce7: Add the multi-criterion skill-reviewer (agents/skill-reviewer.md) + the
  skill-review skill, wired into skill-creator phase 7. Adds a 'Cut meta-level
  narrative' core principle. 28 promoted skills.



## 2026-12-30, Exercise and record a live arch_review round against the real crit binary (exercise-and-record-a-live-arch-review-round-aga)

Landed the live crit 0.25.1 acceptance run on this repository (fit at dc8f8911, update, review request, reply, unapproved then approved resumed round, collect include_resolved, promote with commit), with the recorded binary output under tests/fixtures/crit/ and the run recorded in that directory's README. The binary confirmed DAEMON_LINE, the twelve-hex session id, the c_/r_ six-hex comment ids and the --all resolved listing, but an approved finish removes crit's review file and stops its daemon, so watchRound now snapshots the review file (reviewFileSnapshot, WatchOptions.onSnapshot) and arch_review stores it as finalComments in review-state.json for collect to fall back on; a finish issued before the daemon's ~2s poll sync can report approved while threads are still unresolved. docs/testing.md now states the recorded-fixtures-are-the-authority rule for any faked external binary and that the corpus em-dash sweep covers tests/fixtures, and docs/engineering/architecture.md carries the finish behaviour and the sync hazard. docs/tasks/architecture-fitting/architecture.md still carries the pre-run crit text and is owed the live-run facts in its limits section by the reconcile step.

## 2026-12-30, Enforce external package allow and forbid rules against observed imports (enforce-external-package-allow-and-forbid-rules)

Landed the tenth refusal rule `external-rule-violation`: `checkExternalRules` in `src/arch/observe.ts` compares a unit's observed external packages with its authored allow and forbid lists and exceptions, and `externalRulesLineFor` renders the same check into the single `observedLinesFor` writer, which `fit` and both `update` branches now pass the unit's rules into, so the refusal and the generated Observed `external rules` line cannot disagree. The decision that mattered: a fit and an update of a new unit leave `external_rules` empty rather than copying every observed package into `allow`, and empty rules report `no rules authored` instead of claiming the packages are allowed, so the check is not vacuous. What a later ticket should know: the validator reads the packages back out of the generated Observed `external packages:` line (`observedExternalPackages`), not provider facts, so a unit without that line (every subdivided unit, any hand-edited leaf) is exempt and any new Observed writer must keep the grammar; and an allow-list violation has no coherent exception route yet, because `checkExternalRules` accepts any non-blank exception rule for one while `exception-without-rule` still demands that rule be in `forbid`. The docs pages and both skills were re-synced by the ticket; the harvest added the seam conventions to `docs/testing.md` and the Observed-reading caveat to `docs/engineering/architecture.md`.

## 2026-12-30, Architecture skill flows, review-loop guidance, docs and router sync (architecture-flows-and-docs)

Landed the operator- and agent-facing documentation of the finished architecture capability: both skills now state the flows and the tool surface as built (`architecture` the two modes, the review loop over `arch_review` with its reply-and-revise rounds, the approve handoff, promotion and the replacement question, the hard blockers and the crit download refusal; `architecture-core` the procedure, schema rules and vocabulary with no review responsibility), each delegating to the other rather than duplicating steps. The two docs pages carry the four sections, the README and bucket READMEs list both, and the workflow overview router names both beside `codebase-design` and `improve-codebase-architecture` as unchanged. The gated-skill count moved from ten to eleven across README, `skill-creator/references/target-pi.md`, `docs/repo-gating.md` and `tests/gate-factory.test.ts`, and WORKFLOW-INTERNALS now states the opener effort rule (a `gate: "none"` entry opens with no effort). `tests/arch-skill-surface.test.ts` grew the pins for all of it, including a one-skill-per-instruction sweep that only knows four skill names and five verbs, same-line tool-and-argument regexes, and the refusal wording; a harvest added the suite's shape to `docs/testing.md`. No behaviour or tool code changed; a new gated skill has to edit the manifest, README, `target-pi.md`, `docs/repo-gating.md` and the gate-factory assertion together.

## 2026-12-30, Promotion: turn the approved candidate into the clean architecture (promote-candidate)

Promotion landed as `promoteArchitecture(options)` in `src/arch/promote.ts` behind the `arch_promote { source_dir, confirm? }` tool, added to the `architecture` registry toolset (48 tools now). It refuses any open undeclared edge, open prose recheck, or a stored `review-state.json` showing a round in progress, unresolved comments or an unapproved finish; then it reuses `stripReviewAidsInDir` from `src/arch/aids.ts`, recomputes each unit's `prose_basis` from `extractFacts` at the described commit through `proseBasisFor` over `observeUnits`, normalizes directory/file unit form, sets the resolved `described_commit`, drops `base_commit`, appends a `replacement_history` entry, asks once through `ctx.confirm`, and commits with a pathspec scoped to the description directory excluding `.crit`. Two decisions a later ticket should know: `confirm: true` bypasses the dialog (the signature's intent, one branch to make the dialog mandatory), and a corrected review thread is applied to the candidate by the run before `arch_promote`, never by promotion itself. `architecture-flows-and-docs` should describe `arch_promote`, the `confirm` argument, the promoted root index shape and the 48-tool surface pins.

## 2026-12-30, Update: carry an architecture forward to HEAD as a reviewable candidate (update-to-head)

Landed `/skill:architecture update` as `updateArchitecture` behind `arch_update` (disclosed by the `architecture` registry entry), writing the candidate over the source path with its report at `dirname(source_dir)/report.md` and the review-aid layer rendered from `src/arch/aids.ts`. The observation code both fit and update read moved to `src/arch/observe.ts` (fit re-exports `deriveUnits`, `FitCoverageSummary`, `FitProviderRecord`), base-commit extraction goes through `withCleanCommit` and the optional `ExtractFactsOptions.commit`, and the strip pass (`stripReviewAids`, `stripReviewAidsInDir`) is already exported for `promote-candidate` to reuse. Decisions to know: `prose_basis` is copied verbatim and validated against the source; a declared relationship whose observed edge vanished is retired (removed with its prose) rather than kept as an unobserved `∅` declaration; the prose recheck opens on a base-to-head fingerprint change or stale prose names, not on a stored-basis mismatch. The deviation report leaves three repairs for the user (the owed `unknown-symbol-reference` widening, the retired-declaration reading, the recheck trigger), and a new architecture tool moves the four tool-surface pins (47 tools today).

## 2026-12-30, Fit: a reviewed architecture fitted over a codebase at clean HEAD (fit-over-codebase)

Fit landed as `fitArchitecture(options)` in `src/arch/fit.ts` behind `arch_fit` in the `architecture` toolset, writing into the chosen destination and `report.md` at `dirname(destination)/report.md`. Units derive from the deepest common directory of the analyzed files with `path-prefix` selectors; a loose file under a subdivided directory becomes a leaf sub-unit with a `path` selector unless its slug collides with a sibling sub-unit, which is the case that raises `unmapped-files`. `intended_api` is seeded from observed top-level exports and `Provides` is written from that list, so `unknown-symbol-reference` was not widened yet, and `dependencyClaim` over every gap kind makes a repository run report partial analysis whenever any gap is recorded. The destination guard refuses a file, an existing `index.md`, any non-empty directory and an existing report; `describe_commit` is normalised through `rev-parse --verify <ref>^{commit}` and a mismatch with analyzed HEAD adds a numbered assumption. Assumptions are `<div data-arch-note="assumption N">` lines in the artifact plus `## Assumptions` landings in the report, and the fit rescans the written files and throws when a note is missing; `deriveUnits` and `buildFitModel` stay private, so `update-to-head` must export them to honour one fitting implementation.

## 2026-12-30, Native TypeScript facts adapter (typescript-semantic-facts)

Landed the native TypeScript facts adapter at `src/arch/providers/typescript/` (`index.ts` adapter, `extract.ts` per-file extraction, `runtime.ts` the pinned runtime), re-exported from `src/arch/providers/index.ts` as `typescriptAdapter(options?: { maxUsagesPerFile? })` with `TYPESCRIPT_LANGUAGE`, `TYPESCRIPT_RUNTIME`, `typescriptProvenance` and `TypeScriptAdapterOptions`; it runs one in-process program on the npm alias `typescript5: npm:typescript@5.9.3`, distinct from the build compiler (`typescript@^7.0.2`), at tier E1 and producer `typescript`.
It reads the target's `tsconfig.json` options with a file-walk fallback, resolves imports, bindings and usages through the type checker in one cached pass with `containing` scopes, normalizes builtins to `node:*`, keeps non-literal dynamic imports unresolved, skips external package sources as `external-source` gaps, and aggregates usages with a per-file cap of 1000 (`usage-sampled` gap). Tests are `tests/arch-typescript.test.ts` over `tests/fixtures/arch-typescript/`; the runtime pin reads `package.json` and `node_modules/typescript5/package.json`.
A later ticket should know three landed deviations: a bare specifier that resolves nowhere is still classified `external` with a synthesised `node_modules/<name>` path and no gap, so the zero-unresolved repository run does not prove a dependency is installed; `usage-sampled` and `external-source` gaps live in `facts.gaps`/`file.gaps` only and leave coverage `complete: true`; and the provider seam re-exports `typescriptAdapter` while `treesitterAdapter` remains only on its deep path, so `fit-over-codebase` imports the two from different paths.

## 2026-12-30, Tree-sitter WASM fallback facts adapter (treesitter-facts-adapter)

Landed the Tree-sitter WASM fallback at `src/arch/providers/treesitter/` serving TypeScript, Go and Python, with the three grammar WASMs plus `web-tree-sitter@0.27.2` pinned by version, MIT licence, byte size and SHA-256, and no native build toolchain; the shared fact schema in `src/arch/fact.ts` gained optional `Provenance.grammar`, `DeclarationFact.endLine`, `ImportFact.aliases`/`kind`/`reason`/`derivedFrom`, `UsageFact.reason`/`count` and `PackageFact.derivedFrom`. The decision that mattered: exact syntax is E2, only Go `internal/` reachability and path-derived package facts are E3, and a path-proved import resolution is E2 labelled `derivedFrom: "path"`, so consumers must read `derivedFrom` and not tier alone; name matching never invents a binding, and a parse failure keeps partial facts while recording a gap with file and grammar version. A later ticket must import the fallback from the deep path `src/arch/providers/treesitter/index.js` (not re-exported from the provider seam), note that files in languages no pinned grammar claims are neither analyzed nor reported, and that `tests/fixtures/` is ignored by Prettier and `tsconfig.test.json` while `*.wasm` is declared binary in `.gitattributes`.

## 2026-12-30, The arch_review tool: working-tree crit rounds over a candidate (architecture-review-tool)

`arch_review { action }` landed as planned, thin over `src/crit/index.ts` (`request_review`, `collect`, `reply`), registered in the `architecture` toolset with `src/pi.ts` unchanged; `archTools()` gained an optional `ArchToolsOptions { critDeps? }` so tests inject a fake crit bundle. `request_review` reviews the working-tree set (every markdown file in the description directory plus `report.md` beside it), returns at once, seeds one comment per assumption on its landing line and on its report entry, and posts the finished round through `sendMessage`; stored state is `<architecture_dir>/review-state.json`, which holds `status` of `in_progress` or `finished`.
A later ticket must honour the report contract the tool now enforces: `report.md` beside the description directory with a `## Assumptions` numbered list whose entries name the landing as `path.md:line` (a missing report, missing landing or out-of-range line refuses before a session starts).
Known debt flagged in the deviation report: crit's data directory sits at `<architecture_dir>/.crit` against the model writer's prune invariant (`readArchitecture` skips dot entries, `writeArchitecture`'s `listMarkdown` does not), `resume: false` is treated as `fresh`, the prose-basis guard is skipped silently when `ctx.git` is absent, and the committed source is copied to a temp directory.

## 2026-12-30, Diagrams, pictograms, and the two legends (architecture-diagrams)

`src/arch/diagram.ts` renders mermaid diagrams for the root index and every subdivided unit and exports `renderDiagram`, `renderLegend`, `LEGEND_MARKERS` and `pill`, with the pictogram palette split by context: inline SVG with hex fills in markdown, a styled span with `rgb()` colours in mermaid labels because strict mode keeps the span and mangles `#` hex. Edge colour is reserved for the three model states (`?` undeclared, `∅` unobserved, `≠` exception), the regular legend between the fixed markers names only the model's own symbols, and the extended legend adds one line for the diff badges. `mermaid` and `jsdom` are devDependencies for the parser gate alone: `tests/arch-diagram-parser.test.ts` installs the jsdom globals before importing `mermaid`, proves the parser rejects a broken diagram, and parses both plain and review-pill diagrams, so the aids ticket can reuse `pill(glyph, "mermaid")` and must extend that gate for any new glyph, label form or diagram shape.

## 2026-12-30, Shared fact schema, provider selection, and clean-HEAD analysis workspace (fact-schema-provider-workspace)

Landed the shared fact pipeline: `src/arch/fact.ts` (fact schema, provenance, `assembleFactSet`, `emptyFactSet`, `dependencyClaim`), `src/arch/workspace.ts` (`withCleanHead`, `Workspace`), and `src/arch/providers/index.ts` (`FactAdapter`, `selectProviders`, `provenanceOf`, `extractFacts`). Assembly is the enforcement point: it stamps synthetic records from a synthetic provider, forces a language incomplete on any incomplete file, parse-error gap, or `filesAnalyzed < filesSeen`, and inserts a `partial-analysis` gap, while `dependencyClaim` is the only place an absent edge becomes a no-dependency claim. Downstream adapters return a `FactSetPart`, the fallback declares `language: "*"` plus its `languages` list, `selectProviders` throws on a language no adapter supports, and `extractFacts(repoRoot, { git, natives?, fallback?, languages? })` defaults its languages from the adapters' declared set. The synthetic Go double and its sloppy variant live in `tests/lib/fact-fakes.ts`, and a source scan keeps language names out of the three shared modules.

## 2026-12-30, Crit integration module: binary resolver, download consent, session lifecycle, comments (crit-integration-module)

The crit integration landed as src/crit/deps.ts, resolver.ts, session.ts, comments.ts and index.ts, with every host access through the injected CritDeps bundle and nodeCritDeps(CritHostSeams) as the production bundle; three vitest suites drive it against an in-memory fake crit (tests/lib/crit-fakes.ts) and touch no real binary, network, home directory or PATH. The accepted range is >=0.25.1 <1.0.0 with downloads pinned to the release floor 0.25.1, checksum-verified into pi-task-workflow/crit under the per-platform user cache, never added to PATH, and a declined confirmation fails with the settled abort message verbatim. Build against the shapes as landed: startOrResumeSession(request, deps) takes a request object and returns a CritSession carrying the background process, the comment functions take a trailing deps, and watchRound resolves in the foreground so the caller starts it without awaiting and the finish message is sent only in a live session. Comment ids are parsed from crit comment stdout and --all is passed for resolved comments; both were measured against the fake only and need re-checking against a real 0.25.1 binary when arch_review lands. Harvested the fake-CLI/blocking-daemon seaming pattern into docs/testing.md and the crit install and consent answer into docs/engineering/architecture.md.

## 2026-12-30, Architecture description model, validator, and skill surface (architecture-model-validator)

Landed the architecture description model (`src/arch/model.ts`: read, write, and the ownership and subtree-coverage helpers), the validator with its nine stable refusal rules (`src/arch/validate.ts`), the `arch_validate` tool, and the `architecture` / `architecture-core` skill surface (registry row with gate `none`, gated manifest membership, READMEs, docs pages, router).
The model round-trips byte-identically and ignores review-aid marks; ownership resolves by the single most-specific form-tagged selector and a parent's declaration covers observed edges from its whole subtree.
`tw_open`'s `effort` is now optional and required only for registry entries whose gate is not `none`, so `architecture`, `intake`, `setup-workflow` and `skill-creator` open with a skill name alone; `arch_validate` registers in the ungated surface and is disclosed only through the `architecture` toolset, so each later `arch_*` tool lands with its row entry in the same change.
Later tickets should keep `report.md` outside the description directory, because every root-level markdown file there is read as a unit and the writer prunes non-model markdown, and should know two provisional validator limits: `unknown-symbol-reference` checks `intended_api` only, and `unmapped-files` is read from the parent's `Observed` gaps line until a provider exists.

## 2026-12-23, Treat a repaired landing conflict as the ticket landing and stop re-entering implementation (treat-a-repaired-landing-conflict-as-the-ticket)

A landing-conflict repair is now the ticket's landing: `repairGateway` takes a `landing` option, that commit carries `ticket(<slug>): <title>` (title from the ticket doc through `readArtifactTitle`, slug fallback), and the repair row's `changed_paths` is the union of accepted paths and the new `LoopGit.stagedPaths()` minus the loop's dirty state pointer, so commit and journal agree. Verifier feedback on a repaired landing goes through the new `recheckLandedState` (`runVerifyPhase({ refresh: false, landed: true })`) and dispatches the repairer against the effort-branch content with trigger `landing` and no `landing` option (so that follow-up commit keeps `fix(repair)`), climbing at step `verify` once the shared allowance or rung budget is spent; tdd is never dispatched again for an already-landed diff. Because the allowance is one pool per rung, a conflict repair plus one verifier-feedback repair spends the rung's two units, so the next refusal climbs. A later ticket should know the architecture landing seam prose in `docs/tasks/effort-loop-autonomy/architecture.md` still records the old accepted drift (`fix(repair)` landing commit, resolved-paths-only row and the claim that a landing-conflict repair re-enters implementation) and needs the reconcile writers to follow; I changed no file under `docs/tasks/`.

## 2026-12-22, Continue a multi-commit rebase refresh conflict through the repairer (continue-a-multi-commit-rebase-refresh-conflict)

`LoopGit.rebaseContinue()` now answers `RebaseContinueOutcome`: `{ status: "completed" }` when the rebase finishes, or `{ status: "conflict"; paths }` with the unmerged paths from `conflictPaths()` when a later commit in a multi-commit rebase conflicts, rejecting with the git error for any other failure. The chain's refresh wraps repair and continue in a loop: each further conflict goes back through the repair gateway with the same `branch refresh conflict: <paths>` detail while the shared per-rung allowance and wall-clock budget last, while `changed` accumulates across rounds so the gate and verification still rerun when any round touched source. A spent allowance still aborts the rebase and climbs with the gateway's detail, and a continue failing for a non-conflict reason keeps `the branch refresh could not continue after the repair: <error>`. `docs/testing.md` records the new contract and the multi-commit scratch-repo fixture recipe (two conflicting commits repaired round by round, three exhausting the rung's two repairs at `repairs === 4`).

## 2026-12-22, Write a deviation journal row only when the deviation judgment names a divergence (write-a-deviation-journal-row-only-when-the-devi)

A clean deviation judgment now writes no ledger row: `applyDeviationPolicy`'s continue branch checks `cleanDeviationJudgment` (no spirit divergence, no named divergence, both boundary flags false) and skips `appendDeviationRow`, while the per-ticket report and `ChainResult.deviation` keep the full judgment with `disposition: "recorded"`. `isEmptyDeviationRow` marks the legacy empty `recorded` shape, and the readers filter it: `deviationBrief` and `deviationSummaryLines` drop empty rows, and `reconcileLevel`'s `recordedDeviation` gate ignores them, so a level whose tickets all reported clean renders `deviations: none`, carries no `deviations` pointer line, and reaches `skipped`. Later tickets should know that fixtures needing an open reconcile gate, or a ledger row, must have the deviation reporter answer a named divergence, not the clean judgment.

## 2026-12-22, Never let git rebase --continue open an editor in the conflict repair path (never-let-git-rebase-continue-open-an-editor-in)

Landed: `LoopGit.rebaseContinue()` now runs `git -c core.editor=true rebase --continue`, so a conflict resolution the repairer staged without committing never blocks on an interactive editor.
Decision: the `LoopGit` runner seam takes argv only and `src/pi.ts` passes no environment, so the always-succeeding editor reaches git as `-c core.editor=true` in argv rather than `GIT_EDITOR`.
Tests: the fake-runner argv assertions in `tests/loop-git.test.ts` and `tests/loop-chain.test.ts` moved to the `-c` form, plus a scratch-repo test that unsets `GIT_EDITOR`/`EDITOR`/`VISUAL`, points `GIT_CONFIG_GLOBAL` at a missing file, and drives the continue through `spawnSync` with a timeout so an editor hang fails fast.
Later tickets: any git setting that would otherwise need an environment variable belongs in argv the same way; `rebaseOnto`, `rebaseAbort`, and `mergeAbort` are unchanged. `docs/testing.md` records the seam convention beside the branch refresh notes.

## 2026-12-22, Specification reconciliation at level close (spec-reconciliation-at-level-close)

Landed the deviation-gated level-close reconcile: `reconcileLevel` skips unless `deviationRows(effort, root)` holds a row whose ticket is one of the level's tickets (the row's `level` field is not the gate key, and the old no-feature-tickets gate is gone, so a bug-ticket deviation reconciles). `RECONCILE_FIELDS_SCHEMA` gained optional `spec_sections` and `writeReconciled` writes them through `tw_write_spec` beside the architecture sections in one commit, with a whole architecture body winning over architecture `sections` while `spec_sections` still apply. `tw_write_spec` gained the optional `section` argument (appends a missing section, leaves frontmatter alone, refuses a spec that does not exist yet) and both effort-root writers validate the name through the shared `normalizedSectionName`. `LevelReconcileResult.specSections`, `EffortPassReconcile.specSections`, `ReviewLoopBase.reconcileSpecSections`, the `spec` pointer on both reconcile requests, the spec-only commit condition, and the `spec: <sections>` report rendering came with it, and the one retry with second-failure stop is unchanged. A fixture calling `reconcileLevel` directly must seed a row through `appendDeviationRow` or the call returns `skipped`; the reconcile commit titles are unchanged (`docs(architecture): reconcile level <n> of <effort>`) and the failure details now read `the reconcile writer refused` and `the reconciled architecture and specification could not be committed`.

## 2026-12-22, Landing conflict repair and repair reporting (landing-conflict-repair-and-reporting)

Refresh and landing conflicts now route through the per-attempt `repairGateway` with `{ conflictPaths }`: accepted paths are validated against `LoopGit.changedPaths()` and committed, the in-progress rebase continues, gate and verification rerun when source changed, and landing retries inside the shared recovery allowance, with exhausted or unrepairable conflicts aborted cleanly and climbed with the repairer's detail. The landing retry's already-applied rule lives in `agents/loop-land-worker.md` because the land worker runs the squash merge, and `closeOutTicket` writes one `ci` repair row on every fix-forward outcome while keeping its one-fix-forward bound and `ci-red` stop. `LoopReport.repairs` is seeded in `command.ts`, refreshed in `drive.ts` beside the deviations ledger, and rendered by `repairSummaryLines` before the budget line. Docs updated: `docs/testing.md` (the `ci` row's extra unrepairable cases, the landing repair's committed squash result, and that abort paths keep the dirty `docs/tasks/state.yaml` pointer) and `docs/workflow-settings.md` (the repair bullet now covers refresh and landing conflicts, the closeout row, and the report line). Later tickets should know `repairGateway` passes `branch` as the ticket branch during a landing repair even though the checkout is the effort branch, and that the state-pointer abort assertion in the conflict tests was dropped and can be restored.

## 2026-12-22, Deviation propagation and end-of-effort reconciliation view (deviation-propagation-and-end-view)

Landed deviation propagation and the end-of-effort reconciliation view: `StepPointers.deviations` carries `deviationBrief(effort, root)` and is allowlisted on tdd, verify, deviation, reconcile, advisory-review, effort-review, and triage (volatile, below `ticket:`); chain `basePointers` became a function rebuilt at every dispatch so a deviation recorded mid-chain or by an earlier ticket reaches later dispatches, and effort-pass/review-loop compute the same brief for their review and triage requests. `LoopReport.deviations` is set by the read-only derivation in `command.ts` and refreshed by `drive.ts` before every render; `renderReport`, the hand-back summary/timeline entry (with the deviations decision added to `needsOperator`), and `reviewBody` (reused for the triage `.work` input, no new artifact writer) all render one deviations section from `deviationSummaryLines`. A later ticket adding a report field must update the `emptyReport` caller literal in `tests/loop-report.test.ts` and the `summaryText`/`NEEDS_YES` mirrors in `tests/loop-handback-module.test.ts`; the ticket already documented its testing and workflow-settings facts, and the harvest added the triage-input and test-helper notes to docs/testing.md.

## 2026-12-22, Bounded repairer and repair journal (bounded-repairer-and-repair-journal)

Landed the bounded repairer and repair journal: the `repair` journal row (written/read through the one journal appender, ignored by spend and resume selection), `src/loop/repair.ts` with its vocabulary and one-line summary, `REPAIR_FIELDS_SCHEMA` and `repairRequest`, `loop-repairer` as the sixteenth role, `LoopGit.changedPaths()`, and the chain repair gateway shared by the per-rung recovery allowance. A failing command gate now dispatches the mechanical repairer instead of re-dispatching tdd, commits validated paths as `fix(repair): repair the <trigger> failure for <ticket>`, re-runs gate and verification, and climbs after two repairs per rung; task-tree paths, unchanged or escaping paths, and unknown outcomes are rejected, and a contract-change result records a `spec` deviation and climbs without applying it. The gateway is a closure inside `runAttempt` (not exported) with the `{ conflictPaths }` option and `{ kind: "repaired", changed }` return, so ticket 8's refresh and landing triggers call it there; it also leaves the loop's dirty `docs/tasks/state.yaml` pointer uncommitted.

## 2026-12-22, Linear ticket landing and stale branch refresh (linear-landing-and-branch-refresh)

Ticket landing is now one squash commit on the effort branch (`ticket(<slug>): <title>`) with the ticket branch deleted only on success, and the chain checks the ticket branch out at attempt start and refreshes a stale ticket branch from the local effort branch before verification and landing without ever fetching origin. `LoopGit` gained `rebaseOnto` (no-op on `merge-base --is-ancestor`, otherwise `git rebase --autostash`), `rebaseAbort`, `rebaseContinue`, `conflictPaths`, and `mergeAbort` (falling back to `reset --merge` because a conflicted squash merge writes no `MERGE_HEAD`). `LAND_FIELDS_SCHEMA` now requires `conflict_paths`; until ticket 8 integrates the repairer, a refresh or landing conflict aborts cleanly and climbs with `branch refresh conflict: <paths>` or `landing conflict: <paths>`, and the land role label is `ticket integrator`. The harvest folded the remaining stale merge prose in `docs/engineering/implement-ticket.md` (close-out push, close-out end, CI gate) and clarified in `docs/git-workflows.md` that the land task receives the merge flag as a pointer but never applies it; `tests/skills.test.ts` still names its non-loop land test as a merge, and `StepPointers.conflict_paths` has no composer allowlist until ticket 7's `repairRequest`.

## 2026-12-22, Deviation ledger, feasibility policy, and record-and-continue (deviation-ledger-and-policy)

Deviation ledger, feasibility policy, and record-and-continue landed: `src/loop/deviations.ts` owns the `deviation` journal row writer, reader, brief, summary renderer, and `deviationAction`, and `runAttempt` now runs the deviation step for both ticket subtypes and writes one `recorded`, `sent-back`, or `escalated` row before acting, replacing the hard scope stop and the `scope-stop` chain outcome (the coherence refactorer's own scope-stop verdict is untouched). The decision that mattered: `DEVIATION_CATEGORIES` is the single category vocabulary the `DEVIATION_FIELDS_SCHEMA` enum and `DeviationRow.categories` both use, with the journal importing the type type-only to keep the runtime import chain cycle-free, and absent verifier feasibility fields mean no spirit divergence. Consequences later tickets should know: a verifier-originated row records `categories: ["spec"]` and can name a report path the deviation step has not written, a send-back consumes the rung's shared `RecoveryAllowance` (`deviation-send-back`) and its guidance persists into later attempts, and a report heading is added once via `DEVIATION_SECTIONS` plus a `DEVIATION_PROCEDURE_TOKENS` entry and `npm run agents:sync`. docs/testing.md records the ledger and heading conventions.

## 2026-12-22, Review ticket budget semantics (review-ticket-budget-semantics)

Fixed the review loop's ticket budget so a spent budget no longer stops a round on its own: `runReviewLoop` computes the remaining allowance as `Math.max(0, ticketBudget - budgetBefore)` and stops for budget only in the truncated-proposal branch before the review write, when triage proposes more tickets than the allowance permits; it creates at most the allowance and stops with the existing `budgetStopReason`.
Proposals within the allowance, including zero proposals at zero allowance, proceed through the existing follow-up, waived-disposition, loopback, and acceptance outcomes, so an accepted round is never a budget stop. Default 5, the malformed-setting diagnostic and fallback, and the `ticket(s) created after the first review` reason text are unchanged.
Tests now cover a spent budget with zero proposals, exact-fit proposals at zero and nonzero allowance, over-allowance stops at zero and nonzero allowance, and acceptance without a budget increase; CONTEXT.md, README.md, docs/workflow-settings.md, the task-workflow-overview SKILL.md, and docs/testing.md (the review-budget fixture convention) were updated.
A later ticket touching this budget should know the count comes from `ticketsCreatedAfterFirstReview` (a `review_created` ticket or one a review's `## Dispositions` names), so a spent-budget fixture states its count through the review body.

## 2026-12-22, Shared recovery allowance and verifier refusal feedback (recovery-and-verifier-feedback)

Built `src/loop/recovery.ts` (`RECOVERY_CAP` 2, one shared `RecoveryAllowance` created per rung attempt) and rewired the verify refusal path: findings reach the next tdd dispatch through the volatile `findings` pointer, implementation, command gate, and verification repeat within the allowance and the rung's remaining budget, and an exhausted allowance or budget climbs with `verification refused: <findings> (<why>)` in the rung end detail. Blocked or cancelled verifiers stay refused stops and the missing-verdict retry is unchanged.
Decision: the remaining wall-clock budget is checked before the allowance is taken, so a budget-exhausted refusal climbs without consuming a unit, and every later climb in the same attempt suffixes `; verifier findings: <findings>` so the diagnostic rung still sees them. Tickets 3 and 7 consume this same allowance object; do not add a second counter.
Recorded divergences: `ChainResult.findings` and its report block are now unreachable on the verify path (kept as the existing stop-feedback contract), and `agents/loop-slice-verifier.md` still describes a stated refusal as final, which ticket 3's edit of that file should correct.
Docs updated in the ticket (README, docs/workflow-settings.md, docs/testing.md, implement-ticket SKILL.md); this harvest added a docs/testing.md bullet on the allowance seam, the detail formats, the `findings` pointer allowlist, and the fixture consequences (a re-run tdd stub must guard its write and commit, an unconditional `refuse` verifier now climbs). Typecheck, typecheck:tests, format:check, and the full suite pass.

## 2026-12-22, Prettier baseline and committed repository command configuration (prettier-and-command-config)

Prettier 3.10.3 landed as a devDependency with industry-standard `.prettierrc` values and a `.prettierignore` excluding `*.md` plus generated, vendored and local trees; `npm run format` writes and `npm run format:check` checks without mutating, and the repository was formatted once against that baseline (Markdown untouched). `.pi/settings.json` is now committed with the five commands (`typecheck`, `typecheck:tests`, `test` with a 600 second timeout, `lint: null`, `format: npm run format:check`); CI runs the same runnable commands in the same order, the local override and its exclude entry are gone, and the personal `ticketBudget: 8` override is dropped so the default 5 applies. `docs/workflow-settings.md` explains how committed project commands coexist with global personal loop settings, since there is no third local settings path. `tests/repo-config-guard.test.ts` pins the committed config against `package.json` scripts, CI, the Prettier files and the settings page; later tickets start from this clean baseline and update the guard when a script, CI step or formatter expectation changes.

## 2026-12-22, Give the hand-back redeploy option a reachable path and cover resume above the diagnostic rung (give-the-hand-back-redeploy-option-a-reachable-p)

The hand-back's redeploy option is now reachable: a resumed chain authorises rung 4 when the ticket's last rung 3 end row is `redeploy` (budget from `nextBudgetMs`) or `escalated`, the hand-back itself, which falls back to the clamped 100 percent base budget.
A failed rung 4 ends `failed`, `startingRung` answers 5, and the ladder-ended path escalates to the operator with no dispatch and no new journal row, so clearing the ticket's rung rows stays the only route back to rung 1.
`JOURNAL_RESUME_NOTE` in `src/loop/report.ts` names `docs/tasks/<effort>/.work/journal.jsonl` in `escalationLines` and is appended once by `stopHandOff`; the implement-ticket skill, its docs page and `docs/workflow-settings.md` carry the matching operator prose.
Resume above rung 3 is covered in `tests/escalation-ladder.test.ts` from seeded journal rung rows, and `docs/testing.md` records that seeding pattern plus the rung 4 authorisation and ladder-ended contract.

## 2026-12-22, Make a wayfinder child's write-back atomic and check the done-marking precondition before writing (make-a-wayfinder-child-s-write-back-atomic-and-c)

The wayfinder write-back now validates the child's map_statement and predicts tw_mark_done's unreferenced-map refusal before any write, so a whitespace-only or unreferenced statement touches no file and still surfaces in result.failed with `the tree was left unchanged` in the reason; the stand-alone-token predicate `referencesSlug` moved from `src/tools/tickets.ts` to `src/core/slug.ts` so the predicted refusal cannot drift from the writer's. When a writer still refuses after the notes landed, applyChildResult restores task.md and map.md to their prior bytes and appends the same phrase. tests/wayfinder-command.test.ts covers the whitespace-only, the longer-hyphenated-slug and the no-slug cases by answering the stub child with a bad statement and asserting both files' bytes; the restore path is unreachable through the precondition, so covering it needs a writer double that throws after the notes write. docs/testing.md records the pattern and the shared predicate.

## 2026-12-22, Charge the whole attempt, not just tdd and the command gate, against the rung's wall-clock budget (charge-the-whole-attempt-not-just-tdd-and-the-co)

The rung's `attemptBudgetMs` now bounds the whole attempt: `runAttempt` deducts elapsed `Date.now()` time around every dispatch (and takes the command gate's returned `remainingMs`) through one `spendSince` helper, hands what is left to verify, deviation and land as their `timeoutMs`, and climbs with a `wall-clock budget` detail when the budget is already spent before a step starts (a verifier refusal and a scope stop still do not climb). Attribution, gate-record carrying and the `attemptBudgetMs` argument to the tdd dispatch are unchanged. A later ticket adding a step to `runAttempt` must charge it against `remainingMs` and pass `remainingMs` as its timeout, not the rung budget. `docs/testing.md` records the controlled-clock test pattern for budget arithmetic (a `Date.now` spy per dispatch, plus the runner's `durationMs`, which is what the gate charges).

## 2026-12-22, Move the dispatch-seam doc comment onto dispatchStep and document recordDispatchRow (move-the-dispatch-seam-doc-comment-onto-dispatch)

Moved the loop's central dispatch-seam doc comment off the private `recordDispatchRow` and onto the exported `dispatchStep` in `src/loop/delegation.ts`, leaving its wording (node id, role-model resolution, envelope check, never throws) accurate for the wrapper. `recordDispatchRow` got its own short comment: it composes one journal row for a finished dispatch and appends it, swallowing any write failure because the journal is a local record that never breaks the dispatch it records. Documentation only, no behaviour change and no test changes; nothing durable outside the source comment, so no docs/ page was touched.

## 2026-12-22, Guard the command gate's long-output file write so runCommandGate never throws (guard-the-command-gate-s-long-output-file-write)

Landed the long-output write guard in src/loop/command-gate.ts: shapeOutput writes the temp file inside a try/catch, so a mkdir/write failure returns the head lines with no outputFile instead of throwing. The decision that mattered: the record keeps its name, exit status and head, so gateDetailLines renders `output: <head>` and runCommandGate keeps its "Never throws" contract; nothing between the gate and the run (chain.ts, command.ts, drive.ts) has a try/catch, so any new file write the gate adds needs the same guard. tests/command-gate.test.ts pins both a failing and a passing command through blockGateTempDir, which makes the write fail by pointing the temp env var at a scratch dir holding a regular file named task-workflow-gate. A later ticket should note blockGateTempDir sets only TMPDIR: os.tmpdir() reads TEMP then TMP on Windows, so those two tests are POSIX-only and need all three variables (or a platform gate) to pass on the Windows CI job. Harvested the failure fallback into docs/workflow-settings.md and the tempdir-blocking test pattern into docs/testing.md.

## 2026-12-21, Documentation sync for the new command, settings and question (wayfinder-command-docs-sync)

Documentation sync landed: a new `docs/workflow-settings.md` page (listed in `package.json` `files` and README's "Where to read next") documents `taskWorkflow.commands` with the conventional names and their one-line warning, `taskWorkflow.models`, and the ladder settings nested under `taskWorkflow.loop.ladder` beside the ticket budget. `docs/engineering/wayfinder.md` now covers `/wayfinder <effort> [argument]`, the reconcile resource and the open-time acknowledgement, and the wayfinder, implement-ticket and finalize-effort skills and docs pages name their command and the yes/no question. `tests/wayfinder-command-docs-sync.test.ts` pins the four criteria over the prose, reading the fifteen role names from `LOOP_AGENTS` rather than a copied literal. A later pass naming the command everywhere must still sweep the remaining `/skill:wayfinder` next-step pointers in the intake, wayfinder and finalize-effort report resources and `src/loop/chain.ts`.

## 2026-12-21, Journal-driven resume of the unfinished ticket and rung (journal-driven-resume)

Resume lands in `src/loop/drive.ts` as the private `journalResumeFor(root, effort, facts)`: `unfinishedTicket(effort, root)` names the ticket, it is looked up over `allTickets(facts)`, and a ticket the tree no longer holds or marks done (`itemDone`) drops the resume so `nextTicket(facts)` decides. The rung is `resumed?.rung ?? startingRung(effort, ticket.slug, root)`, so "unterminated restarts, ended advances, no rows means rung 1" applies to every selection (that is how an escalated ticket continues its ladder on the next run), and it reaches the chain through `runChainForTicket`'s new trailing `rung` argument into `TicketChainInput.rung`.
`src/loop/report.ts` adds `ResumeRecord` and `LoopReport.resume` (default `null` in `emptyReport`, so hand-built report literals need the field), rendered as `  resume: <ticket> at rung <rung>` between the `next:` and `preflight:` lines and set only when the journal drove the selection or the rung exceeds 1.
A later ticket should know `command.ts` still derives the pre-run `eligible` from `nextTicket(facts)`, so a run resuming a different ticket shows the tree's pick on the `next:` line until `workTickets` sets `report.eligible`; tests: 7 in `tests/loop-drive.test.ts` (journal-first selection, unterminated rung 2 and rung 1 restarts asserted on the tdd dispatch `timeoutMs`, ended rung advancing, absent journal, the report line, a done ticket never resumed) and 1 in `tests/loop-report.test.ts`.

## 2026-12-21, Deprecation acknowledgement at open time (deprecation-acknowledgement)

Landed the open-time deprecation acknowledgement: `src/tools/deprecation.ts` holds the route table, question, per-session answer memory and feedback row, and `src/tools/gates.ts` asks it from `tw_open` after the branch gate and before toolset disclosure, keeping `gateTools` as its only export. The decision that mattered is the in-process detection: a context with no `hasUI`, no `confirm` and no `executeTool` is the `/wayfinder` command's route, so it skips the question, writes no row and consumes no session answer, while a print-mode context with `executeTool` records `unanswered`. Any fixture that opens wayfinder, implement-ticket or finalize-effort now needs `resetDeprecationAnswers()` in `beforeEach`, a title-aware `confirm` stub and feedback assertions filtered past the `deprecation-acknowledgement` row, which docs/testing.md records beside the opener-gate adjustments. Docs pages for the affected skills stay with the documentation sync ticket.

## 2026-12-21, The /wayfinder command (wayfinder-slash-command)

`/wayfinder` landed as `src/loop/wayfinder-command.ts` and registers in `src/pi.ts` beside `/effort-loop`: one invocation parses `<effort> [argument]`, refuses six paths through `warn`, opens the wayfinder phase through in-process `tw_open`, dispatches every ready research/prototype task as a parallel `worker` child with `skill: research|prototype` and no `effort` field, runs at most one grilling (else manual) foreground task on the main thread, applies each child result in order notes (`tw_write_task_note`), `Decisions so far` line (`tw_write_section`), `tw_mark_done`, then always injects the reconcile resource and notifies its one-line summary at info level.
The no-op check runs before the missing-message-seam refusal and the phase open, so a fully planned map with no argument answers `no-op` with an info notification and needs no session seams; any argument feeds the reconcile path as the operator's input, and the command itself never sets or clears `ready_for_spec`.
An already-open wayfinder phase (a duplicate refusal equal to `duplicateReason("wayfinder")`) counts as success and the phase stays open after the pass; the in-process `tw_open` ctx carries no `ui`, `hasUI` or `executeTool`, which keeps the deprecation question, the feedback row and the telemetry skill-context row off a command-originated open.
State is in memory only: `wayfinderChildRequest` omits `effort`, so `dispatchStep` writes no journal row and no `.work/` directory appears; child write-backs run sequentially and re-read the map section per child, and the handler calls `resetDelegationNodeIds()` at invocation start, sharing the module-global attempt counter with `/effort-loop`.
`PHASE_INSTRUCTIONS` gained the `wayfinder` entry the children's `subagentPrompt` fallback renders, and `docs/testing.md` records the handler-over-stub-session test pattern, the corrected phase-instruction and main-thread role lists, and the no-journal consequence of omitting `effort` from a dispatch request.

## 2026-12-21, Progress notifications while the effort loop runs (loop-progress-messages)

Landed the loop progress seam (`src/loop/progress.ts`: `LoopProgress`, `LoopProgressEvent`, `LOOP_PROGRESS_PREFIX`, `progressLine`) and wired it through `DriveDeps.progress` and `TicketChainDeps.progress`; the command handler maps it to the resolved notify seam at info level only when a caller passes no `progress` of its own or no notify exists. `progressLine` renders `effort-loop: effort <slug>: <kind>[: ticket <slug>][: step <step>][: <detail>]` through `core/shape.ts`'s `oneLine` with an additive `LoopProgressKind` union; `runTicketChain` emits `step` from its existing `position` closure behind a `lastStep` guard so a re-entry into the same step does not repeat, and a future step reports only if it calls that closure. Progress is display text only (no `warn`, no `sendMessage`, no triggered-turn message) and an absent seam emits nothing. The convention is recorded in `docs/testing.md`; the user-facing progress docs stay ticket 16's.

## 2026-12-21, Live-line spend segment (live-line-spend-segment)

The live line gains one spend segment: `spendSegment(totals: SpendTotals): LiveSegment | null` in `src/core/status-line.ts`, re-exported from `src/live-line.ts`, rendered as `$<effort> effort · $<ticket> ticket` (two decimals, four then six below a cent) and read at draw time from ticket 7's `spendTotals(state.effort, root)` through the new `LiveSegmentSources.spend` seam, so it changes at the next refresh with no timer. The segment returns null only when the effort cost is zero and no ticket is named (a zero-cost-only journal still draws `$0.00`), and it is pushed after the derived facts and before `children` and the note, so `LiveSegment.priority` (`SPEND_SEGMENT_PRIORITY = 15`) is documentation rather than a comparator. `src/pi.ts` now calls `resetSpendTotals()` at `session_start` beside `resetStatusDiagnosticMemory()`, and docs/testing.md records the seam, the positional ordering convention and the no-timer test pattern.

## 2026-12-21, Gate results advertised to the reviewing agents (gate-record-to-reviewers)

Landed the gate record in every post-gate reviewing brief: the chain renders `gateBrief(gate, gateWarningsList())` onto `StepPointers.gate` for the verify, deviation and land briefs, and the drive renders the last ticket chain's `ChainResult.gate` once through `effortGateBrief` into the new optional `gate` field on `EffortPassInput` and `ReviewLoopInput` for the advisory and effort reviewers.
The decision that mattered: one rendering (`gateBrief`) and one pointer shape, so the five reviewing composers only widen their task-layer allowlists and `gate` stays out of `EFFORT_STABLE_POINTERS`, keeping every gate value in the task layer and the brief advertising that the commands already ran.
Next tickets: a new post-gate composer must allowlist `gate` (an omitted allowlist entry drops the pointer silently, and `tests/loop-steps.test.ts`'s `ALL_POINTERS` plus per-step expectations move with it), the effort reviewers see the last ticket's record rather than a roll-up, and `effortGateBrief` duplicates the chain's `gate_warnings` plus `gate_diagnostics` union, so a third gate diagnostic list goes in both places.

## 2026-12-21, Escalation ladder for stuck tickets (escalation-ladder)

Landed the escalation ladder: rungs 1 and 2 run the size budget and 1.5x it, rung 3 dispatches `loop-diagnostic` with redeploy/escalate/split outcomes, and a redeploy runs rung 4 at a code-clamped 100 to 150 percent; verifier refusal and scope stop never climb, an exhausted budget does, and each attempt writes its journal `rung` start and end rows.
The load-bearing decision is the single climb boundary inside `runTicketChain`: verify, deviation and land receive the current rung's budget, `ChainResult.refs` is cleared per rung so attempt history lives only in the journal, and any diagnostic or split dispatch failure other than `cancelled` settles into an escalation stop with the redeploy/split/return-to-planning menu.
Next tickets: `runTicketChain` reads `taskWorkflow.loop.ladder` itself through `deps.settingsDeps`, `ladderAttempts` pairs rows by rung so a resumed rung leaves a `running` attempt (ticket 10 should expect it), and `tests/prompt-layers.test.ts`'s `COMPOSERS` list still omits `diagnosticRequest` and `splitRequest`.
Ticket 16 should document that a rung raises the budget of every dispatch in the attempt, and reconcile `docs/engineering/implement-ticket.md` and its `SKILL.md`, which still describe the removed failure toolbelt and automatic split.

## 2026-12-21, Run journal and the per-dispatch spend rows (run-journal-and-spend-rows)

`src/loop/journal.ts` lands the append-only run journal at `docs/tasks/<effort>/.work/journal.jsonl` (the archived copy once the live directory is gone), and `dispatchStep` appends one `dispatch` row per settled dispatch, failures and timeouts included, swallowing any write failure. Each row carries all eighteen settled fields with nullable ones present as `null`; `provider` and `model` are split from the response's `model` at the first `/` because the peer's response has no provider field, provider-reported `usage.cost` wins, a token-only response prices off `models-store.json` at USD per million tokens with `priced: false`, and nothing is emitted to telemetry. `DelegationResult` gained a required `meta` (`requestId`, `runId`, `model`, `usage`), `DelegateDeps` gained `modelsStorePath`, and `effort`/`level`/`rung` reach the row through `StepRequest` and `DispatchableRequest`, with `drive.ts` taking the level from `ticketLevels(facts)`. Ahead of tickets 8 and 10 the module also exports `spendTotals`/`resetSpendTotals` (`{ effortCost, ticketCost, currentTicket }`, module state seeded from the journal and updated on append) and `unfinishedTicket`/`startingRung`, which read the last `rung` row's `event: "start" | "end"` and `ticket`, so ticket 9's rung rows must carry both; `readJournal` skips every unparseable or kind-less line, not only a truncated last one.

## 2026-12-21, Pull request body writer agent (pr-body-writer)

Landed the `loop-pr-writer` preset (title-and-body schema, `pr` skill attached via `StepRequest.skill`) plus `prWriterRequest` and `preparePullRequestBody` in `src/loop/provider.ts`, and `tw_land_effort` now keeps `{ effort }` alone: it derives the path, dispatches the writer over `ToolContext.events` only when the landing will open a pull request, writes the files and passes `LandEffortInput.bodyFile`. The body lives under the effort's `.work/` as `pr-body.md` (body alone), `pr-title.txt` (title) and `pr-diff.patch` (the diff the request's `diff:` pointer names); `gh pr create` gets `--title` and `--body-file`, and `bodyFile` wins over inline `body`. A rerun keys on `pr-body.md` existing and reuses both files with no dispatch (a missing or empty title file falls back to `fallbackTitle`), and a failed dispatch or absent bus falls back to ticket 11's `shortPullRequestBody`. Keep the title-then-body write order so the body file stays the sign both were written.

## 2026-12-21, Apply the per-role model map to the loop's dispatches (per-role-model-map)

`taskWorkflow.models` lands as the per-role model map: `roleModelFor(cwd, role, deps)` in `src/loop/delegation.ts` reads it through `readSettingsMap`, and `dispatchStep` applies it as `composed.model ?? roleModelFor(deps.cwd, composed.agent, deps.settingsDeps ?? {})`, keyed by the agent preset name the dispatch already uses, so all twelve loop roles get the map with no per-caller wiring and an unconfigured role leaves `model` off the wire. An explicit `model` on the composed request would win over the map entry (no composer sets one today). `settingsDeps?: ReadGateConfigDeps` is now on `DelegateDeps`, `EffortPassDeps` and `LevelReconcileDeps` and threaded from the drive, closing the last two dispatch sites that read the machine's real settings. `roleModelFor` drops the reader's diagnostics for the `models` key, so a malformed entry dispatches as today with nothing shown to the operator: ticket 16's settings documentation must not promise a warning unless a surface is added. No default model ids ship, and a test walks every `agents/*.md` preset for a `model:` frontmatter line, so a new preset must not carry one.

## 2026-12-21, Context-aware main-thread prompt builder (main-thread-prompt-builder)

Landed `src/loop/main-thread-prompt.ts`: `createMainThreadPromptBuilder()` returns one builder per session (`compose`, `sentBlocks`, `reset`) that composes the library's three blocks, skips the stable block ids (`effort:<slug>`, `phase:<phase>:<role>`) the session already sent, and always re-emits the task block. `injectEffort` and `loadInstructionFile` substitute the wayfinder resources' `<effort>`, `<effort-slug>` and `<task-slug>` tokens literally, leaving an absent value and the model-facing `<...>` prose placeholders alone. Decision: the builder orders its own task pointers (`effort:`, the six effort-stable keys, `ticket:`, the volatile keys) and keeps a by-hand copy of `steps.ts`'s `EFFORT_STABLE_POINTERS` and `renderPointer` because `composeTask` stays private, so a new effort-stable key must be added in both modules. `/wayfinder` should hold one builder per Pi session and pass the resource path as `instructionFile` with the resource stem (`grilling`, `reconcile`) as `role`; the new `oneLine` import also forced updating `src/core/shape.ts`'s docstring and the `shape-docstring-truth` pin in `tests/skills.test.ts`.

## 2026-12-21, Mechanical command gate from the repository's command config (command-gate)

Landed the mechanical command gate in `src/loop/command-gate.ts`: `readCommandConfig` (through `readSettingsMap`), `runCommandGate`, `gateBrief`/`gateDetailLines`, `gateOutputFilePath`, the absent-config stop, and the one runner seam `CommandRun = (command, timeoutMs) => { code, output, durationMs, outputFile? }` (re-exported from `closeout.ts`, so `closeout.ts`'s old cwd-arg type is gone and `DriveDeps.run` is now a timeout-arg runner); the chain runs it between tdd and verify in file key order, passes failures back to tdd inside one mutable remaining budget shared by tdd and the gate only, and stops when the config has zero runnable entries. Decisions a later ticket needs: an entry is a string or `{ command, timeout? }` with the timeout in seconds and `null` is the sole silencer (a malformed entry for a conventional name is diagnosed and still warns); a long output (>1200 chars) is written by the gate to `tmpdir()/task-workflow-gate/<effort>/<ticket>/<name>.log` with a 12-line/800-char head inline; the absent-config stop fires on zero runnable entries, so an all-`null` config stops the ticket chain while the close-out CI gate falls back to `detectCiCommand`; the config is read through the shared map reader, so global-only `taskWorkflow.commands` entries are merged in.

## 2026-12-21, Extract the wayfinder reconcile step into a shared resource (wayfinder-reconcile-resource)

Moved the wayfinder reconcile instructions verbatim into skills/engineering/wayfinder/resources/reconcile.md (heading `# Wayfinder Planning Resource, Reconcile`, no frontmatter), so the skill and the /wayfinder command will read one copy. The skill's `## The reconcile pass` is now a condensed summary plus a relative link, and its entry-point paragraph names `/wayfinder` as the other route (drives the pass automatically) beside the manual `/skill:wayfinder` route. tests/wayfinder-reconcile-resource.test.ts pins the four criteria, including the directory sweeps (relative links resolve, non-subtype resources are linked from the skill, heading shape, docs-page resource paths exist); docs/engineering/wayfinder.md was left for the documentation sync ticket. A later ticket that adds a wayfinder resource must give it the heading and link it from SKILL.md, or the orphan sweep fails; the /wayfinder command injects resources/reconcile.md by that path.

## 2026-12-21, Every warning invokes the main-thread agent (warnings-invoke-main-thread-agent)

Every warning now routes through one seam, `warn(deps, message, options?)` in `src/warning.ts`: it notifies the operator at warning level and, only when `deps.live === true` and a `sendMessage` seam is present, sends a custom message with `{ triggerTurn: true }` to the main-thread agent. Call sites cover the stop hand-off, `src/pi.ts` (manifest diagnostics, missing subagent/submit_feedback, gated skill and skill-strip warnings via a module-private `sessionWarning`), the gate refusal in `src/tools/gates.ts`, and the `/effort-status` refusal in `src/status.ts`; `ToolContext.sendMessage` is wired to `pi.sendMessage` and `HandBackDeps.notify` feeds the notification. Info-level notifications stay plain notifications (the spawn-guard pass-through diagnostics were fixed to stay info-level in the follow-up commit), an operator stop notifies and records the stop with no model message, and print mode or a session with no message seam keeps the notification only. A later ticket adding a warning call site must route it through `warn`, never a bare `ctx.ui.notify(..., "warning")`; `tests/warnings-invoke-main-thread.test.ts` pins the seam, and `docs/testing.md` records the convention.

## 2026-12-21, Shared settings map reader and delegation model/skill passthrough (settings-map-and-delegation-passthrough)

Landed `readSettingsMap(cwd, key, deps)` in `src/core/repo-gate.ts` (with exported `SettingsMapEntry`/`SettingsMap`, a `taskWorkflow.<key>` prefix trimmed) and optional `model`/`skill` on `DelegateRequest` and `DispatchableRequest`, spread onto the wire request only when set. Entries come back in file key order, project before global-only, and a canonical array index name (`0` to `4294967294`; `01`, `-1`, `1.5` are ordinary) is diagnosed because `JSON.parse` reorders it; a malformed entry is diagnosed with `UNKNOWN_VALUE_MARKER`, skipped, and still shadows the global entry of the same name. A `null` or non-object block is diagnosed as not an object and reads as absent, like the sibling block readers. Tickets 4 and 6 read both keys through this one reader, and ticket 16 still owns the settings documentation for them, so no `docs/` page names them yet. Two conventions went into `docs/testing.md`: settings tests inject both settings paths through `ReadGateConfigDeps` (and prove opt-in by the sibling readers staying diagnostics-empty), and optional delegation fields are asserted omitted (`"model" in request` false) rather than nulled.

## 2026-12-21, Every loop stop records a workflow feedback row (loop-stop-feedback-row)

Landed `src/loop/stop-feedback.ts` (`stopFeedbackRow`, `recordStopFeedback`), called once from the command handler's stop branch before `stopHandOff`, so every `ok === false` report emits one `pi-telemetry:submit-feedback` row on the events bus; an operator stop is kind `expected`, every other stop `bad`, and accepted or `ok` runs record nothing. A command handler has no `executeTool` seam, so the row goes over the `DelegationEventBus` rather than through `tw_feedback`; an absent or throwing bus skips silently. Tests are in `tests/loop-stop-feedback.test.ts`. The kind-guidance corpus sweep now exempts `deviation-reports/` (recorded in `docs/testing.md`) because a deviation report describing the new `kind` field tripped it, and the bypass sweep still covers them.

## 2026-12-21, Provider-aware landing tool for handoff mode (provider-aware-landing)

Landed the provider-aware landing (`src/loop/provider.ts`, `tw_land_effort` disclosed by finalize-effort and `HAND_BACK_CLOSE_TOOLS`): in `handoff` it pushes the effort branch when the push policy is `always`, then opens a pull request via `gh pr create` only when the origin host is exactly `github.com` and `gh` is installed and authenticated; every other case ends at today's printed instruction, `local` is untouched, and nothing merges or deletes the branch.
The decision that mattered: `gh` runs through the new `ToolContext.exec` argv seam (wired to `pi.exec`) rather than the chain's `runCommand`, because the tool is called from the main-thread phase; the handler in `src/tools/release.ts` adapts `ProviderCommandRun`'s positional cwd to `ToolExec`'s options bag.
Later tickets: ticket 12 reuses `shortPullRequestBody`/`LandedTicket`, writes `pr-body.md`, and passes it through `LandEffortInput.bodyFile` (the tool handler accepts only `effort` today); a handoff profile with no effort branch answers `branch: null`, `instruction: ""`.
Still stale outside this harvest: `skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md` omits `tw_land_effort` from its finalize-effort row and tool table.

## 2026-12-21, Three-layer prompt layout and the shared block library (prompt-layers)

Landed the three-layer prompt layout: `src/loop/prompt-layers.ts` holds the shared block library (`effortBlock`, `phaseRoleBlock`, `taskBlock`, `composePrompt`, `subagentPrompt`, `PHASE_INSTRUCTIONS`) and all twelve step composers in `src/loop/steps.ts` render through it, with the task layer ordered `effort:`, the effort-stable pointers, `ticket:`, then the volatile pointers. Two tickets of one effort share every byte up to `ticket:`, and no run-specific value sits above the task layer. Decisions a later ticket needs: a new pointer key is volatile by default (`EFFORT_STABLE_POINTERS` in `steps.ts` is the stable set), `StepRequestInput.phase` overrides a composer's phase (`reconcileRequest` uses it from `closeout.ts`), the layer's `role` is a display label rather than the agent preset name, and `PHASE_INSTRUCTIONS` covers only `implement-ticket` and `finalize-effort`, so a wayfinder entry belongs there for tickets 13 and 14. The composer and pointer-key conventions are recorded in docs/testing.md.

## 2026-12-21, Main-thread hand-off for every loop stop (loop-stop-hands-off-to-main-thread)

Every loop ending that is not the accepted hand-back now hands off to the main-thread agent: `stopHandOff(deps, report, live)` in `src/loop/handback.ts` sends `report.text` plus one instruction with `{ triggerTurn: true }` over the existing `sendMessage` seam and appends the existing `EFFORT_LOOP_ENTRY` timeline entry with `accepted: false` (no new entry type). `src/loop/command.ts` renders `report.text` once and calls it in the `else` arm of the accepted-hand-back check, so the operator's warning, the returned report, and the model's message are one string; print mode appends and sends nothing. `STOP_HAND_OFF_INSTRUCTION` and `EFFORT_LOOP_STOP_MESSAGE` (`task-workflow.effort-loop-stop`) are exported from `handback.ts` and re-exported from `command.ts`. `report.ts`'s `chainLines` gained an explicit `refused` case that keeps the old refused line byte-identical and appends a `verifier findings:` block under it. A later ticket adds a loop ending by routing it through `stopHandOff`, never `notify` alone; the escalation ladder refines the escalation-stop message in `stopHandOff` and those constants rather than adding a second send path. The README's effort-loop section now states the hand-off, and the instruction is deliberately kept out of print-mode output.

## 2026-12-21, Create the effort branch when the loop finds it missing (loop-creates-effort-branch)

The drive now ensures the effort branch exists before the first ticket chain, the end-of-effort pass, or the review loop: a missing branch is created off the profile's trunk without switching the checkout, an existing one is left untouched, a profile naming no branch (flat) does nothing, and a failed creation stops the run with `the effort branch '<branch>' could not be created off '<base>'` instead of raw git stderr. The decision that mattered: `effortBranchFor` is the one resolution, shared by `chainBriefFor` and `ensureEffortBranch`, so the branch ensured and the branch the chain uses cannot drift for a custom profile; `ChainBrief` gained no base field (the brief field in the ticket's What to build was dropped as dead). Later tickets: `LoopGit` gained `branchExists(branch)` (`git rev-parse --verify --quiet refs/heads/<branch>`, a runner failure answering false), so any hand-rolled LoopGit fake must supply it; the ensure runs once per drive run and resolves with the next ready ticket's slug, so a profile naming the effort branch only on a ticket-level row is covered on ticket rounds and not on a first round that goes straight to the end-of-effort pass. `docs/git-workflows.md` now documents this branch step.

## 2026-12-20, Point README, the overview router, and the loop tdd worker at /effort-loop and the real output fields (loop-prose-names-effort-loop-as-the-path)

README steps 5 and 6 now name `/effort-loop` as the implementation and close path and mark `/skill:implement-ticket` and `/skill:finalize-effort` as the deprecated fallback; the context-hygiene sentence after the list follows.
The overview router `SKILL.md` and its docs page hold `/effort-loop` as the intended path in the context-hygiene paragraph, and the read-only query rows mark the two deprecated phases as the ones that declare those tools.
`agents/loop-tdd-worker.md` names the change it reports instead of calling `changed_paths` and `test_files` its divergence output.
Eight prose pins were added: seven in `tests/deprecation-docs.test.ts` and one in `tests/loop-agents.test.ts`. Outcome: every reader is pointed at the loop path and the tdd worker's fields are described by what they are; suite stays green at 53 files and 2178 tests.

## 2026-12-20, Stop the loop accepting an effort with a waived above-nitpick finding (loop-triage-informational-waiver)

An above-nitpick finding dispositioned `informational` outside the nitpick and `docs/tasks/` classes no longer lets the loop accept the effort for archival. `mapTriage` marks such a finding `waived` (an optional field on `MappedDisposition`), and `runReviewLoop` stops after the review write with `outcome: "stop"` naming the waived finding, its severity, and its reason, leaving `accepted_for_archival` unset. Nitpicks and `docs/tasks/` findings stay informational by construction and still allow acceptance. Suite green at 2170 tests, type checks clean.

## 2026-12-20, Make the ticket budget stop stick across rounds and invocations (loop-budget-stop-sticks)

`src/loop/review-loop.ts` now reads the budget count before a round creates tickets: a count at or above `taskWorkflow.loop.ticketBudget` stops to the operator without creating a ticket or writing `accepted_for_archival`, and a round creates at most the remaining allowance, so budget 1 with five proposals creates one ticket and stops. A truncated round stops after the allowed tickets and before the review write, since the uncreated proposals cannot be dispositioned as tickets. The stop reason names the count and the budget, the setting read is unchanged, and the stop still reaches `LoopReport.refusal`. Suite green at 2166 tests, type checks clean.

## 2026-12-20, Restore the four-section shape of the finalize-effort docs page (docs-finalize-effort-page-shape)

`docs/engineering/finalize-effort.md` carried a fifth H2, `## Landing the effort branch`; its paragraph is now folded into the end of `## What it does`, so the page holds the four required sections in order, with the deprecation note and the `/effort-loop` wording unchanged. The docs-page structure pin in `tests/skills.test.ts` now compares the full ordered H2 list against `DOC_PAGE_SECTIONS` for every promoted skill's page, so an extra heading fails the suite. Suite green at 2163 tests, type checks clean.

## 2026-12-20, Derive the deprecation guard's skill list from the manifest (deprecation-guard-from-manifest)

`tests/deprecation-docs.test.ts` stops pinning the deprecated skills with a hand-written literal. The guard now derives the promoted skill set from `package.json` `pi.skills`, selects the entries whose `SKILL.md` description carries the `Deprecated` prefix, and asserts that derived set equals the settled two-skill pin (`implement-ticket`, `finalize-effort`), so a third deprecated skill or a stale entry fails loudly. Every per-skill assertion (description prefix, first body paragraph, docs-page top, shipped and reachable, router ordering after `/effort-loop`) iterates the derived set. No skill prose, docs page, or manifest entry changed; the suite is green at 2163 tests.

## 2026-12-20, Let a resumed in-progress ticket pass its branch step (loop-resume-branch-step)

An interrupted run whose in-progress ticket is picked up by `nextTicket` no longer stops at the branch step. `src/loop/chain.ts` now treats an already-existing ref as the resumed state: an existing `ticket/<slug>` branch is checked out instead of re-created, and an existing `loop/ticket-started/<slug>` tag is accepted. Any other git failure still stops the chain as `failed` at `branch`, and a fresh ticket still creates both refs off the effort branch.

Detection matches git's `already exists` diagnostic, the same English-message pattern the git module already uses for "nothing to commit". No exported API changes: `LoopGit` keeps its non-idempotent surface and the new helper is module-private.

Four tests in `tests/loop-chain.test.ts` cover the resumed ticket landing through tdd, verification, deviation, and landing, the fresh ticket creating both refs, and both non-already-exists failures.

## 2026-12-20, Add the loop's vocabulary to CONTEXT.md (loop-vocabulary-in-context)

`CONTEXT.md` gains five glossary entries in its existing voice, each with an `_Avoid_` line: `Effort loop`, `Loop state` (naming `open tickets`, `ready for review`, and `accepted for archival` and their derivation from the artifact tree alone), `Ticket budget`, `Hand-back`, and `Accepted for archival` (`accepted_for_archival: true`, separate from `dispositioned`). Two `## Relationships` bullets tie the loop terms to the existing graph, review, archive, and operator-yes vocabulary.

Loop prose is aligned to the entries: `ready for archival` became `accepted for archival` in `README.md` and the overview skill, `handback` became `hand-back` in the implement-ticket docs page. Seven pins in `tests/skills.test.ts` hold the entries and the absence of both variants from the live loop prose.

No source or behaviour changed.

## 2026-12-20, The uncertainty stop asks, records the resolution, and resumes (loop-uncertainty-ask-and-resume)

An uncertainty stop now asks before it stops. `runTicketChain` reads the ticket's `.work/uncertainty.md` and hands the effort, ticket, path, and contents to a new injected `operatorResolution` seam; `registerLoopCommand` wires it only in a live session, showing the contents through `ctx.ui.confirm` and collecting the resolution through `ctx.ui.input`. Without a live session the chain stops and `report.ts` renders an `uncertainty contents (<path>):` block.

A non-blank answer is recorded through `tw_resolve_uncertainty` and the TDD step is re-dispatched inside the chain with the resolution path in its `context` pointer, then the chain continues to verification, deviation, and landing. A declined, blank, or absent answer leaves `.work/` untouched and reports the stop with no partial state.

Report wording now reads `chain: uncertainty stop <ticket> (<step>): <reason>` and `chain: landed <ticket> (resumed with resolution <path>)`, and `README.md` describes the ask-and-resume.

## 2026-12-20, Stop and point at Wayfinder when implementation discovers planning work (loop-stops-planning-work)

The chain stops when the TDD step discovers planning work and points the operator at Wayfinder. `TDD_FIELDS_SCHEMA` gains a required `planning_work: string` (empty when the ticket needs none), and `agents/loop-tdd-worker.md` was re-synced from the schema with prose telling the worker to report it there and stop.

`ChainStepName` and `ChainOutcomeKind` each gain `planning-work`. `runTicketChain` checks the field on the first TDD answer and after a recovered one, before the uncertainty check, and stops at `tdd` with a reason naming the ticket, the detail, and `/skill:wayfinder`. `report.ts` renders `chain: planning work <ticket> (<step>): <reason>` and the drive's non-ok chain path puts the same reason in `report.refusal`.

The stop fires before verification, deviation, landing, and the failure toolbelt, so no ticket is created, no plan is written, and the ticket stays ready. `README.md`'s stop list names the stop and its Wayfinder pointer.

## 2026-12-20, Stop and ask when a worker changes scope or an API surface (loop-stops-out-of-scope-change)

The chain now stops before landing when the deviation step reports a change outside the architecture. `ChainOutcomeKind` gains `scope-stop`: after the feature-only deviation step succeeds, `runTicketChain` checks `out_of_scope` and `api_surface_changed` and, when either is true, stops at step `deviation` carrying the deviation fields instead of dispatching the land worker.

The reason names what changed (the boundary flags and the divergences), where (`ticket <slug>` and the branch when the profile names one), and the deviation report path, so the operator decides whether the scope grows. `report.ts` renders it as `chain: scope stop <ticket> (<step>): <reason>`, matching the coherence scope stop's shape, and `README.md`'s stop list names it beside that coherence stop.

Bug tickets have no deviation step and never take this stop. Three chain tests, one report test, and one README prose pin were added; the architecture's ticket 4 contract still lists seven outcomes and awaits the end-of-effort reconcile.

## 2026-12-20, Re-resolve the ticket and rebuild the request once on a gate refusal (loop-gate-refusal-rebuild)

The preconditions gate in `src/loop/chain.ts` now composes an explicit preflight request and rebuilds it once on the first refusal, as `spec.md:249-251` describes. `preflightAt` is replaced by a module-private `PreflightRequest` (`{ effort, ticket, root: LoopRoot }`), `buildPreflightRequest` (one `loadState` read, one fresh `scanMemo(root)` scan, `loopRoot`), and `resolvePreflight` (runs `preflightHolds` over that request).

`runTicketChain` builds one request, and on any hold builds a second one, so a tree repaired before the gate resolves lets the chain continue. A persistent refusal still stops as `gate-refusal` with the holds and `attempts: 2`, dispatches nothing, and never enters the failure toolbelt. The gate keeps no child and no model turn, the overclaiming comment now matches the code, and the architecture's ticket 4 contract no longer says there is no request to rebuild.

The change is behaviour-preserving, so it ships with the existing gate tests plus one new test pinning that a repaired tree lets the chain continue.

## 2026-12-20, Count only the tickets created after the first review against the budget (loop-ticket-budget-count)

`ticketsCreatedAfterFirstReview` counted every ticket whose slug was absent from the first finalize review's disposition targets, so an effort's original tickets counted against the budget and a ticket the first review created did not. It now counts the tickets the review loop created: those carrying `review_created: true` in ticket frontmatter, with the first review's disposition targets kept as the fallback for trees written before the mark.

The review loop passes `review_created: true` when it calls `tw_add_ticket`, and `tw_add_ticket` writes the optional boolean to frontmatter only when true, so provenance survives the review rewrite each round. The `taskWorkflow.loop.ticketBudget` read and the stop-to-operator path are unchanged.

New tests cover an effort with pre-review tickets counting only the round-1 created ticket, pre-review tickets under the default budget of 5 not tripping the stop, and a round-1 ticket staying counted after a later round rewrites the review.

## 2026-12-20, Define the severity values once (loop-shared-severity-values)

The review severity vocabulary now lives in one module, `src/core/review-severity.ts`, exporting `REVIEW_SEVERITIES` and the derived `ReviewSeverity` type. `src/tools/effort.ts` re-exports both, so its public `REVIEW_SEVERITIES` stays, and builds the `Type.Union` schema, the tool and schema descriptions, and the writer's refusal message from the shared array; `src/loop/review-loop.ts` imports and re-exports the type instead of re-deriving it, and `src/loop/steps.ts` reads the list for both review finding schemas.

Adding or removing a severity is now one edit, and the refusal message still names the legal values because it interpolates them. The two loop review agents' `outputSchema` enums and the prose in `agents/loop-*.md` and the docs still name `major, minor, nitpick` by design: the architecture requires each agent's schema to mirror the step schema key for key. New pins in `tests/skills.test.ts`, `tests/loop-steps.test.ts`, and `tests/plugin.test.ts` hold the single owner and the derived prose.

## 2026-12-20, Split the loop command module and drop the repeated report literal (loop-command-module-split)

`src/loop/command.ts` went from 950 lines to 265, as a move: the report shape and text live in `src/loop/report.ts`, the hand-back in `src/loop/handback.ts`, and the drive loop with the chain position and `chainBriefFor` in `src/loop/drive.ts`. Every name the command exported before is re-exported from `command.ts`, so no caller or test import path changed.

The `LoopReport` literal is built once: `emptyReport` in `report.ts` is the only place it is written, and every refusal stop goes through `refuseReport` (with `markStopped` as `stopped` plus an operator-stop refusal) instead of repeating the sixteen-field object. The private renderer `describe` moved and was renamed `renderReport`.

Report text and public behaviour are unchanged. Three new seam test files (`tests/loop-report.test.ts`, `tests/loop-handback-module.test.ts`, `tests/loop-drive.test.ts`, 19 tests) were added, no existing test was rewritten, and the architecture document's module layout, reuse section, and per-ticket contracts were corrected to name the new modules.

## 2026-12-20, One source for the loop agents' output schemas and their shared prose (loop-agent-schema-dedupe)

The loop agents' `outputSchema` blocks and the procedure text each loop agent shares with its role counterpart now come from one source each. `src/agents/loop-agent-sources.ts` maps the twelve `agents/loop-*.md` files to their step fields schemas in `src/loop/steps.ts` and renders the frontmatter block through `envelopeSchema()`; the six shared procedures live once under `src/agents/procedures/` and render into both members of each pair between `shared:<id>` markers.

`npm run agents:sync` (`scripts/sync-loop-agents.mjs`) writes both, and `tests/loop-agents.test.ts` pins every agent file against the renderer so drift fails naming that command. Each of the six loop agents states its differences under `## Loop differences` instead of repeating the role's prose, and the rendered schemas are byte-identical to the previous inline literals, so nothing in the loop runtime changed.

## 2026-12-20, Hand back to the main-thread agent with the close tools enabled (loop-handback)

When the loop accepts the effort for archival it now hands back: it activates the close tools on the session without dropping what was already active, appends a `task-workflow.effort-loop` timeline entry, and sends a triggered summary naming the state reached, what ran, what the loop created, and what needs the operator. Archival, changesets, and landing stay with the operator's yes.

In print mode the summary comes back in the command report with no tool activation, entry, or triggered turn. An operator stop cancels the in-flight delegation, halts at the next step boundary, reports `report.stopped`, and leaves the tree re-derivable.

## 2026-12-20, Effort review, triage, ticket creation, budget, and loopback (loop-review-triage-loopback)

The loop now closes the circle: when no ticket remains, `runReviewLoop` runs the close reconcile into the review record, dispatches the effort reviewer and the triage agent, dispositions every finding through the review writer, creates the approved tickets, compares the count against `taskWorkflow.loop.ticketBudget`, and loops back to work them or accepts the effort for archival.

Severity rules are enforced in code: a nitpick, or a finding whose fix lives under `docs/tasks/`, is informational and never ticketed; a major gets its own ticket; related minors may combine. A follow-up effort candidate stops the loop and is created only after the operator's yes. Accepting writes the accepted-for-archival marker and deletes the effort's local loop tags. Two agents land: `loop-effort-reviewer` and `loop-triage`.

## 2026-12-20, The end-of-effort pass with its failure paths (loop-end-of-effort-pass)

When no implementation ticket remains, the loop now runs the end-of-effort pass: an advisory whole-effort review recorded as the end-of-effort review, an architecture reconcile recorded through the architecture writer, a coherence refactor over the inconsistency list built from the deviation reports and review findings, and the suite gate from the testing guide.

The failure paths are in place: a red suite re-runs coherence and the suite with the review steps off, a second red or a large, ambiguous, or API-surface failure goes to the operator, and a reconcile failure retries once before stopping. Three agents land beside the chain agents: `loop-advisory-reviewer`, `loop-coherence-refactorer`, `loop-test-runner`.

## 2026-12-20, Mechanical close-out, local tags, and the level-close reconcile (loop-mechanical-closeout)

After a ticket lands, the loop now closes it out from code and continues to the next ready ticket in level order: CI gate with one fix-forward dispatch, knowledge harvest, changelog, done-marking, finalizable check, cleared state pointer with the ticket note, profile-rendered push, and a local `--no-sign` completion tag.

At the end of a level it reconciles the architecture, writing corrected sections through the architecture writer, retrying once, and committing the result. Every writer is called in process; no child holds a `tw_*` tool, and the three close-out agents (`loop-ci-fixer`, `loop-harvest-worker`, `loop-architecture-reconciler`) land beside the chain agents.

## 2026-12-20, Mark the two old skills deprecated and document the loop command (deprecate-old-skills-and-docs)

`implement-ticket` and `finalize-effort` are now marked deprecated in their descriptions, their docs pages, the bucket README, and the overview router, each naming `/effort-loop` as the preferred path. Both skills stay shipped, registered, and reachable with unchanged behaviour.

The README documents `/effort-loop`: what it does, when to run it, the three states it derives, the stop points, the ticket budget, and that archival, changesets, and landing stay with the operator's yes after the loop hands back.

## 2026-12-20, The loop works a ticket through its own chain and lands it (loop-ticket-chain)

The `/effort-loop` command now works one ready ticket through its own chain, step by step in code, and lands it on the effort branch.

`src/loop/chain.ts` owns the branch step, the code-only preconditions gate, the state pointer, the tdd step under the size-derived budget, verdict-gated verification, the deviation report, the land step, and the failure toolbelt (diagnose, mechanical split, retry at 1.5x, escalate). `src/loop/git.ts` holds the local git operations, every tag command passing `--no-sign` and push never carrying tags. Four loop agent definitions land beside the existing ones.

## 2026-12-20, Structured delegation client, envelope, and stop rule (loop-structured-dispatch)

Added the loop's dispatch layer: a structured delegation client that sends one foreground leaf sub-agent a request and reads a validated structured answer back with no model turn in between.

`src/loop/delegation.ts` owns the node-id builder (attempt suffix on the step segment so the spawn guard still reads the ticket slug), the status-plus-fields envelope check, the cancel event, and the stop rule that maps a missing, malformed, or failed result to a named failure. `src/loop/steps.ts` holds one fields schema and one request composer per agent step, each carrying identity and allowlisted pointers only.

## 2026-12-20, Review writer: per-finding severity and the accepted-for-archival marker (review-writer-severity-and-marker)

The review writer now accepts an optional `severity` of `major`, `minor`, or `nitpick` on every finding and renders it as a suffix on the disposition line; an unknown value is refused before any write and absent severity stays legal for existing callers.

The finalize pass accepts `accepted_for_archival` and writes it as a review frontmatter field that the loop state reads. The advisory end-of-effort pass refuses that flag by name. The `dispositioned` flag and the archive gate keep their current meaning.

## 2026-12-20, The /effort-loop command and the three-state derivation (loop-command-and-state)

Added the `/effort-loop` slash command, registered in every gate state, which derives the effort's loop state from the artifact tree and reports it with its reason codes, the eligible ticket, and the ticket budget.

`src/core/loop-state.ts` holds the pure derivation and the mechanical preflight, including the level barrier and the review-marker test. `readLoopSettings` adds the `taskWorkflow.loop.ticketBudget` setting, default 5. The command writes nothing and dispatches no sub-agent; later tickets extend its deps with the git runner, event bus, tool setter, message sender, and live-session seams.

## 2026-12-16, Truncate the rendered lines to the width they are given (live-line-width-truncation)

`renderEffortBlock` now takes an optional width and fits each produced line to it, cutting with one ellipsis when the line is longer; with no width the lines are returned unchanged, so `/effort-status` output is byte-identical.

The `tw_effort_state` result renderer draws the block inside its `render(width)` callback and forwards the width. The live line, the entry renderer and the refusal branch stay unwidthed by design, leaving wrapping to the host.

Five tests cover a narrow width, an exact fit, a fitting line left whole, the no-width path and the forwarding; the suite passes at 1778 tests.

## 2026-12-16, Report an unknown status detail once per session (status-setting-diagnostic-dedupe)

An unknown `taskWorkflow.status.live` value, or any other status diagnostic, now reports once per session for a given value and settings scope, held in memory in `src/live-line.ts` and cleared at session start.

A changed offending value or a changed scope reports again; a valid value reports nothing. `readStatusSettings` and `StatusSettings` keep their shape.

The comparison reads the diagnostic message, so a later wording change degrades it to whole-message comparison (more notifications, never silence). Six tests cover the repeat, the change, the valid value, the no-write guarantee, the scope change and the session-start reset; the suite passes at 1773 tests.

## 2026-12-16, Bound child goals in the child segment (child-goal-bound)

The child segment now bounds each agent goal at 60 characters after whitespace collapse and trim, marking a cut goal with an ellipsis; a goal at or under the bound reads as written.

Agent names stay whole. The bound and marker are shared by the singular and plural forms, and an entry with no goal still draws the agent alone.

Nine tests cover the long goal, exact fit, collapse-before-cut order, long agent name, plural form, no-goal entry and the peer-to-footer path; the suite passes at 1767 tests.

## 2026-12-16, Treat a declining pi-subagents peer as unsupported (child-capability-gate)

The child segment's capability gate now reads `fleetStatus`'s value instead of its presence: a peer answering `false`, `0`, `""`, `null` or nothing gets no job-event subscription, no `status` request and no segment.

`true` and the descriptor object still subscribe; a peer advertising the fleet without `events.jobsChanged` still yields no segment. No pi-subagents type import was added.

Tests pin the five declining answers and both accepting shapes; the suite passes at 1758 tests with the existing failure-mode tests unchanged.

## 2026-12-16, One in-flight shape and one one-line helper (shared-status-helpers)

Collapsed the in-flight artifact shape to one `ArtifactRef` in `src/core/phase-state.ts`, with `ArtifactRow` extending it and `LiveLineArtifact` kept as a public alias.

Added `oneLine()` to `src/core/shape.ts` and moved all five whitespace-collapse sites onto it, deleting the two private copies.

No rendered string or behaviour changed; the whole suite passes (1750 tests) with the structural shape tests updated to the module's new charter.

## 2026-12-16, Coherence pass over the six landed tickets (workflow-visibility)

The tickets shipped one surface each; this pass makes the combined result answer each question once. `renderEffortBlock` now reads `PhaseRow.inFlight` instead of re-deriving the in-flight artifact from `workflowState === "in-progress"`, so one `tw_effort_state` answer can no longer say "in progress" in its text and draw `[>] (next)` in its block. `composeLiveLine` returns the drawn line and nothing else: the structured out-port nothing in `src/` consumed is gone.

`refreshLiveLine` takes one segment-source input for both optional segments, `LiveSegmentSources { children?, note? }`, so the note is substituted the way the child segment was and a throwing source loses its own segment only. `tw_open` and `tw_close` clear the note on a real phase change, read with the footer's own phase derivation, so a nested skill-creator open or close under a phase that stays open no longer wipes it. `SubagentClient.dispose()` is wired to `session_shutdown`, with a disposed guard on the reply handlers, and the job-event channel constant the client never named itself is removed.

Outcome: 5 new tests pin the two surfaces agreeing on the in-flight artifact, the substituted note source, the nested open and close leaving the note alone, and disposal stopping the peer exchange; the full suite (1745 tests) and both typechecks pass. The architecture's "as built" notes and the note documentation are resynced, and the repository vocabulary is "codemode" throughout.

## 2026-12-16, In-memory status note tool, hidden by default, with its teaching skill (status-note-tool-and-skill)

A model can write one short note onto the live line. `tw_status_note` holds its text in memory only, bounded at 120 characters and collapsed to one line, so two agents in one directory cannot collide and a repository without the workflow needs no setup. Inside an open phase the note is drawn after the derived and child segments; outside any workflow it is the whole line.

The tool is not declared by default. A codemode script can call it, and `tw_open` grants it to every open phase while `tw_close` releases it with the last close. `status-notes` ships as a new promoted, model-invoked skill explaining when a note applies and what it must not be used for, with the package entry, both README lines, its docs page and the overview router updated.

Outcome: 16 new tests cover the note in and out of a phase, clearing, the reach paths, the bound and memory-only holding; the full suite (1740 tests) and both typechecks pass. Two items are left for the end-of-effort pass: a nested skill-creator open or close currently wipes the note, and the note reaches the line by direct import where the child segment uses a parameter.

## 2026-12-16, Live footer line: running subagents from pi-subagents (live-line-children-segment)

The live line now names running subagents: how many, and what they work. A new client in `src/subagent-client.ts` talks to pi-subagents over an injected event bus using literal channel names: one capability `ping` at session start, then one `status` read per coalesced burst of job events. Foreground children are read from the `subagent` tool call's own progress rows and cost no status request.

Every failure mode degrades to no segment: an absent capability, a silent peer, a failed reply, a missing fleet, or malformed entries. Nothing is persisted, a count never survives a refresh, and the composition module is unchanged; the client hands it a pre-rendered string through the slot the previous ticket defined.

Outcome: 22 new tests against a fake event bus cover the capability gate, the silent peer, malformed replies, burst coalescing, foreground children and a finished child leaving; the full suite (1719 tests) and both typechecks pass. Deviations logged for the end-of-effort pass: foreground rows replace fleet rows, the capability gate accepts a declining peer, and `dispose()` is unused and unguarded.

## 2026-12-16, tw_effort_state draws the same block inside an answer (effort-state-tool)

`tw_effort_state` lets the model answer where an effort stands from artifacts instead of prose. It returns one line of text naming the effort, the current phase and the position, and draws the full timeline block in the transcript through a result renderer that reuses the command's renderer, resolver and refusals. So the two reach paths cannot disagree on the block.

The tool lives in a new status tool family, and the shared tool contract gains `renderResult` and `isError`, forwarded through the extension entry, so a tool can draw a result and return an error. Refusals carry the candidate names as data as well as in the command's wording.
`tw_effort_state` is always declared and active by default, because no phase owns a read-only view.

Outcome: 9 new tests cover the one-line text, the structured state, the block parity with the command, refusals as error results, an archived effort and the documented surface; the full suite (1697 tests) and both typechecks pass. The inherited in-flight mark disagreement is now visible inside one answer and is left for the end-of-effort pass.

## 2026-12-16, Live footer line: phase, position and artifact in flight (live-line-derived-segment)

A live footer line now names where a workflow run is: the phase, the position inside it, and the artifact in flight. The phase comes from the extension's own open state, the position is re-read from the phase-state module on every refresh, and nothing is written to disk.

A pure composition module owns the line and its cumulative `off`, `phase`, `position` and `detail` levels, with optional child and note slots left empty for the next two tickets. The detail level is read from `taskWorkflow.status.live` through the existing settings seam, project before user, with one diagnostic on an unknown value. Refreshes are event-triggered by `tw_*` completions and session start, coalesced to one read per burst.

Outcome: 25 new tests cover the composition, settings precedence, clearing, triggers, coalescing and artifact-read freshness; the full suite (1687 tests) and both typechecks pass. Two seams carry forward: `refreshLiveLine` has no parameter for the child and note segments, and `composeLiveLine`'s structured output has no consumer in `src/`.

## 2026-12-16, /effort-status renders an effort's timeline into the transcript (effort-status-command)

`/effort-status <effort>` now renders an effort's timeline into the transcript as a custom entry, so the block stays out of model context and starts no turn. A pure renderer in `src/core/effort-view.ts` turns the phase state into lines: every phase in order with a mark per state, and the current phase expanded into its artifacts with done, next and in-flight visible. An archived effort renders fully through.

Effort resolution is one shared `resolveEffort` seam (exact slug, live before archive, refusal naming the candidates), so the effort-state tool can reuse both it and the renderer. The command is registered in every gate state and documented in the README and the workflow internals.

Outcome: 18 new tests cover the renderer, the resolver, the command and the documented surface; the full suite (1662 tests) and both typechecks pass. One known limitation carries forward: the in-flight mark is re-derived from workflow state instead of read from the phase state, which is correct for `implement-ticket` and wrong for other phases.

## 2026-12-16, One phase-state module behind the opener and the view (extract-phase-state)

Phase completion now comes from one pure module, `src/core/phase-state.ts`, instead of from checks carried inside the phase opener. The opener's `spec-ready`, `tickets-ready` and `implementation` cases build the effort's facts once and ask the module, keeping their refusal wording and legal-next hints. The module also answers the whole effort's state (phase order, through/current/not-started, done and total counts, the artifact in flight, and per-artifact rows), which the effort view will consume. `tw_archive_effort` reads finalize-effort's predicate from the same module, removing a second copy of that rule.

Outcome: a new parity test drives the real opener and archive tool across 21 fixture states and asserts the module and the tools agree per phase; the existing suite (1644 tests) and both typechecks pass unchanged.

## 2026-11-12, Correct the shape module's docstring to state its real consumers (shape-docstring-truth)

The shape module's docstring now names its real consumers, the git resolver and
the spawn guard, instead of claiming the tool families read values through it. It
also records the families' hand-rolled trims as a known gap. Three pins hold the
claim: the module's importers read out of the source corpus are exactly those two
files, the docstring does not present the families as readers, and the gap is
named.

## 2026-11-12, Trim the entry to the wiring and the composition (trim-the-entry)

The extension entry is now the wiring and the composition alone: the extension
entry point, the two tool-call handlers, the notification tool, the two
registration name lists, and a `createTools()` that is seven family spreads. The
six families still exporting named tool constants became factories returning their
records, the 34 re-exports and the name enumeration are gone, and the entry
exports exactly the three names it exported before the effort. The entry file is
578 lines, down from 4501 at the start of the effort, with the tool surface,
schemas, refusal texts, and disclosure sets unchanged.

## 2026-11-12, Extract the tool families into their own modules (extract-tool-families)

The 40 tools the extension factory returns no longer live in the 4501-line entry
file. Each definition moved into the family module for its kind under
`src/tools/`: `artifacts`, `effort`, `tickets`, `gates`, `release`, `feedback`,
`skill-creator`, plus one `support` module for the types, the definition helpers,
and the artifact-tree plumbing two or more families read. The entry holds the
wiring, the guards, the composition, and thin re-exports, so every import path
still resolves and the tool surface, the argument schemas, the disclosure sets,
and every refusal text are unchanged. The seven source-text pins that read the
entry as one string are corpus counts over `src/` now, so a second copy of a
definition fails wherever it is written, and the two call-site pins still bind
the effort-root writer to its two writers and the root-index writer to effort
creation and archiving.

## 2026-11-12, Order the README's skill lists by a rule the suite enforces (readme-order)

The top-level README's two skill lists are now ordered by a rule the suite
enforces: grouped by bucket, then dictionary order with hyphens ignored, stated in
the README where the lists live. The one misplaced entry moved, and the test that
guards the lists compares the file's order unsorted, so a swapped pair fails.
Membership checks for the top-level README and both bucket READMEs are unchanged,
and the engineering bucket keeps its phase order.

## 2026-11-12, Give the changeset outcome a discriminant instead of an assertion (changeset-discriminant)

The changeset writer's proposal outcome and write outcome are now told apart by a
`kind` field instead of a type assertion at the tool handler. Every constructor
sets its literal, so the compiler refuses a caller that reads the write-only
fields from a proposal, and every existing field and printed line is unchanged.
The internal resolved proposal inherits the literal, so the refusal path needed no
second constructor change.

## 2026-11-12, Move the two generic shape guards into a module about shapes (shape-helpers-module)

The two generic shape guards (`text` and `isObject`) move out of the git resolver
into a module about shapes that imports nothing. The resolver and the spawn guard
both import them from there, and the resolver no longer exports them, so a future
module cannot reach for a branch module to find a type guard. The profile reader's
local `text` was renamed because the file now imports the helper, which removes a
shadowing hazard that would have typechecked silently.

## 2026-11-11, Make the close-out push follow the policy and enforce the closing gate (close-out-fidelity)

The effort close's push step now follows the profile's policy instead of an
unconditional command: the brief renders a push step that names a push only when
the policy is `always` and the phase carries a branch, and an explicit "none"
sentence otherwise, with `flat` never pushing. The implementation phase's close-out
defers to that line, and a prose guard bans a hand-written push anywhere in the
phase files, worker agents, or chain scripts. The closing branch gate is now
enforced: closing a phase whose profile row carries one from the wrong checkout
refuses in the same shape and wording as an open refusal, before any state changes,
and the close takes the effort and ticket it needs to resolve the template.

## 2026-11-11, Refuse rather than pass when the checkout cannot be read (guard-fail-closed)

The branch guards now fail closed. When the checkout cannot be read, because the
git seam is absent or the command fails, opening a branch-bearing phase is refused
in the openers' existing shape and a profile-gated spawn is blocked with a reason,
instead of passing with a diagnostic or a notification. A readable but wrong branch
and a detached checkout behave as before. One shared helper words the refusal for
both the opener and the spawn guard so they cannot disagree, the underlying cause
stays in the diagnostics, and the git-workflows page names the `flat` profile as
the option for a directory that is not a git checkout.

## 2026-11-11, Ship the user-invoked release skill (release-skill)

A new `release` skill ships as a promoted, user-invoked skill, so the model cannot
start a release on its own. It previews the pending changesets through the plan
tool, reports the entries, versions, and changelog sections, applies only after
confirmation, reports the apply's own answer rather than the preview, and then
follows the repository's own release document as prose. A missing manifest or
changeset config is reported with its reason and nothing is created, and an empty
plan is reported as nothing to release with no bump and no consumed entry. The
skill owns no branch operations and never stages a changeset to force a release.
Its eight promoted-set surfaces are wired, including both skill-count pins.

## 2026-11-11, Rewire the phase prose, worker agents, and chain to the profiles (workflow-prose)

The workflow's prose no longer states a branch model. Each phase states its branch
step and the gate that follows it, the five worker agents expect their branch to be
already checked out, and the chain merges a ticket branch into the effort branch
using names and a merge flag it is handed. The effort close lands the effort branch
on the trunk with the profile's flag, or prints the pull-request instruction when a
repository declares that it cannot merge locally. A new prose guard test reads every
phase file, resource, chain script, and worker agent and fails on a branch literal,
an interpolation, a template placeholder, a trunk name, or a merge flag, so the
hardcoded model cannot creep back. A new docs page covers the two profiles, the
three settings keys, and the refusal behaviour. The change also caught a data
defect: the bundled profile's merge value lacked its dashes.

## 2026-11-11, Turn pending changesets into a version bump and a changelog through tools (release-mechanics)

Pending changesets now become a version bump and a root changelog through two
tools, with the changesets command line tool not installed. The plan tool reports
the pending entries, the versions they produce, and the changelog section text,
and writes nothing; the apply tool bumps the manifest, inserts the section, and
removes the consumed entries, recomputing the plan rather than trusting one handed
back. Both go through the same seam as authoring, so workspace and config reading
are shared, and the changelog renders through the standalone changelog package
whatever specifier a repository's config names. An empty plan, a missing manifest,
and a missing changeset config are distinct named refusals rather than silent
no-ops. The changesets libraries and the workspace reader became runtime
dependencies; the command line tool stays a dev dependency, and a test fails if the
seam imports a module that is not declared.

## 2026-11-11, Propose changesets before writing, and keep the dedupe honest (changeset-proposal-and-dedupe)

Effort close now proposes its changeset entries before writing any. A dry-run mode
on the writer runs the same workspace read, config read, validation, generic
fallback, and dedupe as a real write and stops before touching the filesystem, so
the operator sees the entries and what was already staged before anything lands.
The staged-entry read now distinguishes "nothing staged" from "could not read",
so one malformed file refuses the write instead of silently emptying the dedupe set
and letting a duplicate generic entry through. Package validation includes a
monorepo's root package, and the effort close's prose and report resource state the
propose, confirm, write flow.

## 2026-11-11, Block implementation agent spawns on the wrong ticket branch (spawn-block)

The implementation chain now refuses to start from the wrong checkout. One
profile-driven guard decides at both the outer dispatch and the per-child launch,
using the same resolver as the phase gate so a spawn refusal and a phase refusal
cannot disagree: the outer call names the gated agent and the ticket, and the
per-child call reads the ticket from a step key that embeds the slug. A refusal
names the current and required branches in the workflow's existing shape and blocks
that step while the session continues, and an unreadable checkout passes with a
notification rather than blocking on a missing fact. Nothing enumerates the five
agents in code, so `flat` blocks nothing and a future profile decides its own set.

## 2026-11-11, Refuse the two branch-bearing phases from the wrong branch (branch-gates)

The implementation phase and the effort close now refuse to open from the wrong
checkout. One generic gate compares the checkout with the branch the git profile
resolves for that phase, so under the bundled `default` profile those are the two
guarded phases and under an operator profile it is whichever phases carry a
branch. The refusal names the current branch, the required branch, and the step
that creates it, in the workflow's existing shape, and nothing latches, so
creating the branch and retrying passes. The profile's opening and closing
instruction text now arrives through the open and close results, and both openers
run in sequential execution mode so a close cannot race a sibling call. A git
execution seam in the tool context keeps every gate test free of a repository.

## 2026-11-11, Propose and write changesets at effort close (changeset-authoring)

Effort close can now write the changeset entries a release consumes. One module
wraps the changesets library set: it reads the workspace and the changeset
config, reads what is already staged, proposes entries, and writes them with
formatting disabled so no formatter runs and the bytes are the library's own. A
new `tw_write_changesets` tool is the named writer, disclosed to the effort close
only, and refusals render in the workflow's existing shape. An effort with nothing
user-visible proposes a generic performance and stability patch, deduped against
what is already staged. Two gaps are recorded for a follow-up: the proposal has no
pre-write surface yet, and the dedupe cannot see staged entries when one of them
is malformed.

## 2026-11-11, Resolve git settings and profiles into phase briefs (profile-data-and-phase-briefs)

Git behaviour now comes from data instead of prose. A repository's
`taskWorkflow.git` settings (profile, trunk, trunk merge mode) and the two
bundled profiles resolve through one resolver into a phase brief: the branch a
phase must be on, the step that creates it, and the instruction text. A new
read-only `tw_phase_brief` tool reports that brief before a phase opens, and the
same resolution produces the gate refusal, so the two cannot drift. The `default`
profile names an effort branch for the implementation and close phases and a
ticket branch for the five implementation agents; `flat` names nothing. Malformed
settings, a missing profile, and an unknown profile name each diagnose and fall
back rather than throw. The specification's `trunk` snippet turned out to repeat a
JSON key, so the operator-approved shape is `{ develop: false | string, main:
string }`.

## 2026-11-06, Vendor the pr skill into the promoted set (vendor-pr-skill)

Vendors the upstream `pr` skill (mattpocock/skills, itself credited to Dex Horthy's show-me at Humanlayer) into the promoted engineering bucket, byte-close: frontmatter intact (verbatim trigger description, credits block), body unchanged except the house preamble that the reference-coverage-suite test seam forces onto every promoted skill. Wires all nine promoted-set surfaces in one change: the manifest at 32 with both count pins, the migration target, both READMEs' Model-invoked groups, the four-section docs page carrying the full provenance chain, the router's Standalone bullet and Actions row, the structure-test file-list entry, and a minor changeset. Suite green (23 files, 1362 tests; both typechecks clean). A fresh install now auto-invokes `pr` when its agent writes a PR body.

## 2026-11-06, State the pi-subagents 0.84.0 child-tool availability shape in the warning and docs (subagent-availability-resync)

The pi-subagents launch-behaviour record is corrected to the verified 0.84.0 shape: every plain name in an agent's tools allowlist is a required child tool, and a child whose required tool never registers fails its run at agent start with "requested unavailable child tools" instead of launching. The session-start pi-telemetry warning, its companion comment, the repo-gating doc section, the README install paragraph and the skill-creator reference now state this consequence and say to install pi-telemetry before dispatching the shipped chains (10 of 11 agent allowlists name its submit_feedback tool). Both peer-warning tests and the doc-content launch test are re-pinned to the corrected wording, with one new doc-content test covering the README and reference; the full suite is green (1376 of 1376) with both typechecks clean. The record stays version-pinned with a re-verify-on-upgrade note.

## 2026-11-06, Re-sync docs/repo-gating.md to the narrowed gate (repo-gating-docs-resync)

docs/repo-gating.md now describes the narrowed gate as the implementation tickets pinned it: the 10-name gated skill manifest, the passive tools (tw_open, tw_close, tw_feedback) with tw_open restricted to non-gated skills, the skill-creator tools staying registered through the disclosure, notify_user in both states, the write lockdown keyed on its own workflow-enabled condition, and the /help limitation re-scoped to the ten; the disableOnRepo / per-repo-enable classification contract is unchanged. The pi-subagents launch-failure claim was verified against that package's source and corrected: a child whose allowlisted tool is unavailable still launches (no launch-time allowlist check exists), the missing tool is simply absent, and the real cost is the child's failed tw_feedback call; the session-start warning, README, and the skill-creator reference now state this verified shape, and seven doc-content tests pin the resynced narrative.

## 2026-11-06, Restrict tw_open to non-gated skills in gated repos (tw-open-gated-restriction)

In a gated work repo, tw_open now offers only the non-gated registry entries (today exactly skill-creator) in its parameter description and refuses any of the 10 workflow-skill names at runtime with the opener's refused-outcome shape (reason plus legal next, plus a best-effort notify), so a gated repo treats the whole manifest consistently and skill-creator opens with its full toolset exactly as in an ungated repo. The refusal deliberately lands in the execute handler rather than argument validation, because validation throws and cannot carry the refused-outcome shape; the narrowing deliberately edits the description's enumerated list rather than the parameter type, because a provider-validated union short-circuits shaped refusals (the DeepSeek breakage class this repo documents). A derivation-soundness test proves the passive gated active set can never open a workflow phase. The ungated shape is unchanged; the suite is green relative to the proven main baseline.

## 2026-11-06, Split tool registration by gate state and re-key the write lockdown (gated-tool-registration)

Tool registration is now a pure function of the gate state: a gated work repo registers exactly tw_open, tw_close, tw_feedback, the three skill-creator tools (inactive, as today) and notify_user, while an ungated repo keeps the full surface unchanged. The docs/tasks write lockdown and the transcript declared-set replay moved behind a new explicit workflowEnabled(gate) predicate instead of the raw gate boolean; refusal wording and the two exempt segments are untouched. The stale "gated five" factory fixture was replaced by dual gate-state exact-set tests bound to the landed skill manifest. Deliberate reading recorded: the session-start peer-extension warnings (pi-subagents, pi-telemetry) now fire in gated repos too, inverting one previously pinned test; the revert is one handler plus one test if that reading is ever judged wrong. The suite is green relative to the proven main baseline (identical failure and typecheck error sets).

## 2026-11-06, Static manifest of the 10 gated workflow skills (gated-skill-manifest)

The 10 gated workflow-skill names now live in one exported manifest (`GATED_SKILL_NAMES` in `src/disclosure.ts`, directly above `SKILL_REGISTRY`); the prompt-strip and `/skill:` invocation-block handlers read it, and the runtime derivation plus its stale 8-name fallback are gone. A three-part consistency test pins the manifest against `package.json` `pi.skills` basenames and the registry complement (exactly `skill-creator`), so a renamed or added skill fails the test instead of silently changing the strip. In gated repos the strip and invocation block now cover only the 10 workflow skills, so generic skills stay in the prompt and invocable in work repos; ungated repos behave exactly as before. The suite is green relative to the proven `main` baseline: failure and typecheck error sets are identical, with six new passing tests.

## 2026-11-02, Remove the migration CLI from the package (remove-migration-cli)

The package now ships exactly one migration executor, the disclosed `tw_migrate` tool. The three CLI files (the argv wrapper, the spawn shim, and its TypeScript resolve hook) are deleted, together with the four spawn-based shim tests whose coverage already lived in the tool tests; comment headers and the doctor skill's failure-cause wording were reworded so no living file names the removed CLI (dated changelog entries and archives keep their historical mentions, per the repo's exemption classes). Three permanent structure guards now pin the removal executably, following the repo's corpus-sweep prior art. Suite green: 22 files, 1299 tests.

## 2026-11-02, Reroute the migrate branch through the tool, with the branch choreography (reroute-migrate-branch)

The migrate branch of `/skill:setup-workflow` now opens its phase and calls the disclosed `tw_migrate` tool, never a shell command, with the six-step branch choreography explicit: record the integration branch, create the migration branch from it, run the tool and the test suite and the commit there, fast-forward the integration branch (explicit user approval first outside `main`/`master`), delete the migration branch, and close the phase at the end. The dry-run prose became the tool parameter. The skill's docs page and both upgrade resources name the tool as the executor; the onboard and no-op branches are byte-identical (pinned by a green-on-arrival regression test). Structure tests were rewritten around the new executor while keeping the safety-theme pins. Suite green: 22 files, 1300 tests.

## 2026-11-02, Add tw_migrate to the registered surface (tw-migrate-tool)

The migration executor moved into the registered tool surface: `tw_migrate` is disclosed by the `setup-workflow` phase opener (withdrawn on close, absent from the idle default set) and runs the untouched `migrate()` core in-process over the production filesystem port, never spawning a Node child, so the installed-copy type-stripping refusal cannot recur. The CLI's report rendering moved verbatim into a shared module the tool imports (the still-shipped wrapper imports it transitionally until `remove-migration-cli` deletes it). The glossary's Migration entry now names `tw_migrate` as the executor instead of saying "not a tool in the registered surface". Nine new tests pin disclosure and the executor seam through the public tool factory over fixture trees, with golden report literals captured from the CLI before the redirect plus a spawn guard; four registered-surface test tables and one `tw_request_tool` refusal scenario were re-scenariod for the larger toolset. Suite green: 22 files, 1295 tests.

## 2026-11-02, Reference coverage tests (reference-coverage-suite)

Made the workflow-failure reference contract load-bearing: five mechanical coverage tests in the existing structural suite assert the canonical sentence verbatim on every promoted SKILL.md (with workflow-failure the sole, explicitly asserted exemption) and every agents/ profile, plus existence and dual referencing of the WORKFLOW-INTERNALS.md resource. The covered set derives from the package manifest and directory scans, so future skills and profiles are auto-covered; failures name the offending file. Suite now 1309 passed, 0 failed; the effort's docs-complete success state is fully wired.

## 2026-11-02, Thread the reference sentence through skills and agent profiles (thread-reference-everywhere)

Threaded the canonical workflow-failure reference sentence verbatim through all 40 promoted surfaces: 29 SKILL.md files across both buckets (excluding the two design exclusions) and all 11 agents/ subagent profiles. Placement follows one rule, directly after the operator-communication preamble or in the first prose slot of the body, with exactly two added lines per file and zero other edits. Every skill and chain worker an agent loads now names the same escalation route when the workflow misbehaves, ahead of the mechanical coverage suite that makes it load-bearing.

## 2026-11-02, Write the workflow internals reference (workflow-internals-reference)

Shipped WORKFLOW-INTERNALS.md under task-workflow-overview: the agent-facing internals reference carrying the big picture, the ASCII artifact tree, mermaid flow charts for the main flow and the phase-gate state machine, the tw_* tools by disclosure scope, the refusal shapes and their legal routes, and the escalation ladder in brief. The overview SKILL.md now links the resource, carries the router row for /skill:workflow-failure, and holds the canonical reference sentence. The previously designed-red router test is green again; the full suite stands at 1304 passed, 0 failed.

## 2026-11-02, Create the workflow-failure skill (create-workflow-failure-skill)

Created the promoted, model-invoked engineering skill `workflow-failure`, the single owner of the workflow escalation ladder: act on a refusal's own reason and legal_next, reorient from the internals reference or route to task-workflow-doctor, record the snag with tw_feedback, then stop and escalate with the five-part completion report that ends the run. Hand-editing the tree, skipping a gate, and invented workarounds are forbidden at every rung. Shipped with full convention sync (package skill list, READMEs, four-section docs page, CONTEXT.md glossary, migration target, changeset) and structural tests. The agent-facing fallback for stuck runs now exists; the escalation ladders it documents land in the remaining tickets of the effort.

## 2026-11-01, Validate advisory review disposition targets (advisory-disposition-target-check)

`tw_write_review` now validates every disposition target in both review passes. The finalize pass already refused a `ticket` disposition naming no ticket in the effort and a `follow-up` naming no live effort stamped `origin_effort`; the advisory pass, where the finalize triage records its dispositions of the end-of-effort findings, did not. A typo'd or invented slug therefore recorded "ticketed to X" for a ticket that never existed, and because `tw_archive_effort` deliberately skips `pass: end-of-effort` artifacts, the effort still archived with a dangling pointer and the finding was silently stranded.

The check is now one `validateReviewTargets` helper called from both branches, so the two passes cannot drift apart again. The existing finalize refusals keep their message, and `tests/lifecycle-hardening.test.ts` gains a case for the advisory pass. Both typechecks and `npx vitest run` were green after the landing.

## 2026-11-01, Give the effort close a living-architecture reconcile (finalize-architecture-reconcile)

The effort close now owns the living architecture document. `finalize-effort` discloses `tw_write_architecture` and its SKILL gains a "Reconcile the living architecture first" step, which reads the deviation reports, the ticket notes, and the diff and records the corrected document before the holistic review; the docs page states the same contract. The gap it closes: every end-of-effort reconcile runs inside a ticket chain, so nothing reconciled a landing made after the last ticket, and this effort's own five post-landing fix commits left `arch-spec.md` describing behaviour the tooling no longer had.

The reconcile stays read-only toward code, and the two informational triage rules are unchanged. On a schema-4 tree the v5 writer refuses the legacy `arch-spec.md` (it refuses the legacy shape rather than creating a second architecture document beside it), so the SKILL and the docs page say that a schema-4 effort records the stale document as a gap until the repo migrates; this tree took that path and the outcome is recorded in the ticket note.

`tests/opener-gate.test.ts` pins the registry entry. Both typechecks and `npx vitest run` were green after the landing.

## 2026-10-31, Reconcile the end-of-effort review findings against the shipped v5 (end-of-effort-reconciliation)
The effort's whole-effort review left twenty findings no ticket owned; six were fixed at `8e1080c` and this ticket closes the rest. The write lockdown now covers the workflow's own writes instead of contradicting them: `isTaskTreePath` exempts `**/.work/**` and `**/deviation-reports/**` (scratch and evidence beside an artifact, neither of them an artifact type) with path traversal still refused, `lockdownReason` names both exemptions and the named writer a refused write should reroute to, and `tw_write_ticket_note` becomes the only writer of a ticket doc's `## Implementation notes`. Ticket concurrency is documented as what it is: one ticket at a time in level order, levels as strict barriers, because no worktree isolation exists and two chains in one tree would race on `git switch`, with worktree isolation recorded as the next effort's seed. The overview's read-only table routes each row to the phase that declares the tool, `tw_show` is disclosed to `wayfinder` and stays in `skill-creator` with its signature rotated to `skill_validate`, and an invariant fails if a phase carries `tw_state_set` without `tw_state`. The retired bug substrate leaves live instructions: the bug-closure step and both resource copies are gone, `code-review` reads a `docs/bugs/` path as an archive only, and `setup-workflow` stops scaffolding it. Three unsupported claims are amended in the spec and the arch spec (the `ready_for_spec` auto-clear now names the writers that exist, the one-owner rule names wayfinder's planning half and `tw_split_ticket`'s supersede, and the report templates name the nine run-ending skills), plus the stale claim that `docs-resync` was the final ticket. Both duplicated writers collapse into `writeEffortRootArtifact` and `writeTasksIndex`, which fixes the index sort drift, and the triplicated close-out becomes one sequence the two resources point at. The doctor narrows to a missing `CONTEXT.md` and a missing `docs/tasks/` and drops the five resources that no longer have a scope. `tsconfig.test.json` and a `typecheck:tests` script join the CI protocol, exposing and fixing 36 test-stub type errors the old single-config gate never saw; the em-dash guard covers the corpus with the historical-record exemptions its comment had promised; `.changeset/` holds one major entry for v5 instead of four describing the retired `implement-task`; `docs/workflow-flows.md`, the stale handoff, and "decision task" are gone. An isolated probe with this package as the only loaded package then found a blocker the suite could not: `tw_open`'s TypeBox union serialized to a bare `anyOf` with no top-level `type`, which DeepSeek and OpenAI reject, and since `tw_open` is declared in every state that failed each request rather than one call; `buildOpenParameters` now declares `type: "object"` beside the union, and two pins require every registered tool's schema to be object-shaped at the top level and `tw_open` to keep its per-skill `anyOf`. One correction landed after the merge: an agent's `tools:` allowlist does not load the extension that registers a tool, so the landing worker composes the note and the phase writes it through the named tool, and a policy invariant forbids any agent from naming a `tw_*` tool, which keeps every `docs/tasks/**` write independent of which packages a child session happens to load. 1182 tests green, both typechecks clean.

## 2026-10-31, Documentation re-sync against the implemented v5 (docs-resync)
The effort's final ticket audits the shipped prose against the shipped v5 and fixes what drifted. `CONTEXT.md` is rebuilt from the v4 language (`slice`, `maps/`, `triage`, `docs/bugs/` as a live substrate, `schema_version: 4`) into 29 glossary entries with `_Avoid_` lines, a rebuilt `## Relationships`, and a `## Flagged ambiguities` section, covering the effort and its front door, the two graph kinds and their kind-scoped `blocked_by`, the frontier and dependency levels per kind, the specification, the living architecture document, the review artifact and its dispositions, `origin_effort` as provenance on the child, the archive, the state pointers, and the invocation model. The top-level `README.md` loses its pre-v5 claims ("3 agents instead of 7", "6 skills instead of 10", "Legacy slice resolution preserved") for a section describing what v5 enforces, its install block stops advertising the retired bug substrate, and its workflow section tells the intake to finalize-effort arc with setup-workflow once per repo. Both bucket READMEs are corrected: `setup-workflow` moves to user-invoked where it belongs, the `report-bug` link goes (the skill is deprecated and not promoted), the missing model-invoked engineering and productivity skills appear, and the `adopt-mp-skills-way` note is removed. Ten tests pin the result and every one derives its truth rather than restating it: the README inventories from `package.json` `pi.skills` plus each `SKILL.md`'s `disable-model-invocation`, `pi.skills` from `docs/migration-target.yaml`'s `promoted_skills`, and `CONTEXT.md` from its own `**Term**:` entries plus a retired-vocabulary blocklist that exempts the `Migration` entry. The deviation report raised four items, all resolved here: the "names every user-reachable skill" criterion is answered for the full promoted set rather than user-invoked only, so the overview router gains `/skill:tdd`, `/skill:code-review`, and `/skill:skill-creator` and its "Vocabulary underneath" section becomes "References underneath"; `skills/deprecated/README.md` stops retiring `report-bug` in favor of the retired `triage` and names `intake`; `docs/agents/README.md` drops the `triage-labels.md` bullet, a config surface with no producer; and `docs/repo-gating.md` drops a stale `pi 0.80.10` version pin. Three sites are deferred with the report's agreement: `docs/workflow-flows.md` as a whole-document v4 rewrite, "decision task" in the overview pinned by a landed v4 test, and the `docs/bugs/` instructions inside `implement-ticket` and `code-review` as behavioral prose. 1145 tests green, typecheck clean.

## 2026-10-31, finalize-effort runs the holistic review, triages findings, and archives (finalize-effort-skill)
`finalize-effort` lands as the model-invoked effort close: one holistic, read-only review of the whole effort, a triage of every finding into an implementation ticket, an accepted follow-up effort, or an explicit informational acceptance, and the archive through the named move. The review writer was deliberately absent from the landed transition tools, so this ticket lands `tw_write_review`, the only writer of `docs/tasks/<effort>/review.md`: it writes `type: review` and is the producer that sets the `dispositioned` flag the landed archive gate already reads, turning it true only when every finding in its `findings` list carries a disposition, so a refused archive still has the triage tools declared and the triage can complete inside the open phase. The cross-effort move is a mode of the same writer rather than a second owner: `follow_up` writes the findings body into the accepted child's `review.md`, one copy and not two, and rewrites the origin's artifact as the disposition record naming the follow-up slug with the flag set, so the origin releases for archive and the trail reads in both directions. The additive `origin_effort` link had no writer either, since the `docs/tasks/` lockdown refuses the built-in write and edit, so `tw_create_effort` gained it as an optional argument validated against a live effort and omitted by default; it stays a map field on the child, so it never enters the frontier or `blocked_by` semantics. `tw_write_review` joins the `finalize-effort` toolset and `tw_archive_effort` is listed first, because `signatureToolOf` returns the first skill-private tool and the derived signature had been `tw_finalizable` while the registry comment claimed the archive move; a test now pins the derived value. The skill ships with `resources/report.md` in the shared five-part shape, a `docs/engineering/finalize-effort.md` page with the four required sections, and its registration in `pi.skills` and both bucket READMEs. The top-level `README.md` had no skill inventory at all, so the promoted-set list, grouped by invocation model and linked to each `SKILL.md`, was created here for this skill to be referenced as the repo mandate requires; `docs-resync` audits it. 1135 tests green, typecheck clean.

## 2026-10-30, task-workflow-overview and task-workflow-doctor re-scoped (overview-doctor-rescope)
The overview is rescoped to the v5 arc: a `tw_next` fast track for the live answer, then a one-paragraph short version, then the main flow, then the linked `PHASE-BOUNDARIES.md` deep layer, so a reader can stop at any depth; the flow now runs intake, wayfinder, to-spec, to-tickets, implement-ticket, finalize-effort, with setup-workflow once per repo, and all seven phase skills appear as invocations. The doctor narrows to what the tools cannot self-diagnose: a legacy or unversioned tree, missing scaffolding, a failed migration, and routing when an opener refuses. Two resources are added for scopes that had no home (`failed-migration.md`, `opener-refusal.md`), `okf-conformance-failure.md` and `missing-tasks-tree.md` are repointed from the v4 to the schema-5 story, and `missing-bugs-dirs.md` is removed because `docs/bugs/` is an archive now with no live failure mode. The deviation report found the rescope reading "every user-reachable skill" as the seven phase skills and silently dropping the `/skill:eval-review` and `/skill:skill-review` on-ramps; both are restored with a test pinning them, and the doctor's `opener-refusal.md` loses an "undispositioned findings on archive" row that is a thrown error from `tw_archive_effort`, not an opener refusal. `/skill:handoff` stays in the deep layer. 1104 tests green, typecheck clean.

## 2026-10-30, implement-ticket owns the ticket phase and the inline close-out (implement-ticket-skill)
`implement-ticket` becomes the model-invoked owner of the implementation phase, replacing the ticket half of `implement-task` and all of `finalize-task`; both retired skills move to `skills/deprecated/` with their replacements named and leave `pi.skills`, the bucket README, and the docs page tree. It reads the architecture document rather than drafting one, so a missing or unstable document is an opener refusal, and it owns the ticket frontier, the dependency-level loop with concurrency inside a level and strict barriers across levels, the per-ticket chain dispatch, the failure toolbelt, and the end-of-effort pass. The per-ticket close-out runs inline in the same autonomous run: CI gate, knowledge harvest, changelog through `tw_write_changelog`, `tw_mark_done`, `tw_finalizable`, and merge, which keeps this phase the only thing that sets a ticket's `workflow_state: done`. The ticket resources and `ticket-chain.js`/`end-of-effort.js` move under `implement-ticket/` with the chain return shapes unchanged. Two defects the deviation report raised were fixed before landing: the close-out hardcoded `main` in the CI gate, the final merge, and the push, and now names `<effort-branch>`, the branch the previous ticket landed on, across `SKILL.md`, both `autonomous.md` resources, and `report.md`; and the async-dispatch callout no longer claims tickets within a level run sequentially, which contradicted the level loop and the ticket's third criterion. Criteria 4 to 8 were already satisfied by the first commit, so the continuation verified them and added four acceptance pins for the model-invoked registration, the script location, and the retirement surface. 1095 tests green, typecheck clean.

## 2026-10-30, to-spec drops the seam interview and gates on ready_for_spec (to-spec-rescope)
`to-spec` no longer runs a seam interview: the `ready_for_spec` gate in the opener, landed upstream by `opener-gate-and-toolsets`, refuses the open with a pointer back to Wayfinder while the flag is false, and the prose was rescoped to match, so no human-facing surface still asks for a seam conversation. The ticket's surface was the `SKILL.md` rewrite, the `tw_write_spec` writer contract, and the full section set, and `docs/engineering/to-spec.md` was re-synced in the same commit per the docs-page mandate, since the page's rescope is a consequence of the same criterion. Eight tests in `tests/skills.test.ts` pin the surface. 1099 tests green, typecheck clean.

## 2026-10-30, intake, the single front door (intake-skill)
`intake` lands as the user-invoked single front door for a new effort, replacing `triage`, because starting an effort is a deliberate human act and it is where the raw request and the stories enter. Two creation tools landed with it, which the carried constraint assigned to this ticket to keep one private signature tool per registry entry: `tw_create_effort` writes the map through the frontmatter seam, seeds empty `## Non-goals` and `## Non-negotiable facts` placeholders, registers the effort in the root index's `## Live` list (sorted, creating `docs/tasks/index.md` when the tree has none), and refuses an unsafe slug, an existing live effort, and a stray directory under `docs/tasks/` that holds no map. The landing also folded in main's run-watchdog changeset. 1091 tests green, typecheck clean.

## 2026-10-30, skill-creator bundles its scripts as a disclosed nested toolset (skill-creator-nested-toolset)
The three bundled `skill-creator` scripts become registered tools: `skill_validate`, `skill_scaffold`, and `skill_discover` are added in `createTools()`, each running its bundled `.mjs` directly through `spawnSync` with no shell and the session directory as cwd, and a nonzero exit fails with the script's own message. They are registered gated (`exposure: "direct"`, `defaultActive: false`), so they are declared only while the skill is open, and the disclosure registry entry for `skill-creator` now nests them beside `tw_show`. Eight new tool-seam tests in `tests/skill-creator-scripts.test.ts` pin the seam, and the 22 CLI-seam tests prove the bundled scripts still work from their bundled location. 1060 tests green, typecheck clean.

## 2026-10-30, Per-skill report resources and the shared completion-report shape (skill-report-resources)
Nine per-skill report resources land under `skills/engineering/{wayfinder,to-spec,to-tickets,implement-task,finalize-task,triage,setup-workflow,task-workflow-overview,task-workflow-doctor}/resources/report.md`, each carrying the fixed five-part order (what is now true, what needs the human, what to run next, what is broken or blocked, one pointer to the detail) as its only sections, tuned per skill, with the failure and escalation variant stated in each intro and the never-inline plus simplified-technical-English rules at the end. A `## Report` pointer section in each of the nine `SKILL.md` files keeps the shape out of the skill bodies, so no `SKILL.md` restates it inline.

## 2026-10-30, Every grilling session delegates to the grilling skill (grilling-delegation-fix)
Every grilling session now delegates to the `grilling` skill, which is its only home; the round-based frontier method is named in the grilling section of both the arch spec and `spec.md`, and the router correction is recorded in the arch spec's per-ticket contract (entry 12) and in `spec.md`'s decision. The spec-side re-sync of the archival architecture content, already migrated to `arch-spec.md` by `to-tickets-architecture`, is recorded in the implementation notes so the `docs-resync` pass does not repeat it.

## 2026-10-30, to-tickets produces the architecture document and the ticket graph (to-tickets-architecture)
`to-tickets` produces the architecture document through `tw_write_architecture`, a named stable writer with a `publish: true` parameter mirroring `tw_write_spec`, because the landed implementation gate refuses a non-stable architecture document. The writer carries an additive refusal family beyond the ticket's letter, each test-pinned: no spec present, a legacy effort-root `arch-spec.md` accepted as input only and never written to, and a duplicate architecture document elsewhere refused so an effort keeps exactly one living architecture document. The private signature tool rotated to `tw_write_architecture`, and `tw_map_finalizable` stays in the `to-tickets` toolset because removing it would leave a registered tool disclosed by no phase toolset and fail the disclosure invariant. It also produces the v5 ticket graph. Bug-only handling stays prose-level in the skill rather than tool-enforced.

## 2026-10-30, Wayfinder absorbs planning, bounded passes, and the reconcile (wayfinder-reconcile-and-passes)
`wayfinder` absorbs the planning phase and becomes user-invoked: it runs a bounded pass (one `tw_frontier` snapshot, the non-grilling ready tasks, at most one grilling, release, never the next frontier), serializes per kind so two grillings never run at once while research and prototype may run concurrently, writes back per task through `tw_write_section` before `tw_mark_done`, and reconciles on an empty ready frontier with the ready flag set only through `tw_finalize_map`. The map body template moves to schema 5. The four planning resources consolidate under `wayfinder/resources/`, the duplicate `implement-task/resources/` planning files are deleted, the `implement-task/SKILL.md` router and `research/SKILL.md` are repointed, and `grilling.md` keeps the task document while delegating every session to the `grilling` skill. One divergence is recorded: the prose says "the ready flag" rather than the literal `ready_for_spec` token, because the landed opener guard refuses that token in phase-skill prose. 970 tests green, typecheck clean.

## 2026-10-30, Opener-as-gate preconditions and the per-skill toolset registry (opener-gate-and-toolsets)
The registry in `src/disclosure.ts` becomes the single table: skill to toolset, skill to gate kind (`none`, `effort`, `spec-ready`, `implementation`), plus the symmetric conflicts table. Gate evaluation lives only in `phaseGate` in `src/pi.ts`, computed from the real tree through `scanMemo` and the `art.ts`/`graph.ts` seams, so no gate prose remains in the skills. All seven listed refusals return `opened: false` with a reason and a `legal_next`, leaving the toolset closed, and duplicate and conflict refusals carry `legal_next` too, while a legal open activates the phase toolset and returns `details.opened === true`. `to-spec` opens only on `ready_for_spec: true` and otherwise points back to Wayfinder; `implement-ticket` refuses a missing or unstable architecture document. 953 tests green, typecheck clean.

## 2026-10-30, Schema-5 migration target and the upgrade-4-to-5 resource (migration-target-and-upgrade-resource)
The migration target now stamps `schema_version: 5` with no schema-3 claims left, and `setup-workflow` gains `upgrade-4-to-5.md`, a resource following the `upgrade-3-to-4.md` shape and covering the architecture rename, the map body rename, and the `ready_for_spec` and `origin_effort` additions. Six files touched with +446/-167, including the `setup-workflow` skill branch, its docs page, and the script and skills tests. 925 tests green after the merge, typecheck clean.

## 2026-10-30, Implementation transition tools, escapes, changelog, and archive (implementation-transition-tools)
The eight v5 writers land in `src/pi.ts`, one per named transition: `tw_write_spec`, `tw_add_ticket`, `tw_split_ticket`, the ticket half of `tw_mark_done`, `tw_write_changelog`, `tw_mark_blocked`, `tw_record_out_of_scope`, and `tw_archive_effort`, with `tw_resolve_uncertainty` and `tw_state_set` untouched. The write guard now also pins `docs/tasks/CHANGELOG.md`, so the changelog writer is provably its only writer. Fifty new contract tests across eight describes pin the writers one per writer, and the unnamed tools follow the `tw_<verb>_<object>` family. 915 tests green, typecheck clean.

## 2026-10-30, Planning transition tools and the ready_for_spec checking tool (planning-transition-tools)
`tw_set` leaves the registered surface and three planning writers replace it: `tw_write_section`, `tw_finalize_map`, and the planning half of `tw_mark_done`, which carries the write-back precondition and the `ready_for_spec` auto-clear. The section writer accepts any named `##` section so wayfinder write-backs work, the write-back precondition is a slug-token reference in the map body, and planning done-marking also clears `ready_for_spec`; all three are recorded as divergences in the ticket's deviation report. 866 tests green across 17 files, typecheck clean.

## 2026-10-30, Migration v4 to v5, one idempotent hop (migrate-v4-to-v5)
The migration's one hop now targets `schema_version: 5`: `rebuildState` stamps 5, `MigrateReport.to` reports 5, the `arch-spec.md` to `architecture.md` rename covers type and filename in both the live and archived layouts (effort root for the single-document case, an in-place leaf rename when an effort carries several architecture documents so nothing collapses), the map body renames `## Out of scope` to `## Non-goals` and appends a `## Non-negotiable facts` placeholder when missing, and the CLI reports a schema-5 no-op. The reshape is a branch in the one existing engine, reusing the `reorganize` pass, `TreePort` staging, the undo journal, and the YAML-verify-before-lands rule, so idempotence and failure atomicity carry over rather than being re-promised. The tests pinning the v4 stamp moved to schema 5 as the ticket specified, and `detectVintage` needed no new branch because the stamp read already returns 5 for a schema-5 tree.

## 2026-10-30, Progressive disclosure core, the three-way flip, and nested opens (disclosure-open-close-core)
Progressive disclosure lands as a pure module, `src/disclosure.ts`: the skill registry with a symmetric `conflicts` table (adding a skill is a table entry, and the check is order-independent), a discriminated-union parameter builder, `validateOpenArgs` as the runtime backstop for a provider that flattens the union, and `openSkillsIn`, which derives the open set from the active tool set through per-skill private signature tools so the declared set and the open state cannot disagree and transcript persistence is inherited. `src/pi.ts` gains the three structured tools: `tw_open` refuses exactly a duplicate or a conflicting skill and discloses the skill's toolset plus `tw_close`; `tw_close` names its skill and removes only the tools no remaining open skill still needs, dropping itself when the last skill closes; `tw_next` is always declared, never errors, and never suggests closing. Registration is the bypass-free combination (every workflow tool `exposure: "direct"`, `defaultActive: false`, only the dispatcher pair idle), re-asserted from the transcript on resume and fork. Re-verified after a prior attempt hit its script timeout mid-implementation with the suite already green.

## 2026-10-30, Write lockdown on docs/tasks and the dropped bash scan (write-lockdown-guard)
A write lockdown now blocks the built-in `write` and `edit` tools on any path under `docs/tasks/**`: `guardTaskTreeWrites` and `isTaskTreePath` in `src/pi.ts` register a `tool_call` handler inside the personal-repo branch, covering relative, absolute, and `..`-traversal paths and passing everything else through. It is a hook, so it is independent of the active tool set and holds in every phase; `docs/bugs/**` stays writable and the `docs/tasks-archive` lookalike is not caught. No bash command-string scan exists, and the residual risk that a shell command can still mutate the tree is documented in a new section of `docs/repo-gating.md` rather than papered over. `tests/gate-factory.test.ts` grew the blocked and allowed matrices plus a toolset-independence test and bash passthrough. 26/26 ticket tests, 815 full suite, typecheck clean.

## 2026-10-30, Schema-5 artifact model, readers, and map sections (schema5-artifact-model)
The schema-5 additive model delta lands in `src/core/art.ts`: `architecture` and `review` types with `architecture.md` and `review.md` filenames at the effort root, `ready_for_spec` as a strict boolean that reads false when absent, an `origin_effort` map field, and the `MAP_SECTION_NON_GOALS` / `MAP_SECTION_NON_NEGOTIABLE_FACTS` constants with a `readMapSection` reader that aliases `## Out of scope` to non-goals. `src/core/graph.ts` needed no code change, because the two graph behaviors the ticket names (the spec-plus-zero-tickets refusal and no missing-architecture anomaly for bug-only efforts) are already-guaranteed invariants, pinned by new tests in `tests/graph.test.ts` instead of new logic. `ready_for_spec` awareness in frontier and finalizability is deliberately left to `planning-transition-tools` and `to-spec-rescope`, since requiring the flag in `effortFinalizable` would break every v4 map before the migration runs. 809 tests green across 15 files.

## 2026-10-30, Full dependency update pass, including pi-coding-agent 1.0.0 (bump-dependencies)
The full dependency update pass lands the load-bearing `@earendil-works/pi-coding-agent` at 1.0.3 with the peer range kept open at `*`. The 1.0.x bump hoisted `pi-ai` to the top of `node_modules` and killed the harness's old nested `dist` import, so `tests/integration/harness.ts` imports `@earendil-works/pi-ai/compat` and `@earendil-works/pi-ai` directly and the dependency is declared rather than phantom. `@types/node` stays pinned to `^24.19.1` on purpose, runtime-matched to `devenv.nix`'s `nodejs_24` and the actual v24.21.0 runtime rather than npm-latest 26.x, which would describe a runtime this repo does not run. Major jumps beyond the pi bump (`@changesets/cli` ^3.0.3, `typescript` ^7.0.2, `vitest` ^5.0.3, `pi-subagents` 0.76.0) ride on the green suite plus typecheck as the compatibility proof; 785 tests across 15 files, typecheck clean, `npm ci --dry-run` and `npm ls` clean.

## 2026-10-01, Fix the schema 3 to 4 migration collapsing map-subtree tickets onto tickets/null/ (migrate-null-slug-ticket-collapse)
The live and archived `maps/<map>/(tickets|tasks)/<slug>/` branches of `vintageLocation` returned a null slug, `v4Home` interpolated it into the destination template (JS `${null}` becomes the literal text `null`), and the plan's writes Map silently overwrote earlier writes at the same destination, so every ticket of a live map collapsed onto one `tickets/null/ticket.md` file; a downstream repo lost 11 of 12 tickets and recovered them from git. Fixed in three layers: the map-subtree branches derive the slug from the directory after the container (mirroring the archive branch), `v4Home` reports a `no-slug` needs-human item and leaves the artifact in place instead of interpolating, and every staging site claims its destination first so a second source becomes a `destination-collision` needs-human item (first claim stands, later sources left in place) rather than a silent overwrite. Aux files follow their ticket into its directory again. Red-first regressions in `tests/migrate.test.ts` cover the two-ticket fixture, aux anchoring, the archived-map subtree, the slugless ticket, the deliberate two-source collision, and re-run idempotence; full suite 740/740, typecheck clean.

## 2026-10-01, Eval-stack research and the hermetic isolation spike (pi-harness-evals)
Closed the eval-planning effort whose deliverable was the decision-complete plan for the eval-creator build. eval-stack-research captured the verified Inspect/pi API facts (task anatomy, custom scorers running commands and reading files, model_graded, headless modes, resource-narrowing flags, custom providers via models.json) into a durable findings file; pi-headless-isolation-spike proved hermetic headless pi runs (temp agent dir seeded with only auth/models/a packages-stripped settings, full disable flags, explicit re-adding via --skill and -e, a canary extension proving the loaded set, planted leaks detected) and committed the runner recipe in its findings, which the v4 overhaul's eval-review skill distilled into its isolation checklist. The map's decision set (the full headless session as eval subject, own-auth + local runner, user-invoked eval-creator, suite location and override rules) is synthesized into the live build-eval-creator-skill spec, which stays live as the handoff for the future build; the eval-review companion skill itself shipped earlier. Map and both tasks archived, spec given conformant frontmatter so the scan tools see it.

## 2026-10-01, Backfill human-facing docs pages for promoted skills (backfill-skill-docs-pages)
Created the 27 missing human-facing docs pages for the promoted skills (29 total with the verified `eval-review` and `handoff` pages), each carrying the four sections (`What it does`, `When to reach for it`, `Common questions`, `It's working if`) and v4-true content for the seven overhaul-changed flow skills plus setup-workflow, code-review, and tdd. Five structure-test seams in `tests/skills.test.ts` pin page presence (derived from `package.json` `pi.skills`, never a hardcoded list), section order, no pages for non-promoted buckets, surviving tools only, and the v4 effort path. The advisory two-axis review drove one coherence pass: the implement-task page's chain wording fixed (slice-verifier and deviation-reporter run in parallel behind an ok-gate), the tdd page gained the standards direct reads, and a stale session.test.ts count in docs/testing.md corrected; a major changeset now covers the overhaul's package surface changes. 1 slice, 733 tests green, typecheck clean.

## 2026-09-29, Execution-side skills to v4 (overhaul-execution-skills)
Rewrote the execution side for the v4 tree: implement-task routes on `subtype` from frontmatter (type fallback, feature default), hard-refuses autonomous dispatch for `mode: human` tickets handing back the re-invocation, and runs per-ticket chains over the effort frontier (effort-root frontmattered arch spec, size-keyed workflow budgets defaulting m, splits registered as sub-tickets that supersede the original via deprecated plus done). finalize-task now owns the `workflow_state: done` marking (set tool, then `tw_finalizable` verification), clears the pointers, does no per-ticket move, and when the effort finalizes archives it as a unit with deprecated marking and root-index regeneration; the impeccable-note check and every ui-noter dispatch are gone. Standards are read directly (AGENTS.md, CONTEXT.md, docs/standards.md, docs/testing.md) with `get_guidelines` and `ui-noter` gone from every skill and agent, so overhaul-dead-surface stays a pure deletion. The whole-effort review drove one coherence pass: both pipelines' chain pseudocode rebased onto the real workflowScript API (keyed awaited `runs.run`, `outputReference` pointers), finalize's effort self-merge removed, and the stale one-liners (bucket README, router) re-synced. 1 slice, 767 tests green, typecheck clean.

## 2026-09-29, Planning-side skills to v4 (overhaul-planning-skills)
Rewrote the five planning-side skills for the v4 tree so producers write conformant artifacts by construction: wayfinder maps and decision tasks (v4 frontmatter, no kind/slug/map/tasks fields, state pointers set on create and resume, the root index regenerated on map creation, the four planning resources re-templated and feature/bug planning deleted in favor of `/skill:to-tickets`), to-spec writing a frontmattered effort-root `spec.md` (draft, stable on approval), to-tickets writing v4 `ticket.md` files with no `slices:` field and an honest by-hand contract (the directory is the registration), the doctor's new OKF conformance symptom with detection and per-producer routing, and the router telling the v4 story. The `tw_list` v4 rework (a gap no ticket owned, folded in by user decision) rebuilt the tool on the scan layer with `effort`/`workflow_state` filters and `effortGroupOf` exported from the graph module. A template-conformance seam runs every prose frontmatter template through the repo's own parse/conformance engine, so producer prose cannot drift from the engine's rules. The docs-page deferral is tracked as `backfill-skill-docs-pages` on the map. 1 slice, 716 tests green, typecheck clean, whole-task review OK with notes (the one P1 em-dash and test smells fixed in the landing).

## 2026-09-18, Rename the tool family to the tw_ prefix (overhaul-tw-rename)
Renamed all 17 registered tool identifiers from the `task_` prefix to `tw_` in one mechanical pass: `src/pi.ts` registrations and label derivation, the seven skills that name tools, the four test files, and every living doc (`README.md`, `CONTEXT.md`, `docs/testing.md`, `docs/migration-target.yaml`, `rewrite-plan.md`, the live `docs/tasks/` tree). The soon-to-die tools renamed with the family so `overhaul-dead-surface` stays a pure no-references-remain deletion. A new corpus assertion in `tests/skills.test.ts` walks the package and fails on any old-prefix reference outside an explicit historical-record exemption set, guarding the wildcard form too, which makes the acceptance grep non-regressable. Two sweep defects found at verification (the arch-spec's own rename table and dated changelog entries eaten by the sweep) were fixed by restoring the records and defining the exemption class up front. 1 slice, 667 tests green, typecheck clean, prefix-only diff on every touched line.

## 2026-09-18, Scan-based graph tools and an honest schema reference (overhaul-graph-tools)
Rebuilt the graph tools on directory scans of each artifact's own frontmatter: `src/core/graph.ts` computes frontiers, per-kind dependency levels (task chains and ticket chains independently), and finalizability from the new `EffortGraph`, with the spec-plus-zero-tickets rule killing the false-finalizable class and every anomaly class (orphan, missing `blocked_by` target, invalid status pair, deprecated-as-done) reported instead of silently dropped. `task_finalizable` is now status-based (`workflow_state: done`, with a v3 fallback to legacy `status: done` so the unmigrated live tree keeps finalizing), and the `task_context` schema reference was rewritten in full for v4: the two-phase flow including ticket generation, every artifact type with its fields, the conformance rules, `mode` and `size`, no slice block, no killed fields. The scan-based path also retires the archived-done-child frontier bug: children resolved from disk, never from the map array, so archived done children keep their dependents unblocked. A whole-task review drove one coherence pass: schema-invalid fixture pairs replaced, the deprecated set now reported by every graph tool (not only the frontier), and the task/arch-spec records re-synced with the landed code. 1 slice, 664 tests green, typecheck clean.

## 2026-09-17, One v4 migration from any vintage, plus setup-workflow v4 (overhaul-v4-migration)
Added the single migration that takes a repo's `docs/tasks/` tree from any vintage (fresh, unversioned, v1 nested state, v2, v3, flat, maps-subtree, archived) to the v4 effort-grouped OKF bundle. It is a tested unit (`src/core/migrate.ts`) that imports the real v4 model rather than re-encoding the layout tables, with every filesystem operation behind a `TreePort` so failure injection and in-memory fixtures are possible; `setup-workflow` invokes it through a CLI shim and now keys its fresh/migrate/no-op detection on `schema_version: 4`. The non-negotiables are real, not promised: every staged rewrite is YAML-verified before a byte lands, `commit()` snapshots every touched path into an undo journal and restores it on any failure (files and directories), a second run is a no-op, and an interrupted run resumes. Two whole-task reviews drove two coherence passes that fixed defects the chain's own tests missed: corruption safety was proven only for the in-memory test double while the production port had no undo at all (reproduced with a real EACCES failure on a fixture, never on live data), idempotence broke whenever the tree held a vendored clone, one source could be staged to two destinations so the vendored relocation silently no-opped, and the vendored rule was name-based and could relocate a user's own notes. 1 slice, 616 tests green.

## 2026-09-17, v4 artifact model: dual-shape frontmatter parsing and resolution (overhaul-artifact-model)
Added the version 4 artifact model and a scan-based resolver that reads both tree shapes. `Artifact` now carries the OKF `type`, the workflow `subtype`, `status` with its companion `workflow_state`, `mode`, `size`, and a `shape` marker; the old `kind` field is gone, and a v3 file's `kind`/`type` map onto `type`/`subtype` so old artifacts keep parsing. `validateCombination` enforces the allowed status pairs (draft only with todo, deprecated only with done, stable with any), and `findAnomalies` surfaces invalid combinations, orphans, and missing `blocked_by` targets as data for the graph tools. The resolver honors the wanted type on every branch, fixing the audited bug where a wanted kind was ignored on the slug branch and a map lookup could return a task; it also resolves spec-only and arch-spec-only effort directories, aux files, and both the live and archived layouts. Two whole-task reviews drove two coherence passes: the orphan check now catches both type/location mismatch directions, effort scoping is shape-aware (v3 by frontmatter `map:`, v4 by effort directory, maps as their own scope so real feature-to-feature edges are not false positives), and the layout tables are unified in one model constant. 1 slice, 537 tests green, live-tree anomaly stream at zero over 118 artifacts.

## 2026-09-17, State module v4: lossless round-trip, real nulls, map and task pointers (overhaul-state-module)
Moved `docs/tasks/state.yaml` to the v4 contract: `WorkflowState` is now `{ map, task, rest }`, where `rest` is the lossless bag of every key the module does not model, so `schema_version`, a legacy `slice` key, and a v1 `active` block survive every read-modify-write verbatim. This kills the demonstrated live bug where `task_state_set` silently deleted the `schema_version` key `setup-workflow` keys its migration detection on. `task_state_set` accepts exactly `map` and `task` (anything else is rejected with an error naming both), `task_state` shows both pointers, nulls serialize as real YAML null instead of the string `"None"`, and the module never stamps `schema_version` (the migration owns the 3-to-4 flip). 1 slice, 471 tests green, typecheck clean.

## 2026-09-03, Largely adopt Matt Pocock's skills repo way (adopt-mp-skills-way)

Reorganized skills into engineering/productivity/misc/in-progress/deprecated buckets with promotion rules; adopted Matt's strict two-phase planning (wayfinder = decisions only -> to-spec -> to-tickets -> implement-task); added 12 skills (prototype, research, resolving-merge-conflicts, wizard, handoff, to-questionnaire, teach, writing-for-agents, triage, grill-me, to-spec, to-tickets); retired report-bug + grilling-with-ui; re-aligned grilling/code-review/tdd/domain-modeling to Matt's current; rewired implement-task with implement-spec graph/concurrency language; scaffolded repo-root AGENTS.md + CONTEXT.md + docs/adr/ + docs/agents/ + docs/tasks/out-of-scope/; integrated changesets into release.sh; no-em-dashes sweep; built the reusable setup-workflow migration skill + upgrade-2-to-3 resource + docs/migration-target.yaml distilled from the proven run. 434 tests green, schema_version 3.

## 2026-09-03, Complete the compare-to-mp-skills map
The initiative is complete: this repo's workflow is now a fusion of mp-skills' breadth/composability and our automation depth/structural enforcement, delivered across 13 tasks. New model-invoked skills shipped: `/tdd` (test-quality reference + companion `tests.md`/`mocking.md`), `/code-review` (two-axis review), `/codebase-design` (architecture mapping), `/domain-modeling` (concept/invariant modeling), `/grilling` (Matt Pocock's canonical design-tree protocol, text + visualizer variants), `/improve-codebase-architecture` (read-only scout + offline HTML report with vendored Tailwind/Mermaid), `/diagnosing-bugs` (6-phase debugging), and `/task-workflow-doctor` (workflow diagnosis). The tdd-worker was narrowed to RED→GREEN with refactor moved to implement-task Step 3; the four sub-agents + telemetry + task-type system + dependency graph were preserved. Deferred by design (open fog, not silently dropped): the remaining utility skills (`wait-what` exists; `to-questionnaire`/`teach`/`wizard`/`resolving-merge-conflicts`/`handoff`), a low-priority `bug_list`/`bug_queue` tool, and auto-generation of human-facing docs. Wayfinder resume confirmed no new work sprang up.

## 2026-09-03, Complete the portable-skill-authoring map
The initiative is complete: a reusable `skill-creator` Agent Skill ships in this `task-workflow` Pi package, authored through a 4-task graph (support-script grilling → bundle-template prototype → build the skill → fold the templates in). `skill-creator` is spec-pure (frontmatter `name`+`description` only), capability-conditional (not brand-conditional), and carries a Node/TS helper-script trio (`validate_skill` with the `compatibility` bug-fix, `scaffold_skill`, `discover_skill`, each with by-hand fallbacks) + 6 one-level-deep references, including per-language support-script files with the verified, copy-pasteable bundle templates (Python `zipapp`, JS/TS esbuild with the `createRequire` namespace-alias banner) and the verified 17-slot default-stack tables (all picks pass at the Python 3.10 / Node 20 LTS floor). Registered in `package.json` (`pi.skills` →17) + `tests/skills.test.ts` + `tests/skill-creator-scripts.test.ts` (22 cases); dogfood + official `skills-ref` v0.1.5 both pass; 602/602 tests green across the two feature tasks.

## 2026-09-03, Fold the bundle templates + verified stack into the support-script references (fold-bundle-templates-into-refs)
Folded the concrete bundle templates + verified 17-slot default-stack tables from the `bundle-script-template` prototype into `skills/skill-creator/references/support-scripts-python.md` (the `zipapp`/stdlib 3-step build sequence + Python stack table) and `support-scripts-js-ts.md` (the esbuild programmatic-API build with the conditional `createRequire` namespace-alias banner + JS/TS stack table + three API gotchas: `diff_match_patch` lowercase class, `tinyexec` `exec`/`x` not `execa`, the createRequire collision + namespace-alias fix). Resolved the stale "template comes later" pointer in the shared `support-scripts.md` to point at the per-language files. The floor stays Python 3.10 / Node 20 LTS (a minimum-compatibility target, not a recommendation); no library re-pick (all 17 pass at the floor). This completes the `portable-skill-authoring` map: the `skill-creator` skill now carries verified, copy-pasteable bundle templates + the verified default stack. 1 slice, 602/602 green.

## 2026-09-03, Build the skill-creator Agent Skill (build-skill-creator-skill)
Added `skill-creator`, a reusable Agent Skill that helps an agent create, review, update, and make-portable other Agent Skills. Spec-pure frontmatter (only `name`+`description`); capability-conditional model (filesystem/bash-exec/network-MCP/harness-extensions) keyed on target-agent capabilities, not brands; 8-phase authoring workflow; produced-skill frontmatter guidance; a Node/TS helper-script trio (`validate_skill`/`scaffold_skill`/`discover_skill`, each with a by-hand fallback) with a bug-fix over sentient-agi's validator (accepts the spec-allowed `compatibility` field); 6 one-level-deep references (live-spec digest, Pi-target, shared + per-language support-script backbone seeded from the `support-script-conventions` grilling Q1–Q7). Registered in `package.json` (`pi.skills` →17) + `tests/skills.test.ts`; 22 vitest cases for the scripts; dogfood + official `skills-ref` v0.1.5 both pass; 602/602 tests green. The concrete bundle templates are deliberately deferred to the `fold-bundle-templates-into-refs` follow-up (blocked on this task). 6 slices, zero deviations across all deviation reports.

## 2026-08-28, Complete the grilling-visualizer map
The initiative is complete: a detached grilling CLI + inlined Svelte SPA renders a live design-tree graph (rounds, 5-word-id nodes, dependency/contradiction/reference edges, summary sidebar, per-round answers), with a hidden temp-dir state file, CLI-enforced 7-state machine, and xdg-open auto-open across 3 platforms. The grilling skill + wayfinder resource drive it end-to-end, and an eval harness confirmed the full 11-command `update` surface (6 bootstrap + 5 discovered: answer, set-deps, accept, reject, stop). 5 slices landed; 566 tests green; typecheck clean.

## 2026-08-28, Grilling visualizer: detached CLI + browser SPA + skill rewire + eval (build-grilling-visualizer)
Built a detached grilling CLI (`skills/grilling/grilling-cli.mjs`) that drives a persistent local HTTP server serving an inlined Svelte 5 SPA, a live graph of the design tree (rows=rounds, 5-word-id nodes, black/red/gray dependency/contradiction/reference edges, upcoming section, summary sidebar, per-round answer inputs), with a hidden random temp-dir state file, the 7-state machine enforced in the CLI, and xdg-open auto-open across 3 platforms. Rewired the grilling SKILL.md + wayfinder resource to drive it end-to-end. An eval harness (3 synthetic scenarios, non-interactive pi, `GRILLING_EVAL=1` eval mode, 2-clean-in-a-row iteration) discovered 5 missing `update` commands (answer, set-deps, accept, reject, stop) beyond the 6 bootstrap, folded into the CLI + skill; all 3 scenarios converge 2-clean-in-a-row, confirming the 11-command surface is complete. A `/impeccable typeset` pass established base type roles on the SPA shell. 5 slices, 566 tests green, typecheck clean.

## 2026-08-27, Fix finalize-task Step 7 set -e tool/binary confusion (finalize-task-set-e-tool-confusion)
`finalize-task` Step 7 mixed Pi tool calls (`task_map_tick`, `task_state_set`) into the same shell block as `git` commands, so an agent running it under `set -e` aborted mid-archive at `task_state_set` (exit 127, command not found) and had to recover manually on every finalize touching `docs/tasks/state.yaml`. Split the tool calls out of the shell block into clearly-labeled Pi-tool steps, and kept the `git` archive/merge sequence in its own `set -e`-safe shell block. Added a regression assertion in `tests/skills.test.ts` that the Step 7 `git merge --no-ff` block no longer contains Pi tool calls; full devenv suite passes 324/324 (pre-existing integration-harness failure excluded).

## 2026-08-26, Build the codebase architecture improvement survey (build-improve-architecture-skill)
Added the read-only architecture scout and `/improve-codebase-architecture` survey with vendored offline HTML reporting, candidate selection, optional grilling, ADR awareness, and Wayfinder handoff. Full devenv test suite passes 339/339.

## 2026-08-26, Build the domain-modeling reference skill (build-domain-modeling-skill)
Added and registered a Pi-native `/domain-modeling` skill covering concepts, relationships, invariants, ownership, terminology, and lifecycle/state modeling. Added structure and cross-reference coverage; the full devenv test suite passes 321/321.

## 2026-08-26, Build the reusable grilling reference skill (build-grilling-skill)
Added and registered a Pi-native `/grilling` skill based on Matt Pocock's canonical design-tree and round/frontier template, adapted for Pi interaction and Wayfinder handoffs. Added protocol structure coverage; the full devenv test suite passes 315/315.

## 2026-08-26, Build the codebase-design reference skill (build-codebase-design-skill)
Added and registered a Pi-native `/codebase-design` skill covering architecture exploration, boundaries, dependencies, reuse, and deletion-test reasoning. Added structure and cross-reference coverage; the full devenv test suite passes 308/308.

## 2026-08-26, Fix integration harness AuthStorage API compatibility (fix-integration-harness-auth-storage)
Updated the integration harness to use the installed Pi API's `ModelRuntime` with in-memory credentials. The focused integration tests and full devenv suite now pass: 302/302. Closed and archived the follow-up bug report.

## 2026-08-26, Add human-owned implementation mode with read-only verification (build-human-implementation-mode)
Added permissive human/manual routing for feature and bug workflows, collaborative planning and consent gates, read-only verifier-first checks, approval-gated landing, and collaborative refactoring guidance. Added a reproducible devenv shell; targeted structure tests reached 139/139. Full integration verification remains blocked by the pre-existing AuthStorage API mismatch, tracked in `fix-integration-harness-auth-storage`.

## 2026-08-26, Complete the human-implementation-mode map
The initiative is complete: feature and bug implementation now support permissive human/manual routing, collaborative planning gates, read-only fast-fail verification, approval-gated landing, and collaborative refactoring. A devenv shell provides the test environment, and the remaining Pi `AuthStorage` harness incompatibility is tracked as `fix-integration-harness-auth-storage`.

## 2026-08-25, Build the /diagnosing-bugs skill and wire it into the bug pipeline (build-diagnosing-bugs-skill)
Added a model-invoked `/diagnosing-bugs` skill with the 6-phase debugging
discipline adapted from mp-skills (Phase 1 build-a-feedback-loop
**non-skippable** with 10 construction ways + a red-capable completion
criterion; Phases 2–6 skippable with a recorded reason; redact rule;
Phase 6 no-correct-seam handoff to wayfinder / `/improve-codebase-architecture`
with no auto-spawn). Wired it into the bug pipeline: `bug.md`'s tdd-worker
dispatch now passes `skill: "diagnosing-bugs"` + an explicit "You are on a
`type: bug` task" instruction line, and `agents/tdd-worker.md` gained a
path-agnostic routing line. Registered in `package.json` `pi.skills` (9→10);
114/114 structure tests green.

## 2026-08-25, Build the task-workflow-doctor skill (build-task-workflow-doctor-skill)
Added a model-invoked `task-workflow-doctor` skill that diagnoses common
task-workflow issues (missing `docs/tasks/` tree, `state.yaml`, `docs/bugs/`,
`docs/dev-env.md`, `docs/testing.md`, `CONTEXT.md`, `docs/adr/`, or a
misconfigured `package.json` manifest) and routes to the owning skill:
primarily `/skill:onboard-workflow`, rather than auto-fixing. Backed by 8
per-issue resource files and a symptom→artifact→route table; the not-a-fixer
contract (`diagnoses` + `routes` + `onboard-workflow` reference) is locked by
xref assertions in `tests/skills.test.ts`. Registered in `package.json`
`pi.skills` (length 8→9); 106/106 structure tests green.

## 2026-08-24, Build the /code-review skill, code-reviewer agent, and get_guidelines extension (build-code-review-skill)
Added a model-invoked `/code-review` skill (two-axis: Standards + Spec) with
the 12-smell Fowler baseline as a companion doc, plus a `code-reviewer` fanout
agent that spawns parallel read-only Standards and Spec reviewers and
aggregates side by side (never merged, no single winner). Extended our own
`get_guidelines` tool to discover repo-root standards files
(`AGENTS.md`/`CLAUDE.md`/`CONTEXT.md`/`docs/standards.md`) and surface the
smell baseline as a floor when no repo standards match. Wired the review into
implement-task's feature path (before Step 3 coherence refactor) and bug path
(after the single chain), advisory, feeds findings to the refactor, does not
gate. Refactor home stays at implement-task Step 3. 105/105 structure+guidelines
tests green; 16 pre-existing session.test.ts failures reproduce on main.

## 2026-08-24, Build the /tdd reference skill and wire it into the TDD pipeline (build-tdd-reference-skill)
Added a model-invoked `/tdd` reference skill (`SKILL.md` + `tests.md` +
`mocking.md`) defining test quality, what a good test is, seams, anti-patterns,
loop rules, alongside the existing `tdd-worker` agent. The agent loop
narrowed to RED→GREEN; refactoring moved to implement-task's Step 3 coherence
pass. Seams are agreed in the arch spec (features) or the repro (bugs). The
skill is delivered to the fresh-context worker via the `skill:` subagent param.
The slice-verifier stays pass/fail; test-quality-in-review is deferred to the
`code-review-evaluation` sibling. First skill in this repo with companion
reference docs. 89/89 structure tests green; 16 pre-existing session.test.ts
failures reproduce on main and are unrelated.

## 2026-07-30, Bug workflow (report, track, fix) (bug-workflow)
Added a bug path to the workflow: new `report-bug` skill (en-bloc capture,
dev-env.md-governed reproduction into repro.md, trivial spot-fix or
promotion to a `type: bug` task), implement-task split into a
type-dispatching wrapper with `resources/feature.md` + lean
`resources/bug.md`, finalize-task bug closure, and onboarding/routing
support. Both implement-task resources gained the failure toolbelt
(split-first, retry-bigger, escalate; parent never implements). 171/171
tests green.

## 2026-08-24, Gate task-workflow resources by repo (gate-skills-by-repo)
Auto-disable all task-workflow resources (task_* + notify_user + guidelines
tools, before_agent_start injection, skill auto-advertising, and explicit
/skill:<name>) in work repos based on the git origin remote, with zero
per-repo config. Global `taskWorkflow.disableOnRepo` regex list + per-project
`taskWorkflow.enable` override; detection in a new pure `src/core/repo-gate.ts`
module. One known limitation: the six skills still show on /help in a work
repo (pi 0.80.10 has no subtractive hook); explicit /skill: is blocked via the
input event instead. 227/227 tests green (pre-existing integration-harness
failure unrelated).
