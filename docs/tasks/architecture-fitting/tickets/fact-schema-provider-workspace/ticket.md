---
type: ticket
subtype: feature
title: Shared fact schema, provider selection, and clean-HEAD analysis workspace
status: stable
workflow_state: done
blocked_by: []
size: m
---

## What to build

The one fact pipeline everything else reads from: a shared fact record shape, provider selection with provenance, and the analysis workspace that always reads clean `HEAD`.

Every fact carries its producer, evidence tier and provenance, so native semantic facts, exact syntax facts and path-derived inference stay distinguishable. Coverage is recorded per language and per file, and an absent edge is a claim only where the coverage says complete. Provider selection picks a native adapter where one supports the language and the fallback otherwise, and both selection and provenance are visible in the result.

The workspace analyzes clean `HEAD`: when the working tree is dirty, analysis runs in a detached worktree at `HEAD` and the original tree and index stay untouched.

The native-adapter contract is proven by a Go adapter test double that exercises provider selection and provenance and never presents synthetic facts as real analysis.

## Acceptance criteria

- [ ] A fact set carries files, declarations, imports, usages, packages, per-language and per-file coverage, gaps, and per-fact producer, tier and version.
- [ ] Provider selection returns the chosen adapter and its provenance; a synthetic test double is labelled synthetic in every result it contributes.
- [ ] Analyzing a dirty working tree yields the same result as the clean run at the same commit and leaves the original tree and index unchanged.
- [ ] Partial analysis cannot render as complete: an empty edge list with incomplete coverage is reported as a gap, not as no dependency.
- [ ] No language-specific architecture logic enters this module; language variation stays in the adapters.

## Blocked by

None (can start immediately)

## Implementation notes

Landed the shared fact pipeline: `src/arch/fact.ts` (fact schema, provenance, `assembleFactSet`, `emptyFactSet`, `dependencyClaim`), `src/arch/workspace.ts` (`withCleanHead`, `Workspace`), and `src/arch/providers/index.ts` (`FactAdapter`, `selectProviders`, `provenanceOf`, `extractFacts`). Assembly is the enforcement point: it stamps synthetic records from a synthetic provider, forces a language incomplete on any incomplete file, parse-error gap, or `filesAnalyzed < filesSeen`, and inserts a `partial-analysis` gap, while `dependencyClaim` is the only place an absent edge becomes a no-dependency claim. Downstream adapters return a `FactSetPart`, the fallback declares `language: "*"` plus its `languages` list, `selectProviders` throws on a language no adapter supports, and `extractFacts(repoRoot, { git, natives?, fallback?, languages? })` defaults its languages from the adapters' declared set. The synthetic Go double and its sloppy variant live in `tests/lib/fact-fakes.ts`, and a source scan keeps language names out of the three shared modules.
