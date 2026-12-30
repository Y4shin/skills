---
type: spec
title: Standalone architecture fitting and git-diff updating
status: draft
---

## Problem Statement

Neither the operator nor an agent has a current, evidence-backed description of a codebase's architecture. Which unit owns which code, what each unit is responsible for, what it explicitly does not own, and which units depend on which are knowledge that lives in heads and in prose that drifts. Static analysis gives raw edges rather than architecture, and the available tools have produced demonstrably false edges: false cross-package references in Go, no visibility information, no package resolution. Agents in particular lack the birds-eye view, so they plan changes across boundaries they cannot see. The existing `codebase-design` and `improve-codebase-architecture` skills give one-off advice and no recorded model.

A recorded description then goes stale with the next commit. Reading the whole model to find what changed defeats its purpose, and re-fitting from scratch throws away the reviewed assignments that make the model worth trusting. Every description must also name the code commit it describes, or nobody can tell what it reflects. Review markup and diff annotations must stay out of the authoritative copy, and cleaning them out must not silently reinterpret the architecture.

## Solution

## Solution

A standalone, reusable architecture capability, exposed as one user-invoked `architecture` skill with three modes (`fit`, `diff`, `update`), one model-invoked `architecture-core` skill, and five extension tools (`arch_fit`, `arch_diff`, `arch_validate`, `arch_update`, `arch_review`). `fit` fits a reviewed architecture over a codebase at clean `HEAD`, grounded in static-analysis evidence, and asks once for the destination and its commit. `diff` compares the source architecture's recorded base commit to current `HEAD` and produces a complete updated architecture copy with the changes highlighted beside the affected units and change notes where they help. `update` mechanically strips that review layer to produce the clean authoritative copy, with no re-analysis and no reinterpretation. The operator reviews a fit or a diff through a `crit` review session, where the agent has seeded one thread per assumption it made, and the reviewer's approve click hands over authority.

The idea has a name in the literature: this is a software reflexion model. An authored model of the intended architecture is compared against the model observed from the source code, and the matches, the gaps, and the mismatches are presented to the reader. The capability implements that idea with static analysis as the observation source and a reviewable document as the model.

The agent carries every run through on its own: where it would once have asked, it decides, records the assumption in a numbered list in the report and as a short note where it landed, and lets the review correct it. The review is the one interaction point. Static analysis grounds the facts: a production native TypeScript adapter gives exact semantic declarations, imports, bindings, and usages; a Tree-sitter WASM fallback covers Go, Python, and other supported grammars with exact-syntax facts, labelled path inference, and explicit unknown semantics; every result names its provider, evidence tier, and code commit, and reports its coverage gaps instead of presenting them as certain architecture.

## User Stories

1. As an operator, I want to point the capability at a codebase that has no architecture yet, so that I get an architecture fitted over it: units, sub-units, source ownership, responsibilities, boundaries, relationships, and evidence, with the shapes proposed by static analysis and reviewed by me before the write.
2. As an operator, I want to be asked once, at fit, where to write the result, with `${REPO_ROOT}/docs/architecture/` suggested, so that the architecture can live wherever my repository needs it, including outside the repository.
3. As an operator, I want every architecture to record the git commit of the code it describes, so that I always know which code the model reflects.
4. As an operator, I want a dirty working tree handled correctly, so that I get an architecture of the committed state at `HEAD` and my uncommitted work is neither analyzed nor touched.
5. As an operator, I want to point the capability at the current codebase and an existing architecture, so that I get a complete updated architecture for `HEAD`.
6. As an operator, I want diff always to ask where the source architecture is, so that I can compare against an architecture kept anywhere on disk.
7. As an operator, I want diff to refuse when the source architecture records no valid base commit, so that the tool never guesses a comparison point.
8. As an operator, I want the updated architecture to be a complete copy, not a change report, so that I can read one document for the whole picture.
9. As an operator, I want changed units highlighted beside the unchanged architecture, with change notes where they help, so that I see what changed architecturally without rereading the whole model.
10. As an operator, I want each changed unit to carry one change class from a fixed ladder (fix or optimization, feature, structural-import, structural, new, removed), so that I can scan for the changes that matter most.
11. As an operator, I want the class of a unit to be the highest class of any change inside it, so that a change with a large tier never hides behind an unrelated small one.
12. As an operator, I want diagrams of the architecture, with changed boxes colour-coded and a second line naming the change class in a diff, so that I can read the structure at a glance.
13. As an operator, I want diagrams to draw every edge with a few words, `[U]` for a declared relationship the code no longer shows, `[ND]` for an observed dependency nobody declared, and `[EX]` for a knowingly permitted violation, so that side channels and unused permissions read as visibly wrong and exceptions read as deliberate.
14. As an operator, I want diagrams that parse in real mermaid, so that the viewer never rejects a diagram.
15. As an operator, I want to review a fit or a diff in one place, across the root index, every unit file, and the report, so that I answer every open item in one round.
16. As an operator, I want each assumption the agent made to be a comment thread anchored on the line where it landed and on its entry in the report, so that I can resolve it (agreed) or reply to it (corrected).
17. As an operator, I want my approve click in the review surface to be the authoritative handoff, so that no clean architecture is written while anything is unresolved.
18. As an operator, I want a review to survive being committed, pushed, and resumed later without the original conversation, so that I can review when it suits me.
19. As an operator, I want the review state stored next to the architecture and not in the tool's user-level directory, so that it travels with the repository.
20. As an operator, I want the capability to stop mid-run only for a hard blocker, so that I am not asked questions whose answers the code, the files, or git can supply.
21. As an operator, I want self-evident mismatches corrected without ceremony, such as boundary prose that claims no file I/O while the code imports a file system module, so that I read the architecture as it is and not as someone guessed it.
22. As an operator, I want the capability to make no judgement about whether my architecture is good, so that it describes and corrects rather than redesigning behind my back.
23. As an operator, I want `update` to consume only the reviewed copy, so that I can drop the old architecture and still get the clean one.
24. As an operator, I want `update` to refuse while any proposal, undeclared edge, prose recheck flag, or review comment is open, so that no unresolved item is silently discarded.
25. As an operator, I want my existing assignments preserved by a diff, whether I wrote them or an agent did, so that the model stays stable across updates, and only localized adjustments appear where the code changed.
26. As an operator, I want a broader redesign proposed as an explicit proposal with an open, accepted, or deferred status, so that a bigger rethink needs my agreement.
27. As an operator, I want a rejected undeclared edge remembered, so that a later diff does not ask the same question again while the evidence is unchanged.
28. As an operator, I want a knowingly permitted violation recorded as an exception with the rule it breaks and the reason, so that a known cycle is neither read as intent nor reported as a fresh error.
29. As an operator, I want the full set of external packages each unit imports recorded with allow and forbid rules, so that a violation cannot hide behind an omitted dependency.
30. As an operator, I want each unit to state what it owns, what it does not own naming the owning unit, and what it provides for reuse, so that I can spot scattered or duplicated responsibility.
31. As an operator, I want authored symbol lists checked against real exports and prose naming symbols checked against that list or the exports, so that a renamed export or a drifting description is reported.
32. As an operator, I want a unit's prose flagged for recheck when its facts change or its text names a removed unit, path, or symbol, and `update` to refuse until each flag is cleared, so that stale prose never masquerades as current.
33. As an operator, I want the clean result to replace the authoritative architecture only after I explicitly confirm, so that the source stays untouched unless I choose otherwise.
34. As an operator, I want the replacement recorded in the root index as old described commit, new described commit, and when, so that the lineage of the description is readable.
35. As an operator, I want the fit to tell me what the analysis could not resolve, how much of the code it covered, and which provider produced which fact, so that I can see where the evidence is weak.
36. As an operator, I want a partial analysis to be reported and never silently rendered as a complete one, so that an absent edge means "no dependency" only where coverage says complete.
37. As an operator, I want the capability to work on Go and Python repositories through the language-agnostic fallback with explicitly reduced claims, so that the tool is useful beyond TypeScript without pretending semantic parity.
38. As an operator, I want the review tool to be installed and managed for me after asking consent once per download, so that I do not have to build or configure it, and the tool never puts itself on my PATH or collides with an unrelated program of the same name.
39. As an agent, I want a model-invoked core skill that owns the architecture description procedure, schema rules, and vocabulary, so that I can produce or consume an architecture description without the operator-facing flow.
40. As an agent, I want the fitting and diffing steps to spell out exactly how to read the facts, shape units, selectors, and prose, and what to refuse, so that my output validates the first time.
41. As an agent, I want the review round exposed as tools with a fixed contract instead of a CLI choreography, so that I do not have to start a daemon, relay a URL, and poll for a finish by hand.
42. As an agent, I want to be notified asynchronously when a review finishes, so that I am not stuck in a waiting call while the operator reads.
43. As an agent, I want to reply to review comments and never resolve them, so that the reviewer's own resolution stays the record of agreement.
44. As a package developer, I want another skill to invoke `architecture-core` by instruction, so that a different review or a different entry point can wrap the same architecture procedure without the user-facing skill.
45. As a package developer, I want the review tool integration to be a reusable module of this codebase, so that a later feature can reuse the binary management, session lifecycle, and comment handling.
46. As a package developer, I want both skills promoted and registered, documented, and routed consistently, so that installation, the READMEs, the docs pages, the disclosure surface, and the workflow overview agree.
47. As a package developer, I want the new skills and tools to leave `codebase-design`, `improve-codebase-architecture`, and the live `architecture-tracking` effort unchanged, so that this capability adds a path without disturbing the existing ones.
48. As a package developer, I want the tools to write only inside the chosen architecture directory and the report beside it, and never to overwrite a clean architecture except through `arch_update`, so that a mistake cannot reach source, skills, or configuration.

## Implementation Decisions

### Skill surface and invocation

One user-invoked skill `architecture` (`disable-model-invocation: true`), reached as `/skill:architecture fit`, `/skill:architecture diff`, and `/skill:architecture update`, owns the review loop and the human-facing modes. One model-invoked skill `architecture-core` owns the architecture description: the procedure, the schema rules and vocabulary for fit, diff, and update, and no review responsibility, so another workflow can put a different review on top of it. Another skill reuses the capability by instructing the agent to invoke `architecture-core`; there is no separate programmatic module contract for the core, and the crit integration is the shared code. `codebase-design` and `improve-codebase-architecture` stay unchanged in this effort, and the naming must not imply their retirement.

Both skills are promoted: shipped in the package skill list, listed in the top-level README and the engineering bucket README under User-invoked (`architecture`) and Model-invoked (`architecture-core`), each with a human-facing docs page carrying What it does, When to reach for it, Common questions, and It's working if. `architecture` joins the gated skill names and the skill registry with the `none` gate, so it opens in any repository with no effort tree. The workflow overview router names both skills and their relation to the two existing architecture skills. No em-dashes anywhere in the new prose.

### The shared fact and architecture pipeline

There is one shared fact schema, one provider-selection layer, one architecture pipeline, and one fitting and diffing implementation. Language variation lives only in extraction adapters (a versioned syntax query and node-kind map, or a semantic frontend), never in architecture algorithms.

The production native TypeScript adapter gives exact semantic declarations, imports, resolved bindings, usages with containing functions and methods, export status, and visibility, within its measured coverage. It depends on a pinned TypeScript 5.x runtime, independent of the target repository's compiler version, and runs in-process. Imports of built-in modules are normalized and not reported unresolved. External package sources are coverage-reported and not extracted as target declarations. Non-literal dynamic imports remain unresolved. Reference queries need caching or batching.

The native-adapter contract is proven by a Go adapter test double that exercises provider selection and provenance and never presents synthetic facts as real analysis. The real native Go adapter, its helper-process distribution, and native Go acceptance are out of scope; a native Go adapter returns only if the generic approach proves insufficient.

The language-agnostic fallback is an owned Tree-sitter query layer over Tree-sitter WASM (runtime 0.27.x, TypeScript, Go, and Python grammars pinned by version with their licences and checksums recorded), with no compiler or native build toolchain. It gives exact declarations, ranges, raw imports and aliases, containing scopes, visibility with its rule or an explicit unknown, and explicit unresolved cross-file symbol bindings. Package paths and Go `internal/` reachability are path-derived inference and carry the lowest evidence tier. Name matching is never used to invent a binding. Parse failures are reported as coverage gaps. Raw usage evidence is aggregated, paged, or sampled; it is never one mandatory in-memory document.

Every fact carries its producer, evidence tier, and provenance, so native semantic facts, exact syntax facts, path-derived inference, and unresolved semantics are distinguishable. Provider selection and the provenance of every result are visible in the output. Coverage is recorded per language and per file, and an absent edge is a claim only where the coverage says complete. Empty results are invalid when analysis is partial.

### The architecture document model

A description is a root index plus one node per architectural unit, recursively. A unit with sub-units is a directory whose index file describes it, and a leaf unit is a plain file; a childless root unit may also be a plain file next to the root index. Every reference to a unit or sub-unit, in front matter, prose, diagrams, and rollups, uses its fully qualified name built from the root down.

Unit identity is a free-form slug; the slug is the directory or file name, children reference their parent by slug, and a rename is an explicit authored edit. Source selectors are form-tagged and prefer language-specific identifiers where the language and the tooling yield them (Go import path prefixes, Python dotted module paths, TypeScript path prefixes), so a future language slots in without a format change. Ownership resolves by the single most-specific matching selector, one owner per in-scope source element.

Strict partitioning: a subdivided unit owns nothing directly; its children tile its scope as disjoint sets and together cover the whole parent scope. The tiling is shown in the parent's Observed section as children, scope file count, and gaps. Files matching no child are not given an implicit child: every operation that checks the unit refuses and names the unmapped files, telling the agent to create a sub-unit for them.

Authored intent and tool-derived facts are kept apart. Authored front matter carries identity, parent, selectors, declared relationships, intended API, allow and forbid rules, and the exception list. Authored prose lives in fixed headers in a fixed order, and generated sections carry only what the tools derived. The shape, as exercised by the roundtrip prototype, is:

```
unit front matter: id, name, parent, selectors[], declared_relationships[{target, kind, label}],
  intended_api[], external_rules{allow[], forbid[]}, exceptions[{target, rule, reason}],
  undeclared_edges[{target, status, reason}], prose_recheck
unit body: ## Responsibility, ## Boundary, ## Rationale, ## Owns, ## Does not own,
  ## Provides, ## Relationship: <target> (<kind>) (one per declared relationship),
  then generated ## Observed and ## Diagram (Diagram only when the unit has sub-units)
root index body: authored ## Overview, generated ## Diagram, generated ## Units
```

A declared relationship carries a short authored label used on diagram edges. A parent unit's declared relationship to a target covers observed edges from its whole subtree, so a declaration at the highest unit suffices, while child edges still appear in diagrams and Observed sections. An observed dependency nobody declared appears as `[ND]` with status `open`, `accepted`, or `rejected` and a reason, stored on the source unit: only `accepted` writes the relationship into the declared list, `rejected` is remembered and re-asked only when its evidence changes, and `open` blocks update. A knowingly permitted violation is a separate authored exception list naming the target, the rule it breaks, and the reason; validation refuses an exception that no forbid rule supports, and diagrams draw it with its own prefix and a neutral but visible style. The full set of external packages each unit imports is recorded from provider facts, checked against the allow and forbid rules.

`intended_api` is the authored symbol list compared against real exports. `provides` is authored prose about what the unit offers for reuse, and any symbol it names must exist in `intended_api` or in real exports. `owns` and `does not own` are fixed authored prose, and each `does not own` entry names the owning unit as a unit reference validation can check. Raw usage evidence is never stored; aggregated edges carry provider, tier, and sample evidence.

The root index records provenance and coverage: per-language provider, tier, and version, the described code commit, and for a diff copy also the comparison base commit, plus inventory and dependency coverage and provider counts. Provider and count records are tool-derived and refreshed only by a fit or diff run; review never edits them. The described commit is always explicit.

Diagrams exist for the root and for each subdivided unit, rendered from the stored model. Every diagram opens with a mermaid init directive that spaces the boxes out, labels every edge with a few quoted words, uses the authored label for a declared relationship, and quotes all labels because mermaid rejects unquoted multi-word labels. `[U]` marks a declared relationship the code does not show and names what the relationship should have been; `[ND]` marks an observed undeclared dependency and names what is actually there. Side channels are styled as errors and unused permissions as warnings; exceptions use their own neutral style. Every produced diagram must pass a real mermaid parser check (mermaid 8 through 12), and no section heading may appear twice in one file.

A diff copy is a complete, self-contained architecture carrying inline structured change records per changed unit, the comparison base commit, a diff-only root proposals key with `open`, `accepted`, or `deferred` status, and strippable review marker lines for annotations. Changed units carry the highest tier of all changes inside them, from the strict ladder: fix or optimization (no functional impact on the product, a fix or an optimization), feature (a functional product change that does not touch the unit's own architecture), structural-import (new dependency on another unit, or adaptation to another unit's changed exports, without internal change beyond adapting), structural (the unit's own architecture changed), new, and removed. The tool sets the fact-implied floor (a new unit is `new`, a new cross-unit edge is at least `structural-import`), the agent explaining the change may raise it with a file or symbol reference, and the operator confirms it at review. A diff records added, removed, and changed units, ownership changes, added and removed edges, retired declarations, new external dependencies, renamed exports, and removed units; a content-only change still marks its unit changed; a diff whose code changed nothing produces no change records.

A unit is flagged for prose recheck when its observed facts change (edges, owned files, exports) or when its prose names a unit, path, or symbol that no longer exists. Each flag is cleared by editing the text or acknowledging it, and update refuses while a flag is uncleared.

### Operations

`fit` analyzes clean `HEAD`, using a detached worktree at `HEAD` when the working tree is dirty, so uncommitted content never influences the result and the original tree and index stay untouched. It asks once for the destination, suggesting `${REPO_ROOT}/docs/architecture/` and allowing any path including outside the repository, and records the described commit. Static analysis proposes units, sub-units, ownership, relationships, and evidence; the agent drafts the authored intent; the operator reviews and corrects before the final write.

`diff` always asks where the source architecture is. It refuses when the source records no valid base commit rather than guessing one. It extracts facts at the base commit and at `HEAD` and compares them. It preserves the fitted architecture and its assignments (human or agent authored alike), refreshes tool-derived facts, adds a new unit or sub-unit where new code fits nothing existing, and makes localized adjustments. Broader redesign requires operator agreement and is carried as a root proposal with a status. A diff copy never overwrites a clean architecture.

`update` consumes only the reviewed copy. It validates, strips the review layer, and writes the clean architecture; it never reads the old architecture, never re-analyzes code, and never regenerates architecture content. It derives the clean diagrams by stripping the change-class vocabulary from the reviewed diagrams, collapses a subdivided unit whose every child was removed into a leaf (its selectors already cover the scope, and the change record notes the collapse), normalizes directory to file or file to directory where a unit gained or lost children, sets the new described commit, and appends a replacement history entry (old described commit, new described commit, when) to the root index. It refuses while any proposal is open, any undeclared edge is open, any prose recheck flag is uncleared, or any review comment is unresolved. The source architecture is replaced only on the operator's explicit confirmation, asked once; otherwise it stays untouched.

The agent completes each run on its own: where it would once have asked, it decides and records the assumption, and a run stops mid-way only for a hard blocker (missing or unreadable source, unresolvable base commit, destination holding conflicting files, unavailable tool or provider). There is one behaviour everywhere, with no policy profiles and no configuration setting.

### Tools and the review loop

Five extension tools are disclosed by opening the `architecture` skill and are unavailable otherwise: `arch_fit` fills and checks a new description, `arch_diff` compares and proposes the complete updated copy, `arch_validate` checks a directory against the schema, `arch_update` strips the review layer and writes the clean architecture, and `arch_review` runs the crit review round. Tools write only inside the chosen architecture directory (clean architecture, diff copy, review state) and the report beside it, never source files, skills, or configuration. A clean architecture is overwritten only through `arch_update`.

`arch_review` takes an action. `request_review { architecture_dir, resume?, fresh? }` verifies the directory is an actual architecture description, starts a crit session over its whole reviewable set (every markdown file plus the report; no file list is accepted, so the model cannot hide files), seeds one comment per assumption anchored on the line where the assumption landed and on its entry in the report, runs the crit process in the background, and returns at once with `review_started`, the session id, the URL, and the review file. When the reviewer finishes the round, the extension posts an asynchronous message carrying the approved flag, round number, and unresolved count. `resume` defaults to true and reuses a stored session. `fresh: true` discards a stored session only after an explicit user confirmation prompt, and a refusal fails the call explaining the user declined. `collect { architecture_dir, include_resolved? }` returns the stored state after a finished round and, while a review is in progress, refuses with guidance that the agent will be notified and should not call again. `reply { architecture_dir, replies[] }` is refused while a review runs, posts replies to comment ids, and can never resolve a thread. There is no wait or timeout parameter.

The review state is a JSON file inside the repository, in the output directory of the architecture description, committable and not gitignored, so a review can be suspended, committed, pushed, and resumed without the original conversation. Inline comments live in crit's review state, not in the architecture markdown. The reviewer's approve click is the authoritative handoff: while any comment is unresolved the round continues, the agent never resolves its own threads, and after approval the run reads the resolved and replied threads, persists the resulting decisions into the artifact (resolved keeps, corrected applies the correction retroactively), strips the review layer, and proceeds to update in the same run. Review may analyze and re-render diagrams; update never does.

The crit integration is a reusable module of this codebase and `arch_review` is a thin layer over it. It carries one central binary resolver behind every crit-backed tool: locate an available binary, verify it is really crit (rejecting the unrelated CRIU image tool that shares the name on some machines), and check its version against the accepted range; when missing, too old, or outside the range, resolve a canonical per-platform user directory, download the matching release asset from the project's GitHub releases, verify it against the published checksums, and store it there without adding it to `PATH`, re-downloading when a newer version is required; put every download to the user in a confirmation dialog first; on refusal, fail the call with a message that the user rejected the download, that the run must abort and report it cannot continue without crit, and that the user can install crit or retry and approve. The module also carries session lifecycle (start or reconnect a session in the background, detect the finish and the approved line), comment seeding, reading, and replying.

## Testing Decisions

A good test checks external behaviour: a fact produced from a source fixture, a document accepted or refused by a validator, a roundtrip result, a tool contract answer to a call. It does not assert private helpers, internal data structures, or call counts.

Modules to be tested, and prior art:

- Fact providers through the shared fact schema, driven by known-answer fixtures. The minimum regression contract is the measured fixture set: the native TypeScript and Go extraction assertions, the Tree-sitter fallback checks across TypeScript, Go, and Python, and the name-matching refusal cases where a correct binding is absent and no cross-file claim is emitted. Prior art: the prototype fixture verifiers, and the repository's vitest suites with fixture directories.
- Provider selection and provenance, with the Go test double proving that selection works and that synthetic facts are labelled and never presented as real analysis.
- The schema validator: strict partitioning refusals naming unmapped files, one owner per source element, subtree coverage of a declared relationship, exception naming no rule refused, `does not own` and `provides` referencing units or symbols that do not exist refused, duplicated section headings refused. Prior art: the existing frontmatter and shape tests and the structural prose pins in the deprecation-docs suite.
- The roundtrip and diff behaviour, as external behaviour on temporary repositories: an unreviewed diff refused, a clean copy carrying no review layer, a second diff with no code changes empty, a new undeclared edge appearing open, a rejected edge staying rejected while its evidence is unchanged, a removed unit absent from the clean copy except its history, a content-only change marking its unit, a renamed export and a new external dependency reported, a removed edge reported, and update running with the old architecture moved away. Prior art: the prototype verifiers, and the existing worktree tests that assert a dirty tree is left untouched.
- Clean-`HEAD` isolation: a dirty working tree yields a result byte-identical to the clean run and leaves the original tree and index unchanged.
- Mermaid validity: every produced diagram is rendered through a real mermaid parser as a gate, not by inspection.
- The crit module: the resolver rejects a binary that is not crit and a version outside the range, checksum verification, the consent refusal path failing the call with its abort message, session start and finish detection against a fake crit process, `collect` refusing while a review is in progress, `reply` never resolving a thread, and `fresh` failing when the user declines. Prior art: the existing loop and command-gate suites that drive a spawned process and the tool layer in-process.
- Tool disclosure and packaging: `architecture` opens in any repository with the `none` gate, the five tools appear only under the open phase, the package skill list, README entries, docs pages, and router mentions stay in sync. Prior art: the disclosure suite and the docs pin suite.

The specification does not fix test framework details beyond the repository's existing vitest setup, and no test asserts a prototype's throwaway code.

## Out of Scope

- Changing, completing, or superseding the live `architecture-tracking` effort.
- Integrating the architecture model into Wayfinder, ticket close-out, effort finalization, CI gates, or refactoring-pressure tracking.
- Retiring or replacing `codebase-design`, `improve-codebase-architecture`, or their supporting agents.
- Analyzing uncommitted working-tree states, fingerprinting dirty state, or creating snapshot commits for it.
- The real native Go adapter, its helper-process or binary distribution, and native Go acceptance. It returns only if the generic approach proves insufficient.
- Claiming native semantic parity for the language-agnostic fallback, or full-provider validation for an unmeasured language.
- Language-specific fitting or diffing algorithms; only extraction adapters vary by language.
- Fully automatic fitting without user review, or broad architectural reinterpretation during diff or update without operator agreement.
- Enforcing one canonical architecture storage location.
- Planned versus actual diff, an independent description, and a planning gate against duplication.

## Further Notes

## Further Notes

Prior art: the practice has a name in the literature, software reflexion models, from Gail C. Murphy, David Notkin, and Kevin Sullivan, "Software Reflexion Models: Bridging the Gap between Source and High-Level Models" (SIGSOFT '95 / FSE 1995, pages 18 to 28, DOI 10.1145/222124.222136), and its later journal extension. The model comparison (declared intent against observed code), the gap and mismatch highlighting, and the update from a reviewed model are that paper's idea; a user or agent new to the capability can read it as the reference point. The spelling in the paper is "reflexion".

Details deliberately left to implementation: the exact accepted crit version range and its floor, the managed cache directory name, checksum mismatch handling, and the fallback when a platform has no published binary; the tier colour palette; the exact trigger conditions of the tier heuristic beyond the category definitions.

Evidence the implementation must honour: the amended format was exercised on this repository between a recorded release and `HEAD` with real TypeScript extraction, and the operator reviewed both the fit and the diff. The throwaway prototypes on branches `prototype/diff-update-roundtrip` and `prototype/real-repo-fit` hold the exercised format, the change record shape, the diagram conventions, and the check suites, and are evidence rather than code to copy. One prototype limit is known and must not carry over: the root provider inventory counted TypeScript files while ownership counted all files, so owned and unowned disagreed on non-TypeScript files.

The operator treats the schema amendments as provisional, tried out on the real repository, and expects to return with experience from use. The described commit is always explicit, and a diff copy never overwrites a clean architecture.
