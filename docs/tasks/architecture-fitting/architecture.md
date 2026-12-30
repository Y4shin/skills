---
type: architecture
title: "Architecture: standalone architecture fitting and git-diff updating"
status: stable
---

## Problem Statement

Neither the operator nor an agent has a current, evidence-backed description of a codebase's architecture. Which unit owns which code, what each unit is responsible for, what it explicitly does not own, and which units depend on which are knowledge that lives in heads and in prose that drifts. Static analysis gives raw edges rather than architecture, and the available tools have produced demonstrably false edges: false cross-package references in Go, no visibility information, no package resolution. Agents in particular lack the birds-eye view, so they plan changes across boundaries they cannot see. The existing `codebase-design` and `improve-codebase-architecture` skills give one-off advice and no recorded model.

A recorded description then goes stale with the next commit. Reading the whole model to find what changed defeats its purpose, and re-fitting from scratch throws away the reviewed assignments that make the model worth trusting. Every description must also name the code commit it describes, or nobody can tell what it reflects. Review markup must stay out of the authoritative copy, and removing it must not silently reinterpret the architecture.

## Solution

A standalone, reusable architecture capability, exposed as one user-invoked `architecture` skill with two modes (`fit` and `update`), one model-invoked `architecture-core` skill, and a small set of extension tools. `fit` fits a reviewed architecture over a codebase at clean `HEAD`, grounded in static-analysis evidence, and asks once for the destination and its commit. `update` carries an existing architecture forward to current `HEAD`: it compares the source architecture's recorded base commit to `HEAD` and writes the updated description into the working tree as one ordinary description, the same shape a fit produces. There is no separate diff format and no separate promotion step: the operator reviews the change as a crit review of the working-tree diff against the committed source, and approval promotes the reviewed copy, stripping the thin review-aid layer and committing it.

The idea has a name in the literature: this is a software reflexion model. An authored model of the intended architecture is compared against the model observed from the source code, and the matches, the gaps, and the mismatches are presented to the reader. The capability implements that idea with static analysis as the observation source and a reviewable document as the model.

The review aids are the only difference between a candidate and the promoted architecture: coloured pictogram badges beside changed units and changed lines, highlighted changed prose, badges inside diagram labels, and an extended diagram legend. They are stripped mechanically at promotion, returning the plain description byte for byte. The description's own diagram markers (undeclared dependencies, unobserved declarations, recorded exceptions) are part of the model, not review aids: they are pictograms too and stay in the promoted copy, explained by a regular diagram legend that is always present.

The agent carries every run through on its own: where it would once have asked, it decides, records the assumption in a numbered list in the report and as a thread in the review, and lets the review correct it. The review is the one interaction point. Static analysis grounds the facts: a production native TypeScript adapter gives exact semantic declarations, imports, bindings, and usages; a Tree-sitter WASM fallback covers Go, Python, and other supported grammars with exact-syntax facts, labelled path inference, and explicit unknown semantics; every result names its provider, evidence tier, and code commit, and reports its coverage gaps instead of presenting them as certain architecture.

## User Stories

1. As an operator, I want to point the capability at a codebase that has no architecture yet, so that I get an architecture fitted over it: units, sub-units, source ownership, responsibilities, boundaries, relationships, and evidence, with the shapes proposed by static analysis and reviewed by me before the write.
2. As an operator, I want to be asked once, at fit, where to write the result, with `${REPO_ROOT}/docs/architecture/` suggested, so that the architecture can live wherever my repository needs it, including outside the repository.
3. As an operator, I want every architecture to record the git commit of the code it describes, so that I always know which code the model reflects.
4. As an operator, I want a dirty working tree handled correctly during analysis, so that I get an architecture of the committed state at `HEAD` and my uncommitted work is neither analyzed nor touched.
5. As an operator, I want to point the capability at the current codebase and an existing architecture, so that I get an updated architecture for `HEAD`.
6. As an operator, I want update always to ask where the source architecture is, so that I can compare against an architecture kept anywhere on disk.
7. As an operator, I want update to refuse when the source architecture records no valid base commit, so that the tool never guesses a comparison point.
8. As an operator, I want the updated architecture to be one ordinary description in the same shape as a fit, so that I read one document for the whole picture and there is no second format to learn.
9. As an operator, I want the candidate written into the working tree beside the committed source, so that the review is the git diff between the old description and the new one.
10. As an operator, I want to review that working-tree change in crit, file by file, so that I see exactly which units, edges, and sentences changed.
11. As an operator, I want the rendered before-and-after view of each changed markdown file, including the rendered diagrams, so that I can read the architecture rather than its markdown source.
12. As an operator, I want the review to pick up the candidate after I finish a round and the agent revises it, so that we can go back and forth on the same review without opening new sessions.
13. As an operator, I want changed and new things in the text marked with small pictograms: a tier badge beside each changed unit, `±` and a highlight on changed lines, a `+ NEW EDGE` badge on a new relationship, a prose recheck badge, so that changes are apparent at a glance.
14. As an operator, I want the change tier to stay the full ladder (fix or optimization, feature, structural-import, structural, new, removed), so that I can tell a structural change from a content fix.
15. As an operator, I want the class of a unit to be the highest class of any change inside it, so that a large change never hides behind an unrelated small one.
16. As an operator, I want the tool to set a fact-implied tier floor and the agent to raise it with evidence, which I confirm at review, so that the tiers are grounded in facts and explained.
17. As an operator, I want the review aids to be pictograms rather than words, in the text and inside diagram node and edge labels, so that they are visible without burying the content.
18. As an operator, I want the diagram to carry a legend above it, so that a reader can decode every symbol without leaving the diagram.
19. As an operator, I want the legend to be there in the promoted architecture too, reduced to the symbols the model itself uses, and swapped for the extended legend only while I review.
20. As an operator, I want promotion to swap the extended legend back to the regular one rather than deleting the legend, so that the promoted copy explains its own diagram.
21. As an operator, I want diagrams that parse in real mermaid, so that the viewer never rejects a diagram.
22. As an operator, I want observed dependencies that nobody declared to appear in the update draft as undeclared and open, drawn dashed red with a distinct pictogram, so that I see the gaps and decide on them.
23. As an operator, I want accepting an undeclared edge to write it into the declared relationships, and a rejected edge to stay rejected while its evidence is unchanged, so that the question is asked once.
24. As an operator, I want a new dependency marked with a green badge in its edge label, and a removed edge named in a short note under the diagram, so that graph changes are apparent.
25. As an operator, I want a knowingly permitted violation recorded as an exception with the rule it breaks and the reason, with its own pictogram and entry in the legend, so that a known cycle is neither read as intent nor reported as a fresh error.
26. As an operator, I want the full set of external packages each unit imports recorded with authored allow and forbid rules, so that a violation cannot hide behind an omitted dependency.
27. As an operator, I want each unit to state what it owns, what it does not own naming the owning unit, and what it provides for reuse, so that I can spot scattered or duplicated responsibility.
28. As an operator, I want authored symbol lists checked against real exports and prose naming symbols checked against that list or the exports, so that a renamed export or a drifting description is reported.
29. As an operator, I want a mechanical gate on prose: a unit whose observed facts changed since its prose was last reviewed carries an open prose recheck that blocks promotion, and the model must visit it and either edit the prose or record an acknowledged reason, so that stale prose is never overlooked.
30. As an operator, I want the prose basis to be copied from the source architecture and never writable by the model, and validation and the review to refuse a candidate whose basis moved, so that the check cannot be tricked.
31. As an operator, I want promotion to be the only writer of a new prose basis, recomputed from the approved facts, so that the next update compares against what I approved.
32. As an operator, I want my existing assignments preserved by an update, whether I wrote them or an agent did, so that the model stays stable across updates and only localized adjustments appear.
33. As an operator, I want a broader redesign proposed as a review thread that I accept or defer, so that a bigger rethink needs my agreement.
34. As an operator, I want to review a fit or an update in one crit session over the root index, every unit file, and the report, so that I answer every open item in one round.
35. As an operator, I want each assumption the agent made to be a comment thread anchored on the line where it landed and on its entry in the report, so that I can resolve it (agreed) or reply to it (corrected).
36. As an operator, I want my approve click in the review surface to be the authoritative handoff, so that nothing is promoted while anything is unresolved.
37. As an operator, I want a review to survive being committed, pushed, and resumed later without the original conversation, so that I can review when it suits me.
38. As an operator, I want the review state stored next to the architecture and not only in the tool's user-level directory, so that it travels with the repository.
39. As an operator, I want the capability to stop mid-run only for a hard blocker, so that I am not asked questions whose answers the code, the files, or git can supply.
40. As an operator, I want self-evident mismatches corrected without ceremony, such as prose that claims no file I/O while the code imports a file system module, so that I read the architecture as it is and not as someone guessed it.
41. As an operator, I want the capability to make no judgement about whether my architecture is good, so that it describes and corrects rather than redesigning behind my back.
42. As an operator, I want approval to promote the reviewed copy mechanically: strip the review aids, swap the legend, write the new prose basis, set the described commit, and record the replacement, so that there is no separate promotion step for me to run.
43. As an operator, I want promotion to refuse while any undeclared edge, prose recheck, or review comment is open, so that nothing unresolved is silently discarded.
44. As an operator, I want the source architecture replaced only after I explicitly confirm, so that it stays untouched unless I choose otherwise.
45. As an operator, I want the replacement recorded in the root index as old described commit, new described commit, and when, so that the lineage of the description is readable.
46. As an operator, I want the fit and the update to tell me what the analysis could not resolve, how much of the code it covered, and which provider produced which fact, so that I can see where the evidence is weak.
47. As an operator, I want a partial analysis reported and never silently rendered as a complete one, so that an absent edge means "no dependency" only where coverage says complete.
48. As an operator, I want Go and Python repositories to work through the language-agnostic fallback with explicitly reduced claims, so that the tool is useful beyond TypeScript without pretending semantic parity.
49. As an operator, I want the review tool installed and managed for me after asking consent once per download, never on PATH and rejecting an unrelated program of the same name, so that I do not have to build or configure it.
50. As an agent, I want a model-invoked core skill that owns the architecture description procedure, schema rules, and vocabulary, so that I can produce or consume an architecture description without the operator-facing flow.
51. As an agent, I want the fitting and updating steps to spell out how to read the facts, shape units, selectors, diagrams, and prose, and what to refuse, so that my output validates the first time.
52. As an agent, I want the review round and the promotion exposed as tools with a fixed contract instead of a CLI choreography, so that I do not have to start a daemon, relay a URL, and poll for a finish by hand.
53. As an agent, I want to be notified asynchronously when a review finishes, so that I am not stuck in a waiting call while the operator reads.
54. As an agent, I want to reply to review comments and never resolve them, so that the reviewer's own resolution stays the record of agreement.
55. As a package developer, I want another skill to invoke `architecture-core` by instruction, so that a different review or entry point can wrap the same architecture procedure without the user-facing skill.
56. As a package developer, I want the review tool integration to be a reusable module of this codebase, so that a later feature can reuse the binary management, session lifecycle, and comment handling.
57. As a package developer, I want both skills promoted and registered, documented, and routed consistently, so that installation, the READMEs, the docs pages, the disclosure surface, and the workflow overview agree.
58. As a package developer, I want the new skills and tools to leave `codebase-design`, `improve-codebase-architecture`, and the live `architecture-tracking` effort unchanged, so that this capability adds a path without disturbing the existing ones.
59. As a package developer, I want the tools to write only inside the chosen architecture directory and the report beside it, and the clean architecture to be written only by promotion, so that a mistake cannot reach source, skills, or configuration.

## Implementation Decisions

### Skill surface and invocation

One user-invoked skill `architecture` (`disable-model-invocation: true`), reached as `/skill:architecture fit` and `/skill:architecture update`, owns the review loop and the human-facing modes. The mode that carries an existing architecture forward to `HEAD` is called `update`; the diff is only what the review shows. Promotion on approval is not a mode. One model-invoked skill `architecture-core` owns the architecture description: the procedure, the schema rules and vocabulary for fit and update, and no review responsibility, so another workflow can put a different review on top of it. Another skill reuses the capability by instructing the agent to invoke `architecture-core`; there is no separate programmatic module contract for the core, and the crit integration is the shared code. `codebase-design` and `improve-codebase-architecture` stay unchanged in this effort, and the naming must not imply their retirement.

Both skills are promoted: shipped in the package skill list, listed in the top-level README and the engineering bucket README under User-invoked (`architecture`) and Model-invoked (`architecture-core`), each with a human-facing docs page carrying What it does, When to reach for it, Common questions, and It's working if. `architecture` joins the gated skill names and the skill registry with the `none` gate, so it opens in any repository with no effort tree. The workflow overview router names both skills and their relation to the two existing architecture skills. No em-dashes anywhere in the new prose.

### The shared fact and architecture pipeline

There is one shared fact schema, one provider-selection layer, one architecture pipeline, and one fitting and updating implementation. Language variation lives only in extraction adapters (a versioned syntax query and node-kind map, or a semantic frontend), never in architecture algorithms.

The production native TypeScript adapter gives exact semantic declarations, imports, resolved bindings, usages with containing functions and methods, export status, and visibility, within its measured coverage. It depends on a pinned TypeScript 5.x runtime, independent of the target repository's compiler version, and runs in-process. Imports of built-in modules are normalized and not reported unresolved. External package sources are coverage-reported and not extracted as target declarations. Non-literal dynamic imports remain unresolved. Reference queries need caching or batching.

The native-adapter contract is proven by a Go adapter test double that exercises provider selection and provenance and never presents synthetic facts as real analysis. The real native Go adapter, its helper-process distribution, and native Go acceptance are out of scope; a native Go adapter returns only if the generic approach proves insufficient.

The language-agnostic fallback is an owned Tree-sitter query layer over Tree-sitter WASM (runtime 0.27.x, TypeScript, Go, and Python grammars pinned by version with their licences and checksums recorded), with no compiler or native build toolchain. It gives exact declarations, ranges, raw imports and aliases, containing scopes, visibility with its rule or an explicit unknown, and explicit unresolved cross-file symbol bindings. Package paths and Go `internal/` reachability are path-derived inference and carry the lowest evidence tier. Name matching is never used to invent a binding. Parse failures are reported as coverage gaps. Raw usage evidence is aggregated, paged, or sampled; it is never one mandatory in-memory document.

Every fact carries its producer, evidence tier, and provenance, so native semantic facts, exact syntax facts, path-derived inference, and unresolved semantics are distinguishable. Provider selection and the provenance of every result are visible in the output. Coverage is recorded per language and per file, and an absent edge is a claim only where the coverage says complete. Empty results are invalid when analysis is partial.

Fact assembly is one seam, `assembleFactSet`, and can only turn a claim of completeness into a gap: every record must carry a valid provenance; every record from a synthetic provider is stamped synthetic even when the adapter omitted the mark; a coverage record is forced incomplete when `filesAnalyzed < filesSeen` or a parse-error gap is present; a language is forced incomplete when any file in it is incomplete; and an incomplete coverage record or file with no gap of its own gains a `partial-analysis` gap. Provider selection refuses a language no adapter supports with a thrown error rather than leaving it silently uncovered. `dependencyClaim` is the single carrier of the absent-edge rule: fit and update read it, with the relevant languages, before claiming that there is no dependency. Adapters return a `FactSetPart`; the language-agnostic fallback identifies itself by `language: "*"` and names the languages it serves in a `languages` list, and a fallback that names none contributes no language to the default language set of `extractFacts`. The clean-HEAD workspace is a temporary detached worktree under the system temp directory, removed after the callback including on throw.

### The architecture document model

A description is a root index plus one node per architectural unit, recursively. A unit with sub-units is a directory whose index file describes it, and a leaf unit is a plain file; a childless root unit may also be a plain file next to the root index. Every reference to a unit or sub-unit, in front matter, prose, diagrams, and rollups, uses its fully qualified name built from the root down.

Unit identity is a free-form slug; the slug is the directory or file name, children reference their parent by slug, and a rename is an explicit authored edit. Source selectors are form-tagged and prefer language-specific identifiers where the language and the tooling yield them (Go import path prefixes, Python dotted module paths, TypeScript path prefixes), so a future language slots in without a format change. Ownership resolves by the single most-specific matching selector, one owner per in-scope source element.

Strict partitioning: a subdivided unit owns nothing directly; its children tile its scope as disjoint sets and together cover the whole parent scope. The tiling is shown in the parent's Observed section as children, scope file count, and gaps. Files matching no child are not given an implicit child: every operation that checks the unit refuses and names the unmapped files, telling the agent to create a sub-unit for them.

Authored intent and tool-derived facts are kept apart. Authored front matter carries identity, parent, selectors, declared relationships, intended API, allow and forbid rules, the exception list, the prose basis, and the prose recheck record. Authored prose lives in fixed headers in a fixed order, and generated sections carry only what the tools derived. The shape, as exercised by the prototypes, is:

```
unit front matter: id, parent, selectors[], declared_relationships[{target, kind, label}],
  intended_api[], external_rules{allow[], forbid[]}, exceptions[{target, rule, reason}],
  undeclared_edges[{target, status, reason}], prose_basis, prose_recheck{status, how, source_basis}
unit body: ## Responsibility, ## Boundary, ## Rationale, ## Owns, ## Does not own,
  ## Provides, ## Relationship: <target> (<kind>) (one per declared relationship),
  then generated ## Observed and ## Diagram (Diagram only when the unit has sub-units)
root index body: authored ## Overview, the diagram legend, generated ## Diagram, generated ## Units
```

A declared relationship carries a short authored label used on diagram edges. A parent unit's declared relationship to a target covers observed edges from its whole subtree, so a declaration at the highest unit suffices, while child edges still appear in diagrams and Observed sections. A knowingly permitted violation is a separate authored exception list naming the target, the rule it breaks, and the reason; validation refuses an exception that no forbid rule supports. The full set of external packages each unit imports is recorded from provider facts, checked against the allow and forbid rules.

`intended_api` is the authored symbol list compared against real exports. `provides` is authored prose about what the unit offers for reuse, and any symbol it names must exist in `intended_api` or in real exports. `owns` and `does not own` are fixed authored prose, and each `does not own` entry names the owning unit as a unit reference validation can check. Raw usage evidence is never stored; aggregated edges carry provider, tier, and sample evidence.

The root index records provenance and coverage: per-language provider, tier, and version, the described code commit, in an update also the comparison base commit, plus inventory and dependency coverage and provider counts. Provider and count records are tool-derived and refreshed only by a fit or update run; review never edits them. The described commit is always explicit.

#### Undeclared edges are drafted open

An observed dependency nobody declared is recorded on its source unit in `undeclared_edges` with status `open`, `accepted`, or `rejected` and a reason. The update drafts every edge that appeared since the base commit as undeclared and `open`, with the observed evidence. Only `accepted` writes the relationship into `declared_relationships`; `rejected` is remembered and re-asked only when its evidence changes; `open` blocks promotion. An update candidate therefore shows the edges it found as open questions, not as pre-accepted declarations.

#### Diagrams and pictograms

Diagrams exist for the root and for each subdivided unit, rendered from the stored model, and every produced diagram must pass a real mermaid parser check (mermaid 8 through 12). Every diagram opens with a mermaid init directive that spaces the boxes out, labels every edge with a few quoted words, uses the authored label for a declared relationship, and quotes all labels because mermaid rejects unquoted multi-word labels. No section heading may appear twice in one file.

The model's own relationship states are pictograms as well as labels, in the same shape as the review badges: a small inline pill with a glyph. A declared relationship is a solid arrow with its label; an observed dependency nobody declared is a dashed red arrow with a red `?` pill in the label; a declared relationship the code does not show is a dashed amber arrow with an amber `∅` pill; a recorded exception is a grey-blue arrow with a `≠` pill. The literal `[ND]`, `[U]`, and `[EX]` text markers are gone; every marker is a pictogram. Edge colour is reserved for those model states and is never used for review aids. In mermaid labels the pill is an inline styled span with `rgb()` colours (mermaid's strict mode keeps it, and its entity parser mangles `#` hex values); in the markdown text the same pills are inline SVG so that they survive crit's sanitizer, which strips style attributes.

A diagram legend sits above the diagram in the root index, between fixed comment markers, in two constants: the regular legend is always present, including in the promoted architecture, and explains the model's own symbols (solid declared arrow, red `?` undeclared, amber `∅` unobserved, grey-blue `≠` exception); the extended legend is the regular one plus one line naming the diff badges. Review uses the extended legend; promotion swaps it back to the regular legend rather than deleting the legend.

#### Change tiers

Changed units carry the highest tier of all changes inside them, from the strict ladder: fix or optimization (no functional impact on the product, a fix or an optimization), feature (a functional product change that does not touch the unit's own architecture), structural-import (a new dependency on another unit, or adaptation to another unit's changed exports, without internal change beyond adapting), structural (the unit's own architecture changed), new, and removed. The tool sets the fact-implied floor (a new unit is `new`, a new cross-unit edge is at least `structural-import`), the agent explaining the change may raise it with a file or symbol reference, and the operator confirms it at review. An update records added, removed, and changed units, ownership changes, added and removed edges, retired declarations, new external dependencies, renamed exports, and removed units; a content-only change still marks its unit; an update whose code changed nothing produces no changes.

#### The review-aid layer

An update candidate is the ordinary architecture plus a thin review-aid layer, all of it pictograms and marks that promotion strips:

- a tier badge (inline SVG pill) after each changed unit's heading and beside each unit in the root unit list;
- `±` and a highlight on each changed Observed line, and a highlight on changed prose sentences;
- a `+ NEW EDGE` badge on the heading of a newly declared relationship;
- a `! PROSE RECHECK` badge beside each unit whose prose basis is flagged;
- the extended diagram legend line;
- inside mermaid diagrams: a coloured pictogram pill in front of every changed node's name (green `+` new, red `▲` structural, orange `◆` structural-import, grey `~` fix or optimization, blue `★` feature, dark `✕` removed), a green `+` pill in front of a new edge's label, and a short change note under the diagram naming what changed in the graph, including removed edges.

A fixed strip pass removes the review-aid layer, the extended legend line, the node pills and the green edge pills, and returns the plain architecture byte for byte (verified on the prototype). Promotion is that strip plus the legend swap and the prose basis write.

An update candidate is never a differently shaped document: it carries no per-unit change records, no diff-only proposals key, no review-note marker lines, and no tier-coloured diagrams. Proposals and assumptions live as crit comment threads seeded by the agent. The earlier diff-markup machinery (change records, the proposals key, `> Review note:` markers, tier-coloured diagrams, strip-on-update) is superseded.

#### Prose recheck

Every unit carries `prose_basis`, a short fingerprint of the observed facts its prose was last reviewed against (its observed edges, owned file count, external packages, exports, coverage statement). The update copies `prose_basis` verbatim from the source architecture and never recomputes it; a unit that did not exist at the source commit gets its basis at creation. When the facts the tool extracts at HEAD differ from the basis, or when the prose names a unit, path, or symbol that no longer exists, the unit is flagged `prose_recheck: {status: open, ...}` and the review shows the badge.

The gate is mechanical and cannot be cleared by editing the basis: validation refuses a candidate whose `prose_basis` differs from the source architecture's value for the same unit, the review tool refuses to open on a candidate whose basis moved, and the facts are recomputed by the extractor rather than read from the model's file. The model clears an open flag in one of two ways, both recorded against `source_basis`: it edits the prose (`{"status":"cleared","how":"prose edited at this update: ...","source_basis":"<basis>"}`), or it acknowledges with a reason (`{"status":"cleared","how":"acknowledged: ...","source_basis":"<basis>"}`). Promotion refuses while any flag is open, and promotion is the only writer of a new basis: it recomputes each unit's basis from the approved facts and writes it into the promoted copy.

### Operations

Updating an existing architecture to a newer code state is the `update` mode plus promotion; there is no third mode. The operator runs `update` against the source architecture, the agent writes the updated description into the working tree, the operator reviews it as the crit diff, and approval promotes the reviewed copy. The promotion step inside approval is what used to be a separate operation: it strips the review aids from an already ordinary description rather than turning one document format into another.

`fit` analyzes clean `HEAD`, using a detached worktree at `HEAD` when the working tree is dirty, so uncommitted content never influences the result and the original tree and index stay untouched. It asks once for the destination, suggesting `${REPO_ROOT}/docs/architecture/` and allowing any path including outside the repository, and records the described commit. Static analysis proposes units, sub-units, ownership, relationships, and evidence; the agent drafts the authored intent; the operator reviews and corrects before the final write.

`update` always asks where the source architecture is. It refuses when the source records no valid base commit rather than guessing one. It extracts facts at the base commit and at `HEAD`, compares them, and writes the updated architecture into the working tree as one ordinary description in the fit shape, with the review-aid layer and the extended legend. It preserves the fitted architecture and its assignments (human or agent authored alike), refreshes tool-derived facts, adds a new unit or sub-unit where new code fits nothing existing, drafts every newly observed edge as undeclared and open, flags prose whose facts moved, and makes localized adjustments. Broader redesign requires operator agreement and is carried as a seeded review thread. `update` never overwrites the source architecture.

Promotion happens on approval and is mechanical. It validates the candidate (no open undeclared edge, no open prose recheck, no unresolved review comment), strips the review-aid layer, swaps the extended legend to the regular one, recomputes and writes the new `prose_basis` per unit, collapses a subdivided unit whose every child was removed into a leaf (its selectors already cover the scope), normalizes directory to file or file to directory where a unit gained or lost children, sets the new described commit, and appends a replacement history entry (old described commit, new described commit, when) to the root index. It never re-analyzes code and never reinterprets architecture content. The source architecture is replaced only on the operator's explicit confirmation, asked once; otherwise it stays untouched.

The agent completes each run on its own: where it would once have asked, it decides and records the assumption, and a run stops mid-way only for a hard blocker (missing or unreadable source, unresolvable base commit, destination holding conflicting files, unavailable tool or provider). There is one behaviour everywhere, with no policy profiles and no configuration setting.

### Tools and the review loop

Extension tools are disclosed by opening the `architecture` skill and are unavailable otherwise: `arch_fit` fills and checks a new description, `arch_update` compares the source architecture's base commit to `HEAD` and writes the candidate plus its review-aid layer, `arch_validate` checks a directory against the schema, `arch_review` runs the crit review round, and `arch_promote` validates, strips the review aids, swaps the legend, writes the prose basis, and writes the clean architecture on approval. Tools write only inside the chosen architecture directory (clean architecture, candidate, review state) and the report beside it, never source files, skills, or configuration. A clean architecture is written only by `arch_promote`.

The review runs crit in working-tree mode: the source architecture is committed and the candidate sits uncommitted in the working tree, so the review is the git diff of the architecture files and crit re-reads the edited candidate at each round boundary, letting the review go back and forth without new sessions. Range mode is not used: crit pins both sides of a commit range to commits and never refreshes its new side. The per-file rendered before-and-after view, including the rendered diagrams, appears in working-tree mode when the Diff scope is `Unstaged`; review guidance tells the reviewer to use that scope.

`arch_review` takes an action. `request_review { architecture_dir, resume?, fresh? }` verifies the directory is an actual architecture description and that no candidate unit's `prose_basis` differs from the source architecture's, starts a crit session in working-tree mode over its whole reviewable set (every markdown file plus the report; no file list is accepted, so the model cannot hide files), seeds one comment per assumption anchored on the line where the assumption landed and on its entry in the report, runs the crit process in the background, and returns at once with `review_started`, the session id, the URL, and the review file. When the reviewer finishes the round, the extension posts an asynchronous message carrying the approved flag, round number, and unresolved count. `resume` defaults to true and reuses a stored session. `fresh: true` discards a stored session only after an explicit user confirmation prompt, and a refusal fails the call explaining the user declined. `collect { architecture_dir, include_resolved? }` returns the stored state after a finished round and, while a review is in progress, refuses with guidance that the agent will be notified and should not call again. `reply { architecture_dir, replies[] }` is refused while a review runs, posts replies to comment ids, and can never resolve a thread. There is no wait or timeout parameter.

The review state is a JSON file inside the repository, in the output directory of the architecture description, committable and not gitignored, so a review can be suspended, committed, pushed, and resumed without the original conversation. Inline comments live in crit's review state, not in the architecture markdown. The reviewer's approve click is the authoritative handoff: while any comment is unresolved the round continues, the agent never resolves its own threads, and after approval the run reads the resolved and replied threads, persists the resulting decisions into the artifact (resolved keeps, corrected applies the correction retroactively), promotes the reviewed copy, and commits it.

The crit integration is a reusable module of this codebase and `arch_review` is a thin layer over it. It carries one central binary resolver behind every crit-backed tool: locate an available binary on `PATH` or in the managed cache, verify it is really crit (rejecting the unrelated CRIU image tool that shares the name on some machines), and check its version against the accepted range `>=0.25.1 <1.0.0`; when none is usable, resolve the canonical per-platform user cache directory (`pi-task-workflow/crit` under the platform cache directory), download the release asset pinned to the accepted floor `0.25.1` from the project's GitHub releases, verify it against the published checksums, and store it there without adding it to `PATH`. A platform or architecture with no published asset fails before any consent prompt, and a checksums file that does not list the asset or a mismatched checksum fails the call. Every download is put to the user in a confirmation dialog first; on refusal the call fails with the message that the user rejected the download, that the run must abort and report it cannot continue without crit, and that the user can install crit or retry and approve. The module also carries session lifecycle (start or reconnect a session in a background process, detect the finish from the process exit and its approved line, and send the finished-round message through the message seam only in a live session, with its own custom type), comment seeding, reading, and replying.

## Testing Decisions

A good test checks external behaviour: a fact produced from a source fixture, a document accepted or refused by a validator, a strip pass result, a tool contract answer to a call. It does not assert private helpers, internal data structures, or call counts.

Modules to be tested, and prior art:

- Fact providers through the shared fact schema, driven by known-answer fixtures. The minimum regression contract is the measured fixture set: the native TypeScript and Go extraction assertions, the Tree-sitter fallback checks across TypeScript, Go, and Python, and the name-matching refusal cases where a correct binding is absent and no cross-file claim is emitted. Prior art: the prototype fixture verifiers, and the repository's vitest suites with fixture directories.
- Provider selection and provenance, with the Go test double proving that selection works and that synthetic facts are labelled and never presented as real analysis.
- The schema validator: strict partitioning refusals naming unmapped files, one owner per source element, subtree coverage of a declared relationship, exception naming no rule refused, `does not own` and `provides` referencing units or symbols that do not exist refused, duplicated section headings refused, a candidate whose `prose_basis` differs from the source refused. Prior art: the existing frontmatter and shape tests and the structural prose pins in the deprecation-docs suite.
- The strip pass and the legend swap: stripping a marked candidate reproduces the plain architecture byte for byte, the extended legend becomes the regular legend, the node and green edge pills go, and the model's own pills (`?`, `∅`, `≠`) stay.
- The update draft state: newly observed edges are drafted undeclared and open; accepting writes them into `declared_relationships`; rejecting remembers the rejection while the evidence is unchanged; a second update with no code changes produces no changes; a content-only change marks its unit; a renamed export, a new external dependency and a removed edge are reported; a removed unit is absent from the promoted copy except its history; a removed edge is named in the diagram note.
- The prose recheck gate: changed facts open the flag, the review shows the badge, promotion refuses while open, clearing by a prose edit or by an acknowledged reason records against `source_basis`, a candidate with a moved basis fails validation, the review tool refuses to open on it, and promotion writes the recomputed basis.
- Clean-`HEAD` isolation: a dirty working tree yields a result byte-identical to the clean run and leaves the original tree and index unchanged.
- Mermaid validity: every produced diagram, plain and marked, is rendered through a real mermaid parser as a gate, not by inspection, including the pictogram pills in node and edge labels.
- The crit module: the resolver rejects a binary that is not crit and a version outside the range, checksum verification, the consent refusal path failing the call with its abort message, session start and finish detection against a fake crit process, `collect` refusing while a review is in progress, `reply` never resolving a thread, and `fresh` failing when the user declines; working-tree mode starts so the new side refreshes at a round boundary. Prior art: the existing loop and command-gate suites that drive a spawned process and the tool layer in-process.
- Tool disclosure and packaging: `architecture` opens in any repository with the `none` gate, the tools appear only under the open phase, the package skill list, README entries, docs pages, and router mentions stay in sync. Prior art: the disclosure suite and the docs pin suite.

The specification does not fix test framework details beyond the repository's existing vitest setup, and no test asserts a prototype's throwaway code.

## Out of Scope

- Changing, completing, or superseding the live `architecture-tracking` effort.
- Integrating the architecture model into Wayfinder, ticket close-out, effort finalization, CI gates, or refactoring-pressure tracking.
- Retiring or replacing `codebase-design`, `improve-codebase-architecture`, or their supporting agents.
- Analyzing uncommitted working-tree states of the code under analysis, fingerprinting dirty state, or creating snapshot commits for it.
- The real native Go adapter, its helper-process or binary distribution, and native Go acceptance. It returns only if the generic approach proves insufficient.
- Claiming native semantic parity for the language-agnostic fallback, or full-provider validation for an unmeasured language.
- Language-specific fitting or updating algorithms; only extraction adapters vary by language.
- Fully automatic fitting without user review, or broad architectural reinterpretation during update or promotion without operator agreement.
- Enforcing one canonical architecture storage location.
- Planned versus actual diff, an independent description, and a planning gate against duplication.

## Further Notes

Prior art: the practice has a name in the literature, software reflexion models, from Gail C. Murphy, David Notkin, and Kevin Sullivan, "Software Reflexion Models: Bridging the Gap between Source and High-Level Models" (SIGSOFT '95 / FSE 1995, pages 18 to 28, DOI 10.1145/222124.222136), and its later journal extension. The model comparison (declared intent against observed code), the gap and mismatch highlighting, and the promotion of a reviewed model are that paper's idea; a user or agent new to the capability can read it as the reference point. The spelling in the paper is "reflexion".

Details left to implementation and since settled by the crit integration module: the accepted crit version range is `>=0.25.1 <1.0.0`, downloads are pinned to the release `0.25.1` (the range floor) with the ceiling acting as a refusal check rather than a release index, the managed binary lives in `pi-task-workflow/crit` under the platform cache directory, the published release assets are named `crit-linux-{amd64,arm64}`, `crit-darwin-{amd64,arm64}` and `crit-windows-{amd64,arm64}.exe`, a checksum mismatch or a checksums file that does not list the asset fails the call, and a platform or architecture with no published asset throws before any consent prompt. The crit comment id (parsed from `crit comment` stdout with `/([cr]_[0-9a-f]{6,})/`) and the `--all` flag for resolved comments were measured against a test double only and are re-checked against a real 0.25.1 binary on the first live run. Details still left to implementation: the exact pictogram palette and glyph set beyond the ones the prototypes used; the exact trigger conditions of the tier heuristic beyond the category definitions; whether the review-aid badge shapes are inline SVG in markdown and styled spans in mermaid labels or a single helper that emits both.

Evidence the implementation must honour: the format was exercised on this repository between a recorded release and `HEAD` with real TypeScript extraction, and the operator reviewed the fit, the update and the review-aid layer. The throwaway prototypes on branches `prototype/diff-update-roundtrip`, `prototype/real-repo-fit` and `prototype/crit-file-diff` hold the exercised format, the diagram conventions, the review-aid layer, the strip pass and the check suites, and are evidence rather than code to copy. One prototype limit is known and must not carry over: the root provider inventory counted TypeScript files while ownership counted all files, so owned and unowned disagreed on non-TypeScript files.

Crit facts the implementation relies on, measured on crit 0.25.1: working-tree mode re-reads edited files at each round boundary while range mode pins both sides to commits; the rendered before-and-after view appears when the Diff scope is `Unstaged`; the document sanitizer strips style and data attributes from rendered HTML but keeps inline SVG with fill attributes and `<mark>`; mermaid labels in strict mode keep inline styled spans when colours are written `rgb(...)`; the machine may have no emoji font, so pictograms are drawn shapes rather than emoji.

The operator treats the schema amendments as provisional, tried out on the real repository, and expects to return with experience from use. The described commit is always explicit, and an update never overwrites the source architecture.

## Implementation contracts

### Module map and seams

The capability lands as a new module family inside the existing extension, not as a separate package: pure modules under `src/arch/` and `src/crit/`, the tool family in `src/tools/arch.ts`, and the registration rows in `src/disclosure.ts` and `src/pi.ts`. The map below is the intended seam layout; the per-ticket contracts are what a dependent ticket may rely on.

- `src/arch/fact.ts`: the shared fact schema, evidence tiers, coverage records, assembly and the dependency claim (ticket `fact-schema-provider-workspace`).
- `src/arch/workspace.ts`: the clean-HEAD analysis workspace, detached worktree when the checkout is dirty (same ticket).
- `src/arch/providers/index.ts`: provider selection and the extraction entry point (same ticket, `typescript-semantic-facts`, `treesitter-facts-adapter`).
- `src/arch/model.ts`: description read and write, the unit tree, front matter, fixed prose headers, selectors, ownership and subtree coverage (ticket `architecture-model-validator`).
- `src/arch/validate.ts`: the schema rules and the refusal kinds (same ticket).
- `src/arch/diagram.ts`: mermaid rendering, the model pills, the two legend constants (ticket `architecture-diagrams`).
- `src/arch/fit.ts`: the fit pipeline (ticket `fit-over-codebase`).
- `src/arch/update.ts`: the update pipeline, fact comparison, draft state, tiers (ticket `update-to-head`).
- `src/arch/aids.ts`: the review-aid layer render and the strip pass (`update-to-head` renders, `promote-candidate` strips).
- `src/arch/promote.ts`: promotion (ticket `promote-candidate`).
- `src/crit/` (`deps.ts`, `resolver.ts`, `session.ts`, `comments.ts`, `index.ts` re-exporting all of them): binary resolver, download consent, the injected host-dependency seam, session lifecycle, comments (ticket `crit-integration-module`).
- `src/tools/arch.ts`: the `arch_*` tool family assembled by `archTools()` and spread into `createTools` in `src/pi.ts` like every other family; `arch_validate` is the tool landed so far.

The registry row for `architecture` in `src/disclosure.ts` is `takesTarget: false`, `gate: "none"`, `conflicts: []`, with `toolset: ["arch_validate", "tw_feedback"]`: `arch_validate` is the first architecture tool and each later tool joins the row as its ticket lands, while `tw_feedback` rides along so an open phase can always report friction. A toolset name that is not a registered tool fails the disclosure suite, so a tool and its row entry land in the same ticket. `architecture` is listed in `GATED_SKILL_NAMES` (eleven names), so a gated work repo strips it exactly as it strips the other workflow skills. That membership is intended, not an oversight. The opener's `effort` argument is optional in its schema and `validateOpenArgs` requires a non-empty effort only for registry entries whose gate is not `none`, so every gate-none entry (`architecture`, `intake`, `setup-workflow`, `skill-creator`) opens with no effort label.

### Existing abstractions to use

- Tool plumbing: `src/tools/support.ts` `def`, `defStructured`, `Tool`, `ToolContext`, `findRoot`, `readText`, `readYaml`, `relPosix`, `isInside`. Git and command execution go through `ctx.git` and `ctx.exec`, so tests drive a fake instead of a real checkout.
- Front matter: `src/core/frontmatter.ts` for parse and dump; `src/core/shape.ts` for guards; `src/core/slug.ts` for slug rules; `src/core/err.ts` for refusals.
- Skill registration: `SKILL_REGISTRY` and `GATED_SKILL_NAMES` in `src/disclosure.ts`, the `pi.skills` array in `package.json`, the top-level `README.md` and `skills/engineering/README.md`, the docs pages under `docs/engineering/`, and the router `skills/engineering/task-workflow-overview/SKILL.md`.
- Message to the agent: the `warn` seam in `src/warning.ts`, wired on `ToolContext.sendMessage` with `triggerTurn: true` and only when a live session exists (`ctx.hasUI`). The finished-round message uses the same shape with its own custom type.
- Operator consent: `ctx.confirm(title, message)`, the seam the gates and the loop command already use.
- Tests: vitest with the existing fixture-directory pattern; `tests/lib/repo-paths.ts`; `tests/skills.test.ts` for registry, package skill list and skill structure pins; `tests/disclosure.test.ts`; `tests/frontmatter.test.ts`; `tests/shape.test.ts`; `tests/deprecation-docs.test.ts` for the docs pin pattern; `tests/loop-command.test.ts` for driving a spawned process against a fake.

### Do not reimplement

- No second fact model and no second comparison pipeline: fit and update read one fact schema through one provider-selection layer.
- No second architecture-document parser or emitter: the `src/core/frontmatter.ts` seam plus the `src/arch/model.ts` module is the only reader and writer.
- No second tool-activation path: `SKILL_REGISTRY`, `GATED_SKILL_NAMES`, `PHASE_GRANTED_TOOLS` and `createTools` already carry disclosure.
- No crit on `PATH`, no `crit install pi`, no second review UI: every crit call goes through the resolver and the session module.
- No `update` mode and no `arch_diff` tool: the modes are `fit` and `update`, and promotion is `arch_promote`.
- No name matching in the fallback, no native Go adapter, no re-analysis inside promotion.
- No writes outside the chosen architecture directory and the report beside it, and no writes into the installed package tree.

### Ticket graph

| Level | Tickets |
|---|---|
| 0 | `architecture-model-validator`, `crit-integration-module`, `fact-schema-provider-workspace` |
| 1 | `architecture-diagrams`, `architecture-review-tool`, `treesitter-facts-adapter`, `typescript-semantic-facts` |
| 2 | `fit-over-codebase` |
| 3 | `update-to-head` |
| 4 | `promote-candidate` |
| 5 | `architecture-flows-and-docs` |

The eight deprecated tickets in `tickets/` are superseded stubs: their creation lost the `blocked_by` edges, so each was replaced by its live successor above. Nothing in the graph above names them.

### Per-ticket contracts

#### architecture-model-validator

Exports from `src/arch/model.ts` and `src/arch/validate.ts`:

- `readArchitecture(dir): Architecture`, with `rootDir`, `describedCommit`, and the unit tree keyed by fully qualified name; a unit carries `id`, `parent`, `selectors`, `declaredRelationships`, `undeclaredEdges`, `exceptions`, `externalRules`, `intendedApi`, its authored and generated sections, `proseBasis` and `proseRecheck`. It refuses a missing root index or unreadable front matter. It ignores review-aid marks, so a candidate reads as the model it is. Two reader behaviors dependents must know: every root-level markdown file in the description directory is read as a unit, and a subdirectory with no `index.md` is skipped silently, so a broken subdivided unit's children vanish from the model with no refusal.
- `writeArchitecture(dir, arch)`, emitting the exact bytes of the model: fixed section order, stable key order, no duplicated heading, the unit form (file or directory) chosen by whether the unit has children. It also deletes every markdown file in the description directory that is not part of the model and removes emptied directories, so nothing else may live inside a description directory.
- `validateArchitecture(dir, opts?: { sourceDir?: string }): { ok: boolean; refusals: Refusal[] }`, where `Refusal = { rule, unit?, path?, detail }` and `rule` is one of `unmapped-files`, `multiple-owners`, `exception-without-rule`, `unknown-unit-reference`, `unknown-symbol-reference`, `duplicate-heading`, `declared-relationship-without-prose`, `missing-prose-basis`, `prose-basis-moved`.
- Ownership and subtree-coverage helpers the criteria are proved against and later tickets build on: `resolveOwner`, `selectorConflicts`, `resolveDeclaredRelationship`, `declaredRelationshipCovers`, `isUnitInSubtree`, `selectorRank`, `selectorMatches`, `relativeMarkdownPath`, `fileExists`, plus the `SourceElement`, `OwnershipResolution` and `SelectorRank` types.
- Tool `arch_validate { architecture_dir, source_dir? }`, returning text plus details `{ ok, refusals }`; `source_dir` is what enables the `prose-basis-moved` rule, and relative paths resolve against the session directory.

Two rules are narrower than the settled model until a provider exists. `unknown-symbol-reference` checks `Provides` symbols against `intended_api` only, not against real exports; `fit-over-codebase` and `update-to-head` widen or relax the rule once a provider yields exports. `unmapped-files` fires on a `gaps: <files>` line in a subdivided unit's generated `Observed` section rather than reading the source tree, because no extractor exists at this level; the refusal still names the files and tells the model to create a sub-unit.

Guarantees other tickets rely on: the refusal rule strings are stable, and `readArchitecture` accepts a candidate with the review-aid layer.

#### fact-schema-provider-workspace

Exports from `src/arch/fact.ts`, `src/arch/workspace.ts`, `src/arch/providers/index.ts`:

- `src/arch/fact.ts`: `FactSet { commit, providers, languages, files, declarations, imports, usages, packages, gaps }`, `Tier = "E1" | "E2" | "E3"`, `Provenance { producer, tier, version, synthetic? }`, `Coverage { language, complete, filesSeen, filesAnalyzed, gaps, provenance }` (a coverage record carries provenance like every other fact record), the record types `GapFact`, `FileFact`, `DeclarationFact`, `ImportFact` with `ImportResolution`, `UsageFact` with `UsageResolution`, `PackageFact`, `ProviderRecord`, the part types `FactSetPart` (all arrays optional) and `FactPart { providers, part }`, `DependencyClaim { complete, claim, gaps }`, and the functions `emptyFactSet(commit)`, `assembleFactSet(commit, parts)` and `dependencyClaim(facts, languages?)`. `assembleFactSet` is the one assembly seam every adapter feeds: it validates every record's provenance, stamps every record from a synthetic provider as synthetic, forces a coverage record incomplete when `filesAnalyzed < filesSeen` or a parse-error gap is present, forces a language incomplete when any file in it is incomplete, and gives an incomplete coverage record or file with no gap a `partial-analysis` gap. `dependencyClaim` is the only carrier of "an absent edge is a claim only where coverage says complete".
- `src/arch/workspace.ts`: `Workspace { root, commit, detached, languages? }` and `withCleanHead(repoRoot, git, fn)`, the worktree seam: a dirty checkout analyzes through a temporary detached worktree at `HEAD` under the system temp directory, removed after the callback including on throw; a clean one analyzes in place; the original tree and index are untouched either way.
- `src/arch/providers/index.ts`: `FactAdapter { language, tier, producer, version, synthetic?, languages?, extract(workspace): Promise<FactSetPart> | FactSetPart }`; `provenanceOf(adapter)`, `SelectedProvider { language, adapter, role: "native" | "fallback", provenance }`, `SelectProvidersOptions { natives?, fallback? }`, `ExtractFactsOptions { git, natives?, fallback?, languages? }`; `selectProviders(languages, opts)` returning the chosen adapters with their provenance, a native adapter where one supports the language and the fallback otherwise, and throwing `no fact provider supports language '<x>'` for a language no adapter supports; `extractFacts(repoRoot, opts): Promise<FactSet>`, the one entry point fit and update both call, which runs through `withCleanHead` and the injected `git` seam and, when `languages` is omitted, defaults to the languages the adapters declare.
- The language-agnostic fallback identifies itself by `language: "*"` and names the languages it serves in `languages`; a fallback that names none contributes no language to the default set.

The synthetic Go test double lives in test fixtures (`tests/lib/fact-fakes.ts`) and carries `synthetic: true` in its provenance; it is not exported from `src/`.

#### crit-integration-module

Exports from `src/crit/`, re-exported from `src/crit/index.ts`; the module is `deps.ts`, `resolver.ts`, `session.ts` and `comments.ts`:

- `src/crit/deps.ts`: the injected host seam every file-system, process, platform, network and consent access goes through: `CritDeps`, `CritFs`, `CritProcess`, `CritRun`, `CritSpawn`, `CritHostSeams { confirm, sendMessage?, live? }` and the production bundle `nodeCritDeps(seams)`.
- `resolveCrit(deps): Promise<ResolvedCrit { binaryPath, version }>`; the resolver probes a binary on `PATH` and then the managed cache, rejects a binary whose `--version` first line is not `crit <version>` and one outside the accepted range `>=0.25.1 <1.0.0`, downloads release `0.25.1` (the range floor) from the project's GitHub releases into `pi-task-workflow/crit` under the platform cache directory, verifies the asset against the published `checksums.txt`, and throws the settled abort message verbatim (`CRIT_DOWNLOAD_REFUSED_MESSAGE`) when the user declines the download. A platform or architecture with no published asset throws before the consent prompt. Constants: `CRIT_MIN_VERSION`, `CRIT_MAX_VERSION_EXCLUSIVE`, `CRIT_RELEASE_VERSION`, `CRIT_RELEASES_URL`, `CRIT_DOWNLOAD_REFUSED_MESSAGE`, and `critAssetName(platform, arch)`.
- `startOrResumeSession(request: SessionRequest, deps): Promise<CritSession>`, in working-tree mode: `SessionRequest { binaryPath, cwd, files?, dataDir?, sessionId?, reviewFile?, resume? }`; `resume` defaults to true and reuses the given `sessionId`, and a stored `reviewFile` skips the `crit status --json` lookup. It returns `CritSession { sessionId, url, reviewFile, binaryPath, cwd, process? }`, resolving as soon as crit prints its daemon line and the review file is known, while the round keeps blocking in the background.
- `watchRound(session, deps): Promise<RoundResult { approved, round, unresolved }>` blocks until that process exits and then sends `CRIT_ROUND_MESSAGE` (custom type `task-workflow.crit-round`, `triggerTurn: true`) through the message seam only when `live === true`; the caller runs it in the background and must not await it in the call it returns from.
- `seedComments(session, comments: AnchorComment[], deps): Promise<SeededComment[]>`, `readComments(session, { includeResolved }, deps): Promise<CritComment[]>`, `replyToComments(session, replies, deps)`. Every function takes the trailing `deps`; `seedComments` returns the seeded ids, `readComments` passes `--all` for resolved comments, no function takes a resolve flag, and a reply carrying one is refused before crit runs. Comment ids are parsed from `crit comment` stdout with `/([cr]_[0-9a-f]{6,})/`. `DEFAULT_COMMENT_AUTHOR` is the default author label.
- Every file-system, process, platform and network access comes through the injected deps, so each contract above is testable with a fake crit process.

The comment id and `--all` shapes were measured against the test double in `tests/lib/crit-fakes.ts`, not a real 0.25.1 binary; `architecture-review-tool` and the first live run are where the real output shape is exercised.

#### typescript-semantic-facts

Exports `typescriptAdapter(): FactAdapter` under the native tier (`E1`). It adds its own pinned TypeScript 5.x runtime dependency, separate from the TypeScript the package builds with, and reports its coverage and gaps through the shared `Coverage` record.

#### treesitter-facts-adapter

Exports `treesitterAdapter(): FactAdapter` under the fallback tier: `E2` for exact syntax, `E3` for path-derived package and `internal/` claims. The three grammar WASM artifacts ship pinned with versions, licences and checksums. Every cross-file binding stays unresolved unless a labelled path rule proves it.

#### architecture-diagrams

Exports from `src/arch/diagram.ts`:

- `renderDiagram(arch, target: "root" | UnitRef): string`.
- `renderLegend(kind: "regular" | "extended"): string`, with the fixed comment markers exported as `LEGEND_MARKERS`.
- `pill(glyph, context: "markdown" | "mermaid"): string`, covering the model's own glyphs and the review glyphs.
- A mermaid parser gate in the tests: every emitted diagram, plain and marked, renders through a real mermaid parser.

#### architecture-review-tool

Exports the tool `arch_review { action }` with the three actions and their argument shapes from the specification, built against the crit module's request-object and trailing-`deps` shapes as landed, starting `watchRound` without awaiting it. The stored review state is `<architecture_dir>/review-state.json` with `{ sessionId, url, reviewFile, round, status, approved?, unresolvedCount?, updatedAt }`, committable and not gitignored; `status` distinguishes a running round from a finished one.

#### fit-over-codebase

Exports the tool `arch_fit { destination, describe_commit? }`. It writes the description into `destination` and the report `report.md` beside the description directory but outside it, because the reader treats every root-level markdown file in a description directory as a unit and the writer prunes markdown files that are not part of the model. It returns `{ written, units, assumptions }`. It refuses a destination holding an existing architecture and never writes outside the destination directory and the report path.

#### update-to-head

Exports the tool `arch_update { source_dir, tier_raises? }`, where a raise is `{ unit, tier, why }` with its file or symbol reference. It writes the candidate over the source path in the working tree, returns the change summary plus `{ candidateFiles, openItems }`, and leaves the committed source untouched.

#### promote-candidate

Exports the tool `arch_promote { source_dir, confirm? }`. It validates the closed state, strips, swaps the legend, recomputes `prose_basis`, normalizes the unit form, sets the described commit, appends the replacement entry, asks once through `ctx.confirm` before replacing an existing source, and commits the result. It never reads code facts for anything but the prose basis recomputation.

#### architecture-flows-and-docs

Exports no code. It guarantees the two skill files, the two docs pages, the README entries and the router agree with the registry and with the tools as built. Known drift for this ticket to clear: `README.md` still says "the ten gated workflow skills" and "those ten", `skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md` still lists a non-empty effort among the opener's argument-shape refusals, `skills/engineering/skill-creator/references/target-pi.md` still calls the manifest one of ten names, and `docs/repo-gating.md` carries a garbled registration sentence.
